'use strict';
const uid = () => crypto.randomUUID();
const day = (delta = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + delta);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};
const themes = [
  ['Flieder', '#c4acf9', '#ffd5d1', '#b2d8ff', '#8465e9'],
  ['Aprikose', '#ffb1a2', '#f9e3a9', '#f6bcd4', '#ed8569'],
  ['Lagune', '#83e0d1', '#b8e4ff', '#c6f0bb', '#26ada8'],
  ['Dämmerung', '#eda5db', '#ffddbe', '#c8bcfc', '#e46cab'],
  ['Gletscher', '#8eb8ff', '#c4f4f3', '#b7bafa', '#4281e5'],
  ['Salbei', '#a8d7a4', '#ffebc5', '#ade2d6', '#78aa78'],
];
const statusColors = ['#9294a6', '#5689f4', '#f2a94c', '#34b58a', '#a677ef', '#e880a6'];
const labels = {
  Design: ['#f0e9ff', '#7650b6'],
  Content: ['#ffecdf', '#ae5a26'],
  Entwicklung: ['#e5f1ff', '#3168b4'],
  Konzept: ['#dff6ee', '#217c64'],
  Feedback: ['#fce5f0', '#ad487f'],
  SEO: ['#fff1c8', '#8e661d'],
  Organisation: ['#e9ecf4', '#536282'],
};
function projectLabels(p) {
  if (!Array.isArray(p?.customLabels)) return [];
  return p.customLabels.filter((l) => typeof l?.name === 'string' && l.name.trim() &&
    typeof l.color === 'string' && /^#[0-9a-f]{6}$/i.test(l.color));
}
function labelNames(p) {
  return [...Object.keys(labels), ...projectLabels(p).map(l => l.name)];
}
function column(name, color, done = false) {
  return { id: uid(), name, color, done, cards: [] };
}
function newBoard(name, theme, layout = 'kanban') {
  return {
    id: uid(),
    name,
    theme,
    layout,
    favorite: false,
    rules: [],
    columns:
      layout === 'kanban'
        ? [column('Offen', 0), column('In Arbeit', 1), column('In Prüfung', 2), column('Erledigt', 3, true)]
        : [column('Offen', 0), column('Erledigt', 3, true)],
  };
}
function card(
  title,
  label = '',
  who = [],
  due = null,
  description = '',
  image = '',
  items = [],
  result = '',
) {
  return {
    id: uid(),
    title,
    label,
    who,
    due,
    description,
    image,
    result,
    comments: [],
    items: items.map((x) => ({ text: x.replace(/^\+/, ''), done: x.startsWith('+') })),
    archived: false,
    completed: '',
  };
}
function demo() {
  const people = ['Nikolas', 'Jana Winter', 'Leon Berg', 'Mira Kraft'].map((name, i) => ({
    name,
    id: uid(),
    photo: 'assets/p' + (i + 1) + '.jpg',
  }));
  const [n, j, l, m] = people.map((x) => x.id);
  const site = newBoard('Website Relaunch', 0),
    brand = newBoard('Brand Design', 1),
    editorial = newBoard('Redaktionsplan', 2);
  const fest = newBoard('Programm', 3),
    team = newBoard('Teamplanung', 4);
  const [todo, active, review, done] = site.columns;
  todo.cards.push(
    card(
      'Bildauswahl für die Startseite',
      'Content',
      [j, n],
      day(4),
      'Drei ruhige Motive für den Einstieg auswählen. Beim mobilen Ausschnitt soll der Horizont sichtbar bleiben.',
      'assets/berglicht.jpg',
    ),
    card(
      'SEO-Titel und Beschreibungen',
      'SEO',
      [l],
      day(2),
      'Für jede Seite einen Titel und eine kurze Beschreibung verfassen.',
      '',
      ['+Startseite', 'Projekte', 'Studio', 'Kontakt'],
    ),
    card(
      'FAQ für den Launch sammeln',
      'Konzept',
      [m],
      null,
      'Offene Fragen aus den letzten Kundengesprächen zusammentragen.',
    ),
  );
  todo.cards[0].comments.push(
    { author: j, text: 'Das warme Licht passt gut zur neuen Farbwelt.' },
    { author: n, text: 'Lass uns auch einen Hochformat-Ausschnitt testen.' },
  );
  active.cards.push(
    card(
      'Mobile Navigation umsetzen',
      'Entwicklung',
      [n],
      day(0),
      'Menü auf schmalen Bildschirmen mit Tastatur und Touch testen.',
      '',
      [
        '+Menü öffnen und schließen',
        '+Fokus im Menü halten',
        '+Aktive Seite kennzeichnen',
        'Auf dem Smartphone testen',
        'Tastatur prüfen',
      ],
    ),
    card(
      'Key Visual gestalten',
      'Design',
      [m, j],
      day(5),
      'Das neue Motiv für die Kampagne in drei Formaten ausarbeiten.',
      'assets/forma.svg',
    ),
    card(
      'Texte für die Über-uns-Seite',
      'Content',
      [j],
      day(7),
      'Ein kurzes Porträt und die Geschichte des Studios ergänzen.',
    ),
  );
  active.cards[1].comments.push({ author: m, text: 'Die weiche Kante rechts gefällt mir am besten.' });
  review.cards.push(
    card(
      'Startseite abstimmen',
      'Feedback',
      [n, m],
      day(1),
      'Abstände, Typografie und die Bildauswahl gemeinsam durchgehen.',
    ),
    card(
      'Farbwelt & Typografie',
      'Design',
      [m],
      day(3),
      'Kontraste auf kleinen Displays prüfen.',
      'assets/type.svg',
      ['+Farben', '+Schriftgrößen', 'Kontraste'],
    ),
  );
  review.cards[0].comments.push(
    { author: m, text: 'Die Vorschau ist fertig.' },
    { author: j, text: 'Alle Texte sind eingepflegt.' },
    { author: n, text: 'Ich prüfe die Abstände auf dem Tablet.' },
  );
  done.cards.push(
    card(
      'Sitemap finalisieren',
      'Konzept',
      [n, l],
      day(-2),
      'Seitenstruktur für die erste Version festlegen.',
      '',
      ['+Hauptseiten', '+Unterseiten', '+Freigabe'],
      'Die Navigation umfasst Projekte, Studio und Kontakt. Das Logo führt zur Startseite.',
    ),
    card(
      'Projekt-Kickoff',
      'Organisation',
      [j],
      day(-5),
      'Ziele und Verantwortlichkeiten im Team besprechen.',
      '',
      [],
      'Zum Launch zeigen wir drei Referenzprojekte. Jana übernimmt die Texte, Mira die Gestaltung und Nikolas die mobile Navigation.',
    ),
  );
  done.cards.forEach((c) => (c.completed = c.due));
  done.cards[1].milestone=true;
  done.cards[0].start=day(-4);
  active.cards[0].start=day(-3);
  active.cards[1].start=day(-1);
  active.cards[2].start=day(1);
  review.cards[1].start=day(-1);
  todo.cards[1].start=day(1);
  brand.columns[0].cards.push(
    card(
      'Wortmarke verfeinern',
      'Design',
      [m],
      day(1),
      'Laufweite und Abstände in kleinen Größen prüfen.',
      'assets/type.svg',
    ),
  );
  brand.columns[1].cards.push(
    card(
      'Bildsprache festlegen',
      'Konzept',
      [n],
      day(3),
      'Inspiration für die Kampagne sammeln.',
      'assets/berglicht.jpg',
    ),
  );
  editorial.columns[0].cards.push(card('Themen für Januar', 'Content', [j], day(8)));
  editorial.columns[2].cards.push(card('Newsletter freigeben', 'Feedback', [n], day(1)));
  fest.columns[1].cards.push(
    card('Workshop am Samstag', 'Organisation', [n], day(6), 'Raum, Technik und Material organisieren.'),
  );
  team.columns[0].cards.push(card('Einsatzplan abstimmen', 'Organisation', [l, j], day(3)));
  return {
    schema: 1,
    people,
    projects: [
      { id: uid(), name: 'Studio Nord', boards: [site, brand, editorial] },
      { id: uid(), name: 'Kulturfestival', boards: [fest, team] },
    ],
  };
}
function activeProjects(workspace = data) {
  return workspace.projects.filter((p) => !p.archived);
}
function activeBoards(project) {
  return project.boards.filter((b) => !b.archived);
}
function allBoards() {
  return activeProjects().flatMap(activeBoards);
}
function projectFor(b) {
  return data.projects.find((p) => p.boards.includes(b));
}
function rows(b) {
  return b.columns.flatMap((col) => col.cards.map((c) => ({ b, col, c })));
}
function allRows() {
  return allBoards().flatMap(rows);
}
function pending(b) {
  return rows(b).filter((x) => !x.col.done && !x.c.archived);
}
function person(id) {
  return data.people.find((p) => p.id === id) || { id, name: 'Ehemaliges Mitglied' };
}
function assigned() {
  return allBoards()
    .flatMap(pending)
    .filter(({ c }) => c.who.includes(data.people[0].id));
}
function dueOrder(a, b) {
  return Number(!a.due) - Number(!b.due) || (a.due || '').localeCompare(b.due || '');
}
const cardSorts = {
  due: { name: 'Nach Fälligkeit', icon: 'Calendar', compare: dueOrder },
  title: { name: 'Titel A–Z', icon: 'ArrowDownAZ', compare: (a, b) => a.title.localeCompare(b.title, 'de') },
  label: {
    name: 'Nach Label',
    icon: 'Tag',
    compare: (a, b) => Number(!a.label) - Number(!b.label) || (a.label || '').localeCompare(b.label || '', 'de'),
  },
  manual: { name: 'Manuell', icon: 'GripVertical' },
};
function sortKey(b, col) {
  for (const key of [col?.sortBy, b.sortBy])
    if (typeof key === 'string' && Object.hasOwn(cardSorts, key)) return key;
  return 'manual';
}
function setCardSort(b, col, key) {
  if (col) {
    if (key === sortKey(b)) delete col.sortBy;
    else col.sortBy = key;
    return;
  }
  if (key === 'manual') delete b.sortBy;
  else b.sortBy = key;
  for (const lane of b.columns) if (lane.sortBy === key) delete lane.sortBy;
}
// Sorting is a view over the saved manual order, including for newly synced cards.
function orderedCards(b, col, include) {
  const cards = col.cards.filter(include);
  const compare = cardSorts[sortKey(b, col)].compare;
  return compare ? cards.sort(compare) : cards;
}
function orderedRows(b, include) {
  return b.columns.flatMap((col) => orderedCards(b, col, include).map((c) => ({ b, col, c })));
}
function moveCard(b, c, from, to, before = null) {
  if (before === c) return;
  from.cards.splice(from.cards.indexOf(c), 1);
  to.cards.splice(before ? to.cards.indexOf(before) : to.cards.length, 0, c);
  if (from === to) return;
  onEntry(b, c, to);
}
function onEntry(b, c, to) {
  c.completed = to.done ? c.completed || day() : '';
}
// Native and web clients store separate local copies.
const invoke = window.__TAURI__?.core.invoke;
const hosted = !invoke && ['http:', 'https:'].includes(location.protocol);
let inDemo = false;
let workspaceKey = 'local';
let webDB,
  revision = 0,
  queue = Promise.resolve(),
  blocked = false;
async function openWorkspace(accountId) {
  if (invoke) return invoke('read_workspace');
  webDB ??= await new Promise((ok, fail) => {
    const req = indexedDB.open('prodo.preview', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('workspaces');
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });
  const read = key => new Promise((ok, fail) => {
    const req = webDB.transaction('workspaces').objectStore('workspaces').get(key);
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });
  workspaceKey = accountId ? 'team.' + accountId : 'local';
  const saved = await read(workspaceKey);
  if (saved) return saved;
  // Keep the old merge base for offline changes from versions with one shared browser slot.
  if (accountId) {
    const legacy = await read('local');
    const cache = legacy?.data && JSON.parse(legacy.data).team;
    if (cache?.url === location.origin && cache.me.id === accountId) {
      workspaceKey = 'local';
      return legacy;
    }
  }
  return { data: null, revision: 0 };
}
function persist(payload) {
  if (invoke) return invoke('write_workspace', { revision, data: payload });
  return new Promise((ok, fail) => {
    const tx = webDB.transaction('workspaces', 'readwrite');
    const table = tx.objectStore('workspaces');
    const read = table.get(workspaceKey);
    read.onsuccess = () => {
      if ((read.result?.revision || 0) !== revision) return tx.abort();
      table.put({ data: payload, revision: revision + 1 }, workspaceKey);
    };
    tx.oncomplete = () => ok(revision + 1);
    tx.onabort = () => fail(tx.error || Error('Versionskonflikt'));
  });
}
function failed(e) {
  blocked = true;
  console.error(e);
  const box = document.querySelector('#error');
  box.hidden = false;
  box.textContent =
    'Lokaler Speicher nicht verfügbar oder eine andere Instanz hat Änderungen gespeichert. Änderungen hier sind ungesichert. Bitte Entwurf kopieren und ProDo neu öffnen.';
}
function save(edit = true) {
  if (inDemo) return;
  remember();
  const payload = JSON.stringify(vault);
  if (edit && team) {
    setStatus(session ? 'Ausstehend' : 'Offline');
    scheduleSync();
  }
  queue = queue
    .then(async () => {
      if (!blocked) revision = await persist(payload);
    })
    .catch(failed);
}
