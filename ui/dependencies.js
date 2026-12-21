'use strict';
function conditionText(project, rule) {
  if (!rule) return 'Erledigung';
  if (rule.kind === 'board')
    return 'Board „' + (project.boards.find((b) => b.id === rule.target)?.name || 'Board fehlt') + '“';
  const board = project.boards.find((b) => b.columns.some((k) => k.id === rule.target));
  return board
    ? 'Spalte „' + board.columns.find((k) => k.id === rule.target).name + '“ · ' + board.name
    : 'Spalte fehlt';
}
function dependencyPicker() {
  return '<div class="requirements"></div>';
}
function readDependencies(fd, c) {
  c.depends = fd.getAll('depends');
  const rules = fd.get('dependencyConditions');
  if (rules) c.dependencyConditions = JSON.parse(rules);
  else delete c.dependencyConditions;
}
// Hidden values keep the unsaved relationships in the same form as the other
// fields. They participate in the card's ordinary save and discard checks.
function bindDependencies(form, b, c) {
  const box = $('.requirements', form);
  const project = projectFor(b);
  const index = new Map(projectRows(project).map((row) => [row.c.id, row]));
  const links = new Map((c.depends || []).map((id) => [id, c.dependencyConditions?.[id]]));
  function redraw() {
    const rules = Object.fromEntries([...links].filter(([, v]) => v));
    box.innerHTML =
      (links.size ? '<h3>Abhängigkeiten</h3>' : '') +
      [...links]
        .map(([id, rule]) => {
          const entry = index.get(id);
          const ok = entry && Flow.satisfied(rule, cardLocation(entry));
          const title = entry?.c.title || 'Aufgabe fehlt';
          const location = entry
            ? entry.b.name + ' · ' + entry.col.name + (entry.b.archived || entry.c.archived ? ' · Archiv' : '')
            : '';
          return `<div class="linked-task" data-link="${esc(id)}">
          ${input('depends', id, 'type="hidden"')}
          <span class="link-state ${ok ? 'met' : ''}" title="${ok ? 'Erfüllt' : 'Noch offen'}" aria-label="${ok ? 'Erfüllt' : 'Noch offen'}">${icon(ok ? 'CheckCircle2' : 'Clock', 16)}</span>
          <div class="link-label"><b>${esc(title)}</b><small>${esc(location)}</small><small class="link-rule">${ok ? 'Erfüllt · ' : 'Wartet auf '}${esc(conditionText(project, rule))}</small></div>
          ${guest() ? '' : (entry ? `<button type="button" class="icon edit-link" aria-label="Bedingung ändern · ${esc(title)}" title="Bedingung ändern">${icon('Pencil', 15)}</button>` : '') + `<button type="button" class="icon unlink" aria-label="Abhängigkeit entfernen · ${esc(title)}" title="Abhängigkeit entfernen">${icon('X', 16)}</button>`}
        </div>`;
        })
        .join('') +
      (Object.keys(rules).length
        ? input('dependencyConditions', JSON.stringify(rules), 'type="hidden"')
        : '') +
      (guest()
        ? ''
        : `<button type="button" class="add-dependency">${icon('Link2', 16)}Abhängigkeit hinzufügen</button>`);
  }
  redraw();
  if (guest()) return;
  box.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const editing = button.closest('[data-link]')?.dataset.link;
    if (button.classList.contains('unlink')) {
      links.delete(editing);
      redraw();
      $('.add-dependency', box).focus({ preventScroll: true });
      return;
    }
    const current = activeBoards(project).find((x) => x.id === form.elements.namedItem('boardId')?.value) || b;
    chooseDependency({
      form,
      project,
      current,
      source: c,
      links,
      index,
      editing,
      button,
      save(id, rule) {
        if (editing && editing !== id) links.delete(editing);
        links.set(id, rule);
        redraw();
        $('.add-dependency', box).focus({ preventScroll: true });
      },
    });
  };
}
// All cards that already depend on the source, including indirectly, would form a cycle.
function invalidPrerequisites(source, index) {
  const children = new Map();
  for (const { c } of index.values()) {
    for (const id of c.depends || []) {
      if (!children.has(id)) children.set(id, []);
      children.get(id).push(c.id);
    }
  }
  const invalid = new Set([source.id]);
  for (const id of invalid) for (const child of children.get(id) || []) invalid.add(child);
  return invalid;
}
function chooseDependency({ form, project, current, source, links, index, editing, button, save }) {
  const previous = {
    cancel: dialog.oncancel,
    title: dialog.getAttribute('aria-label'),
    scroll: $('.panel-body', form).scrollTop,
  };
  const available = activeBoards(project);
  const invalid = invalidPrerequisites(source, index);
  const name = form.elements.namedItem('title').value.trim() || 'Neue Karte';
  const stage = document.createElement('div');
  stage.className = 'dependency-stage';
  stage.innerHTML = `<div class="picker-wash" aria-hidden="true"></div>
    <div class="picker-head">
      <div class="picker-heading"><i>${icon('Link2', 19)}</i><div>
        <h2>${editing ? 'Abhängigkeit bearbeiten' : 'Abhängigkeit hinzufügen'}</h2>
        <p title="${esc(name)}">Für „${esc(name)}“</p>
      </div></div>
      <label class="picker-search">${icon('Search', 16)}<input type="search" aria-label="Karten durchsuchen" placeholder="Karten durchsuchen" autocomplete="off"></label>
      <button type="button" class="plain picker-cancel">Abbrechen</button>
    </div>
    <nav class="picker-boards" aria-label="Boards im Projekt"></nav>
    <section class="board picker-canvas" aria-label="Voraussetzung auswählen"></section>
    <div class="picker-tray"></div>`;
  // Keep the modal open to preserve focus isolation and the sync lock. The
  // original form, including attachment and checklist handlers, stays intact.
  form.hidden = true;
  dialog.classList.add('picking-dependency');
  dialog.setAttribute('aria-label', 'Abhängigkeit auswählen');
  dialog.append(stage);
  const area = $('.picker-canvas', stage),
    boards = $('.picker-boards', stage),
    search = $('.picker-search input', stage),
    tray = $('.picker-tray', stage);
  const controls = new AbortController();
  const observer = new ResizeObserver(() =>
    area.classList.toggle('can-pan', area.scrollWidth > area.clientWidth + 1),
  );
  observer.observe(area);
  enableBoardPan(area, controls.signal);
  let picked = index.get(editing),
    active = picked && !picked.b.archived ? picked.b : current;
  function finish(confirmed) {
    endPan();
    controls.abort();
    observer.disconnect();
    stage.remove();
    dialog.classList.remove('picking-dependency');
    dialog.setAttribute('aria-label', previous.title);
    dialog.oncancel = previous.cancel;
    form.hidden = false;
    if (confirmed) save(confirmed.id, confirmed.rule);
    else button.focus({ preventScroll: true });
    $('.panel-body', form).scrollTop = previous.scroll;
    if (confirmed) $('.requirements', form).scrollIntoView({ block: 'nearest' });
  }
  $('.picker-cancel', stage).onclick = () => finish();
  dialog.oncancel = (e) => {
    e.preventDefault();
    finish();
  };
  function reason(c) {
    if (c.id === source.id) return 'Diese Karte';
    if (invalid.has(c.id)) return 'Würde einen Kreis bilden';
    if (links.has(c.id) && c.id !== editing) return 'Bereits verknüpft';
    return '';
  }
  function mark() {
    for (const el of $$('.task', area))
      el.setAttribute('aria-pressed', String(el.dataset.id === picked?.c.id));
  }
  function draw() {
    const query = search.value.toLocaleLowerCase('de').trim();
    const matches = (c) =>
      (!c.archived || c.id === editing) && c.title.toLocaleLowerCase('de').includes(query);
    const counts = available.map((b) => rows(b).filter((x) => matches(x.c)).length);
    if (query && !counts[available.indexOf(active)] && counts.some(Boolean))
      active = available[counts.findIndex(Boolean)];
    boards.innerHTML = available
      .map(
        (b, i) =>
          `<button type="button" class="picker-board" data-board="${esc(b.id)}" aria-pressed="${active === b}" title="${esc(b.name)}" ${query && !counts[i] ? 'disabled' : ''}>${swatch(b.theme, b)}<span>${esc(b.name)}</span><small>${counts[i]}</small></button>`,
      )
      .join('');
    $('button[aria-pressed=true]', boards)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    paint(active.theme, $('.picker-wash', stage));
    area.innerHTML =
      laneMarkup(active, matches, (c) => {
        const why = reason(c);
        return why ? `disabled title="${esc(why)}" data-reason="${esc(why)}"` : '';
      }) ||
      `<div class="empty">${query ? 'Keine passenden Karten im Projekt.' : 'Dieses Board enthält noch keine Karten.'}</div>`;
    mark();
    area.scrollLeft = 0;
    area.classList.toggle('can-pan', area.scrollWidth > area.clientWidth + 1);
  }
  function showTray() {
    if (!picked) {
      tray.innerHTML = `<div class="pick-tip">${icon('MousePointer2', 17)}Wähle die Karte, auf die du warten möchtest.</div>`;
      return;
    }
    const { b, col, c } = picked;
    const existing = links.get(c.id);
    tray.innerHTML = `<div class="pick-options">
      <div class="pick-title"><span>${icon('Link2', 15)}${esc(b.name + ' · ' + col.name)}</span><strong>${esc(c.title)}</strong></div>
      <div class="pick-condition"><label for="require-kind">Abhängigkeit erfüllt, wenn</label>
        <div><select id="require-kind">
          ${option('done', 'Karte erledigt ist', existing?.kind)}
          ${option('column', 'Spalte erreicht ist', existing?.kind)}
          ${option('board', 'Board zugewiesen ist', existing?.kind)}
        </select><select id="require-target"></select></div>
        <small role="status"></small>
      </div>
      <button type="button" class="primary confirm-dependency">${icon('Check', 16)}${editing ? 'Änderung übernehmen' : 'Als Abhängigkeit festlegen'}</button>
    </div>`;
    const kind = $('#require-kind', tray),
      target = $('#require-target', tray);
    const rule = () => (kind.value === 'done' ? undefined : { kind: kind.value, target: target.value });
    function status() {
      const met = Flow.satisfied(rule(), cardLocation(picked));
      const info = $('[role=status]', tray);
      info.textContent = met ? 'Bereits erfüllt' : 'Noch offen';
      info.classList.toggle('met', met);
    }
    function targets() {
      const current = kind.value === existing?.kind ? existing.target : undefined;
      target.hidden = kind.value === 'done';
      target.setAttribute('aria-label', kind.value === 'board' ? 'Zielboard' : 'Zielspalte');
      const targets = project.boards.filter((board) =>
        !board.archived || board.id === current || board.columns.some((col) => col.id === current));
      target.innerHTML =
        kind.value === 'board'
          ? targets.map((board) => option(board.id, board.name, current || b.id)).join('')
          : kind.value === 'column'
            ? targets
                .map(
                  (board) =>
                    `<optgroup label="${esc(board.name)}">${board.columns.map((k) => option(k.id, (board !== b ? board.name + ' · ' : '') + k.name, current || col.id)).join('')}</optgroup>`,
                )
                .join('')
            : '';
      status();
    }
    targets();
    kind.onchange = targets;
    target.onchange = status;
    $('.confirm-dependency', tray).onclick = () => finish({ id: c.id, rule: rule() });
  }
  search.oninput = () => {
    picked = null;
    draw();
    showTray();
  };
  boards.onclick = (e) => {
    const tab = e.target.closest('button');
    if (!tab || tab.disabled || tab.dataset.board === active.id) return;
    active = available.find((b) => b.id === tab.dataset.board);
    picked = null;
    draw();
    showTray();
    $('button[aria-pressed=true]', boards).focus({ preventScroll: true });
  };
  area.onclick = (e) => {
    const el = e.target.closest('.task');
    if (!el || el.disabled) return;
    picked = index.get(el.dataset.id);
    mark();
    showTray();
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (!e.detail) $('#require-kind', tray).focus({ preventScroll: true });
  };
  draw();
  showTray();
  if (picked) {
    $('.task[aria-pressed=true]', area)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    $('#require-kind', tray).focus({ preventScroll: true });
  } else $('.picker-cancel', stage).focus({ preventScroll: true });
}
// Move cards within their project while retaining their IDs and incoming links.
function boardForCard(form, b) {
  const id = form.elements.namedItem('boardId')?.value;
  return activeBoards(projectFor(b)).find((other) => other.id === id) || b;
}
function bindCardLocation(form, b, col, card) {
  const boards = activeBoards(projectFor(b));
  if (guest() || !card || boards.length < 2) return;
  const heading = $('.panel-top h2', form);
  const label = document.createElement('label');
  label.className = 'card-board';
  label.innerHTML = `${icon('Columns', 16)}<select name="boardId" title="Auf ein anderes Board verschieben" aria-label="Board der Karte">${boards.map((x) => option(x.id, x.name, b.id)).join('')}</select>`;
  heading.replaceWith(label);
  const chooser = $('select', label),
    done = $('[name=done]', form);
  let columns = $('[name=col]', form);
  if (done) {
    done
      .closest('label')
      .insertAdjacentHTML(
        'beforebegin',
        '<label class="field" hidden><span>Spalte</span><select name="col"></select></label>',
      );
    columns = $('[name=col]', form);
  }
  const buttonBar = $('.flow-buttons', form);
  const remembered = new Map();
  let current = b;
  chooser.onchange = () => {
    remembered.set(current.id, columns.value);
    current = boardForCard(form, b);
    const target =
      current.columns.find((k) => k.id === remembered.get(current.id)) ||
      current.columns.find((k) => k.done === (done?.checked ?? col.done)) ||
      current.columns[0];
    columns.innerHTML = current.columns.map((k) => option(k.id, k.name, target.id)).join('');
    if (done) {
      done.closest('label').hidden = !isSimple(current);
      columns.closest('label').hidden = isSimple(current);
    }
    if (buttonBar) buttonBar.hidden = current !== b;
  };
}
function canSaveDependencies(form, fd, project, original, from, dest) {
  const value = {};
  readDependencies(fd, value);
  if (
    !dest.done ||
    (from.done &&
      original &&
      JSON.stringify(original.depends || []) === JSON.stringify(value.depends) &&
      JSON.stringify(original.dependencyConditions || {}) ===
        JSON.stringify(value.dependencyConditions || {}))
  )
    return true;
  const blocked = blockers(value)[0];
  if (!blocked) return true;
  const rule = value.dependencyConditions?.[blocked.c.id];
  feedback(
    form,
    rule
      ? 'Wartet auf ' + blocked.c.title + ' · ' + conditionText(project, rule)
      : 'Zuerst erledigen · ' + blocked.c.title,
  );
  $('.panel-body', form).scrollTop = 0;
  return false;
}
