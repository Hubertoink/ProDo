'use strict';
function projectRows(p) {
  return p.boards.flatMap(rows);
}
function cardLocation({ b, col }) {
  return { board: b.id, column: col.id, done: col.done };
}
function blockers(c, index) {
  if (!c.depends?.length) return [];
  index ??= new Map(allRows().map((x) => [x.c.id, x]));
  return c.depends
    .map((id) => index.get(id))
    .filter((x) => x && !Flow.satisfied(c.dependencyConditions?.[x.c.id], cardLocation(x)));
}
function dependencyBadge(c, index) {
  const items = blockers(c, index);
  return items.length
    ? `<small class="waiting" title="${esc(items.map((x) => x.c.title + ' · ' + conditionText(projectFor(x.b), c.dependencyConditions?.[x.c.id])).join(', '))}">${icon('Lock', 12)} Wartet auf ${items.length}</small>`
    : '';
}
function validateDependencies(before, next) {
  const prior = new Map(before.projects.flatMap(projectRows).map((x) => [x.c.id, x]));
  for (const p of next.projects) {
    const index = new Map(projectRows(p).map((x) => [x.c.id, x]));
    const boards = new Set(p.boards.map((b) => b.id));
    const columns = new Set(p.boards.flatMap((b) => b.columns.map((k) => k.id)));
    const seen = new Set(),
      stack = new Set();
    function visit(x) {
      if (seen.has(x.c.id)) return;
      if (stack.has(x.c.id)) throw Error('Zirkuläre Abhängigkeit · Änderung verworfen');
      stack.add(x.c.id);
      for (const id of x.c.depends || []) {
        const other = index.get(id);
        if (!other) throw Error('Voraussetzung in diesem Projekt fehlt');
        const condition = x.c.dependencyConditions?.[id];
        if (condition && !(condition.kind === 'column' ? columns : boards).has(condition.target))
          throw Error('Eine Abhängigkeit verweist noch auf dieses Board oder diese Spalte.');
        visit(other);
      }
      stack.delete(x.c.id);
      seen.add(x.c.id);
      const old = prior.get(x.c.id);
      if (
        x.col.done &&
        (!old?.col.done ||
          JSON.stringify(old.c.depends) !== JSON.stringify(x.c.depends) ||
          JSON.stringify(old.c.dependencyConditions) !== JSON.stringify(x.c.dependencyConditions)) &&
        blockers(x.c, index).length
      ) {
        const { c } = blockers(x.c, index)[0];
        const condition = x.c.dependencyConditions?.[c.id];
        throw Error(
          condition
            ? 'Wartet auf ' + c.title + ' · ' + conditionText(p, condition)
            : 'Zuerst erledigen · ' + c.title,
        );
      }
    }
    for (const x of index.values()) visit(x);
  }
}
function overviewPanel(selected) {
  const today = day();
  const projects = selected ? [selected] : data.projects;
  const tasks = projects.flatMap(projectRows).filter((x) => !x.c.archived);
  const active = tasks.filter((x) => !x.col.done).sort((a, b) => dueOrder(a.c, b.c));
  const taskIndex = new Map(projects.flatMap(projectRows).map((x) => [x.c.id, x]));
  const waiting = active.filter((x) => blockers(x.c, taskIndex).length);
  const late = active.filter((x) => x.c.due && x.c.due < today);
  const due = active.filter((x) => x.c.due === today);
  const done = tasks.length - active.length;
  const form = panel(
    selected ? selected.name : 'Projektübersicht',
    `<div class="metrics">${[
      [active.length, 'Offen'],
      [late.length, 'Überfällig'],
      [waiting.length, 'Blockiert'],
      [done, 'Erledigt'],
    ]
      .map(([n, t], i) => `<button type="button" data-stat="${i}"><strong>${n}</strong>${t}</button>`)
      .join('')}</div>
 <div class="line"><h3 class="row-title" id="stat-title">Heute · ${due.length}</h3>${btn('today', 'Calendar', 'Heute', 'text')}${!guest() && selected ? btn('check-project', 'Sparkles', 'Projektcheck', 'plain') : ''}</div>
 <div id="stat-list">${results(due, true, 'Heute ist nichts fällig.')}</div>
 <div><h3>${selected ? 'Boards' : 'Projekte'}</h3>
 ${projects
   .map(
     (
       p,
     ) => `<div class="project-summary">${!selected ? `<button type="button" data-project="${p.id}">${icon('Folder')}${esc(p.name)}${icon('ChevronRight')}</button>` : ''}
 ${p.boards
   .map((b) => {
     const total = rows(b).filter((x) => !x.c.archived).length,
       n = total - pending(b).length;
     return `<button type="button" data-board="${b.id}">${swatch(b.theme, b)}<span class="row-title">${esc(b.name)}</span><small>${n} von ${total}</small><progress max="${total || 1}" value="${n}"></progress></button>`;
   })
   .join('')}</div>`,
   )
   .join('')}</div>`,
    '',
    null,
    'wide',
  );
  const update = (title, list) => {
    $('#stat-title', form).textContent = title + ' · ' + list.length;
    $('#stat-list', form).innerHTML = results(list, true, 'Keine Einträge');
  };
  $$('[data-stat]', form).forEach(
    (el, i) =>
      (el.onclick = () =>
        update(
          ['Offen', 'Überfällig', 'Blockiert', 'Erledigt'][i],
          [active, late, waiting, tasks.filter((x) => x.col.done)][i],
        )),
  );
  $('[data-act=today]', form).onclick = () => update('Heute', due);
  $$('[data-project]', form).forEach(
    (el) => (el.onclick = () => overviewPanel(data.projects.find((p) => p.id === el.dataset.project))),
  );
  $$('[data-board]', form).forEach(
    (el) =>
      (el.onclick = () => {
        dialog.close();
        selectBoard(allBoards().find((b) => b.id === el.dataset.board));
      }),
  );
  const check = $('[data-act=check-project]', form);
  if (check)
    check.onclick = () => {
      if (projectFor(board) !== selected) selectBoard(selected.boards[0]);
      aiPanel('Prüfe das gesamte Projekt auf Engpässe, fehlende Schritte und Abhängigkeiten.', 'project');
    };
}
function saveProjectTemplate(p) {
  panel(
    'Projektvorlage speichern',
    field('Name', nameInput(p.name)) +
      `<p class="hint">Boards, Aufgaben, Checklisten, Abhängigkeiten und Workflows werden im Projekt als Vorlage gespeichert. Termine, Anhänge, Kommentare und Ergebnisse entfallen. Workflows starten pausiert.</p>`,
    'Vorlage speichern',
    (fd) => {
      const template = { name: fd.get('label').trim(), id: uid(), boards: structuredClone(p.boards) };
      if (p.customLabels) template.customLabels = structuredClone(p.customLabels);
      for (const b of template.boards) {
        delete b.runLog;
        b.favorite = false;
        for (const rule of b.rules) rule.enabled = false;
        for (const col of b.columns) {
          col.cards = col.cards
            .filter((c) => !c.archived)
            .map((c) => ({
              ...card(c.title, c.label, c.who, null, c.description),
              descriptionStyle: c.descriptionStyle,
              id: c.id,
              items: c.items.map((i) => ({ text: i.text, done: false })),
              depends: c.depends || [],
              dependencyConditions: c.dependencyConditions,
            }));
        }
      }
      commit('Vorlage gespeichert', () => {
        (p.templates ??= []).push(template);
      });
    },
  );
}
function remapProject(p, importing = false) {
  const ids = new Map();
  p.id = uid();
  delete p.templates;
  for (const b of p.boards) {
    ids.set(b.id, uid());
    b.id = ids.get(b.id);
    delete b.runLog;
    for (const col of b.columns) {
      ids.set(col.id, uid());
      col.id = ids.get(col.id);
      for (const c of col.cards) {
        ids.set(c.id, uid());
        c.id = ids.get(c.id);
        delete c.fired;
        if (!importing) c.completed = col.done ? day() : '';
      }
    }
  }
  for (const b of p.boards) {
    for (const { c } of rows(b)) {
      c.depends = (c.depends || []).map((id) => ids.get(id)).filter(Boolean);
      if (c.dependencyConditions)
        c.dependencyConditions = Object.fromEntries(
          Object.entries(c.dependencyConditions)
            .filter(([id]) => ids.has(id))
            .map(([id, rule]) => [ids.get(id), { kind: rule.kind, target: ids.get(rule.target) }]),
        );
    }
    b.rules = b.rules
      .map((rule) => {
        const r = Flow.normalize(rule);
        r.id = uid();
        r.to = ids.get(r.to) || '';
        r.enabled = false;
        if (importing) {
          r.person = '';
          r.actions = r.actions.filter((a) => a.kind !== 'assign');
        }
        for (const a of r.actions) {
          if (a.kind === 'move') a.value = ids.get(a.value);
          if (a.kind === 'create') {
            a.dest = ids.get(a.dest);
            if (importing) a.owner = '';
          }
        }
        return r;
      })
      .filter((r) => r.actions.length);
  }
  return p;
}
function newProjectMenu() {
  if (guest() || team?.me.scope) return;
  const templates = data.projects.flatMap((p) => (p.templates || []).map((t) => ({ p, t })));
  if (!templates.length) return namePanel('Projekt');
  const form = panel(
    'Projekt erstellen',
    btn('blank-project', 'Plus', 'Leeres Projekt', 'plain') +
      `<div><h3>Gespeicherte Vorlagen</h3>${templates.map(({ p, t }, i) => `<div class="line"><button class="row" type="button" data-template-index="${i}">${icon('Layers')}<span class="row-title">${esc(t.name)}<small>${esc(p.name)} · ${t.boards.length} Boards</small></span></button>${btn('drop-template', 'Trash2', 'Vorlage entfernen', 'icon', i)}</div>`).join('')}</div>`,
  );
  $('[data-act=blank-project]', form).onclick = () => namePanel('Projekt');
  $$('[data-template-index]', form).forEach(
    (el, i) =>
      (el.onclick = () => {
        const { t } = templates[i];
        panel(
          'Aus Vorlage erstellen',
          field('Projektname', nameInput(t.name)) +
            '<p class="hint">Karten behalten ihre Spalte. Prüfe vor dem Aktivieren die Zuständigkeiten und Zeitpläne.</p>',
          'Erstellen',
          (fd) => {
            const p = remapProject(structuredClone(t));
            p.name = fd.get('label').trim();
            commit(
              'Projekt erstellt',
              () => {
                data.projects.push(p);
                board = p.boards[0];
                view = 'board';
                filter = {};
              },
              false,
            );
          },
        );
      }),
  );
  $$('[data-act=drop-template]', form).forEach(
    (el, i) =>
      (el.onclick = () => {
        const { p, t } = templates[i];
        panel('Vorlage entfernen?', `<p>${esc(t.name)}</p>`, 'Entfernen', () =>
          commit('Vorlage entfernt', () => p.templates.splice(p.templates.indexOf(t), 1)),
        );
      }),
  );
}
