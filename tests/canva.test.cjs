const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const url = process.env.PRODO_TEST_URL;
const password = process.env.PRODO_TEST_PASSWORD;
const link = 'https://www.canva.com/design/DA_test/view?utm_source=share';
const shortLink = 'https://canva.link/abc123xyz98765';
async function page(t) {
  const b = await chromium.launch();
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1250, height: 850 } });
  const errors = [];
  p.setDefaultTimeout(5000);
  p.on('pageerror', (e) => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  return p;
}
async function manual(p) {
  await p.click('.cv-add');
  await p
    .getByLabel('Canva-Link', { exact: true })
    .fill('https://www.canva.com.example.org/design/DA_test/view');
  await p.click('.cv-attach');
  await p.locator('.cv-message').filter({ hasText: 'gültigen' }).waitFor();
  await p.getByLabel('Canva-Link', { exact: true }).fill(link);
  await p.getByLabel('Designname').fill('Sommerfest · Flyer A5');
  await p.click('.cv-attach');
  await p.selectOption('.cv-status', 'review');
}
test('Canva lokal · Links, Schutz, Status, Neustart, Filter und Kopie', async (t) => {
  const p = await page(t);
  await p.goto(pathToFileURL(path.resolve('ui/index.html')).href);
  await p.click('[data-act=settings]');
  await p.click('[data-act=canva-settings]');
  await p.getByText('Mit Links arbeiten').waitFor();
  await p.keyboard.press('Escape');
  await p.locator('.task').first().click();
  await manual(p);
  await p.keyboard.press('Escape');
  await p.getByText('Änderungen verwerfen?').waitFor();
  await p.getByText('Weiter bearbeiten').click();
  await p.click('.cv-add');
  await p.getByLabel('Canva-Link', { exact: true }).fill(link);
  await p.click('.cv-attach');
  await p.getByText('Dieses Design ist bereits verknüpft.').waitFor();
  await p.click('.cv-add');
  await p.click('.cv-add');
  await p.getByLabel('Canva-Link', { exact: true }).fill('https://www.canva.com/d/abc123');
  await p.getByLabel('Designname').fill('Instagram · Story');
  await p.getByLabel('Designname').press('Enter');
  await p.locator('.cv-status').last().selectOption('approved');
  await p.locator('.cv-design .cv-thumb').first().click();
  await p.locator('.cv-picture input').first().setInputFiles('ui/assets/berglicht.jpg');
  await p.waitForSelector('.cv-thumb img');
  await p.locator('.cv-design .cv-thumb').last().click();
  const png = require('node:fs').readFileSync('icons/icon.png').toString('base64');
  await p.evaluate(async (encoded) => {
    const blob = await (await fetch('data:image/png;base64,' + encoded)).blob();
    const data = new DataTransfer();
    data.items.add(new File([blob], 'Screenshot.png', { type: 'image/png' }));
    document.activeElement.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, png);
  await p.locator('.cv-thumb img').nth(1).waitFor();
  await p.locator('.cv-section').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await p.waitForTimeout(300);
  await p.locator('dialog[open]').screenshot({ path: 'target/canva-card.png' });
  await p.click('dialog [type=submit]');
  await p.evaluate(() => queue);
  await p.reload();
  await p.locator('.cv-badge').first().waitFor();
  await p.click('[data-act=filter]');
  await p.selectOption('select[name=canva]', 'review');
  await p.click('dialog [type=submit]');
  assert.equal(await p.locator('.task').count(), 1);
  await p.locator('.task').click({ button: 'right' });
  await p.locator('#menu').getByText('Duplizieren').click();
  const checks = await p.evaluate(() =>
    allRows()
      .filter((x) => x.c.canva?.length)
      .map((x) => x.c.canva.map((d) => d.status)),
  );
  assert.deepEqual(checks, [
    ['review', 'approved'],
    ['draft', 'draft'],
  ]);
  assert.equal(await p.evaluate(() => JSON.stringify(aiContext('workspace')).includes('DA_test')), false);
  await p.locator('.task').first().click();
  await p.locator('.cv-thumb img').nth(1).waitFor();
  await p.locator('.cv-thumb').first().click();
  await p.waitForSelector('.cv-large img');
  await p.locator('.cv-clear').first().click();
  await p.waitForSelector('.cv-thumb img');
  assert.equal(await p.locator('.cv-thumb img').count(), 1);
  await p.locator('.cv-remove').first().click();
  await p.click('dialog [type=submit]');
  assert.equal(
    await p.evaluate(() => allRows().some((x) => x.c.canva?.some((d) => d.status === 'review'))),
    false,
  );
});
test('Canva-Kurzlink · speichern, erneut öffnen und Duplikate erkennen', async (t) => {
  const p = await page(t);
  await p.goto(pathToFileURL(path.resolve('ui/index.html')).href);
  assert.equal(
    await p.evaluate(
      (short) =>
        [
          canvaLink(short, 'login'),
          canvaLink(short, 'open'),
          canvaLink('https://canva.link.example.org/abc'),
          canvaLink('http://canva.link/abc'),
          canvaLink('https://user@canva.link/abc'),
          canvaLink('https://canva.link/abc/def'),
          canvaLink('https://canva.link/'),
          canvaLink('https://canva.link/abc%2Fdef'),
        ].some(Boolean),
      shortLink,
    ),
    false,
  );
  await p.locator('.task').first().click();
  await p.click('.cv-add');
  const input = p.getByLabel('Canva-Link', { exact: true });
  await input.fill(shortLink);
  await p.getByLabel('Designname').fill('Dokumentation');
  await p.click('.cv-attach');
  await p.locator('.cv-design').getByText('Dokumentation').waitFor();
  await p.selectOption('.cv-status', 'changes');
  const reply = p.locator('.cv-response');
  await reply.fill('Bitte den Titel größer setzen. <b>Danke</b>');
  await p.keyboard.press('Escape');
  await p.getByText('Weiter bearbeiten').click();
  await p.locator('.cv-section').screenshot({ path: 'target/canva-feedback-edit.png' });
  await p.click('dialog [type=submit]');
  await p.evaluate(() => queue);
  await p.reload();
  await p.locator('.task .cv-badge').first().click();
  await p.locator('.cv-design').getByText('Dokumentation').waitFor();
  assert.equal(await p.locator('.cv-note p').textContent(), 'Bitte den Titel größer setzen. <b>Danke</b>');
  assert.equal(await p.locator('.cv-note b').textContent(), await p.evaluate(() => data.people[0].name));
  await p.selectOption('.cv-status', 'approved');
  await p.click('.cv-comment');
  await reply.fill('Passt jetzt.');
  await p.click('dialog [type=submit]');
  await p.locator('.task .cv-badge').first().click();
  await p.click('.cv-past summary');
  assert.deepEqual(await p.locator('.cv-note p').allTextContents(), [
    'Bitte den Titel größer setzen. <b>Danke</b>',
    'Passt jetzt.',
  ]);
  await p.locator('.cv-section').screenshot({ path: 'target/canva-feedback.png' });
  await p.evaluate(() => {
    window.open = (value) => {
      window.openedLink = value;
    };
  });
  await p.click('.cv-open');
  assert.equal(await p.evaluate(() => window.openedLink), shortLink);
  await p.click('.cv-add');
  await input.fill(shortLink + '/?utm_source=share');
  await p.click('.cv-attach');
  await p.getByText('Dieses Design ist bereits verknüpft.').waitFor();
  const second = 'https://canva.link/AbC_12-3/?utm_source=share#page';
  await input.fill(second);
  await p.click('.cv-attach');
  await p.locator('.cv-info b').getByText('Canva-Design', { exact: true }).waitFor();
  await p.locator('.cv-open').last().click();
  assert.equal(await p.evaluate(() => window.openedLink), second);
  await p.locator('.cv-section').screenshot({ path: 'target/canva-short.png' });
});
async function login(p) {
  await p.goto(url);
  await p.fill('#entry [name=login]', 'owner');
  await p.fill('#entry [name=password]', password);
  await p.click('#entry [type=submit]');
  await p.waitForSelector('.lane');
}
test('Canva · Team-Sync mit Design- und Kurzlink, MCP und Eingabeprüfung', { skip: !url }, async (t) => {
  const p = await page(t);
  const thumbnail = 'https://www.canva.com/design/DA_test/screen?type=thumbnail';
  const shortThumbnail = 'https://www.canva.com/design/DAshort/screen?type=thumbnail';
  await p.route('**/api/canva', (r) => {
    const data = r.request().postDataJSON();
    if (data.op !== 'preview') return r.continue();
    if (data.link === shortLink && process.env.PRODO_SHORT_MOCK) return r.continue();
    return r.fulfill({ json: { thumbnail: data.link === shortLink ? shortThumbnail : thumbnail } });
  });
  await p.route(shortThumbnail, (r) => r.fulfill({ path: 'ui/assets/p1.jpg' }));
  await p.route(thumbnail, (r) => r.fulfill({ path: 'ui/assets/berglicht.jpg' }));
  await login(p);
  await p.locator('[data-act=add]').first().click();
  await p.fill('[name=title]', 'Canva Test ' + Date.now());
  await p.click('[data-tool=label]');
  await p.click('.label-editor summary');
  await p.fill('.new-label-name', 'Team-Design');
  await p.click('.label-create button');
  await manual(p);
  await p.waitForSelector('.cv-thumb img');
  assert.equal(await p.getAttribute('.cv-thumb img', 'src'), thumbnail);
  await p.click('.cv-design .cv-thumb');
  await p.locator('.cv-picture input').setInputFiles('ui/assets/berglicht.jpg');
  await p.waitForSelector('.cv-thumb img[src^="data:image/webp"]');
  await p.click('.cv-add');
  await p.getByLabel('Canva-Link', { exact: true }).fill(shortLink);
  await p.click('.cv-attach');
  const design = p.locator('.cv-design').last();
  await design.locator('.cv-status').selectOption('changes');
  await design.locator('.cv-response').fill('Datum korrigieren');
  await design.locator('.cv-thumb img').waitFor();
  assert.equal(await design.locator('.cv-thumb img').getAttribute('src'), shortThumbnail);
  await p.click('dialog [type=submit]');
  await p.locator('#connection').filter({ hasText: 'Synchronisiert' }).waitFor();
  const result = await p.evaluate(async () => {
    const snapshotRows = (await request('sync')).items;
    const row = snapshotRows.find((x) => x.body.canva?.[0]?.url.includes('DA_test'));
    const project = snapshotRows.find(x => x.id === row.project);
    if (row.body.label !== 'Team-Design' || project.body.customLabels[0].name !== row.body.label ||
      project.body.customLabels[0].color !== '#8154da') throw Error('Projektlabel fehlt');
    if (!row.body.canva[0].preview.startsWith('data:image/webp;base64,')) throw Error('Fehlende Miniatur');
    const { token } = await request('mcp', {});
    const snapshot = await request('sync', null, team.url, token);
    const status = await request('canva', { op: 'status' }, team.url, token).catch((e) => e.status);
    await request('mcp', { revoke: true });
    const short = row.body.canva[1];
    const note = short.feedback[0];
    if (note.author !== team.me.id || note.text !== 'Datum korrigieren' || note.status !== 'changes')
      throw Error('Rückmeldung');
    note.author = crypto.randomUUID();
    const forged = await request('sync', [row]).catch((e) => e.status);
    note.author = team.me.id;
    const saved = [short.url, short.id];
    short.id = 'DA_wrong';
    const mismatch = await request('sync', [row]).catch((e) => e.status);
    short.id = '';
    short.url = 'https://canva.link.example.org/abc';
    const spoof = await request('sync', [row]).catch((e) => e.status);
    short.url = saved[0];
    row.body.canva[0].url = 'https://www.canva.com@invalid.example/design/DA_test';
    const invalid = await request('sync', [row]).catch((e) => e.status);
    return [status, invalid, snapshot.items.some((x) => x.body.canva), saved, mismatch, spoof, forged];
  });
  assert.deepEqual(result, [403, 400, false, [shortLink, ''], 400, 400, 403]);
});
test(
  'Canva · OAuth, Ordner, Refresh, Vorschau, Freigabe und Trennung mit lokalem Testdienst',
  { skip: process.env.PRODO_CANVA_MOCK !== '1' || !url },
  async (t) => {
    const p = await page(t);
    await p.route('https://document-export.canva.com/**', (r) => r.fulfill({ path: 'ui/assets/p1.jpg' }));
    await login(p);
    const settings = async () => {
      await p.click('[data-act=settings]');
      await p.click('[data-act=canva-settings]');
      await p.waitForSelector('.cv-enable');
    };
    await settings();
    await p.check('.cv-enable');
    await p.fill('.cv-folder', 'https://www.canva.com/folder/Folder1');
    await p.click('.cv-apply');
    await p.evaluate(() => {
      window.open = (url) => {
        window.testCanvaLogin = url;
      };
    });
    await p.click('.cv-connect');
    await p.click('.cv-launch');
    const q = await p.waitForSelector('.cv-pin');
    assert.equal(await q.isVisible(), true);
    const state = await p.evaluate(async () => {
      const u = new URL(window.testCanvaLogin);
      if (u.hostname !== 'www.canva.com' || u.searchParams.get('code_challenge').length !== 43)
        throw Error('PKCE');
      return u.searchParams.get('state');
    });
    const callback = url + '/api/canva/callback?code=mock&state=' + state;
    assert.equal((await p.request.get(callback + 'bad')).status(), 400);
    const html = await (await p.request.get(callback)).text();
    const pin = html.match(/<code>([0-9A-F]{12})<\/code>/)[1];
    assert.equal((await p.request.get(callback)).status(), 400);
    await p.fill('.cv-pin', pin);
    await p.click('.cv-confirm');
    await p.getByText('Persönliches Konto verbunden').waitFor();
    await p.keyboard.press('Escape');
    await p.locator('[data-act=add]').first().click();
    await p.fill('[name=title]', 'Gestaltung');
    await p.click('.cv-add');
    await p.click('.cv-search');
    await p.waitForSelector('.cv-result');
    await p.selectOption('[aria-label=Canva-Bereich]', 'team');
    await p.getByText('Plakat aus Ordner').click();
    await p.waitForSelector('.cv-edit');
    await p.selectOption('.cv-status', 'approved');
    await p.check('.cv-use-cover');
    await p.click('dialog [type=submit]');
    await p.waitForSelector('.cv-cover');
    await p.locator('.task').filter({ hasText: 'Gestaltung' }).last().click();
    await p.waitForSelector('.cv-alert');
    await p.click('.cv-review');
    assert.equal(await p.inputValue('.cv-status'), 'review');
    await p.click('dialog [type=submit]');
    await p.locator('#connection').filter({ hasText: 'Synchronisiert' }).waitFor();
    const snapshot = await p.evaluate(async () => JSON.stringify(await request('sync')));
    assert.doesNotMatch(snapshot, /api\/design\/private|mock-refresh|mock-access|document-export/);
    await settings();
    await p.click('.cv-disconnect');
    await p.getByText('Mit Canva verbinden').waitFor();
  },
);
