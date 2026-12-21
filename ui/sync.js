'use strict';
// A workspace keeps the last accepted versions separately from the editable copy.
// Only changed entities are sent. Remote snapshots never contain local projects.
let vault,
  team,
  session = '',
  socket,
  syncTimer,
  busy = false,
  again = false,
  statusText = 'Lokal',
  statusDetail = '',
  loginReason = '',
  collisions = null;
const uuidPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;
const canonical = (value) =>
  JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );
function pack(workspace, base = []) {
  const result = [],
    versions = new Map(base.map((o) => [o.id, o.rev]));
  function visit(list, kind, parent, project, child, next) {
    list.forEach((v, pos) => {
      const { id, ...body } = v;
      if (child) delete body[child];
      result.push({
        id,
        kind,
        project: project || id,
        parent: parent || id,
        body,
        pos,
        rev: versions.get(id) || 0,
      });
      if (child)
        visit(
          v[child],
          next,
          id,
          project || id,
          ...(next === 'board' ? ['columns', 'column'] : next === 'column' ? ['cards', 'card'] : []),
        );
    });
  }
  visit(workspace.projects, 'project', null, null, 'boards', 'board');
  return result;
}
function unpack(entries, people) {
  const objects = new Map(),
    projects = [];
  for (const e of entries) {
    if (!uuidPattern.test(e.id) || !uuidPattern.test(e.parent) || !uuidPattern.test(e.project))
      throw Error('Ungültige Server-ID');
    const v = { ...e.body, id: e.id };
    if (e.kind === 'card' && v.canva !== undefined &&
        (!Array.isArray(v.canva) || v.canva.some(d=>typeof d?.title !== 'string' || typeof d.url !== 'string')))
      throw Error('Ungültige Canva-Verknüpfung');
    if (e.kind === 'project') v.boards = [];
    if (e.kind === 'board') v.columns = [];
    if (e.kind === 'column') v.cards = [];
    objects.set(e.id, v);
  }
  for (const e of entries.slice().sort((a, b) => a.pos - b.pos || a.id.localeCompare(b.id))) {
    const v = objects.get(e.id);
    if (e.kind === 'project') projects.push(v);
    else objects.get(e.parent)[{ board: 'boards', column: 'columns', card: 'cards' }[e.kind]].push(v);
  }
  if (!projects.length || !people.length || people.some((p) => !uuidPattern.test(p.id)))
    throw Error('Kein Projektzugriff');
  return { schema: 1, projects, people };
}
const sameEntry = (a, b) =>
  a === b ||
  !!(a && b && a.pos === b.pos && a.parent === b.parent && canonical(a.body) === canonical(b.body));
