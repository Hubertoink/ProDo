const test = require('node:test');
const assert = require('node:assert/strict');
const url = process.env.PRODO_TEST_URL;
const password = process.env.PRODO_TEST_PASSWORD;
async function api(path, token, body, status = 200) {
  const res = await fetch(url + '/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (token || '') },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  assert.equal(res.status, status, path + ' ' + JSON.stringify(data.error));
  return data;
}
test('PostgreSQL, Rollen, Revisionen, Dateien und Zugriffssperren', { skip: !url }, async () => {
  assert(password && process.env.PRODO_SETUP_TOKEN);
  const credentials = { login: 'owner', password };
  let root = await fetch(url + '/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(credentials),
  });
  const setup = { ...credentials, code: process.env.PRODO_SETUP_TOKEN, name: 'Test Admin' };
  if (!root.ok) {
    assert.equal(root.status, 401);
    await api('register', null, { ...setup, code: crypto.randomUUID() }, 403);
  }
  const { token } = root.ok ? await root.json() : await api('register', null, setup);
  await api('register', null, { ...setup, login: crypto.randomUUID() }, 403);
  const data = await api('sync', token);
  const project = data.items.find((x) => x.kind === 'project').id;
  const col = data.items.find((x) => x.kind === 'column' && x.project === project);
  const board = data.items.find((x) => x.id === col.parent);
  await api('sync', token, [{ ...board, body: { ...board.body, layout: 'unknown' } }], 400);
  await api('sync', token, [{ ...board, body: { ...board.body, archived: 'yes' } }], 400);
  const listId = crypto.randomUUID();
  await api(
    'sync',
    token,
    [
      { ...board, id: listId, rev: 0, body: { ...board.body, layout: 'todo' } },
      { ...col, id: crypto.randomUUID(), parent: listId, rev: 0 },
    ],
    400,
  );
  const memberInvite = await api('invite', token, { role: 'member', scope: project });
  const member = await api('register', null, {
    login: crypto.randomUUID(),
    password,
    code: memberInvite.code,
    name: 'Test Mitglied',
  });
  await api(
    'register',
    null,
    { login: crypto.randomUUID(), password, code: memberInvite.code, name: 'Test Zweitnutzung' },
    403,
  );
  const guestInvite = await api('invite', token, { role: 'guest', scope: project });
  const guest = await api('register', null, {
    login: crypto.randomUUID(),
    password,
    code: guestInvite.code,
    name: 'Test Gast',
  });
  const currentProject = data.items.find((x) => x.id === project);
  await api('sync', member.token, [{ ...currentProject, body: { ...currentProject.body, archived: true } }], 403);
  const added = crypto.randomUUID(), boardId = crypto.randomUUID();
  await api('sync', token, [
    { ...currentProject, id: added, parent: added, project: added, pos: 1, rev: 0 },
    { ...board, id: boardId, parent: added, project: added, rev: 0 },
    { ...col, id: crypto.randomUUID(), parent: boardId, project: added, rev: 0 },
  ]);
  const { tick } = await api('sync', token);
  await api('project/delete', guest.token, { id: added, tick }, 403);
  await api('project/delete', member.token, { id: added, tick }, 403);
  await api('project/delete', token, { id: project, tick }, 403);
  await api('project/delete', token, { id: added, tick: tick - 1 }, 409);
  await api('project/delete', token, { id: added, tick });
  assert(!(await api('sync', token)).items.some((item) => item.project === added));
  const initial = await api('openai-key', token);
  const storage = { canStore: !!process.env.PRODO_PROVIDER_KEY, saved: false };
  assert.deepEqual(initial, { ...storage, configured: false, personal: false, model: 'gpt-6.3-astra' });
  await api('openai-key', guest.token, { key: 'example' }, 403);
  await api('openai-key', member.token, { key: 'invalid key' }, 400);
  const own = await api('openai-key', token, { key: 'sk-test-only' });
  assert.deepEqual(own, { ...storage, configured: true, personal: true, model: 'gpt-6.3-astra' });
  assert.deepEqual(await api('openai-key', member.token), initial);
  const other = await api('login', null, credentials);
  assert.deepEqual(await api('openai-key', other.token), initial);
  const photos = { ...storage, configured: false, personal: false, pexels: false };
  assert.deepEqual(await api('pexafy-key', token), photos);
  await api('pexafy-key', guest.token, { key: 'denied' }, 403);
  await api('pexafy-key', member.token, { key: 'invalid key' }, 400);
  assert.deepEqual(await api('pexafy-key', token, { key: 'photo-test-only' }), {
    ...storage,
    configured: true,
    personal: true,
    pexels: false,
  });
  assert.deepEqual(await api('pexafy-key', other.token), photos);
  assert.deepEqual(await api('pexafy-key', member.token), photos);
  assert.deepEqual(await api('pexafy-key', token, { key: '' }), photos);
  assert.deepEqual(await api('openai-key', token), own);
  await api('provider', token, { service: 'pexafy', input: { query: 'Meer' } }, 503);
  await api('logout', other.token, {});
  assert.deepEqual(await api('openai-key', token, { key: '' }), initial);
  if (storage.canStore) {
    const login = await api('login', null, credentials);
    const services = [['openai-key', initial], ['pexafy-key', photos]];
    for (const [path, empty] of services) {
      const result = await api(path, login.token, { key: 'test-' + path, persist: true });
      assert.deepEqual(result, { ...empty, saved: true, personal: false, configured: true });
      assert.deepEqual(await api(path, member.token), result);
      for (const key of ['', 'replacement']) {
        await api(path, member.token, { key, persist: true }, 403);
      }
      // Invalid input stops before network I/O, after resolving the shared credential.
      const invalid = { service: path.split('-')[0], input: {} };
      await api('provider', guest.token, invalid, 403);
      await api('provider', member.token, invalid, 502);
      await api(path, guest.token, { key: 'denied', persist: true }, 403);
    }
    await api('logout', login.token, {});
    const again = await api('login', null, credentials);
    assert(!JSON.stringify(await api('sync', again.token)).includes('test-openai-key'));
    for (const [path, empty] of services) {
      assert.equal((await api(path, again.token)).saved, true);
      await api(path, token, { key: 'replacement', persist: true });
      await api(path, again.token, { key: '', persist: true });
      assert.deepEqual(await api(path, token), empty);
    }
    await api('logout', again.token, {});
  } else {
    await api('openai-key', token, { key: 'test', persist: true }, 503);
  }
  const row = {
    project,
    id: crypto.randomUUID(),
    kind: 'card',
    parent: col.id,
    pos: 0,
    rev: 0,
    body: {
      title: 'Probe',
      image: '',
      description: 'Daten',
      result: '',
      archived: false,
      completed: '',
      due: null,
      label: '',
      items: [],
      comments: [],
      who: [],
      files: [{ name: 'Probe.txt', data: 'data:application/octet-stream;base64,SGFsbG8=' }],
    },
  };
  await api('sync', guest.token, [row], 403);
  await api('sync', member.token, [{ ...row, project: crypto.randomUUID() }], 403);
  await api('sync', member.token, [row]);
  await api('sync', member.token, [row], 409);
  const latest = await api('sync', guest.token);
  assert(latest.items.every((x) => x.project === project));
  const delivered = latest.items.find((x) => x.id === row.id);
  assert.equal(delivered.body.files[0].data, row.body.files[0].data);
  const dependent = (kind, target) => ({
    ...row,
    id: crypto.randomUUID(),
    body: {
      ...row.body,
      files: [],
      title: 'Freigabe',
      depends: [row.id],
      dependencyConditions: { [row.id]: { kind, target } },
    },
  });
  await api('sync', token, [dependent('column', board.id)], 400);
  await api('sync', token, [dependent('board', crypto.randomUUID())], 400);
  await api('sync', token, [dependent('invalid', col.id)], 400);
  const linked = dependent('board', board.id);
  await api('sync', token, [linked, dependent('column', col.id)]);
  const stored = (await api('sync', guest.token)).items.find((x) => x.id === linked.id);
  assert.deepEqual(stored.body.dependencyConditions, linked.body.dependencyConditions);
  await api('sync', token, [{ ...delivered, parent: crypto.randomUUID() }], 400);
  const read = await api('mcp', member.token, {});
  await api('avatar', read.token, { photo: '' }, 403);
  await api('avatar', null, { photo: '' }, 401);
  await api('avatar', member.token, { photo: 'https://example.org/avatar.png' }, 400);
  await api('avatar', token, { photo: 'data:image/webp;base64,ZmFrZQ==' }, 400);
  const foreign = await fetch(url + '/api/avatar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ id: member.id, photo: '' }),
  });
  assert.equal(foreign.status, 422);
  await api('sync', read.token, [delivered], 403);
  await api('openai-key', read.token, { key: 'example' }, 403);
  assert.equal((await api('sync', read.token)).items.find((x) => x.id === row.id).body.files.length, 0);
  await api('mcp', member.token, { revoke: true });
  await api('sync', read.token, null, 401);
  await api('invite', member.token, { role: 'admin' }, 403);
  await api('access', token, { id: member.id, active: false, role: 'member', scope: project });
  await api('sync', member.token, null, 401);
  await api('logout', guest.token, {});
  await api('sync', guest.token, null, 401);
  await api('logout', token, {});
});
test(
  'Zeitplan und Fälligkeit laufen serverseitig ohne geöffneten Client',
  { skip: !url, timeout: 48000 },
  async () => {
    const user = await api('login', null, { login: 'owner', password });
    const first = await api('sync', user.token);
    const source = first.items.find((x) => x.kind === 'board');
    const project = source.project,
      id = crypto.randomUUID(),
      col = crypto.randomUUID(),
      task = crypto.randomUUID();
    const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
    const entry = (id, parent, kind, body) => ({ kind, id, parent, project, body, pos: 0, rev: 0 });
    await api('sync', user.token, [
      entry(id, project, 'board', {
        name: 'Server-Termine',
        theme: 0,
        rules: [
          {
            id: crypto.randomUUID(),
            trigger: 'schedule',
            name: 'Wöchentlich',
            enabled: true,
            next: date + 'T00:00',
            interval: 7,
            actions: [{ kind: 'create', dest: col, value: 'Besprechung {datum}' }],
          },
          {
            id: crypto.randomUUID(),
            trigger: 'due',
            name: 'Frist',
            enabled: true,
            offset: 0,
            time: '00:00',
            actions: [{ kind: 'label', value: 'Feedback' }],
          },
        ],
      }),
      entry(col, id, 'column', { color: 0, name: 'Offen', done: false }),
      entry(task, col, 'card', {
        title: 'Probekarte',
        due: date,
        archived: false,
        description: '',
        label: '',
        result: '',
        who: [],
        image: '',
        items: [],
        completed: '',
        comments: [],
      }),
    ]);
    const paused = crypto.randomUUID(), pausedCol = crypto.randomUUID();
    await api('sync', user.token, [
      entry(paused, project, 'board', {
        name: 'Archivierter Zeitplan', theme: 0, archived: true,
        rules: [{
          id: crypto.randomUUID(), trigger: 'schedule', name: 'Pause', enabled: true,
          next: date + 'T00:00', interval: 7,
          actions: [{ kind: 'create', dest: pausedCol, value: 'Darf nicht laufen' }],
        }],
      }),
      entry(pausedCol, paused, 'column', { color: 0, name: 'Offen', done: false }),
    ]);
    const read = await api('mcp', user.token, {});
    const snapshot = await api('sync', read.token);
    assert(snapshot.items.some((x) => x.id === id));
    assert(!snapshot.items.some((x) => x.id === paused || x.id === pausedCol));
    await api('mcp', user.token, { revoke: true });
    await api('logout', user.token, {});
    await new Promise((resolve) => setTimeout(resolve, 24000));
    const next = await api('login', null, { login: 'owner', password });
    const data = await api('sync', next.token);
    const board = data.items.find((x) => x.id === id);
    assert.equal(data.items.find((x) => x.id === paused).body.archived, true);
    assert(!data.items.some((x) => x.parent === pausedCol));
    const cards = data.items.filter((x) => x.parent === col);
    assert.equal(cards.length, 2);
    assert.equal(cards.find((x) => x.id === task).body.label, 'Feedback');
    assert.equal(cards.filter((x) => x.body.title === 'Besprechung ' + date).length, 1);
    assert.equal(board.body.runLog.length, 2);
    assert.ok(board.body.rules[0].next > date + 'T23:59');
    await api('logout', next.token, {});
  },
);
test(
  'Betreiber, getrennte Teams, Einmalcodes, Sperre und MCP',
  { skip: !url || !process.env.PRODO_OPERATOR_TOKEN },
  async () => {
    const operator = { login: 'betreiber', password };
    const bootstrap = { ...operator, code: process.env.PRODO_OPERATOR_TOKEN };
    const state = await api('operator');
    if (!state.configured)
      await api('operator', null, { ...bootstrap, code: process.env.PRODO_SETUP_TOKEN }, 403);
    const admin = (await api('operator', null, state.configured ? operator : bootstrap)).token;
    await api('operator', null, bootstrap, 403);
    await api('sync', admin, null, 401);
    await api('invite', admin, { role: 'admin' }, 401);
    const first = (await api('login', null, { login: 'owner', password })).token;
    const initial = await api('sync', first);
    await api('operator/teams', first, null, 401);
    const manage = (action, fields = {}, status = 200) =>
      api('operator/teams', admin, { action, ...fields }, status);
    const name = 'Gastteam ' + crypto.randomUUID();
    const created = await manage('create', { name });
    const id = created.id;
    const { code } = await manage('reissue', { id });
    const credentials = { login: crypto.randomUUID(), name: 'Teamleitung', password };
    await api('register', null, { ...credentials, code: created.code }, 403);
    const own = (await api('register', null, { ...credentials, code })).token;
    await manage('reissue', { id }, 403);
    await api('register', null, { ...credentials, login: crypto.randomUUID(), code }, 403);
    const other = await api('sync', own);
    assert.equal(other.me.role, 'admin');
    assert.equal(other.me.teamName, name);
    assert.equal(other.people.length, 1);
    if (process.env.PRODO_PROVIDER_KEY) {
      for (const path of ['openai-key', 'pexafy-key']) {
        await api(path, own, { key: 'other-team-only', persist: true });
        assert.equal((await api(path, own)).configured, true);
        assert.equal((await api(path, first)).configured, false);
        await api(path, first, { key: '', persist: true });
        assert.equal((await api(path, own)).saved, true);
        await api(path, own, { key: '', persist: true });
      }
    }
    assert.equal(other.items.length, 6);
    assert.equal(initial.tick, (await api('sync', first)).tick);
    const old = initial.items.find((i) => i.kind === 'board');
    const foreign = other.items.find((i) => i.kind === 'board');
    assert(!other.items.some((i) => i.id === old.id));
    await api('sync', own, [old], 403);
    await api('sync', first, [foreign], 403);
    await api('sync', own, [{ ...foreign, parent: old.parent }], 400);
    await api('invite', own, { role: 'member', scope: old.project }, 400);
    await api('access', own, { id: initial.me.id, active: false, role: 'guest' }, 400);
    await api('operator/teams', own, { action: 'suspend', id: 'default' }, 401);
    const invite = await api('invite', own, { role: 'member' });
    const member = (
      await api('register', null, { ...credentials, login: crypto.randomUUID(), code: invite.code })
    ).token;
    const read = (await api('mcp', member, {})).token;
    assert.equal((await api('sync', read)).me.team, id);
    await api('sync', read, [foreign], 403);
    const listing = await api('operator/teams', admin);
    assert(!JSON.stringify(listing).includes('Teamleitung'));
    assert(!JSON.stringify(listing).includes(foreign.id));
    await manage('rename', { id, name: 'Neuer Teamname' });
    assert.equal((await api('sync', member)).me.teamName, 'Neuer Teamname');
    const pending = await api('invite', own, { role: 'guest' });
    await manage('suspend', { id });
    for (const token of [own, member, read]) await api('sync', token, null, 401);
    await api('login', null, credentials, 401);
    await api('sync', first);
    await manage('resume', { id });
    await api('sync', member, null, 401);
    await api('register', null, { ...credentials, login: crypto.randomUUID(), code: pending.code }, 403);
    await api('login', null, credentials);
    await manage('reissue', { id }, 403);
    await api('operator/logout', admin, {});
    await api('operator/teams', admin, null, 401);
  },
);
