const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const bin = path.resolve('target/release/prodo-mcp' + (process.platform === 'win32' ? '.exe' : ''));
function rpc(args, method, params = {}, env = {}) {
  const payload = [
    {
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'prodo-test', version: '1' },
      },
    },
    { method: 'notifications/initialized' },
    { id: 2, method, params },
  ];
  const r = spawnSync(bin, args, {
    env: { ...process.env, ...env },
    encoding: 'utf8',
    input: payload.map((x) => JSON.stringify({ ...x, jsonrpc: '2.0' })).join('\n') + '\n',
    timeout: 15000,
  });
  assert.equal(r.status, 0, r.stderr);
  const responses = r.stdout
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s));
  assert.equal(responses.length, 2);
  assert.equal(responses[0].result.protocolVersion, '2025-11-25');
  return responses[1].result;
}
test(
  'Lokales MCP isoliert Teamdaten und bietet ausschließlich Lesezugriffe',
  { skip: !fs.existsSync(bin) },
  () => {
    const { DatabaseSync } = require('node:sqlite');
    const target = path.resolve('target/mcp-test.sqlite');
    const db = new DatabaseSync(target);
    db.exec('CREATE TABLE IF NOT EXISTS workspace(id INTEGER PRIMARY KEY,data TEXT)');
    const project = {
      name: 'Lokal',
      id: '1',
      boards: [
        {
          name: 'Planung',
          id: '2',
          columns: [
            {
              id: '3',
              name: 'Offen',
              cards: [
                { id: '4', title: 'Muster', description: 'Text', who: [], files: [{ data: 'PRIVATE' }] },
              ],
            },
          ],
        },
      ],
    };
    db.prepare('INSERT OR REPLACE INTO workspace VALUES(1,?)').run(
      JSON.stringify({
        schema: 2,
        local: { projects: [project], people: [] },
        team: { workspace: { projects: [{ name: 'PRIVATE' }] } },
      }),
    );
    db.close();
    const args = ['--local', target];
    const list = rpc(args, 'tools/list');
    assert(list.tools.length === 2 && list.tools.every((t) => t.annotations.readOnlyHint));
    const result = rpc(args, 'tools/call', { name: 'list_cards', arguments: { board_id: '2' } });
    assert.match(result.content[0].text, /Muster/);
    assert.doesNotMatch(result.content[0].text, /PRIVATE/);
    assert(rpc(args, 'tools/call', { name: 'delete' }).isError);
  },
);
const url = process.env.PRODO_TEST_URL;
test('MCP liest über Teamtoken und akzeptiert Widerruf', { skip: !url || !fs.existsSync(bin) }, async () => {
  async function post(p, v, token = '') {
    const r = await fetch(url + '/api/' + p, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(v),
    });
    assert.equal(r.status, 200);
    return r.json();
  }
  const user = await post('login', { login: 'owner', password: process.env.PRODO_TEST_PASSWORD });
  const read = await post('mcp', {}, user.token);
  const call = () =>
    rpc(['--team', url], 'tools/call', { name: 'list_boards' }, { PRODO_MCP_TOKEN: read.token });
  assert.match(call().content[0].text, /board_id/);
  await post('mcp', { revoke: true }, user.token);
  assert.equal(call().isError, true);
  await post('logout', {}, user.token);
});
