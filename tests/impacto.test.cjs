const { test } = require('node:test');
const assert = require('node:assert/strict');
const url = process.env.PRODO_TEST_URL,
  key = process.env.IMPACTO_BRIDGE_KEY;
test(
  'ImpactO · persönliche Freigabe, Boardrechte, Projektanlage und Fortschritt',
  { skip: !url || !key },
  async () => {
    async function call(path, token, body, status = 200) {
      const res = await fetch(url + '/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      assert.equal(res.status, status, path);
      return res.json();
    }
    const { token } = await call('login', '', { login: 'owner', password: process.env.PRODO_TEST_PASSWORD });
    const tenant = crypto.randomUUID(),
      person = crypto.randomUUID(),
      item = crypto.randomUUID();
    const ask = (action, body = {}, status) =>
      call('impacto/bridge', key, { action, tenant, person, item, ...body }, status);
    const { code } = await call('impacto/code', token, {});
    await call('impacto/bridge', token, { tenant, person, action: 'pair', code }, 403);
    assert.equal((await ask('read')).connected, false);
    await ask('pair', { code });
    await ask('pair', { code }, 400);
    const details = { title: 'Jugendbudget', due: '2027-03-10' };
    const { board } = await ask('project', { details });
    await ask('project', { details }, 409);
    const sync = await call('sync', token);
    const cols = sync.items.filter((x) => x.kind === 'column' && x.parent === board);
    assert.equal(cols.length, 4);
    assert.equal(sync.me.impact.boards[board].item, item);
    const card = {
      id: crypto.randomUUID(),
      project: cols[0].project,
      parent: cols[1].id,
      kind: 'card',
      rev: 0,
      pos: 0,
      body: {
        title: 'Abstimmung',
        start: '2027-03-01',
        due: '2027-03-05',
        completed: '',
        label: '',
        description: 'intern',
        image: '',
        who: [],
        result: '',
        comments: [],
        items: [],
      },
    };
    await call('sync', token, [{ ...card, body: { ...card.body, start: '2027-04-02' } }], 400);
    const second = {
      ...card,
      id: crypto.randomUUID(),
      parent: cols[0].id,
      body: { ...card.body, start: null, due: '', depends: [card.id] },
    };
    await call('sync', token, [card, second]);
    const summary = await ask('read');
    assert.deepEqual((await ask('overview')).totals[item], { total: 2, done: 0 });
    assert.deepEqual(summary.progress, { done: 0, total: 2, blocked: 1, active: 1, next: '2027-03-05' });
    assert.equal(JSON.stringify(summary).includes('intern'), false);
    assert.equal((await ask('status', { tenant: crypto.randomUUID() })).connected, false);
    await ask('unlink', { target: board });
    assert.equal((await ask('options')).boards.find((x) => x.id === board).free, true);
    await ask('existing', { target: board, details });
    await ask('refresh', { target: board, details: { ...details, title: 'Neu' } });
    assert.equal((await ask('read')).link.details.title, 'Neu');
    await ask('board', { item: crypto.randomUUID(), target: cols[0].project, details });
    await ask('disconnect');
    assert.equal((await ask('read')).connected, false);
    assert.equal((await call('sync', token)).me.impact, null);
  },
);
