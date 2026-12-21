'use strict';
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x],
  );
const icon = (key, n = 17) =>
  `<svg width="${n}" height="${n}" viewBox="0 0 24 24" aria-hidden="true">${icons[key]}</svg>`;
const btn = (act, key, label, style = 'icon', id = '', n = 17) =>
  `<button type="button" class="${style}" data-act="${act}" data-id="${id}" title="${esc(label)}" aria-label="${esc(label)}">${key ? icon(key, n) : ''}${style.includes('icon') ? '' : '<span>' + esc(label) + '</span>'}</button>`;
const face = (p) =>
  /^assets[/]p[1-4][.]jpg$/.test(p.photo) ||
  (typeof p.photo === 'string' && p.photo.length < 65536 && /^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(p.photo))
    ? `<img class="avatar" alt="${esc(p.name)}" title="${esc(p.name)}" draggable="false" src="${p.photo}">`
    : `<span class="avatar letters" title="${esc(p.name)}">${esc(p.name.slice(0, 2).toUpperCase())}</span>`;
const faces = (ids) =>
  `<span class="avatars">${ids
    .slice(0, 4)
    .map((id) => face(person(id)))
    .join(
      '',
    )}${ids.length > 4 ? '<span class="avatar letters">+' + (ids.length - 4) + '</span>' : ''}</span>`;
function labelTag(l, b = board) {
  if (!l) return '';
  if (Object.hasOwn(labels, l))
    return `<span class="tag" style="background:${labels[l][0]};color:${labels[l][1]}">${esc(l)}</span>`;
  const color = projectLabels(projectFor(b)).find(x => x.name === l)?.color || '#64748b';
  return customTag(l, color);
}
function customTag(name, color) {
  return `<span class="tag custom-tag" style="--label-color:${color}"><i></i>${esc(name)}</span>`;
}
const swatch = (i, b) =>
  `<i class="swatch" style="background:linear-gradient(130deg,${themes[i][2]},${themes[i][1]} 45%,${themes[i][4]})">${isSimple(b) ? icon(boardTypes[b.layout].icon, 12) : ''}</i>`;
const dateText = (d) =>
  d === day()
    ? 'Heute'
    : d === day(1)
      ? 'Morgen'
      : new Date(d + 'T12:00:00').toLocaleDateString('de-DE', {
          day: 'numeric',
          month: 'short',
          year: d.slice(0, 4) === day().slice(0, 4) ? undefined : 'numeric',
        });
const shortDate = (d, done) =>
  d
    ? `<span class="date ${done ? 'complete' : d < day() ? 'late' : d === day() ? 'today' : ''}" title="${done ? 'Abgeschlossen' : 'Fällig'} am ${new Date(d + 'T12:00:00').toLocaleDateString('de-DE')}">${icon(done ? 'CheckCircle2' : 'Calendar', 14)}${dateText(d)}</span>`
    : '';
const shell = $('#shell'),
  canvas = $('#canvas'),
  dialog = $('#dialog'),
  menu = $('#menu');
const reduced = matchMedia('(prefers-reduced-motion: reduce)'),
  narrow = matchMedia('(max-width: 930px)');
let data,
  board,
  view = 'board',
  filter = {},
  folded = new Set(),
  undo,
  toastTimer,
  menuTarget;
