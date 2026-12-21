'use strict';
let archiveState = { previous: 'board', scope: '', query: '' };
function archiveCard(c) {
  if (!c.archived) c.archivedAt = day();
  c.archived = true;
}
function archiveBoardPanel(b) {
  if (guest() || b.archived) return;
  const project = projectFor(b);
  panel(
    'Board archivieren?',
    `<p>„${esc(b.name)}“ wird mit allen Karten${team ? ' für das ganze Team' : ''} archiviert.
      Die Workflows pausieren. Du kannst das Board im Archiv wiederherstellen.</p>`,
    'Archivieren',
    () => commit('Board archiviert', () => {
      b.archived = true;
      if (board !== b) return;
      board = activeBoards(project)[0] || allBoards()[0];
      if (board) folded.delete(projectFor(board).id);
      filter = {};
      view = 'board';
    }, false, false),
  );
}
function restoreBoard(id) {
  const b = activeProjects().flatMap((p) => p.boards).find((b) => b.id === id && b.archived);
  if (!b || guest()) return;
  change('Board wiederhergestellt', () => {
    delete b.archived;
    folded.delete(projectFor(b).id);
    board = b;
    filter = {};
    view = 'board';
  }, false, false);
}
function archivePanel(scope = '') {
  closeMenu();
  archiveState = { previous: view === 'archive' ? archiveState.previous : view, scope, query: '' };
  selectBoard(board, 'archive');
}
function archiveHeader() {
  const header = $('header');
  if (!activeProjects().some((p) => p.boards.some((b) => b.id === archiveState.scope))) archiveState.scope = '';
  header.innerHTML = `<div class="toptitle">
    ${btn('collapse', 'Menu', 'Navigation öffnen', 'icon mobile', '', 22)}
    <h1>Archiv</h1><span class="archive-count" role="status"></span>
    <div class="spacer"></div>${board ? btn('archive-back', 'ArrowLeft', 'Zurück', 'plain') : ''}
    </div><div class="archive-filters">
      <label>${icon('Search')}<input type="search" aria-label="Archiv durchsuchen" placeholder="Archiv durchsuchen" value="${esc(archiveState.query)}"></label>
      <select aria-label="Board im Archiv">${option('', 'Alle Boards', archiveState.scope)}
      ${activeProjects().map((p) => `<optgroup label="${esc(p.name)}">${p.boards.map((b) => option(b.id, b.name + (b.archived ? ' · Archiviert' : ''), archiveState.scope)).join('')}</optgroup>`).join('')}</select>
    </div>`;
  const update = () => {
    archiveState.query = $('input', header).value;
    archiveState.scope = $('select', header).value;
    canvas.scrollTop = 0;
    renderArchive();
  };
  $('input', header).oninput = $('select', header).onchange = update;
}
function archiveDate(date) {
  const d = new Date(date + 'T12:00:00');
  return isNaN(d) ? '' : d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
}
function archiveLocation({ b, col }) {
  return [projectFor(b).name, b.name, col.name].map(esc).join(' · ');
}
function archiveRestoreButton(c) {
  return guest() ? '' : btn('restore', 'ArchiveRestore', 'Wiederherstellen', 'plain', c.id);
}
function renderArchive() {
  const term = archiveState.query.trim().toLocaleLowerCase();
  const projects = archiveState.scope ? [] : data.projects.filter((p) => p.archived &&
    [p.name, ...p.boards.map((b) => b.name)].some((s) => s.toLocaleLowerCase().includes(term)));
  const boards = activeProjects().flatMap((p) => p.boards
    .filter((b) => b.archived && (!archiveState.scope || archiveState.scope === b.id) &&
      [p.name, b.name].some((s) => s.toLocaleLowerCase().includes(term)))
    .map((b) => ({ p, b })));
  const matches = allRows().filter(({ b, col, c }) => {
    if (!c.archived || (archiveState.scope && b.id !== archiveState.scope)) return false;
    return !term || [c.title, c.description, c.result, c.label, projectFor(b).name, b.name, col.name,
      ...c.who.map((id) => person(id).name), ...c.items.map((i) => i.text),
      ...c.comments.map((x) => x.text), ...(c.files || []).map((f) => f.name),
    ].some((v) => v?.toLocaleLowerCase().includes(term));
  }).sort((a, b) => String(b.c.archivedAt || '').localeCompare(a.c.archivedAt || ''));
  $('.archive-count').textContent = String(matches.length + projects.length + boards.length);
  if (!matches.length && !projects.length && !boards.length) {
    canvas.innerHTML = `<div class="archive-empty">${icon('Archive', 30)}
      <h2>${term ? 'Keine passenden Einträge' : 'Das Archiv ist leer'}</h2></div>`;
    return;
  }
  const projectEntries = projects.map((p) => `<article class="archive-row archived-project">
    <div class="archive-body">
      <small>Projekt · ${p.boards.length} ${p.boards.length === 1 ? 'Board' : 'Boards'}</small>
      <span class="archive-title">${icon('Folder')}<strong>${esc(p.name)}</strong></span>
      <span class="archive-snippet">${p.boards.map((b) => esc(b.name)).join(' · ')}</span>
    </div>
    ${canArchiveProject() ? btn('restore-project', 'ArchiveRestore', 'Wiederherstellen', 'plain', p.id) : ''}
    ${canDeleteProject() ? btn('delete-project', 'Trash2', 'Projekt löschen', 'icon danger', p.id) : ''}
  </article>`).join('');
  const boardEntries = boards.map(({ p, b }) => `<article class="archive-row archived-board">
    <div class="archive-body">
      <small>${isSimple(b) ? 'To-do-Liste' : 'Board'} · ${esc(p.name)}</small>
      <span class="archive-title">${swatch(b.theme, b)}<strong>${esc(b.name)}</strong></span>
      <span class="archive-snippet">${b.columns.map((col) => esc(col.name)).join(' · ')}</span>
    </div>
    ${guest() ? '' : btn('restore-board', 'ArchiveRestore', 'Wiederherstellen', 'plain', b.id)}
  </article>`).join('');
  canvas.innerHTML = `<div class="archive-list">${projectEntries}${boardEntries}${matches.map((row) => {
    const c = row.c;
    const snippet = c.description || c.result || c.items[0]?.text || c.comments.at(-1)?.text;
    return `<article class="archive-row">
      <button class="archive-open" data-act="card" data-id="${esc(c.id)}">
        ${c.image ? `<img loading="lazy" src="${esc(c.image)}" alt="">` : ''}
        <span class="archive-body">
          <small>${archiveLocation(row)}</small>
          <span class="archive-title"><strong>${esc(c.title)}</strong>${labelTag(c.label, row.b)}</span>
          ${snippet ? `<span class="archive-snippet">${esc(snippet.slice(0, 360))}</span>` : ''}
          <span class="archive-info">${meta(c)}
            ${c.archivedAt ? `<small>Archiviert am ${archiveDate(c.archivedAt)}</small>` : ''}
          </span>
        </span>
      </button>
      ${archiveRestoreButton(c)}
    </article>`;
  }).join('')}</div>`;
}
function archivedDetails(row) {
  const { c, b } = row;
  const section = (name, html) => html ? `<section><h3>${name}</h3>${html}</section>` : '';
  const text = (value) => value ? `<p>${esc(value)}</p>` : '';
  const index = new Map(projectRows(projectFor(b)).map((item) => [item.c.id, item]));
  const dates = [['Archiviert', c.archivedAt], ['Fällig', c.due], ['Erledigt', c.completed]]
    .filter(([, value]) => value).map(([label, date]) => label + ' am ' + archiveDate(date)).join(' · ');
  const form = panel('Archivierte Karte', `
    <div><p class="hint">${archiveLocation(row)}</p><h2>${esc(c.title)}</h2>
      ${labelTag(c.label, row.b)}${dates ? `<p class="hint">${dates}</p>` : ''}</div>
    ${c.image ? `<div id="imagebox"><img src="${esc(c.image)}" alt="Titelbild">${c.credit ? photoCredit(c.credit) : ''}</div>` : ''}
    ${section('Zuständig', c.who.map((id) => `<div class="line">${face(person(id))}${esc(person(id).name)}</div>`).join(''))}
    ${section('Beschreibung', c.description ? '<div class="description-editor"></div>' : '')}
    <div class="cv-section"></div>
    ${section('Checkliste', c.items.map((item) => `<div class="line">${icon(item.done ? 'CheckSquare' : 'Square', 16)}
      <span>${esc(item.text)}</span></div>`).join(''))}
    ${section('Abhängigkeiten', (c.depends || []).map((id) => {
      const other = index.get(id);
      const rule = c.dependencyConditions?.[id];
      const met = other && Flow.satisfied(rule, cardLocation(other));
      return `<p>${esc(other?.c.title || 'Aufgabe fehlt')} · ${met ? 'Erfüllt' : 'Wartet auf ' + esc(conditionText(projectFor(b), rule))}</p>`;
    }).join(''))}
    ${section('Ergebnis', text(c.result))}
    ${section('Anhänge', (c.files || []).map((f) => `<button type="button" class="text archive-file">${icon('Download')}${esc(f.name)}</button>`).join(''))}
    ${section('Kommentare', c.comments.map((o) => `<div class="comment">${face(person(o.author))}<div><b>${esc(person(o.author).name)}</b>${text(o.text)}</div></div>`).join(''))}
  `, '', null, 'drawer archive-details');
  bindCanva(form, c, true);
  bindDescription(form, c, true);
  for (const [i, button] of $$('.archive-file', form).entries()) {
    button.onclick = () => downloadFile(c.files[i].name, c.files[i].data);
  }
  if (!guest()) form.insertAdjacentHTML('beforeend', `<div class="panel-foot">${archiveRestoreButton(c)}</div>`);
}
function restoreArchived(id) {
  const row = allRows().find(({ c }) => c.id === id && c.archived);
  if (!row || guest()) return;
  if (dialog.open) dialog.close();
  change('Wiederhergestellt · ' + row.b.name + ' · ' + row.col.name, () => {
    row.c.archived = false;
    delete row.c.archivedAt;
  });
}
