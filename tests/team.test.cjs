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
  const initial = await api('openai-key', token);
  assert.deepEqual(initial, { configured: false, personal: false, model: 'gpt-6.3-astra' });
  await api('openai-key', guest.token, { key: 'example' }, 403);
  await api('openai-key', member.token, { key: 'invalid key' }, 400);
  const own = await api('openai-key', token, { key: 'sk-test-only' });
  assert.deepEqual(own, { configured: true, personal: true, model: 'gpt-6.3-astra' });
  assert.deepEqual(await api('openai-key', member.token), initial);
  const other = await api('login', null, credentials);
  assert.deepEqual(await api('openai-key', other.token), initial);
  const photos = { configured: false, personal: false, pexels: false };
  assert.deepEqual(await api('pexafy-key', token), photos);
  await api('pexafy-key', guest.token, { key: 'denied' }, 403);
  await api('pexafy-key', member.token, { key: 'invalid key' }, 400);
  assert.deepEqual(await api('pexafy-key', token, { key: 'photo-test-only' }), {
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
    await api('logout', user.token, {});
    await new Promise((resolve) => setTimeout(resolve, 24000));
    const next = await api('login', null, { login: 'owner', password });
    const data = await api('sync', next.token);
    const board = data.items.find((x) => x.id === id);
    const cards = data.items.filter((x) => x.parent === col);
    assert.equal(cards.length, 2);
    assert.equal(cards.find((x) => x.id === task).body.label, 'Feedback');
    assert.equal(cards.filter((x) => x.body.title === 'Besprechung ' + date).length, 1);
    assert.equal(board.body.runLog.length, 2);
    assert.ok(board.body.rules[0].next > date + 'T23:59');
    await api('logout', next.token, {});
  },
);