function notify(msg, canUndo = false) {
  const el = $('#toast');
  clearTimeout(toastTimer);
  el.innerHTML =
    icon('CheckCircle2') + esc(msg) + (canUndo ? btn('undo', 'Undo2', 'Rückgängig', 'text') : '');
  el.hidden = false;
  toastTimer = setTimeout(() => (el.hidden = true), 5500);
}
function change(msg, update, animate = true, events = true) {
  if (guest()) {
    notify('Gäste haben Lesezugriff');
    return;
  }
  if (collisions) {
    conflictPanel();
    return;
  }
  if (blocked) return;
  const projectCount = data.projects.length,
    before = JSON.stringify(data),
    id = board?.id;
  const positions = animate ? getPositions() : null;
  try {
    update();
    const previous = JSON.parse(before);
    if (events && allBoards().some((b) => b.rules.length)) runEvents(previous, data);
    validateDependencies(previous, data);
  } catch (error) {
    data = JSON.parse(before);
    board = allBoards().find((x) => x.id === id) || allBoards()[0];
    remember();
    render();
    notify(error.message);
    return false;
  }
  // Undoing a new project would require permission to delete it after sync.
  undo = canDeleteProject() || projectCount === data.projects.length ? { before, id } : null;
  save();
  render();
  if (positions) animateLayout(positions);
  notify(msg, !!undo);
  return true;
}
function getPositions() {
  return new Map($$('.task').map((node) => [node.dataset.id, node.getBoundingClientRect()]));
}
function animateLayout(before) {
  if (reduced.matches) return;
  for (const node of $$('.task')) {
    const r = before.get(node.dataset.id),
      next = node.getBoundingClientRect();
    const start = r
      ? { transform: `translate(${r.left - next.left}px,${r.top - next.top}px)` }
      : { transform: 'translateY(7px) scale(.98)', opacity: 0.2 };
    node.animate([start, { transform: 'none', opacity: 1 }], {
      duration: 260,
      easing: 'cubic-bezier(.22,.68,.18,1)',
    });
  }
}
function selectBoard(b, v = 'board') {
  board = b;
  view = v;
  filter = {};
  if (b) folded.delete(projectFor(b).id);
  if (b && !inDemo) localStorage.setItem('prodo.last.' + data.people[0].id, b.id);
  shell.classList.remove('show-nav');
  canvas.scrollLeft = 0;
  canvas.scrollTop = 0;
  render();
  if (!reduced.matches)
    canvas.animate(
      [
        { opacity: 0.25, transform: 'translateY(5px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 210, easing: 'ease-out' },
    );
}
function paint(theme, wash = $('#wash')) {
  if (wash.dataset.theme === String(theme)) return;
  wash.dataset.theme = theme;
  const layer = document.createElement('div');
  themes[theme].slice(1).forEach((value, i) => layer.style.setProperty('--tone' + i, value));
  wash.append(layer);
  if (wash.children.length > 1 && !reduced.matches) {
    layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 550, easing: 'ease-out' });
    setTimeout(() => {
      while (layer.previousElementSibling) layer.previousElementSibling.remove();
    }, 590);
  } else wash.replaceChildren(layer);
}
function renderNav() {
  const nav = $('#sidebar'),
    old = $('.projects', nav)?.scrollTop || 0;
  nav.innerHTML = `<div class="brand"><img src="assets/prodo.svg" alt="" width="34"><b>ProDo</b>
      ${btn('collapse', 'PanelLeft', 'Seitenleiste umschalten', 'icon rail-toggle', '', 18)}</div>
    <div class="nav-start">
      <button class="nav search" data-act="search" title="Suche (Strg + K)">${icon('Search', 18)}<span>Suche</span><kbd>Strg K</kbd></button>
      <button class="nav" data-act="mine" title="Meine Aufgaben">${icon('CheckSquare', 18)}<span>Meine Aufgaben</span><small>${assigned().length}</small></button>
      ${board ? btn('rules', 'Workflow', 'Workflows', 'nav', '', 18) : ''}
    </div>
    <div class="projects">
      <div class="heading">Projekte${btn('project-add', 'Plus', 'Projekt erstellen')}</div>
      ${activeProjects()
        .map(
          (p) => `<div class="project ${folded.has(p.id) ? 'folded' : ''}">
        <div class="proj-head"><button class="nav" data-act="fold" data-id="${p.id}" aria-expanded="${!folded.has(p.id)}" title="${esc(p.name)}">${icon('ChevronDown', 14)}${icon('Folder', 17)}<span>${esc(p.name)}</span></button>
        ${btn('project-menu', 'MoreHorizontal', 'Projektoptionen', 'icon', p.id)}</div>
        <div class="branches"><div>${activeBoards(p).map((b) => `<div class="board-row"><button class="nav board-link ${board === b ? 'current' : ''}" data-act="select" data-id="${b.id}" title="${esc(b.name)}" ${board === b ? 'aria-current="page"' : ''}>${swatch(b.theme, b)}<span>${esc(b.name)}</span>${b.favorite ? icon('Star', 13) : ''}</button>
        ${guest() ? '' : btn('board-options', 'MoreHorizontal', 'Boardoptionen · ' + b.name, 'icon', b.id)}</div>`).join('')}
        ${btn('board-add', 'Plus', 'Board erstellen', 'nav add-board', p.id, 15)}</div></div>
      </div>`,
        )
        .join('')}
    </div>
    <div class="foot">
      ${updateBadge()}
      ${btn('archive', 'Archive', 'Archiv', 'nav', '', 18)}${btn('settings', 'Settings', 'Einstellungen', 'nav', '', 18)}
      <button class="profile" data-act="profile" title="Profil, Team und Arbeitsbereich">${face(data.people[0])}<div><b>${esc(data.people[0].name)}</b><small id="connection" class="${['Lokal', 'Synchronisiert'].includes(statusText) ? 'ok' : 'pending'}">${esc(statusText)}</small></div>${icon('ChevronsUpDown', 16)}</button>
    </div>`;
  $('.projects', nav).scrollTop = old;
  if (view === 'archive') {
    $('.board-link.current', nav)?.removeAttribute('aria-current');
    $('.board-link.current', nav)?.classList.remove('current');
    $('[data-act=archive]', nav).setAttribute('aria-current', 'page');
  }
}
function renderHeader() {
  if (view === 'archive') return archiveHeader();
  const active = Object.values(filter).filter(Boolean).length;
  $('header').innerHTML = `<div class="toptitle">
    ${btn('collapse', 'Menu', 'Navigation öffnen', 'icon mobile', '', 22)}
    <h1 title="${esc(board.name)}">${esc(board.name)}</h1>
    ${btn('favorite', 'Star', board.favorite ? 'Aus Favoriten entfernen' : 'Als Favorit markieren', 'icon star ' + (board.favorite ? 'fav' : ''), '', 20)}
    ${btn('board-menu', 'MoreHorizontal', 'Boardoptionen', 'icon', '', 20)}
    <div class="spacer"></div>
    <button class="top-people" data-act="team" title="Team verwalten" aria-label="Team verwalten">${faces(data.people.map((p) => p.id))}<span class="avatar add">${icon('Plus', 15)}</span></button>
    ${btn('assist', 'Sparkles', 'Assistent', 'echo', '', 17)}
  </div>
  <div class="toolbar">
    <nav>${[
      ['board', 'Columns', 'Board'],
      ['list', 'List', 'Liste'],
      ['calendar', 'Calendar', 'Kalender'],
      ['docs', 'FileText', 'Dokumentation'],
    ]
      .map(([v, k, t]) => btn('view', k, t, 'tab ' + (view === v ? 'active' : ''), v, 17))
      .join('')}</nav>
    <div class="spacer"></div>
    ${
      view === 'docs'
        ? btn('print', 'FileText', 'PDF', 'tool') + btn('export', 'FileDown', 'Markdown', 'tool')
        : `${btn('filter', 'ListFilter', active ? 'Filter · ' + active : 'Filter', 'tool ' + (active ? 'on' : ''), '', 18)}
    ${btn('sort', 'ArrowUpDown', 'Sortieren', 'tool')}
    ${view === 'list' ? btn('add', 'Plus', 'Karte', 'tool new-col', board.columns[0].id) : btn('col-add', 'Plus', 'Spalte', 'tool new-col')}`
    }
  </div>`;
  if (isSimple(board)) $('header .toolbar').remove();
  boardButtons();
}
function visible(c) {
  return (
    !c.archived &&
    (!filter.who || c.who.includes(filter.who)) &&
    (!filter.label || c.label === filter.label) &&
    (!filter.canva || c.canva?.some((d) => filter.canva === 'any' || d.status === filter.canva)) &&
    (!filter.due ||
      (filter.due === 'none'
        ? !c.due
        : filter.due === 'today'
          ? c.due === day()
          : c.due && c.due < day() && !c.completed))
  );
}
function meta(c, showDescriptionIcon = true) {
  const count = c.items.filter((t) => t.done).length;
  return `<span class="meta">${shortDate(c.completed || c.due, !!c.completed)}
  ${c.items.length ? `<span class="${count === c.items.length ? 'complete' : ''}" title="Checkliste">${icon('ListChecks', 16)}${count}/${c.items.length}</span>` : ''}
  ${c.comments.length ? `<span title="Kommentare">${icon('MessageSquare', 14)}${c.comments.length}</span>` : ''}
  ${showDescriptionIcon && !c.due && !c.completed && !c.items.length && !c.comments.length && c.description ? icon('AlignLeft', 15) : ''}
  ${c.files?.length ? `<span title="Anhänge">${icon('Paperclip', 14)}${c.files.length}</span>` : ''}
  ${canvaBadge(c)}
  ${faces(c.who)}</span>`;
}
function cardExcerpt(description) {
  const text = description?.replace(/\s+/g, ' ').trim();
  if (!text) return '';
  const start = Array.from(text.slice(0, 182));
  const preview = start.length > 90 ? start.slice(0, 90).join('').trimEnd() + '…' : text;
  return `<span class="card-excerpt">${esc(preview)}</span>`;
}
function task(c, choose, taskIndex) {
  return `<button type="button" class="task" data-id="${esc(c.id)}" ${choose ? choose(c) : 'data-act="card" draggable="true"'}>
    ${c.image ? `<img class="cover" draggable="false" alt="" src="${esc(c.image)}">` : ''}
    <span class="content">${labelTag(c.label)}<strong>${esc(c.title)}</strong>${cardExcerpt(c.description)}${dependencyBadge(c, taskIndex)}
    ${c.completed || c.due || c.comments.length || c.who.length || c.items.length || c.files?.length || c.canva?.length ? meta(c, false) : ''}</span>
  </button>`;
}
function rowButton({ b, col, c }, where = false) {
  return `<button class="row" data-act="card" data-id="${c.id}"><span class="row-title"><b>${esc(c.title)}</b>
    <small>${esc((where ? b.name + ' · ' : '') + col.name)}</small></span>${labelTag(c.label, b)}${meta(c)}</button>`;
}
function results(items, where = true, empty = 'Keine passenden Karten') {
  return items.length ? items.map((x) => rowButton(x, where)).join('') : `<div class="empty">${empty}</div>`;
}
function docs() {
  const entries = rows(board)
    .filter(({ c, col }) => col.done && c.result.trim())
    .sort((a, b) => b.c.completed.localeCompare(a.c.completed));
  return entries;
}
function laneMarkup(b, include, choose) {
  const taskIndex = new Map(projectRows(projectFor(b)).map((x) => [x.c.id, x]));
  return b.columns
    .map((col) => {
      const cards = orderedCards(b, col, include);
      if (choose && !cards.length) return '';
      const key = sortKey(b, col);
      const hint = 'Eigene Sortierung · ' + cardSorts[key].name;
      const indicator = choose || key === sortKey(b) ? '' : guest()
        ? `<span class="sort-override" title="${esc(hint)}" role="img" aria-label="${esc(hint)}">${icon('ArrowUpDown', 15)}</span>`
        : btn('sort', 'ArrowUpDown', hint, 'icon sort-override', col.id, 15);
      return `<section class="lane" data-col="${col.id}" style="--status:${statusColors[col.color]}">
        <div class="lane-title"><i class="dot"></i><h2 title="${esc(col.name)}">${esc(col.name)}</h2><small>${cards.length}</small>${indicator}
          <div class="spacer"></div>${choose ? '' : btn('add', 'Plus', 'Karte erstellen', 'icon', col.id, 18) + btn('col-menu', 'MoreHorizontal', 'Spaltenoptionen', 'icon', col.id, 18)}</div>
        <div class="stack" data-col="${col.id}">${cards.map((c) => task(c, choose, taskIndex)).join('')}
          ${choose ? '' : btn('add', 'Plus', 'Karte hinzufügen', 'new-card', col.id, 16)}</div></section>`;
    })
    .join('');
}
function renderCanvas() {
  if (menuTarget && canvas.contains(menuTarget)) closeMenu();
  const prev = new Map($$('.stack').map((el) => [el.dataset.col, el.scrollTop]));
  const focus = listFocus();
  endPan();
  canvas.className = view === 'archive' ? 'archive' : isSimple(board) ? 'simple' : view;
  canvas.setAttribute('aria-label', view === 'archive' ? 'Archivierte Projekte, Boards und Karten' : 'Aufgaben');
  unmountCalendar();
  if (view === 'archive') {
    renderArchive();
  } else if (isSimple(board)) {
    renderSimple(focus);
  } else if (view === 'calendar') {
    calendarView();
  } else if (view === 'list') {
    canvas.innerHTML =
      '<div class="sheet">' +
      results(
        orderedRows(board, visible),
        false,
        Object.values(filter).some(Boolean)
          ? 'Keine passenden Karten'
          : guest()
            ? 'Noch keine Karten'
            : btn('add', 'Plus', 'Erste Karte erstellen', 'plain', board.columns[0].id),
      ) +
      '</div>';
  } else if (view === 'docs') {
    canvas.innerHTML = `<div class="sheet notes">${
      docs()
        .map(
          ({ c }) =>
            `<button data-act="card" data-id="${c.id}"><small>${shortDate(c.completed, true)}${c.archived ? ' · Archiv' : ''}</small><h2>${esc(c.title)}</h2><p>${esc(c.result)}</p>${faces(c.who)}</button>`,
        )
        .join('') || '<div class="empty">Hier erscheinen erledigte Karten mit einem Ergebnis.</div>'
    }</div>`;
  } else {
    canvas.innerHTML = laneMarkup(board, visible);
    loadCanvaCovers();
    for (const s of $$('.stack')) s.scrollTop = prev.get(s.dataset.col) || 0;
    updatePanCursor();
  }
}
function render() {
  if (!board && view !== 'archive') {
    view = 'archive';
    archiveState = { previous: 'board', scope: '', query: '' };
  }
  shell.classList.toggle('guest', !!guest());
  shell.classList.toggle('restricted', !!team?.me.scope);
  document.title = (view === 'archive' ? 'Archiv' : board.name) + ' – ProDo';
  paint(board?.theme ?? 0);
  renderNav();
  renderHeader();
  renderCanvas();
}
function closeMenu() {
  menu.hidden = true;
  menu.innerHTML = '';
  menuTarget = null;
}
function popup(target, actions, point, header) {
  menuTarget = target;
  menu.innerHTML = actions
    .filter(Boolean)
    .map(([k, label, fn, cls], i) => btn('action', k, label, 'option ' + (cls || ''), i))
    .join('');
  if (header) menu.prepend(header);
  menu.hidden = false;
  const r = target.getBoundingClientRect(),
    left = point ? point.clientX : r.left > innerWidth / 2 ? r.right - menu.offsetWidth : r.left,
    top = point ? point.clientY : r.bottom + 6;
  menu.style.left = Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, left)) + 'px';
  menu.style.top = Math.max(5, Math.min(innerHeight - menu.offsetHeight - 8, top)) + 'px';
  const choices = actions.filter(Boolean);
  for (const b of $$('button', menu))
    b.onclick = (e) => {
      e.stopPropagation();
      closeMenu();
      choices[Number(b.dataset.id)][2]();
    };
  $('button', menu).focus({ preventScroll: true });
}
document.addEventListener('pointerdown', (e) => {
  if (!menu.contains(e.target) && !menuTarget?.contains(e.target)) closeMenu();
});
window.addEventListener('resize', closeMenu);
canvas.addEventListener('scroll', closeMenu, true);
function cardContextMenu(e) {
  if (dialog.open || !board || dragging || pan) return;
  const target = e.target.closest('[data-act=card]');
  if (!target) return;
  const row = rows(board).find(({ c }) => c.id === target.dataset.id);
  if (!row || row.c.archived) return;
  e.preventDefault();
  const { b, col, c } = row;
  const actions = [
    ['Pencil', guest() ? 'Karte öffnen' : 'Bearbeiten', () => (isSimple(b) ? listItemPanel : cardPanel)(row)],
  ];
  if (!guest()) {
    const me = data.people[0].id;
    const mine = c.who.includes(me);
    const other = b.columns.find((k) => k.done !== col.done);
    actions.push(
      ['MoveRight', 'Verschieben …', () => moveCardPanel(row)],
      ['Copy', 'Duplizieren', () => change('Karte dupliziert', () => {
        const copy = structuredClone(c);
        copy.id = uid();
        copy.title = ('Kopie · ' + c.title).slice(0, 240).replace(/[\uD800-\uDBFF]$/, '');
        copy.comments = [];
        resetCanvaReview(copy);
        col.cards.splice(col.cards.indexOf(c) + 1, 0, copy);
      })],
      [mine ? 'User' : 'UserPlus', mine ? 'Meine Zuweisung entfernen' : 'Mir zuweisen',
        () => change('Zuständigkeit geändert', () => {
          c.who = mine ? c.who.filter((id) => id !== me) : [...c.who, me];
        })],
      other && [col.done ? 'Undo2' : 'CheckCircle2', col.done ? 'Wieder öffnen' : 'Als erledigt markieren',
        () => change(col.done ? 'Karte wieder geöffnet' : 'Karte erledigt', () => moveCard(b, c, col, other))],
      ['Archive', 'Archivieren', () => change('Karte archiviert', () => archiveCard(c)), 'archive-option'],
    );
  }
  if (!guest() || c.canva?.length) actions.push(['Palette', 'Canva-Designs', () => {
    (isSimple(b) ? listItemPanel : cardPanel)(row);
    $('.cv-add', dialog)?.click();
    if (!$('.card-tools', dialog) || guest()) $('.cv-section', dialog)?.scrollIntoView({ block: 'center' });
  }]);
  popup(target, actions, e.type === 'contextmenu' && e.button === 2 ? e : null);
}
canvas.addEventListener('contextmenu', cardContextMenu);
canvas.addEventListener('keydown', (e) => {
  if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) cardContextMenu(e);
});
$('#scrim').onclick = () => shell.classList.remove('show-nav');
document.addEventListener('click', (e) => {
  const target = e.target.closest('[data-act]');
  if (!target || !data) return;
  if (target === menuTarget) return closeMenu();
  const { act, id } = target.dataset;
  const col = board?.columns.find((x) => x.id === id);
  const p = data.projects.find((x) => x.id === id);
  if (collisions && ['profile', 'team', 'settings'].includes(act)) return conflictPanel();
  switch (act) {
    case 'update':
      updatePanel();
      break;
    case 'print':
      window.print();
      break;
    case 'connection':
      connectionPanel();
      break;
    case 'login':
      loginPanel(false);
      break;
    case 'signup':
      loginPanel(true);
      break;
    case 'access':
      accessPanel(id ? person(id) : null);
      break;
    case 'keys':
      keyPanel();
      break;
    case 'canva-settings':
      canvaSettings();
      break;
    case 'mcp':
      mcpPanel();
      break;
    case 'import-project':
      importPanel();
      break;
    case 'template':
      templatePanel();
      break;
    case 'ask':
      aiPanel();
      break;
    case 'account':
      profilePanel(data.people[0]);
      break;
    case 'collapse':
      shell.classList.toggle(narrow.matches ? 'show-nav' : 'compact');
      break;
    case 'fold':
      if (folded.has(id)) folded.delete(id);
      else folded.add(id);
      target.closest('.project').classList.toggle('folded');
      target.setAttribute('aria-expanded', !folded.has(id));
      break;
    case 'select':
      selectBoard(allBoards().find((b) => b.id === id));
      break;
    case 'view':
      selectBoard(board, id);
      break;
    case 'undo':
      if (undo) {
        data = JSON.parse(undo.before);
        const wasEmpty = !board;
        const b = allBoards().find((b) => b.id === undo.id) || allBoards()[0];
        undo = null;
        board = b;
        save();
        selectBoard(b, wasEmpty ? 'board' : view);
        notify('Änderung rückgängig gemacht');
      }
      break;
    case 'favorite':
      change(
        board.favorite ? 'Favorit entfernt' : 'Als Favorit markiert',
        () => (board.favorite = !board.favorite),
      );
      break;
    case 'team':
      team ? teamAdmin() : teamPanel();
      break;
    case 'profile':
      connectionPanel();
      break;
    case 'person':
      if (!team) profilePanel(data.people.find((p) => p.id === id));
      break;
    case 'archive':
      archivePanel();
      break;
    case 'archive-back':
      selectBoard(board, archiveState.previous);
      break;
    case 'restore':
      restoreArchived(id);
      break;
    case 'settings':
      settingsPanel();
      break;
    case 'search':
    case 'mine':
      findPanel(act === 'mine');
      break;
    case 'restore-board':
      restoreBoard(id);
      break;
    case 'restore-project':
      restoreProject(p);
      break;
    case 'delete-project':
      deleteProjectPanel(p);
      break;
    case 'rules':
      rulesPanel();
      break;
    case 'assist':
      aiPanel();
      break;
    case 'add':
      cardPanel({ b: board, col });
      break;
    case 'card':
      {
        const row = allRows().find((x) => x.c.id === id);
        if (row?.c.archived) archivedDetails(row);
        else if (row) (isSimple(row.b) ? listItemPanel : cardPanel)(row);
      }
      break;
    case 'list-person':
      assignListItem(target, id);
      break;
    case 'board-options': {
      const selected = allBoards().find((b) => b.id === id);
      if (!selected || guest()) return;
      popup(target, [
        ['Pencil', 'Board umbenennen', () => namePanel('Board', selected)],
        ['Archive', 'Archiv öffnen', () => archivePanel(selected.id)],
        ['Archive', 'Board archivieren', () => archiveBoardPanel(selected), 'project-archive-option'],
      ]);
      break;
    }
    case 'board-menu':
      popup(target, [
        ['Layers', 'Aus Vorlage erstellen', templatePanel],
        ['Pencil', 'Board umbenennen', () => namePanel('Board', board)],
        ['Palette', 'Hintergrund', themePanel],
        !isSimple(board) && ['Plus', 'Spalte hinzufügen', () => columnPanel()],
        isSimple(board) && ['Archive', 'Erledigte archivieren', archiveCompleted],
        ['Archive', 'Archiv öffnen', () => archivePanel(board.id)],
        ['Archive', 'Board archivieren', () => archiveBoardPanel(board), 'project-archive-option'],
      ]);
      break;
    case 'project-menu':
      popup(target, [
        ['Plus', 'Board erstellen', () => templatePanel(p)],
        activeBoards(p).length && ['Sparkles', 'Projektcheck', () => {
          if (projectFor(board) !== p) selectBoard(activeBoards(p)[0]);
          aiPanel('Prüfe das gesamte Projekt auf Engpässe, fehlende Schritte und Abhängigkeiten.', 'project');
        }],
        !team?.me.scope && activeBoards(p).length && ['Copy', 'Als Vorlage speichern', () => saveProjectTemplate(p)],
        ['Pencil', 'Projekt umbenennen', () => namePanel('Projekt', p)],
        canArchiveProject() && ['Archive', 'Projekt archivieren', () => archiveProjectPanel(p), 'project-archive-option'],
        canDeleteProject() && ['Trash2', 'Projekt löschen', () => deleteProjectPanel(p), 'danger'],
      ]);
      break;
    case 'project-add':
      newProjectMenu();
      break;
    case 'board-add':
      templatePanel(p);
      break;
    case 'col-add':
      columnPanel();
      break;
    case 'col-menu':
      columnMenu(target, col);
      break;
    case 'filter':
      filterPanel();
      break;
    case 'sort':
      sortMenu(target, col);
      break;
    case 'export':
      exportDocs();
      break;
  }
});
document.addEventListener('keydown', (e) => {
  if (dialog.open || !data || shell.hidden) return;
  if (e.key === 'Escape' && !menu.hidden) {
    menuTarget.focus();
    closeMenu();
    return;
  }
  if (e.target.closest?.('input,textarea,select,[contenteditable="true"]')) {
    if (e.key === 'Escape') e.target.blur();
    return;
  }
  if (!menu.hidden) {
    if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      const items = $$('button', menu);
      items[
        (items.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1) + items.length) %
          items.length
      ].focus();
      return;
    }
  }
  if (e.key === 'Escape') {
    shell.classList.remove('show-nav');
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    closeMenu();
    findPanel();
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && undo) {
    e.preventDefault();
    $('#toast [data-act="undo"]')?.click();
  }
  if (!guest() && view !== 'archive' && e.key === 'n' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    isSimple(board) ? $('#quick-title')?.focus() : cardPanel({ b: board, col: board.columns[0] });
  }
});
// Use native touch scrolling. Pointer capture keeps mouse panning active outside the board.
let pan;
function updatePanCursor() {
  canvas.classList.toggle(
    'can-pan',
    canvas.classList.contains('board') && canvas.scrollWidth > canvas.clientWidth + 1,
  );
}
new ResizeObserver(updatePanCursor).observe(canvas);
function endPan(e) {
  if (!pan || (e?.pointerId != null && pan.id !== e.pointerId)) return;
  const { id, area } = pan;
  pan = null;
  area.classList.remove('panning');
  if (area.hasPointerCapture(id)) area.releasePointerCapture(id);
}
function enableBoardPan(canvas, signal) {
  function watch(name, handle) {
    canvas.addEventListener(name, handle, { signal });
  }
  watch('pointerdown', (e) => {
    if (
      !e.isPrimary ||
      e.button !== 0 ||
      e.pointerType === 'touch' ||
      dragging ||
      pan ||
      !canvas.classList.contains('can-pan')
    )
      return;
    if (e.target.closest('button, a, input, select, textarea, [contenteditable], [draggable=true]')) return;
    // Keep the native scrollbar usable, including vertical bars within each lane.
    const area = e.target.closest('.stack') || canvas;
    const r = area.getBoundingClientRect();
    if (e.clientY >= r.top + area.clientHeight || e.clientX >= r.left + area.clientWidth) return;
    e.preventDefault();
    pan = { area: canvas, id: e.pointerId, x: e.clientX, scroll: canvas.scrollLeft };
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('panning');
  });
  watch('pointermove', (e) => {
    if (!pan || e.pointerId !== pan.id) return;
    if (!(e.buttons & 1)) return endPan(e);
    canvas.scrollLeft = pan.scroll + pan.x - e.clientX;
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) watch(name, endPan);
}
enableBoardPan(canvas);
window.addEventListener('blur', endPan);
let dragging, holder;
function cleanDrag() {
  $('.dragging')?.classList.remove('dragging');
  holder?.remove();
  holder = null;
  dragging = null;
}
canvas.addEventListener('dragstart', (e) => {
  const node = e.target.closest('.task');
  if (guest()) {
    e.preventDefault();
    return;
  }
  if (!node) return;
  dragging = rows(board).find((x) => x.c.id === node.dataset.id);
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', dragging.c.title);
  holder = document.createElement('div');
  holder.className = 'slot';
  requestAnimationFrame(() => {
    if (dragging) node.classList.add('dragging');
  });
});
canvas.addEventListener('dragover', (e) => {
  const lane = e.target.closest('.lane');
  if (!dragging || !lane) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  const stack = $('.stack', lane);
  const next =
    $$('.task:not(.dragging)', stack).find((n) => {
      const r = n.getBoundingClientRect();
      return e.clientY < r.top + r.height / 2;
    }) || $('.new-card', stack);
  if (holder.nextElementSibling !== next) stack.insertBefore(holder, next);
  const r = stack.getBoundingClientRect();
  if (e.clientY > r.bottom - 32) stack.scrollTop += 12;
  if (e.clientY < r.top + 28) stack.scrollTop -= 12;
  if (e.clientX > innerWidth - 45) canvas.scrollLeft += 16;
  if (e.clientX < canvas.getBoundingClientRect().left + 40) canvas.scrollLeft -= 16;
});
canvas.addEventListener('drop', (e) => {
  if (!dragging || !holder.parentNode) return;
  e.preventDefault();
  const to = board.columns.find((x) => x.id === holder.parentNode.dataset.col);
  const before = to.cards.find((c) => c.id === holder.nextElementSibling?.dataset.id);
  const { b, col, c } = dragging;
  cleanDrag();
  if (col === to && sortKey(b, col) !== 'manual') {
    const active = orderedCards(b, col, (card) => !card.archived);
    const from = active.indexOf(c);
    if (before === c || active.slice(from + 1).find(visible) === before) return;
    change('Spalte manuell sortiert', () => {
      active.splice(from, 1);
      active.splice(before ? active.indexOf(before) : active.length, 0, c);
      let i = 0;
      col.cards = col.cards.map((card) => card.archived ? card : active[i++]);
      setCardSort(b, col, 'manual');
    });
    return;
  }
  change('Karte verschoben', () => moveCard(b, c, col, to, before));
});
document.addEventListener('dragend', cleanDrag);
document.addEventListener('DOMContentLoaded', async () => {
  try {
    if (hosted) return await startHosted();
    const saved = await openWorkspace();
    const existing = saved.data ? JSON.parse(saved.data) : null;
    vault =
      existing?.schema === 2
        ? existing
        : { schema: 2, local: existing || demo(), team: null, active: 'local' };
    team = vault.active === 'team' ? vault.team : null;
    await restoreTeamLogin(vault.team);
    data = team ? team.workspace : vault.local;
    revision = saved.revision;
    board =
      allBoards().find((b) => b.id === localStorage.getItem('prodo.last.' + data.people[0].id)) ||
      allBoards().find((b) => b.id === vault.board) ||
      allBoards()[0];
    data.projects.filter((p) => !p.boards.includes(board)).forEach((p) => folded.add(p.id));
    if (!existing || existing.schema !== 2) save(false);
    shell.hidden = false;
    render();
    connectSaved();
    if (invoke) setTimeout(checkVersion, 1800);
  } catch (e) {
    failed(e);
  }
});
