'use strict';
const triggerLabels = {
  enter: 'Karte landet in Spalte',
  created: 'Karte erstellt',
  moved: 'Karte verschoben',
  completed: 'Aufgabe erledigt',
  updated: 'Karte bearbeitet',
  checked: 'Checkliste vollständig',
  due: 'Fälligkeit',
  schedule: 'Zeitplan',
  button: 'Kartenbutton',
  bulk: 'Boardbutton',
};
const actionLabels = {
  assign: 'Person zuweisen',
  label: 'Label setzen',
  due: 'Fehlende Frist in Tagen',
  workdays: 'Fehlende Frist in Arbeitstagen',
  item: 'Checklistenpunkt ergänzen',
  move: 'Verschieben nach',
  create: 'Aufgabe anlegen',
  archive: 'Archivieren',
  sort: 'Nach Frist sortieren',
};
const conditions = [
  ['', 'Alle passenden Aufgaben'],
  ['open', 'Nur offene'],
  ['done', 'Nur erledigte'],
  ['undated', 'Ohne Termin'],
  ['unassigned', 'Ohne Zuständigkeit'],
  ['late', 'Überfällig'],
];
function wallClock(date = new Date(), shared = !!team) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('sv-SE', {
      ...(shared ? { timeZone: 'Europe/Berlin' } : {}),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((x) => [x.type, x.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}
const flowContext = (people = data.people, workspace = data) => ({
  now: wallClock(),
  users: people.filter((p) => p.active !== false).map((p) => p.id),
  locations: () => workspace.projects.flatMap(projectRows).map((x) => [x.c.id, cardLocation(x)]),
  uid,
});
function runEvents(previous, next) {
  const prev = new Map(previous.projects.flatMap((p) => p.boards).map((b) => [b.id, b]));
  const priorCards = new Map(previous.projects.flatMap(projectRows).map(({ col: k, c }) => [c.id, { k, c }]));
  for (const b of activeProjects(next).flatMap((p) => p.boards))
    if (prev.has(b.id) && b.rules.length) Flow.edits(b, priorCards, flowContext(next.people, next));
}
function localTimers() {
  if (!data || team || blocked || dialog.open || dragging || pan || !menu.hidden) return;
  if (!allBoards().some((b) => b.rules.some((r) => r.enabled && ['due', 'schedule'].includes(r.trigger))))
    return;
  const ctx = flowContext();
  let changed = false;
  for (const b of allBoards()) if (Flow.timers(b, ctx)) changed = true;
  if (changed) {
    undo = null;
    save();
    render();
    notify('Zeitpläne aktualisiert');
  }
}
window.addEventListener('load', () => setTimeout(localTimers, 600));
setInterval(localTimers, 20000);
window.addEventListener('focus', () => setTimeout(localTimers, 100));
function describeAction(b, a) {
  const col = (id) => b.columns.find((k) => k.id === id)?.name || 'Spalte fehlt';
  const value =
    a.kind === 'assign'
      ? person(a.value).name
      : a.kind === 'move'
        ? col(a.value)
        : a.kind === 'create'
          ? a.value + ' → ' + col(a.dest) + (a.owner ? ' · ' + person(a.owner).name : '')
          : a.value;
  return (actionLabels[a.kind] || 'Aktion') + (value ? ' · ' + value : '');
}
function triggerText(b, r) {
  const name = b.columns.find((k) => k.id === r.to)?.name;
  const at =
    r.trigger === 'schedule'
      ? `alle ${r.interval} Tage ab ${r.next?.replace('T', ' ')}`
      : r.trigger === 'due'
        ? `${Math.abs(r.offset)} Tage ${r.offset > 0 ? 'nach' : 'vor'} Termin · ${r.time}`
        : '';
  return [
    triggerLabels[r.trigger],
    name,
    at,
    r.label,
    r.person && person(r.person).name,
    r.condition && conditions.find((x) => x[0] === r.condition)?.[1],
  ]
    .filter(Boolean)
    .join(' · ');
}
function ruleSummary(b, r) {
  return `<small>${esc(triggerText(b, r))}</small><small>${r.actions.map((a) => esc(describeAction(b, a))).join(' → ')}</small>`;
}
function rulesPanel(force = false) {
  if (guest()) return;
  const b = board;
  if (!force && !b.rules.length && !b.runLog?.length) return editRule();
  const form = panel(
    'Workflows',
    `<div class="line"><strong class="row-title">${esc(b.name)}</strong>${btn('new-rule', 'Plus', 'Workflow', 'primary')}</div>
 <div class="flow-list">${
   b.rules
     .map((rule, i) => {
       const r = Flow.normalize(rule);
       return `<div class="flow-record"><input aria-label="${esc(r.name)} aktiv" type="checkbox" ${r.enabled ? 'checked' : ''}><button type="button" class="flow-info"><b>${esc(r.name)}</b>${ruleSummary(b, r)}</button>${btn('copy-rule', 'Copy', 'Duplizieren')}${btn('remove-rule', 'Trash2', 'Löschen')}</div>`;
     })
     .join('') || '<p class="hint">Noch keine Workflows.</p>'
 }</div>
 <div class="line">${btn('repeat', 'CalendarClock', 'Wiederkehrende Aufgabe', 'plain')}${btn('suggest-flow', 'Sparkles', 'Mit KI planen', 'text')}</div>
 <div><h3>Verlauf</h3>${
   (Array.isArray(b.runLog) ? b.runLog : [])
     .filter(Boolean)
     .map(
       (l) =>
         `<div class="flow-history"><b>${esc(l.name)}</b> · ${esc(String(l.time).replace('T', ' '))}<small>${esc(l.error || l.subject + ' · ' + l.count + ' Änderungen')}</small></div>`,
     )
     .join('') || '<p class="hint">Noch keine Ausführungen.</p>'
 }</div>`,
    '',
    null,
    'assistant',
  );
  $('[data-act=new-rule]', form).onclick = () => editRule();
  $('[data-act=repeat]', form).onclick = () => editRule(null, 'schedule');
  $('[data-act=suggest-flow]', form).onclick = () =>
    aiPanel('Erstelle für dieses Board einen Workflow, der ');
  $$('.flow-record', form).forEach((el, i) => {
    const r = b.rules[i];
    $('.flow-info', el).onclick = () => editRule(r);
    $('input', el).onchange = (e) =>
      change('Workflow geändert', () => {
        r.enabled = e.target.checked;
        if (r.enabled && r.trigger === 'due') r.start = wallClock();
        if (r.enabled && r.trigger === 'schedule' && r.next < wallClock())
          r.next = wallClock().slice(0, 10) + r.next.slice(10);
      });
    $('[data-act=copy-rule]', el).onclick = () =>
      editRule({ ...Flow.normalize(r), id: uid(), name: ('Kopie · ' + Flow.normalize(r).name).slice(0, 80) });
    $('[data-act=remove-rule]', el).onclick = () =>
      panel('Workflow entfernen?', `<p>${esc(Flow.normalize(r).name)}</p>`, 'Entfernen', () =>
        commit('Workflow entfernt', () => b.rules.splice(i, 1)),
      );
  });
}
function editRule(existing = null, type = 'enter') {
  const b = board,
    editing = b.rules.includes(existing),
    options = b.columns.map((k) => [k.id, k.name]);
  const defaultCol = (b.columns.find((k) => k.name.includes('Prüfung')) || b.columns[0]).id;
  const people = data.people.filter((p) => p.active !== false).map((p) => [p.id, p.name]);
  const seed = (kind) => ({
    kind,
    value:
      { assign: people[0]?.[0], label: labelOptions()[0][0], move: defaultCol, due: '2', workdays: '2' }[
        kind
      ] || '',
    dest: b.columns[0].id,
    owner: '',
  });
  const current = existing
    ? structuredClone(Flow.normalize(existing))
    : {
        id: uid(),
        enabled: true,
        trigger: type,
        to: type === 'enter' ? defaultCol : '',
        name: '',
        actions: [seed(type === 'schedule' ? 'create' : 'assign')],
      };
  const form = panel(
    editing ? 'Workflow bearbeiten' : 'Neuer Workflow',
    `<div class="line"><b class="row-title">${esc(b.name)}</b>${btn('all-rules', 'History', 'Alle & Verlauf', 'text')}</div>
 ${field('Name', input('ruleName', current.name, 'maxlength="80" placeholder="z. B. Prüfung vorbereiten"'))}
 <div class="flow-group"><h3>Wenn</h3>${field('Auslöser', select('trigger', Object.entries(triggerLabels), current.trigger))}
 <div id="timing"></div>
 ${field(isSimple(b) ? 'Status' : 'Spalte', select('to', [['', 'Alle'], ...options], current.to))}
 <details ${current.label || current.person || current.condition ? 'open' : ''}><summary>Weitere Bedingungen</summary>
 <div class="flow-fields">${field('Status', select('condition', conditions, current.condition))}
 ${field('Label', select('label', [['', 'Alle'], ...labelOptions()], current.label))}
 ${field('Zuständig', select('person', [['', 'Alle'], ...people], current.person))}
 </div></details></div>
 <div><h3>Dann</h3><div id="steps"></div>${btn('step-add', 'Plus', 'Aktion hinzufügen', 'text')}</div>
 <div id="trial" hidden class="inset"></div>`,
    editing ? 'Speichern' : 'Workflow anlegen',
    (fd, f) => {
      const r = read();
      if (!r) return;
      commit('Workflow gespeichert', () => {
        if (editing) b.rules[b.rules.indexOf(existing)] = r;
        else b.rules.push(r);
      });
    },
    'assistant',
    btn('try-rule', 'Play', 'Testen', 'plain'),
  );
  const get = (name) => form.elements.namedItem(name)?.value || '';
  $('[data-act=all-rules]', form).onclick = () => rulesPanel(true);
  function timing() {
    const t = get('trigger');
    $('#timing', form).innerHTML =
      t === 'schedule'
        ? `<div class="flow-fields">${field('Erster bzw. nächster Lauf', input('next', current.next || wallClock(new Date(Date.now() + 3600000)), 'type="datetime-local" required min="2000-01-01T00:00" max="2099-12-31T23:59"'))}${field('Alle … Tage', input('interval', current.interval || 7, 'type="number" required min="1" max="365"'))}<small>${team ? 'Teamserver · Europe/Berlin' : 'Gerätezeit · verpasste Läufe werden nachgeholt'}</small></div>`
        : t === 'due'
          ? `<div class="grid">${field('Tage davor (−) / danach (+)', input('offset', current.offset ?? -1, 'type="number" required min="-365" max="365"'))}${field(team ? 'Uhrzeit · Berlin' : 'Uhrzeit', input('time', current.time || '09:00', 'type="time" required'))}</div>`
          : t === 'bulk' || t === 'button'
            ? '<p class="hint">Der Name erscheint als Schaltfläche. Die Filter begrenzen, welche Aufgaben geändert werden.</p>'
            : '';
  }
  function draw() {
    $('#steps', form).innerHTML = current.actions
      .map((a, i) => {
        let html = '';
        if (a.kind === 'assign') html = select('value', people, a.value);
        if (a.kind === 'move') html = select('value', options, a.value);
        if (a.kind === 'label') html = select('value', labelOptions(), a.value);
        if (['due', 'workdays'].includes(a.kind))
          html = input('value', a.value, 'type="number" required min="0" max="999"');
        if (['item', 'create'].includes(a.kind))
          html = input('value', a.value, 'required maxlength="240" placeholder="Bezeichnung"');
        if (a.kind === 'create')
          html += `<small>{datum} und {karte} sind Platzhalter. Bei Zeitplänen und Boardbuttons entsteht ein Eintrag pro Lauf.</small>${field('Ziel', select('dest', options, a.dest))}${field('Zuständig', select('owner', [['', 'Niemand'], ...people], a.owner))}`;
        return `<div class="flow-step"><div class="line">${select('action', Object.entries(actionLabels), a.kind)}${current.actions.length > 1 ? btn('step-remove', 'Trash2', 'Aktion entfernen') : ''}</div>${html}</div>`;
      })
      .join('');
    $$('.flow-step', form).forEach((el, i) => {
      $('[name=action]', el).onchange = (e) => {
        current.actions[i] = seed(e.target.value);
        draw();
      };
      for (const field of $$('[name]:not([name=action])', el))
        field.oninput = () => (current.actions[i][field.name] = field.value);
      const remove = $('[data-act=step-remove]', el);
      if (remove)
        remove.onclick = () => {
          current.actions.splice(i, 1);
          draw();
        };
    });
    $('[data-act=step-add]', form).disabled = current.actions.length >= 12;
    $('#trial', form).hidden = true;
  }
  $('[name=trigger]', form).onchange = () => {
    const t = get('trigger');
    $('[name=to]', form).value = t === 'enter' ? defaultCol : '';
    if (t === 'schedule' && !editing) {
      current.actions = [seed('create')];
      draw();
    }
    timing();
  };
  $('[data-act=step-add]', form).onclick = () => {
    current.actions.push(seed('due'));
    draw();
    $$('.flow-step', form).at(-1).scrollIntoView({ block: 'nearest' });
  };
  function read() {
    if (!form.reportValidity()) return;
    const trigger = get('trigger');
    const r = {
      id: current.id,
      enabled: current.enabled,
      name: get('ruleName').trim() || triggerLabels[trigger],
      trigger,
      to: get('to'),
      label: get('label'),
      person: get('person'),
      condition: get('condition'),
      actions: current.actions.map((a) => ({
        kind: a.kind,
        value: a.value,
        ...(a.kind === 'create' ? { dest: a.dest, owner: a.owner } : {}),
      })),
    };
    if (trigger === 'schedule') Object.assign(r, { next: get('next'), interval: Number(get('interval')) });
    if (trigger === 'due') {
      Object.assign(r, { time: get('time'), offset: Number(get('offset')), start: wallClock() });
      if (editing && current.trigger === 'due' && (current.time !== r.time || current.offset !== r.offset))
        r.id = uid();
    }
    const issue = Flow.validate(b, r, flowContext().users);
    if (issue) {
      feedback(form, Error(issue));
      return;
    }
    return r;
  }
  form.oninput = () => {
    $('#trial', form).hidden = true;
    $('.form-feedback', form)?.remove();
  };
  $('[data-act=try-rule]', form).onclick = () => {
    const r = read();
    if (r) showTrial($('#trial', form), b, r);
  };
  timing();
  draw();
}
function trialResult(b, r) {
  const copy = structuredClone(b),
    ctx = flowContext();
  let source = null;
  if (!['bulk', 'schedule'].includes(r.trigger)) {
    const example = Flow.all(copy).find(({ k, c }) => Flow.match(r, k, c, day()));
    const k = copy.columns.find((x) => x.id === r.to) || copy.columns[0];
    const c = card(
      'Beispielaufgabe',
      r.label || '',
      r.person ? [r.person] : [],
      r.trigger === 'due' ? day(-r.offset) : null,
    );
    k.cards.push(c);
    source = [example || { k, c }];
  }
  return Flow.execute(copy, r, ctx, source);
}
function showTrial(el, b, r) {
  const log = trialResult(b, r);
  el.innerHTML = `<h3>Probelauf · ${log.count} Änderungen</h3><p>${esc(log.error || log.subject)}</p><p>${r.actions.map((a) => esc(describeAction(b, a))).join('<br>')}</p><small>Test auf einer Kopie · Auslöser simuliert</small>`;
  el.hidden = false;
  el.scrollIntoView({ block: 'nearest' });
}
function cardButtons(form, b, c) {
  if (!c || guest()) return;
  const actions = b.rules.filter((r) => r.trigger === 'button' && r.enabled);
  if (!actions.length) return;
  const wrap = document.createElement('div');
  wrap.className = 'flow-buttons';
  wrap.innerHTML = actions.map((r) => btn('card-run', 'Zap', r.name, 'plain', r.id)).join('');
  $('.panel-body', form).prepend(wrap);
  for (const el of $$('button', wrap))
    el.onclick = () => {
      if (!form.reportValidity() || $('[type=submit]', form).disabled) return;
      form.dataset.run = el.dataset.id;
      form.requestSubmit();
      delete form.dataset.run;
    };
}
function runButton(form, b, c) {
  const rule = b.rules.find((r) => r.trigger === 'button' && r.id === form.dataset.run && r.enabled);
  if (!rule) return;
  const k = b.columns.find((x) => x.cards.includes(c));
  if (!k || !Flow.match(rule, k, c, day()))
    throw Error('Die Aufgabe erfüllt die Bedingungen für diese Schaltfläche nicht.');
  const log = Flow.execute(b, rule, flowContext(), [{ c, k }]);
  if (log.error) throw Error(log.error);
}
function boardButtons() {
  if (guest()) return;
  const buttons = board.rules.filter((r) => r.trigger === 'bulk' && r.enabled);
  if (!buttons.length) return;
  const bar = document.createElement('div');
  bar.className = 'flow-buttons bulk-actions';
  bar.innerHTML = buttons.map((r) => btn('bulk-run', 'Zap', r.name, 'plain', r.id)).join('');
  $('header').append(bar);
  $$('button', bar).forEach(
    (el, i) =>
      (el.onclick = () => {
        const rule = buttons[i];
        const f = panel(rule.name, '<div class="inset" id="trial"></div>', 'Ausführen', () =>
          commit(
            'Workflow ausgeführt',
            () => {
              const log = Flow.execute(board, rule, flowContext());
              if (log.error) throw Error(log.error);
            },
            true,
            false,
          ),
        );
        showTrial($('#trial', f), board, rule);
      }),
  );
}
