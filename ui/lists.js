'use strict';
const boardTypes = {
  kanban: { name: 'Kanban', icon: 'Columns', summary: 'Karten in frei benennbaren Spalten' },
  todo: { name: 'To-do-Liste', icon: 'ListChecks', summary: 'Aufgaben eintragen, zuweisen und abhaken' },
};
function isSimple(b) {
  return b?.layout === 'todo';
}
function boardTypePicker(type) {
  return `<fieldset class="board-types"><legend>${type === 'Projekt' ? 'Erstes Board' : 'Boardtyp'}</legend>
    ${Object.entries(boardTypes)
      .map(
        ([key, t]) => `<label>
      <input type="radio" name="layout" value="${key}" ${key === 'kanban' ? 'checked' : ''}>
      <i>${icon(t.icon, 20)}</i>
      <span><b>${t.name}</b><small>${t.summary}</small></span>
    </label>`,
      )
      .join('')}</fieldset>`;
}
// Drafts and the disclosure state are local UI preferences, never shared list entries.
const listDrafts = new Map(),
  foldedDone = new Set();
function clearListDrafts(boards = allBoards()) {
  for (const b of boards) {
    listDrafts.delete(b.id);
    foldedDone.delete(b.id);
  }
}
function listFocus() {
  const input = document.activeElement;
  if (!input?.closest('.quick-entry')) return;
  return {
    board: input.form.dataset.board,
    name: input.name,
    start: input.selectionStart,
    end: input.selectionEnd,
  };
}
function simpleRow({ c, col }) {
  const done = col.done;
  const action = done ? 'Wieder öffnen' : 'Abhaken';
  const assignees = c.who.map((id) => person(id).name).join(', ');
  return `<div class="simple-row ${done ? 'done' : ''}" data-item="${c.id}">
    <label class="simple-check">
      <input type="checkbox" aria-label="${action} · ${esc(c.title)}" ${done ? 'checked' : ''} ${guest() ? 'disabled' : ''}>
      <i>${icon('Check', 14)}</i>
    </label>
    <button class="simple-title" data-act="card" data-id="${c.id}">
      <span>${esc(c.title)}${dependencyBadge(c)}${canvaBadge(c)}</span>
      ${!done && c.due ? shortDate(c.due, false) : ''}
    </button>
    <button class="simple-who ${assignees ? 'assigned' : ''}" data-id="${c.id}" data-act="list-person" title="${esc(assignees || 'Zuweisen')}" aria-label="Zuständig · ${esc(assignees || 'Zuweisen')}" ${guest() ? 'disabled' : ''}>${assignees ? faces(c.who) : icon('UserPlus', 16)}</button>
  </div>`;
}
function renderSimple(focus) {
  const b = board,
    kind = boardTypes[b.layout];
  const all = rows(b).filter((x) => !x.c.archived);
  const open = all.filter((x) => !x.col.done),
    done = all.filter((x) => x.col.done);
  const draft = listDrafts.get(b.id) || {};
  canvas.innerHTML = `<section class="simple-sheet">
    <div class="simple-head">
      <h2>${icon(kind.icon, 18)} ${kind.name}</h2>
      <div class="spacer"></div>
      ${
        all.length
          ? `<span>${done.length} von ${all.length} erledigt</span>
      <progress value="${done.length}" max="${all.length}" aria-label="Erledigte Einträge"></progress>`
          : ''
      }
    </div>
    ${
      guest()
        ? ''
        : `<form class="quick-entry" data-board="${b.id}">
      ${icon('Plus', 18)}
      ${input('title', draft.title, 'id="quick-title" maxlength="240" required autocomplete="off" placeholder="Aufgabe hinzufügen …" aria-label="Aufgabe"')}
      <button type="submit" class="primary" aria-label="Hinzufügen" title="Hinzufügen (Enter)">${icon('CornerDownLeft', 16)}</button>
    </form>`
    }
    <div class="simple-open">${open.map(simpleRow).join('')}</div>
    ${done.length && !open.length ? `<div class="all-done">${icon('CheckCircle2', 16)} Alles erledigt</div>` : ''}
    ${!all.length && guest() ? '<div class="empty">Noch keine Einträge</div>' : ''}
    ${
      done.length
        ? `<details class="simple-done" ${foldedDone.has(b.id) ? '' : 'open'}>
      <summary>${icon('ChevronRight', 15)} Erledigt <small>${done.length}</small></summary>
      ${done.map(simpleRow).join('')}
    </details>`
        : ''
    }
  </section>`;
  const details = $('.simple-done', canvas);
  if (details)
    details.ontoggle = () => {
      if (details.isConnected) details.open ? foldedDone.delete(b.id) : foldedDone.add(b.id);
    };
  if (guest()) return;
  const form = $('.quick-entry', canvas);
  const title = form.elements.namedItem('title');
  function trackDraft() {
    const values = Object.fromEntries(new FormData(form));
    listDrafts.set(b.id, values);
    $('button', form).disabled = !values.title.trim();
  }
  form.oninput = trackDraft;
  trackDraft();
  form.onsubmit = (e) => {
    e.preventDefault();
    if (collisions) return conflictPanel();
    if (!title.value.trim() || blocked) return;
    const dest = b.columns.find((col) => !col.done);
    if (!dest) return;
    const c = card(title.value.trim());
    listDrafts.delete(b.id);
    change(
      'Aufgabe hinzugefügt',
      () => {
        dest.cards.push(c);
        onEntry(b, c, dest);
      },
      false,
    );
    $('#quick-title')?.focus({ preventScroll: true });
    canvas.scrollTop = 0;
  };
  if (focus?.board === b.id && focus.name) {
    const target = form.elements.namedItem(focus.name);
    if (target) {
      target.focus({ preventScroll: true });
      target.setSelectionRange(focus.start, focus.end);
    }
  }
  for (const checkbox of $$('.simple-check input', canvas)) {
    checkbox.onchange = () => {
      const id = checkbox.closest('[data-item]').dataset.item;
      const { col, c } = all.find((x) => x.c.id === id);
      const target = b.columns.find((x) => x.done === checkbox.checked);
      if (!target || collisions || blocked) {
        checkbox.checked = col.done;
        if (collisions) conflictPanel();
        return;
      }
      const keyboard = checkbox.matches(':focus-visible');
      change(
        checkbox.checked ? 'Abgehakt' : 'Wieder geöffnet',
        () => moveCard(b, c, col, target, checkbox.checked ? target.cards[0] : null),
        false,
      );
      const next = $('[data-item="' + id + '"] input', canvas);
      if (keyboard) (next?.getClientRects().length ? next : $('.simple-done summary', canvas))?.focus();
      if (!reduced.matches)
        next?.closest('.simple-row').animate(
          [
            { opacity: 0, transform: 'translateY(-5px)' },
            { opacity: 1, transform: 'none' },
          ],
          { duration: 190, easing: 'ease-out' },
        );
    };
  }
}
function assignListItem(target, id) {
  if (guest()) return;
  const { c } = rows(board).find((x) => x.c.id === id);
  popup(target, [
    ...data.people
      .filter((p) => p.active !== false || c.who.includes(p.id))
      .map((p) => [
        c.who.includes(p.id) ? 'Check' : 'User',
        p.name + (p.id === data.people[0].id ? ' · Ich' : ''),
        () =>
          change(
            'Zuständigkeit geändert',
            () => {
              if (c.who.includes(p.id)) c.who = c.who.filter((value) => value !== p.id);
              else c.who.push(p.id);
            },
            false,
          ),
      ]),
    c.who.length > 0 && [
      'X',
      'Zuweisung aufheben',
      () => change('Zuweisung aufgehoben', () => (c.who = []), false),
    ],
  ]);
}
function listItemPanel({ b, col, c }) {
  const draft = { ...c, canva: structuredClone(c.canva) };
  const people = data.people
    .filter((p) => p.active !== false || c.who.includes(p.id))
    .map(
      (p) =>
        `<label class="choice"><input name="who" type="checkbox" value="${p.id}" ${c.who.includes(p.id) ? 'checked' : ''}><span>${face(p)}${esc(p.name)}</span></label>`,
    )
    .join('');
  const form = panel(
    b.name,
    `${field('Aufgabe', input('title', c.title, 'required pattern=".*\\S.*" autofocus maxlength="240"'))}
    <div>
    ${field('Start', input('start', c.start, 'type="date" min="0001-01-01" max="9999-12-31"'))}
    <label class="choice"><input type="checkbox" name="milestone" ${c.milestone?'checked':''}>Meilenstein</label>
    ${field('Fällig am', input('due', c.due, 'type="date" min="0001-01-01" max="9999-12-31"'))}</div>
    <div class="field"><span>Zuständig</span><div class="choices">${people}</div></div>
    ${dependencyPicker()}
    ${descriptionField('Notiz', 'Details ergänzen …')}
    <div class="cv-section"></div>
    <label class="tick"><input name="done" type="checkbox" ${col.done ? 'checked' : ''}>Erledigt</label>`,
    guest() ? '' : 'Speichern',
    (fd) => {
      if (guest()) return;
      const target = boardForCard(form, b);
      const dest = target.columns.find((k) =>
        isSimple(target) ? k.done === fd.has('done') : k.id === fd.get('col'),
      );
      if (!canSaveDependencies(form, fd, projectFor(b), c, col, dest)) return;
      if (!readSchedule(draft,fd)) return;
      saveCanvaFeedback(form, draft);
      commit(
        target !== b ? 'Aufgabe verschoben · ' + target.name : 'Aufgabe gespeichert',
        () => {
          c.title = fd.get('title').trim();
          c.who = fd.getAll('who');
          saveDescription(c, fd);
          if (draft.canva) c.canva = draft.canva;
          Object.assign(c,{due:draft.due,start:draft.start,milestone:draft.milestone});
          readDependencies(fd, c);
          if (dest && col !== dest) moveCard(b, c, col, dest);
          if (target === b) runButton(form, b, c);
        },
        true,
        !form.dataset.run,
      );
    },
    '',
    btn('archive-item', 'Archive', 'Archivieren', 'icon'),
  );
  cardButtons(form, b, c);
  bindCardLocation(form, b, col, c);
  bindDependencies(form, b, c);
  bindDescription(form, draft, guest());
  if (guest()) for (const el of $$('input,textarea', form)) el.disabled = true;
  else protectCard(form, draft, c, 'archive-item');
  bindCanva(form, draft);
}
function archiveCompleted() {
  const completed = rows(board).filter((x) => x.col.done && !x.c.archived);
  if (!completed.length) return notify('Keine erledigten Einträge');
  panel(
    'Erledigte archivieren?',
    '<p>Die Einträge lassen sich über das Archiv wiederherstellen.</p>',
    'Archivieren',
    () => commit('Einträge archiviert', () => completed.forEach(({ c }) => archiveCard(c))),
  );
}