function compare(base, next) {
  const prev = new Map(base.map((x) => [x.id, x]));
  const edits = [];
  for (const entry of next) {
    if (!sameEntry(prev.get(entry.id), entry)) edits.push({ ...entry, rev: prev.get(entry.id)?.rev || 0 });
    prev.delete(entry.id);
  }
  for (const entry of prev.values()) edits.push({ ...entry, deleted: true });
  return edits;
}
function reconcile(base, local, remote, choices = {}) {
  const output = new Map(remote.map((e) => [e.id, e]));
  const original = new Map(base.map((e) => [e.id, e])),
    conflicts = [];
  // A deleted project must be resolved as a whole. Restoring just a changed
  // card would leave the rest of the board and its dependencies missing.
  const removed = new Set(base.filter((e) => e.kind === 'project' && !output.has(e.id)).map((e) => e.id));
  const handled = new Set();
  for (const edit of compare(base, local)) {
    if (removed.has(edit.project)) {
      if (handled.has(edit.project)) continue;
      handled.add(edit.project);
      const mine = local.find((e) => e.id === edit.project);
      if (!mine) continue;
      if (!choices[edit.project]) conflicts.push({ id: edit.project, mine, project: true });
      else if (choices[edit.project] === 'local') {
        for (const entry of local) {
          if (entry.project === edit.project) output.set(entry.id, { ...entry, rev: 0 });
        }
      }
      continue;
    }
    const old = original.get(edit.id),
      other = output.get(edit.id),
      mine = edit.deleted ? undefined : edit;
    if (sameEntry(mine, other)) continue;
    if (!sameEntry(old, other)) {
      if (!choices[edit.id]) {
        conflicts.push({ id: edit.id, mine, other });
        continue;
      }
      if (choices[edit.id] === 'remote') continue;
    }
    if (!mine) output.delete(edit.id);
    else output.set(edit.id, { ...edit, rev: other?.rev || 0 });
  }
  // Recover a still-needed parent if a simultaneous edit removed an empty column.
  for (const e of output.values()) {
    if (!output.has(e.parent)) {
      const parent = local.find((x) => x.id === e.parent) || remote.find((x) => x.id === e.parent);
      if (parent) output.set(parent.id, parent);
    }
  }
  return { conflicts, items: [...output.values()] };
}
function guest() {
  return team?.me.role === 'guest';
}
function serverURL(raw) {
  const url = new URL(raw.trim());
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/' ||
    !(
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname))
    )
  )
    throw Error('HTTPS-Adresse oder localhost erforderlich.');
  return url.origin;
}
async function request(path, body, url = team?.url, token = session) {
  const h = {};
  if (token) h.Authorization = 'Bearer ' + token;
  if (body) h['Content-Type'] = 'application/json';
  const res = await fetch(serverURL(url) + '/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: h,
    redirect: 'error',
    credentials: 'omit',
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(path === 'provider' ? 80000 : 30000),
  });
  const result = await res.json().catch(() => ({}));
  if (!res.ok)
    throw Object.assign(Error(result.error || 'Serverfehler ' + res.status), { status: res.status });
  return result;
}
function desktopSession(action, cache, token) {
  return invoke('team_session', { action, url: serverURL(cache.url), id: cache.me.id, token });
}
async function restoreTeamLogin(cache) {
  if (!cache) return;
  try {
    const saved = JSON.parse(sessionStorage.getItem('prodo.session') || 'null');
    if (saved?.url === cache.url && saved.id === cache.me.id && saved.token) {
      session = saved.token;
      return;
    }
  } catch {}
  if (!invoke || !cache.rememberLogin) return;
  try {
    session = (await desktopSession('read', cache)) || '';
  } catch {
    loginReason = 'Gespeicherte Anmeldung nicht verfügbar. Bitte die Schlüsselverwaltung entsperren oder erneut anmelden.';
  }
}
function setStatus(text, detail = '') {
  if (team && !session) {
    text = 'Neu anmelden';
    detail = loginReason || 'Auf diesem Gerät ist keine aktive Sitzung vorhanden. Deine Teamkopie ist lokal verfügbar.';
  }
  statusText = text;
  statusDetail = detail;
  const info = $('#sync-detail');
  if (info) info.textContent = [text, detail].filter(Boolean).join(' · ');
  const badge = $('#connection');
  if (badge) {
    badge.textContent = text;
    badge.title = detail || text;
    badge.className = ['Lokal', 'Synchronisiert'].includes(text) ? 'ok' : 'pending';
  }
}
function remember() {
  if (team) team.workspace = data;
  else vault.local = data;
  vault.active = team ? 'team' : 'local';
  vault.board = board?.id;
  if (board) localStorage.setItem('prodo.last.' + data.people[0].id, board.id);
}
function stopSocket() {
  if (socket) {
    socket.onclose = null;
    socket.close();
    socket = null;
  }
  clearTimeout(syncTimer);
  again = false;
}
function connectSocket() {
  if (socket || !team || !session) return;
  try {
    const ws = new WebSocket(team.url.replace(/^http/, 'ws') + '/api/events');
    socket = ws;
    ws.onopen = () => ws.send(session);
    ws.onmessage = () => scheduleSync(50);
    ws.onclose = () => {
      if (socket === ws) socket = null;
    };
  } catch {
    socket = null;
  }
}
function switchWorkspace(t) {
  stopSocket();
  clearChats();
  collisions = null;
  undo = null;
  team = t;
  view = 'board';
  filter = {};
  data = team ? team.workspace : vault.local;
  board =
    allBoards().find((b) => b.id === localStorage.getItem('prodo.last.' + data.people[0].id)) ||
    allBoards()[0];
  folded.clear();
  dialog.close();
  $('#toast').hidden = true;
  setStatus(team ? (session ? 'Abgleich …' : 'Offline') : 'Lokal');
  save(false);
  render();
  scheduleSync();
  setTimeout(localTimers, 0);
}
function scheduleSync(delay = 300) {
  clearTimeout(syncTimer);
  if (team && session && !collisions && !blocked) syncTimer = setTimeout(syncNow, delay);
}
function connectSaved() {
  if (!team) return;
  setStatus(session ? 'Abgleich …' : 'Offline');
  scheduleSync(10);
}
function syncNow() {
  if (busy) {
    again = true;
    return;
  }
  if (!team || !session || blocked || collisions) return;
  if (dialog.open || dragging || pan || !menu.hidden) {
    scheduleSync(1100);
    return;
  }
  busy = true;
  const current = team, currentSession = session;
  (async () => {
    connectSocket();
    const snapshot = await request('sync?since=' + team.tick);
    if (current !== team || currentSession !== session || dialog.open || dragging || pan || !menu.hidden) {
      again = true;
      return;
    }
    if (snapshot.items) {
      if (snapshot.me.id !== team.me.id) throw Error('Falscher Zugang');
      const remote = pack(unpack(snapshot.items, snapshot.people), snapshot.items);
      const local = pack(data, team.base);
      const revoked = team.me.scope !== snapshot.me.scope || team.me.role !== snapshot.me.role;
      const merged = revoked ? { items: remote, conflicts: [] } : reconcile(team.base, local, remote);
      if (merged.conflicts.length) {
        collisions = { base: team.base, local, remote, snapshot, conflicts: merged.conflicts };
        setStatus('Konflikt lösen');
        conflictPanel();
        return;
      }
      adopt(merged.items, remote, snapshot, revoked);
    }
    const edits = compare(team.base, pack(data, team.base));
    if (edits.length && !guest()) {
      setStatus('Abgleich …');
      const sent = structuredClone(pack(data, team.base));
      const reply = await request('sync', edits);
      if (team !== current || currentSession !== session) return;
      const ids = new Set(edits.map((x) => x.id));
      for (const row of sent) if (ids.has(row.id)) row.rev = reply.tick;
      team.base = sent;
      // Preserve current tick if another client committed since our last GET.
      if (reply.tick === team.tick + 1) team.tick = reply.tick;
      else again = true;
      save(false);
      if (compare(sent, pack(data)).length) again = true;
    }
    setStatus(again ? 'Abgleich …' : 'Synchronisiert');
  })()
    .catch((err) => {
      if (current !== team || currentSession !== session) return;
      if (err.status === 401) {
        if (hosted) return lockWebSession();
        clearChats();
        loginReason = 'Die Sitzung ist abgelaufen oder wurde beendet. Bitte erneut anmelden.';
        if (invoke && team.rememberLogin) desktopSession('forget', team).catch(() => {});
        session = '';
        sessionStorage.removeItem('prodo.session');
        stopSocket();
        setStatus('Neu anmelden');
      } else if (err.status === 409) {
        again = true;
      } else if (err.status) {
        setStatus('Sync-Fehler', err.message);
        notify(err.message);
      } else if (err.name === 'TimeoutError' || err instanceof TypeError || !navigator.onLine) {
        setStatus('Offline', !navigator.onLine ? 'Keine Netzwerkverbindung.' :
          err.name === 'TimeoutError' ? 'Der Server antwortet nicht rechtzeitig.' :
          'Teamserver nicht erreichbar. Netzwerk und Proxy prüfen. ProDo versucht es erneut.');
      } else {
        setStatus('Sync-Fehler', err.message);
      }
    })
    .finally(() => {
      busy = false;
      if (team && session && !collisions) scheduleSync(again ? 120 : 15000);
      again = false;
    });
}
function adopt(items, base, snapshot, revoked = false) {
  const old = board?.id;
  if (revoked) {
    clearListDrafts();
    clearChats(chatOwner());
  }
  const workspace = unpack(structuredClone(items), snapshot.people);
  team.base = structuredClone(base);
  team.tick = snapshot.tick;
  team.me = snapshot.me;
  data = workspace;
  board = allBoards().find((b) => b.id === old) || allBoards()[0];
  if (old !== board?.id) {
    filter = {};
    if (board) folded.delete(projectFor(board).id);
    if (!old || view !== 'archive') view = 'board';
  }
  if (revoked) {
    filter = {};
    notify('Berechtigungen aktualisiert');
  }
  undo = null;
  $('#toast [data-act="undo"]')?.remove();
  save(false);
  render();
}
function conflictPanel() {
  const { base, local, remote, snapshot, conflicts } = collisions;
  const line = (v) =>
    esc(
      v
        ? [v.body.title || v.body.name, v.body.description, v.body.result, v.body.due]
            .filter(Boolean)
            .join(' · ')
            .slice(0, 250)
        : 'Entfernt',
    );
  panel(
    'Änderungen vergleichen',
    `<p class="hint">Beide Seiten haben denselben Eintrag geändert. Wähle die Version, die erhalten bleiben soll.</p>
    ${conflicts
      .map(
        ({ id, mine, other, project }) => `<div class="inset">
      ${project ? '<p>Das Projekt wurde im Team gelöscht. Mit „Dieses Gerät“ stellst du das gesamte Projekt einschließlich deiner Änderungen wieder her.</p>' : ''}
      <label class="tick"><input required type="radio" name="${id}" value="remote">Team · ${line(other)}</label>
      <label class="tick"><input required type="radio" name="${id}" value="local">Dieses Gerät · ${line(mine)}</label>
      <details><summary>Geänderte Felder</summary>${conflictFields(mine, other, local, remote)}</details>
      </div>`,
      )
      .join('')}`,
    'Auswahl übernehmen',
    (fd) => {
      const merged = reconcile(base, local, remote, Object.fromEntries(fd));
      collisions = null;
      dialog.close();
      adopt(merged.items, remote, snapshot);
      setStatus('Abgleich …');
      scheduleSync();
    },
  );
}
function conflictFields(mine, other, local, remote) {
  if (!mine || !other) return '';
  const describe = (e, arr) => ({
    ...e.body,
    Spalte: arr.find((r) => r.id === e.parent)?.body.name,
    Position: e.pos + 1,
  });
  const a = describe(mine, local),
    b = describe(other, remote);
  const show = (x) =>
    esc(typeof x === 'string' && x.startsWith('data:') ? 'Bild' : JSON.stringify(x)?.slice(0, 300));
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((k) => canonical(a[k]) !== canonical(b[k]))
    .map((k) => `<p>${esc(k)} · Team ${show(b[k])} / Lokal ${show(a[k])}</p>`)
    .join('');
}
window.addEventListener('online', () => scheduleSync(0));
window.addEventListener('offline', () => {
  if (team) setStatus('Offline', 'Keine Netzwerkverbindung.');
});
dialog.addEventListener('close', () => scheduleSync(100));
