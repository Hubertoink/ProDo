'use strict';
function projectRows(p) {
  return p.boards.flatMap(rows);
}
function cardLocation({ b, col }) {
  return { board: b.id, column: col.id, done: col.done };
}
function blockers(c, index) {
  if (!c.depends?.length) return [];
  // Existing prerequisites keep their state even when their board is archived.
  index ??= new Map(activeProjects().flatMap(projectRows).map((x) => [x.c.id, x]));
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
function canArchiveProject() {
  return !guest() && !team?.me.scope;
}
function canDeleteProject() {
  return !team || (team.me.role === 'admin' && !team.me.scope);
}
function leaveProject(p) {
  if (!p.boards.includes(board)) return;
  board = allBoards()[0];
  if (board) folded.delete(projectFor(board).id);
  filter = {};
  view = 'board';
}
function archiveProjectPanel(p) {
  if (!canArchiveProject() || !p || p.archived) return;
  panel(
    'Projekt archivieren?',
    `<p>„${esc(p.name)}“ wird mit allen Boards${team ? ' für das ganze Team' : ''} archiviert.
      Die Workflows pausieren. Du kannst das Projekt im Archiv wiederherstellen.</p>`,
    'Archivieren',
    () => commit('Projekt archiviert', () => {
      p.archived = true;
      leaveProject(p);
    }, false, false),
  );
}
function restoreProject(p) {
  if (!canArchiveProject() || !p?.archived) return;
  change('Projekt wiederhergestellt', () => {
    delete p.archived;
    folded.delete(p.id);
    const first = activeBoards(p)[0];
    board = first || board;
    filter = {};
    view = first ? 'board' : 'archive';
    if (!first) archiveState = { previous: 'board', scope: '', query: p.name };
  }, false, false);
}
function deleteProjectPanel(p) {
  if (!canDeleteProject() || !p || blocked) return;
  if (data.projects.length === 1)
    return panel('Projekt löschen', '<p>Das letzte Projekt kann nicht gelöscht werden. Erstelle zuerst ein weiteres Projekt oder archiviere dieses.</p>');
  const form = panel(
    'Projekt löschen?',
    `<p>„${esc(p.name)}“ und alle zugehörigen Boards, Karten und Vorlagen werden${team ? ' für das ganze Team' : ''} gelöscht.
      Das Projekt kann danach nicht aus dem Archiv wiederhergestellt werden.</p>` +
      field('Zur Bestätigung den Projektnamen eingeben', input('confirm', '', 'required autofocus autocomplete="off"')),
    'Projekt löschen',
    (fd) => {
      if (fd.get('confirm') !== p.name || blocked) return;
      if (collisions) return conflictPanel();
      if (!team) {
        commit('Projekt gelöscht', () => {
          data.projects.splice(data.projects.indexOf(p), 1);
          clearListDrafts(p.boards);
          leaveProject(p);
        }, false, false);
        return;
      }
      submitting(form, async () => {
        if (!session || busy || compare(team.base, pack(data, team.base)).length)
          throw Error('Bitte schließe den Dialog und warte, bis alle Änderungen synchronisiert sind.');
        dialog.oncancel = (e) => e.preventDefault();
        try {
          const { tick } = await request('project/delete', { id: p.id, tick: team.tick });
          const entries = team.base.filter((e) => e.project !== p.id);
          // Normalize positions exactly as on a fresh server snapshot.
          const remaining = pack(unpack(entries, data.people), entries);
          clearListDrafts(p.boards);
          dialog.close();
          adopt(remaining, structuredClone(remaining), { tick, me: team.me, people: data.people });
          notify('Projekt gelöscht');
        } catch (error) {
          if (error.status === 409)
            throw Error('Der Teamstand hat sich geändert. Schließe den Dialog und prüfe das Projekt nach dem Abgleich erneut.');
          throw error;
        } finally {
          dialog.oncancel = null;
        }
      });
    },
    'delete-project',
  );
  const submit = $('[type=submit]', form);
  submit.disabled = true;
  form.elements.confirm.oninput = () => {
    submit.disabled = !!form.dataset.busy || form.elements.confirm.value !== p.name;
  };
}
function saveProjectTemplate(p) {
  panel(
    'Projektvorlage speichern',
    field('Name', nameInput(p.name)) +
      `<p class="hint">Boards, Aufgaben, Checklisten, Abhängigkeiten und Workflows werden im Projekt als Vorlage gespeichert. Termine, Anhänge, Kommentare und Ergebnisse entfallen. Workflows starten pausiert.</p>`,
    'Vorlage speichern',
    (fd) => {
      const template = { name: fd.get('label').trim(), id: uid(), boards: structuredClone(activeBoards(p)) };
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
            .filter(([id, rule]) => ids.has(id) && ids.has(rule.target))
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
  const templates = activeProjects().flatMap((p) => (p.templates || []).map((t) => ({ p, t })));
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
                board = activeBoards(p)[0] || allBoards()[0];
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
