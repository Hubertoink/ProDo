'use strict';
function chatOwner() {
  return JSON.stringify(team ? [team.url, team.me.id] : ['local', data.people[0].id]);
}
function assistantScope(scope) {
  const p = projectFor(board);
  const projects = scope === 'workspace' && !team?.me.scope ? activeProjects() : [p];
  return { projects, boards: scope === 'board' ? [board] : projects.flatMap(activeBoards) };
}
function aiContext(scope) {
  const allowed = assistantScope(scope);
  const brief = (b) => ({
    id: b.id,
    name: b.name,
    layout: b.layout || 'kanban',
    rules: b.rules.map(Flow.normalize),
    columns: b.columns.map((k) => ({
      id: k.id,
      name: k.name,
      done: k.done,
      cards: k.cards
        .filter((c) => !c.archived)
        .map(
          ({
            id,
            title,
            description,
            due,
            result,
            completed,
            items,
            label,
            who,
            depends,
            dependencyConditions,
          }) => ({
            id,
            title,
            description,
            due,
            result,
            completed,
            items,
            label,
            who,
            depends,
            dependencyConditions,
          }),
        ),
    })),
  });
  return {
    today: wallClock(),
    scope,
    allowProject: !team?.me.scope,
    labels: [...new Set(allowed.projects.flatMap(labelNames))],
    people: data.people.filter((p) => p.active !== false).map(({ id, name }) => ({ id, name })),
    me: data.people[0].id,
    board: brief(board),
    projects: allowed.projects.map((p) => ({
      id: p.id,
      name: p.name,
      boards: p.boards
        .filter((b) => allowed.boards.includes(b))
        .map((b) => (b === board ? { id: b.id, active: true } : brief(b))),
    })),
  };
}
async function requestPlan(input, signal, progress, viaTeam) {
  if (invoke && !viaTeam) {
    if (!window.__TAURI__.core.Channel) return provider('openai', input);
    const id = uid(),
      updates = new window.__TAURI__.core.Channel();
    updates.onmessage = (s) => {
      if (!signal.aborted) progress(s);
    };
    const cancel = () => invoke('stop_ai', { id }).catch(() => {});
    signal.addEventListener('abort', cancel, { once: true });
    try {
      return await invoke('ai_stream', { id, input, updates });
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  }
  if (!team || !session || guest()) throw Error('Anmeldung erforderlich');
  const res = await fetch(serverURL(team.url) + '/api/provider', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session },
    body: JSON.stringify({ service: 'openai', input, stream: true }),
    credentials: 'omit',
    redirect: 'error',
    signal,
  });
  if (!res.ok) throw Error((await res.json().catch(() => ({}))).error || 'Anfrage fehlgeschlagen');
  if (!res.headers.get('Content-Type')?.includes('ndjson')) return res.json();
  const reader = res.body.getReader(),
    decoder = new TextDecoder();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    const lines = text.split('\n');
    text = lines.pop();
    for (const line of lines) {
      if (!line) continue;
      const part = JSON.parse(line);
      if (part.error) throw Error(part.error);
      if (part.result) return part.result;
      if (typeof part.summary === 'string') progress(part.summary);
    }
  }
  throw Error('Verbindung vor Abschluss beendet.');
}
// Compile into a detached workspace. Even partial approvals must resolve their own
// dependencies, pass permission checks and produce a valid, complete hierarchy.
function compilePlan(actions, scope) {
  if (guest() || blocked || collisions) throw Error('Änderungen sind momentan gesperrt.');
  if (!Array.isArray(actions) || actions.length > 150)
    throw Error('Zu viele Schritte. Bitte den Auftrag aufteilen.');
  const allowed = assistantScope(scope);
  const copy = structuredClone(data),
    table = new Map(),
    descriptions = [],
    added = [],
    ctx = flowContext();
  let focus = null;
  function requirePlan(value, reason) {
    if (!value) throw Error(reason);
    return value;
  }
  const text = (s, n = 80) => {
    requirePlan(typeof s === 'string' && s.trim() && s.trim().length <= n, 'Bezeichnung oder Länge prüfen');
    return s.trim();
  };
  const member = (id) => {
    requirePlan(ctx.users.includes(id), 'Unbekannte oder inaktive Person');
    return id;
  };
  function register(ref, node) {
    requirePlan(
      typeof ref === 'string' && ref && !table.has(ref) && ref.length < 100,
      'Uneindeutige Referenz im Entwurf',
    );
    table.set(ref, node);
  }
  function find(key, type) {
    const v = table.get(key);
    requirePlan(
      v && (!type || v.kind === type),
      'Ziel fehlt oder liegt außerhalb des gewählten Bereichs. Prüfe die ausgewählten Schritte.',
    );
    return v;
  }
  function addColumn(b, k, ref) {
    register(ref, { kind: 'column', obj: k, b });
  }
  for (const p of copy.projects)
    if (allowed.projects.some((x) => x.id === p.id)) {
      if (scope !== 'board') register(p.id, { kind: 'project', obj: p });
      for (const b of p.boards)
        if (allowed.boards.some((x) => x.id === b.id)) {
          register(b.id, { kind: 'board', obj: b, p });
          for (const k of b.columns) {
            addColumn(b, k, k.id);
            for (const c of k.cards) if (!c.archived) register(c.id, { kind: 'card', obj: c, b, k, p });
          }
        }
    }
  const date = (s) => {
    if (!s) return null;
    requirePlan(/^\d{4}-\d\d-\d\d$/.test(s) && Flow.stamp(s, 0) === s, 'Ungültiges Datum');
    return s;
  };
  const label = (s, b) => {
    const project = copy.projects.find((p) => p.boards.includes(b));
    requirePlan(!s || labelNames(project).includes(s), 'Unbekanntes Label');
    return s || '';
  };
  const ref = (key, kind) => find(key, kind).obj.id;
  const newRules = [];
  for (const a of actions) {
    let line = '',
      detail = '';
    switch (a.kind) {
      case 'project': {
        requirePlan(!team?.me.scope, 'Dein Zugang ist auf ein Projekt begrenzt.');
        const p = { id: uid(), name: text(a.title), boards: [] };
        copy.projects.push(p);
        added.push(p);
        register(a.ref, { kind: 'project', obj: p });
        line = 'Projekt · ' + p.name;
        break;
      }
      case 'board': {
        const p =
          scope === 'board' && a.project === projectFor(board).id
            ? copy.projects.find((x) => x.id === a.project)
            : find(a.project, 'project').obj;
        requirePlan(
          ['kanban', 'todo'].includes(a.layout) &&
            Array.isArray(a.columns) &&
            a.columns.length &&
            a.columns.length <= 32,
          'Boardtyp und Spalten prüfen',
        );
        const b = newBoard(text(a.title), randomTheme(p), a.layout);
        b.columns = a.columns.map((spec, i) => {
          const k = column(text(spec.title), spec.done ? 3 : i % 6, !!spec.done);
          addColumn(b, k, spec.ref);
          return k;
        });
        requirePlan(
          b.columns.some((k) => !k.done) &&
            (!isSimple(b) || (b.columns.length === 2 && b.columns.some((k) => k.done))),
          'To-do-Listen benötigen Offen und Erledigt. Pro Board muss eine Spalte offen sein.',
        );
        p.boards.push(b);
        register(a.ref, { kind: 'board', obj: b, p });
        focus ??= b.id;
        line = boardTypes[a.layout].name + ' · ' + b.name;
        detail = p.name + ' / ' + b.columns.map((k) => k.name).join(' → ');
        break;
      }
      case 'column': {
        const b = find(a.board, 'board').obj;
        requirePlan(!isSimple(b), 'Spalten nur für Kanban');
        const k = column(text(a.title), a.done ? 3 : 0, !!a.done);
        b.columns.push(k);
        addColumn(b, k, a.ref);
        line = 'Neue Spalte · ' + k.name;
        detail = b.name;
        break;
      }
      case 'create': {
        const { obj: k, b } = find(a.column, 'column');
        const c = card(
          text(a.title, 240),
          label(a.label, b),
          [...new Set((a.who || []).map(member))],
          date(a.due),
          a.description ? text(a.description, 16000) : '',
        );
        c.items = (a.items || []).map((v) => ({ text: text(v, 250), done: false }));
        k.cards.push(c);
        onEntry(b, c, k);
        register(a.ref || c.id, { kind: 'card', obj: c, b, k });
        line = 'Neu in „' + k.name + '“ · ' + c.title;
        detail = [
          b.name,
          c.due,
          c.label,
          ...c.who.map((id) => person(id).name),
          c.description,
          ...c.items.map((x) => '☐ ' + x.text),
        ]
          .filter(Boolean)
          .join(' · ');
        break;
      }
      case 'rename': {
        const { kind, obj, b } = find(a.card);
        requirePlan(kind !== 'column' || !isSimple(b), 'Status der To-do-Liste ist fest.');
        const field = kind === 'card' ? 'title' : 'name',
          next = text(a.title, kind === 'card' ? 240 : 80);
        line = obj[field] + ' → ' + next;
        obj[field] = next;
        break;
      }
      case 'move': {
        const entry = find(a.card, 'card'),
          dest = find(a.column, 'column');
        requirePlan(entry.b === dest.b && entry.k !== dest.obj, 'Zielspalte für Verschiebung prüfen');
        moveCard(entry.b, entry.obj, entry.k, dest.obj);
        entry.k = dest.obj;
        line = entry.obj.title + ' → ' + dest.obj.name;
        break;
      }
      case 'archive': {
        const c = find(a.card, 'card').obj;
        c.archived = true;
        line = 'Archivieren · ' + c.title;
        table.delete(a.card);
        break;
      }
      case 'edit': {
        const { obj: c } = find(a.card, 'card'),
          v = a.value;
        const fields = {
          description: 'Beschreibung',
          result: 'Ergebnis',
          due: 'Fällig',
          label: 'Label',
          assign: 'Zuweisen',
          unassign: 'Zuweisung aufheben',
          item: 'Checklistenpunkt',
          depends: 'Wartet auf',
        };
        requirePlan(
          Object.hasOwn(fields, a.field) && typeof v === 'string' && v.length <= 16000,
          'Bearbeitung unzulässig',
        );
        line = fields[a.field] + ' · ' + c.title;
        detail = v || 'Entfernen';
        if (['description', 'result'].includes(a.field)) c[a.field] = v;
        if (a.field === 'description') delete c.descriptionStyle;
        if (a.field === 'label') c.label = label(v, find(a.card, 'card').b);
        if (a.field === 'due') {
          c.due = date(v);
          if (!c.due) {c.start=null; c.milestone=false;}
          else if(c.start>c.due) throw Error('Fälligkeit vor dem Start');
        }
        if (['assign', 'unassign'].includes(a.field)) {
          member(v);
          detail = person(v).name;
          c.who = c.who.filter((id) => id !== v);
          if (a.field === 'assign') c.who.push(v);
        }
        if (a.field === 'item') c.items.push({ text: text(v, 250), done: false });
        if (a.field === 'depends') {
          const other = find(v, 'card').obj;
          detail = other.title;
          c.depends = [...new Set([...(c.depends || []), other.id])];
        }
        break;
      }
      case 'order':
      case 'sort': {
        const { obj: k, b } = find(a.column, 'column');
        if (a.kind === 'sort') {
          k.cards.sort(dueOrder);
          line = k.name + ' nach Fälligkeit sortieren';
        } else {
          requirePlan(
            !isSimple(b) && Number.isInteger(a.position) && a.position >= 1 && a.position <= b.columns.length,
            'Ungültige Spaltenposition',
          );
          b.columns.splice(b.columns.indexOf(k), 1);
          b.columns.splice(a.position - 1, 0, k);
          line = k.name + ' → Position ' + a.position;
        }
        break;
      }
      case 'workflow': {
        const b = find(a.board, 'board').obj;
        const r = {
          id: uid(),
          enabled: true,
          name: text(a.title),
          trigger: a.trigger,
          to: a.to ? ref(a.to, 'column') : '',
          condition: a.condition || '',
          person: a.person || '',
          label: label(a.label, b),
          actions: a.steps.map((step) => {
            const entry = { kind: step.kind, value: step.value };
            if (step.kind === 'move') entry.value = ref(step.value, 'column');
            if (step.kind === 'label') entry.value = label(step.value, b);
            if (step.kind === 'create') {
              entry.dest = ref(step.dest, 'column');
              entry.owner = step.owner || '';
            }
            return entry;
          }),
        };
        requirePlan(
          conditions.some((x) => x[0] === r.condition),
          'Unbekannte Bedingung',
        );
        if (r.trigger === 'schedule') {
          requirePlan(
            typeof a.next === 'string' && a.next >= ctx.now,
            'Der erste Lauf muss in der Zukunft liegen.',
          );
          Object.assign(r, { next: a.next, interval: a.interval });
        }
        if (r.trigger === 'due') Object.assign(r, { offset: a.offset, time: a.time, start: ctx.now });
        const error = Flow.validate(b, r, ctx.users);
        if (error) throw Error(error);
        const previous = a.rule && b.rules.find((old) => old.id === a.rule);
        requirePlan(!a.rule || previous, 'Zu ändernder Workflow fehlt.');
        requirePlan(!a.rule || !newRules.some((x) => x.previous === previous), 'Workflow mehrfach geändert.');
        if (previous) r.enabled = previous.enabled;
        newRules.push({ b, r, previous, index: descriptions.length });
        line = (previous ? 'Workflow bearbeiten · ' : 'Workflow aktivieren · ') + r.name;
        detail = [b.name, triggerText(b, r), ...r.actions.map((x) => describeAction(b, x))].join(' → ');
        break;
      }
      default:
        throw Error('Unbekannter Aktionstyp. Bitte den Entwurf korrigieren lassen.');
    }
    descriptions.push({ line, detail });
  }
  requirePlan(
    added.every((p) => p.boards.length),
    'Wähle mindestens ein Board pro neuem Projekt.',
  );
  runEvents(data, copy);
  for (const { b, r, previous, index } of newRules) {
    if (previous) b.rules[b.rules.indexOf(previous)] = r;
    else b.rules.push(r);
    descriptions[index].test = () => {
      const log = trialResult(b, r);
      return log.error || log.subject + ' · ' + log.count + ' Änderungen auf einer Kopie';
    };
  }
  validateDependencies(data, copy);
  return { copy, descriptions, focus };
}
async function aiPanel(initialPrompt = '', initialScope) {
  if (guest()) return;
  if (inDemo) return assistPanel();
  const form = panel(
    'Assistent',
    '<div id="ai-history"></div><div class="ai-main"><div id="ai-status" hidden></div><div id="ai-root"><p class="response-status" role="status"><i class="thinking"></i>API-Zugang wird geprüft …</p></div></div>',
    '',
    null,
    'assistant chat-panel',
  );
  const tools = document.createElement('div');
  tools.id = 'ai-tools';
  $('.panel-top', form).prepend(tools);
  let id = board.id;
  const status = await openAIStatus();
  if (!form.isConnected || !dialog.open || id !== board.id) return;
  if (!status.configured) {
    const target = $('#ai-status', form);
    target.hidden = false;
    aiIntro(target, status, true, () => $('.ai-box textarea', form)?.value || '');
  }
  showAssistant($('#ai-root', form), {
    tools,
    sidebar: $('#ai-history', form),
    owner: chatOwner(),
    boardId: id,
    boards: allBoards().map((b) => ({
      id: b.id,
      name: b.name,
      project: projectFor(b).name,
      todo: isSimple(b),
    })),
    switchBoard: (next) => {
      if (next === id) return;
      const target = allBoards().find((b) => b.id === next);
      if (!target) throw Error('Board nicht verfügbar.');
      selectBoard(target);
      id = next;
    },
    initialPrompt,
    initialScope,
    configured: !!status.configured,
    model: status.model || 'gpt-6.3-astra',
    restricted: !!team?.me.scope,
    people: data.people.filter((p) => p.active !== false).map(({ id, name }) => ({ id, name })),
    connect: (prompt) => configureAI(status, prompt),
    local: assistPanel,
    generate: (request, signal, progress) =>
      requestPlan({ ...aiContext(request.scope), ...request }, signal, progress, status.viaTeam),
    inspect: (actions, scope) => compilePlan(actions, scope).descriptions,
    accept: (actions, scope) => {
      if (!dialog.open || !form.isConnected || id !== board.id) throw Error('Das Board hat gewechselt.');
      const plan = compilePlan(actions, scope);
      const applied = commit(
        'Vorschläge übernommen',
        () => {
          data = plan.copy;
          board = allBoards().find((b) => b.id === (plan.focus || id));
          folded.delete(projectFor(board).id);
          filter = {};
          view = 'board';
        },
        false,
        false,
      );
      return applied;
    },
  });
}
dialog.addEventListener('close', () => {
  if (!dialog.open) unmountAssistant();
});
