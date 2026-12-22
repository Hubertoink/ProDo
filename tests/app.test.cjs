const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const url = process.env.PRODO_TEST_URL;
const password = process.env.PRODO_TEST_PASSWORD;
const local = pathToFileURL(path.resolve('ui/index.html')).href;
const act = (page, action) =>
  page
    .locator('[data-act="' + action + '"]')
    .first()
    .click();
const fill = (page, field, value) =>
  page.locator(field === 'description' ? 'dialog .description-editor .ql-editor' : 'dialog [name="' + field + '"]').fill(value);
const submit = (p) => p.locator('dialog [type=submit]').click();
const errors = [];
async function tab(b, p) {
  p = p || (await b.newPage({ viewport: { width: 1440, height: 940 } }));
  p.setDefaultTimeout(5000);
  p.on('pageerror', (err) => {
    errors.push(err.message);
    console.error(err.message);
  });
  return p;
}
async function screenshot(p, name) {
  await p.waitForTimeout(300);
  await p.screenshot({ path: 'target/' + name + '.png' });
}
test('Zeitplan legt Zeiträume in leeren Zeilen per Mauszug an', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const p = await tab(browser);
  await p.goto(local);
  await p.getByRole('button', { name: 'Zeitplan', exact: true }).click();
  await p.getByRole('button', { name: 'Tag', exact: true }).click();
  const track = p.locator('.plan-unscheduled').first();
  const id = await track.locator('button').getAttribute('data-id');
  const dates = () => p.evaluate(id => {
    const { c } = allRows().find(x => x.c.id === id);
    return [c.start || null, c.due];
  }, id);
  const draw = async (a, b) => {
    const box = await track.boundingBox();
    const x = n => box.x + box.width * n / 21;
    await p.mouse.move(x(a), box.y + 30);
    await p.mouse.down();
    await p.mouse.move(x(b), box.y + 30, { steps: 4 });
    await p.locator('.plan-preview').waitFor();
  };
  await draw(7.5, 3.5);
  await p.keyboard.press('Escape');
  await p.mouse.up();
  assert.deepEqual(await dates(), [null, null]);
  await draw(7.5, 3.5);
  await p.mouse.up();
  assert.deepEqual(await dates(), await p.evaluate(() => [day(), day(4)]));
  await p.keyboard.press('Control+z');
  await draw(0.5, 5.5);
  await p.mouse.up();
  assert.deepEqual(await dates(), await p.evaluate(() => [day(-3), day(2)]));
  assert.equal(await p.locator('dialog[open]').count(), 0);
  await p.keyboard.press('Control+z');
  await track.locator('button').click();
  await p.locator('dialog[open]').waitFor();
  assert.deepEqual(errors, []);
});
test('Zeitplan verschiebt echte Termine, respektiert Esc und zeigt das Projekt', async (t) => {
  const b = await chromium.launch();
  t.after(() => b.close());
  const p = await tab(b);
  await p.goto(local);
  const tabPlan = p.getByRole('button', { name: 'Zeitplan', exact: true });
  await tabPlan.click();
  const bar = p.locator('.plan-bar').first();
  await bar.waitFor();
  const initial = await p.locator('.plan-row').count();
  await p.getByRole('button',{name:'Tag',exact:true}).click();
  const id = await p.locator('.plan-row:has(.plan-bar) .plan-task').first().getAttribute('data-id');
  const date = () => p.evaluate(id => allRows().find(x => x.c.id === id).c.due, id);
  const prior = await date();
  const box = await bar.boundingBox();
  await p.mouse.move(box.x + box.width/2, box.y + 12);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width/2 + 54, box.y + 12);
  await p.mouse.up();
  assert.notEqual(await date(), prior);
  await p.keyboard.press('Control+z');
  assert.equal(await date(), prior);
  await p.locator('.plan-tools select').selectOption('project');
  assert.ok(await p.locator('.plan-row').count()>initial);
  await p.getByRole('button', {name:'Monat',exact:true}).click();
  assert.equal(await p.locator('.plan-axis span').count(),12);
  await p.locator('[data-act=view][data-id=board]').click();
  const task = p.locator('.task').first();
  const pos = await task.boundingBox();
  await p.mouse.move(pos.x+18,pos.y+18);
  await p.mouse.down();
  await p.mouse.move(pos.x+pos.width+48,pos.y+18,{steps:6});
  assert.equal(await p.locator('.task.dragging').count(),1);
  assert.ok((await p.locator('.slot').boundingBox()).height>40);
  await p.keyboard.press('Escape');
  await p.mouse.up();
  assert.equal(await p.locator('.slot,.dragging').count(),0);
  assert.equal(await p.locator('.impact-chip').count(),0);
  assert.deepEqual(errors,[]);
});
test('Karte bleibt beim Ablegen über dem Spaltenkopf sichtbar', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const p = await tab(browser);
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  await p.goto(local);
  const card = p.locator('.lane .task').first();
  const id = await card.getAttribute('data-id');
  const start = await card.boundingBox();
  const lane = p.locator('.lane').nth(1);
  const header = await lane.locator('.lane-title').boundingBox();
  await p.mouse.move(start.x + 30, start.y + 30);
  await p.mouse.down();
  await p.mouse.move(header.x + 80, header.y + header.height / 2);
  await p.evaluate(() => {
    window.addEventListener('pointerup', () => {
      const animation = document.querySelector('.task.landing')?.getAnimations()[0];
      if (animation) {
        animation.pause();
        animation.currentTime = 20;
      }
    }, { once: true });
  });
  await p.mouse.up();
  const preview = p.locator('body > .task.landing');
  const box = await preview.boundingBox();
  assert.ok(box.y < header.y + header.height && box.y + box.height > header.y);
  const target = lane.locator(`.task[data-id="${id}"]`);
  assert.equal(await target.evaluate(el => getComputedStyle(el).opacity), '0');
  await preview.evaluate(el => el.getAnimations()[0].play());
  await preview.waitFor({ state: 'detached' });
  assert.equal(await target.evaluate(el => getComputedStyle(el).opacity), '1');
});
test('Spalten einzeln sortieren, rückgängig machen und die Reihenfolge speichern', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const p = await tab(browser);
  await p.goto(local);
  await p.locator('.lane').first().waitFor();
  const titles = () => p.locator('.lane').evaluateAll((lanes) =>
    lanes.map((lane) => Array.from(lane.querySelectorAll('.task strong'), (el) => el.textContent)),
  );
  const initial = await titles();
  const menu = p.locator('#menu');
  const choose = (name) => menu.getByRole('button', { name, exact: true }).click();
  const scope = menu.getByRole('combobox');
  const active = menu.locator('.sort-choice[aria-pressed=true]');
  const indicator = p.locator('.lane .sort-override');
  assert.equal(await indicator.count(), 0);
  const column = p.locator('[data-act=col-menu]').nth(1);
  await column.click();
  await choose('Spalte sortieren');
  assert.equal(await scope.locator('option:checked').innerText(), 'In Arbeit');
  await choose('Titel A–Z');
  const expected = structuredClone(initial);
  const byTitle = (a, b) => a.localeCompare(b, 'de');
  expected[1].sort(byTitle);
  assert.notDeepEqual(initial, expected);
  assert.deepEqual(await titles(), expected);
  assert.equal(await indicator.count(), 1);
  assert.match(await indicator.getAttribute('title'), /Titel A–Z/);
  await p.keyboard.press('Control+z');
  assert.deepEqual(await titles(), initial);
  assert.equal(await indicator.count(), 0);

  await act(p, 'sort');
  assert.equal(await scope.inputValue(), '');
  await scope.selectOption({ label: 'Offen' });
  await choose('Nach Fälligkeit');
  await p.evaluate(() => queue);
  await p.reload();
  await p.locator('.lane').first().waitFor();
  const due = structuredClone(initial);
  due[0] = [initial[0][1], initial[0][0], initial[0][2]];
  assert.deepEqual(await titles(), due);
  assert.equal(await indicator.count(), 1);
  await act(p, 'sort');
  assert.equal(await active.getAttribute('aria-label'), 'Manuell');
  await choose('Titel A–Z');
  assert.deepEqual(await titles(), due.map((lane, i) => i ? [...lane].sort(byTitle) : lane));
  await indicator.click();
  assert.equal(await active.getAttribute('aria-label'), 'Nach Fälligkeit');
  assert.equal(await menu.locator('.sort-default:visible').locator('..').getAttribute('aria-label'), 'Titel A–Z');
  await scope.selectOption('');
  assert.equal(await active.getAttribute('aria-label'), 'Titel A–Z');
  await scope.selectOption({ label: 'Offen' });
  await choose('Titel A–Z');
  assert.equal(await indicator.count(), 0);
  assert.deepEqual(await titles(), initial.map((lane) => [...lane].sort(byTitle)));
  await p.setViewportSize({ width: 360, height: 720 });
  await column.scrollIntoViewIfNeeded();
  await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await column.click();
  await choose('Spalte sortieren');
  const box = await menu.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 360);
  await scope.focus();
  await p.keyboard.press('Escape');
  assert.ok(await menu.isHidden());
  await p.evaluate(() => {
    board.columns[1].cards = [
      card('Ohne Label'),
      { ...card('Archiv'), archived: true },
      card('Zweiter Bereich', 'Konzept'),
      card('Erste Karte', 'Design'),
      card('Weitere Karte', 'Design'),
    ];
    renderCanvas();
  });
  await column.click();
  await choose('Spalte sortieren');
  await choose('Nach Label');
  assert.deepEqual((await titles())[1], ['Erste Karte', 'Weitere Karte', 'Zweiter Bereich', 'Ohne Label']);
  assert.equal(await p.evaluate(() => board.columns[1].cards[1].title), 'Archiv');
  await indicator.click();
  await scope.selectOption('');
  await choose('Nach Label');
  assert.equal(await indicator.count(), 0);
  await act(p, 'sort');
  await choose('Manuell');
  assert.equal(await indicator.count(), 0);
  assert.deepEqual((await titles())[1], ['Ohne Label', 'Zweiter Bereich', 'Erste Karte', 'Weitere Karte']);
  assert.deepEqual(errors, []);
});
test('Board-Standard sortiert neue Karten, manuelles Ziehen weicht nur in der Zielspalte ab', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const p = await tab(browser);
  await p.goto(local);
  const lane = p.locator('.lane').first();
  const cards = lane.locator('.task');
  const indicator = lane.locator('.sort-override');
  await act(p, 'sort');
  await p.getByRole('button', { name: 'Titel A–Z', exact: true }).click();
  await act(p, 'add');
  await fill(p, 'title', 'AAA');
  await submit(p);
  assert.equal(await cards.first().locator('strong').innerText(), 'AAA');
  await p.evaluate(() => queue);
  await p.reload();
  await act(p, 'sort');
  assert.equal(await p.locator('#menu [aria-pressed=true]').getAttribute('aria-label'), 'Titel A–Z');
  await p.keyboard.press('Escape');
  await cards.first().dragTo(lane.locator('.new-card'));
  assert.equal(await cards.last().locator('strong').innerText(), 'AAA');
  assert.match(await indicator.getAttribute('title'), /Manuell/);
  assert.equal(await p.locator('.sort-override').count(), 1);
  await cards.last().dragTo(p.locator('.lane').nth(1).locator('.new-card'));
  assert.equal(await p.locator('.lane').nth(1).locator('.task strong').first().innerText(), 'AAA');
  assert.equal(await p.locator('.sort-override').count(), 1);
  assert.deepEqual(errors, []);
});
test('Windows-Proxy, schlüsselfreier Test und gespeicherter API-Zugang', async (t) => {
  const b = await chromium.launch();
  t.after(() => b.close());
  const p = await tab(b);
  await p.addInitScript(() => {
    let proxy = '';
    window.checks = [];
    window.__TAURI__ = { core: { invoke: async (method, args) => {
      if (method === 'read_workspace') return {revision:0, data:null};
      if (method === 'write_workspace') return 1;
      if (method === 'check_update') return { platform:'windows',release:null };
      if (method === 'provider_proxy') return proxy;
      if (method === 'has_key') return true;
      if (method === 'save_provider_proxy') proxy = args.proxy;
      if (method === 'test_provider_network') {
        window.checks.push(args);
        if (args.service === 'pexafy') throw 'Proxy-Anmeldung erforderlich (HTTP 407)';
      }
      if (method === 'test_provider_access') window.checks.push(args);
      if (method === 'set_key') throw 'Unerwartete Schlüsseländerung';
    }}};
  });
  await p.goto(local);
  const open = async () => {
    await act(p,'settings');
    await act(p,'keys');
    await p.locator('.provider-network').waitFor();
  };
  await open();
  const mode = p.getByLabel('Proxy für KI und Bilder');
  const address = p.getByLabel('HTTP-Proxy');
  assert.equal(await address.isVisible(), false);
  await mode.selectOption('manual');
  const proxy = 'http://proxy.example.org:8080';
  await address.fill(proxy);
  await fill(p,'openai','private-test-value');
  await p.getByText('Netzwerk testen',{exact:true}).click();
  await p.locator('.provider-network .danger').waitFor();
  assert.equal(await p.locator('.provider-network .reachable').count(),2);
  assert.match(await p.locator('.provider-network .danger').innerText(),/407/);
  assert.deepEqual(await p.evaluate(()=>window.checks),['openai','pexafy','images'].map(service=>({service,proxy})));
  await fill(p,'openai','');
  await screenshot(p,'windows-proxy');
  await submit(p);
  await open();
  assert.equal(await address.inputValue(), proxy);
  await p.locator('.provider-network summary').click();
  await p.locator('[data-service=pexafy]').click();
  await p.getByText('Pexafy-Suche und Bilddownload erfolgreich.').waitFor();
  assert.deepEqual(await p.evaluate(()=>window.checks.at(-1)),{service:'pexafy'});
  await mode.selectOption('system');
  await submit(p);
  await open();
  assert.equal(await mode.inputValue(),'system');
  assert.equal(await address.isVisible(),false);
});
test('Desktop-Updates, Erinnerungen, Signaturfehler und pacman', async (t) => {
  const b = await chromium.launch();
  t.after(() => b.close());
  const p = await tab(b);
  await p.addInitScript(() => {
    window.channel = 'windows';
    window.__TAURI__ = { core: {
      Channel: class {},
      invoke: async (method,args) => {
        if(method==='read_workspace') return {revision:0,data:null};
        if(method==='write_workspace') return 1;
        if(method==='check_update') return {
          platform:window.channel,
          release:window.current ? null : {version:'1.6.0',notes:'• Kalender und Aufgaben\n• Schnellere Suche <test>'}
        };
        if(method==='install_update') {
          window.installed = args.version;
          args.progress.onmessage({received:12582912,total:25165824});
          await new Promise(resolve=>setTimeout(resolve,300));
          throw 'Signaturprüfung fehlgeschlagen';
        }
      }
    }};
  });
  await p.goto(local);
  await p.locator('.update-notice').click();
  await p.locator('#remind').waitFor();
  assert.match(await p.locator('.update-notes').textContent(), /<test>/);
  await screenshot(p,'update-dialog');
  await p.locator('#remind').click();
  assert.equal(await p.locator('.update-notice').count(),0);
  const manual = async () => {
    await act(p,'settings');
    await p.locator('dialog [data-act=update]').click();
  };
  await manual();
  await p.locator('#install-update').click();
  await p.getByText(/50 %/).waitFor();
  await p.getByText('Signaturprüfung fehlgeschlagen').waitFor();
  assert.equal(await p.evaluate(()=>window.installed),'1.6.0');
  await p.evaluate(()=>window.channel='arch');
  await p.locator('#retry-update').click();
  await p.getByText('sudo pacman -Syu',{exact:true}).waitFor();
  assert.equal(await p.locator('#install-update').textContent(),'Befehl kopieren');
  await p.keyboard.press('Escape');
  await p.evaluate(()=>window.current=true);
  await manual();
  await p.getByText('ProDo ist aktuell').waitFor();
  assert.deepEqual(errors,[]);
});
test('Lokale Karten, Anhänge, Drag & Drop, Suche, Dokumentation und Kalender', async (t) => {
  const b = await chromium.launch();
  t.after(() => b.close());
  const p = await tab(b);
  await p.goto(local);
  await p.waitForSelector('.task');
  await act(p, 'rules');
  await p.selectOption('[name=action]', 'label');
  await submit(p);
  await act(p, 'add');
  await fill(p, 'title', 'Sonderzeichen < > & ä');
  await fill(p, 'description', 'Inhalte und Ziele');
  await fill(p, 'result', 'Vertrag fertiggestellt');
  await fill(p, 'next', 'Testpunkt');
  await p.locator('[name=next]').press('Enter');
  await p.locator('[type=file][accept]').setInputFiles('ui/assets/berglicht.jpg');
  await p.waitForSelector('#imagebox img');
  await p
    .locator('#attach')
    .setInputFiles({ name: 'Beispiel.txt', mimeType: 'text/plain', buffer: Buffer.from('abc') });
  await p.waitForSelector('.attachment');
  await submit(p);
  const added = p.locator('.lane .task').filter({ hasText: 'Sonderzeichen' });
  await added.waitFor();
  await added.dragTo(p.locator('.lane').nth(2).locator('.new-card'));
  await p.locator('.lane').nth(2).locator('.task').filter({ hasText: 'Sonderzeichen' }).waitFor();
  assert.match(await added.textContent(), /Design/);
  await added.click();
  await p.selectOption('dialog [name=col]', { label: 'Erledigt' });
  await submit(p);
  await p.waitForTimeout(200);
  await p.reload();
  await p.locator('[data-id=docs]').click();
  await p.getByText('Vertrag fertiggestellt').waitFor();
  const event = p.waitForEvent('download');
  await act(p, 'export');
  const file = await event;
  assert.match(require('node:fs').readFileSync(await file.path(), 'utf8'), /Vertrag/);
  await p.locator('[data-id=calendar]').click();
  await p.waitForSelector('.month-grid button');
  await screenshot(p, 'calendar');
  await p.locator('.month-grid button').first().click();
  await p.waitForSelector('#imagebox', { state: 'attached' });
  await screenshot(p, 'drawer');
  await p.keyboard.press('Escape');
  await act(p, 'search');
  await fill(p, 'query', 'Sonderzeichen');
  await p.locator('dialog .row').first().click();
  assert.equal(await p.locator('.attachment').count(), 1);
  await p.keyboard.press('Escape');
  await act(p, 'settings');
  await act(p, 'template');
  await fill(p, 'label', 'Neues Board');
  await submit(p);
  assert.equal(await p.locator('h1').innerText(), 'Neues Board');
  await act(p, 'assist');
  await p.waitForSelector('.ai-box textarea');
  await p.waitForSelector('.ai-box');
  await screenshot(p, 'ai-preview');
  await p.keyboard.press('Escape');
  await act(p, 'profile');
  await act(p, 'new-local');
  await fill(p, 'project', 'Mein Büro');
  await submit(p);
  assert.equal(await p.locator('.task').count(), 0);
  await p.waitForTimeout(100);
  await p.reload();
  await p.locator('.proj-head').filter({ hasText: 'Mein Büro' }).waitFor();
  await act(p, 'profile');
  await act(p, 'other-local');
  await p.locator('h1').filter({ hasText: 'Neues Board' }).waitFor();
  assert.deepEqual(errors, []);
});
async function openTeam(b) {
  const p = await tab(b);
  await p.goto(url);
  await p.locator('#entry [name=login]').fill('owner');
  await p.locator('#entry [name=password]').fill(password);
  await p.locator('#entry [type=submit]').click();
  await p.locator('#connection').filter({ hasText: 'Synchronisiert' }).waitFor();
  return p;
}
async function synced(p) {
  await p.locator('#connection').filter({ hasText: 'Synchronisiert' }).waitFor({ timeout: 10000 });
}
test('Browser-Sync, Konfliktlösung, Offline-Warteschlange und KI-Freigabe', { skip: !url }, async (t) => {
  const b = await chromium.launch();
  t.after(() => b.close());
  const a = await openTeam(b),
    p = await openTeam(b);
  const name = 'Konflikttest ' + Date.now();
  await act(a, 'sort');
  await a.getByRole('button', { name: 'Titel A–Z', exact: true }).click();
  await synced(a);
  await act(a, 'col-menu');
  await a.getByRole('button', { name: 'Spalte sortieren' }).click();
  await a.getByRole('button', { name: 'Nach Label', exact: true }).click();
  await synced(a);
  await p.locator('.sort-override').first().click();
  assert.equal(await p.locator('#menu [aria-pressed=true]').getAttribute('aria-label'), 'Nach Label');
  await p.locator('#menu select').selectOption('');
  assert.equal(await p.locator('#menu [aria-pressed=true]').getAttribute('aria-label'), 'Titel A–Z');
  await p.keyboard.press('Escape');
  await act(a, 'add');
  await fill(a, 'title', 'Einmalig ' + name);
  await submit(a);
  await synced(a);
  await p.getByText('Einmalig ' + name, { exact: true }).waitFor();
  await act(a, 'undo');
  await synced(a);
  await p.getByText('Einmalig ' + name, { exact: true }).waitFor({ state: 'detached' });
  await act(a, 'add');
  await fill(a, 'title', name);
  await submit(a);
  await synced(a);
  await p.getByText(name, { exact: true }).waitFor();
  await p.getByText(name, { exact: true }).click();
  await a.getByText(name, { exact: true }).click();
  await fill(a, 'description', 'Erste Version');
  await submit(a);
  await synced(a);
  await fill(p, 'description', 'Zweite Version');
  await p.keyboard.press('Control+a');
  await p.click('[data-format=bold]');
  await submit(p);
  await p.getByText('Änderungen vergleichen').waitFor();
  await screenshot(p, 'conflict');
  await p.locator('input[value=local]').check();
  await submit(p);
  await synced(p);
  await a.waitForTimeout(800);
  await a.getByText(name, { exact: true }).click();
  assert.equal(await a.inputValue('dialog [name=description]'), 'Zweite Version');
  assert.equal(await a.locator('.ql-editor strong').textContent(), 'Zweite Version');
  await a.keyboard.press('Escape');
  await p.context().setOffline(true);
  await act(p, 'add');
  await fill(p, 'title', 'Offline ' + name);
  await submit(p);
  await p.locator('#connection').filter({ hasText: 'Offline' }).waitFor();
  await p.context().setOffline(false);
  await synced(p);
  await a.getByText('Offline ' + name, { exact: true }).waitFor();
  await p.route('**/api/provider', (route) => {
    const { input, service } = route.request().postDataJSON();
    if (service === 'pexels') {
      const image =
        'data:image/jpeg;base64,' +
        require('node:fs').readFileSync('ui/assets/berglicht.jpg').toString('base64');
      return route.fulfill({ json: [{ by: 'Muster', url: 'https://www.pexels.com/', image }] });
    }
    assert(!JSON.stringify(input).includes('base64,'));
    return route.fulfill({
      json: {
        summary: 'Vorschlag',
        actions: [{ kind: 'create', column: input.board.columns[0].id, title: 'KI ' + name, card: '' }],
      },
    });
  });
  await act(p, 'assist');
  await p.getByText('OpenAI ist noch nicht eingerichtet').waitFor();
  await p.waitForSelector('.ai-box textarea');
  await p.getByText('Fristen prüfen', { exact: true }).click();
  const prompt = await p.locator('.ai-box textarea').inputValue();
  assert.match(prompt, /sieben Tagen/);
  await act(p, 'setup-ai');
  await fill(p, 'openai', 'sk-test-only');
  await submit(p);
  await p.getByText('An OpenAI senden').waitFor();
  assert.equal(await p.locator('.ai-box textarea').inputValue(), prompt);
  await screenshot(p, 'ai-chat');
  await p.locator('.ai-box textarea').fill('Schlage einen nächsten Schritt vor.');
  await p.getByText('An OpenAI senden').click();
  await p.getByText('Vorschlag', { exact: true }).waitFor();
  assert.equal(
    await p
      .locator('.task')
      .filter({ hasText: 'KI ' + name })
      .count(),
    0,
  );
  await p.getByText('Auswahl übernehmen').click();
  await p.getByText('KI ' + name, { exact: true }).waitFor();
  await synced(p);
  await p.getByText('KI ' + name, { exact: true }).click();
  await p.click('[data-tool=label]');
  await p.click('.label-editor summary');
  await p.fill('.new-label-name', 'Redaktion');
  await p.click('[data-color="#cd54a3"]');
  await p.click('.label-create button');
  await p.click('[data-tool=cover]');
  await p.locator('.photo-access').getByText('API-Key eingeben').click();
  await p.getByLabel('Pexafy API-Key').fill('pexafy-test-only');
  await p.locator('.photo-key-form .plain').click();
  await p.getByText('Pexafy-Key hinterlegt').waitFor();
  await p.getByText('Key verwalten').click();
  await p.locator('.photo-key-form .remove-key').click();
  await p.getByText('Pexafy einrichten').waitFor();
  await p.selectOption('#pexels select', 'pexels');
  await p.getByLabel('Fotos suchen').fill('Berge');
  await p.locator('#pexels .line button').click();
  await p.locator('.photo-grid button').click();
  await p.locator('#imagebox img').waitFor();
  await submit(p);
  await synced(p);
  await a
    .locator('.task')
    .filter({ hasText: 'KI ' + name })
    .locator('.cover')
    .waitFor();
  const syncedLabel = a.locator('.task').filter({ hasText: 'KI ' + name }).locator('.custom-tag');
  assert.equal(await syncedLabel.textContent(), 'Redaktion');
  assert.equal(await syncedLabel.evaluate((el) => el.style.getPropertyValue('--label-color')), '#cd54a3');
  await act(a, 'assist');
  const teamStorage = await a.evaluate(async () => (await openAIStatus()).canStore);
  await a.getByText(teamStorage ? 'An OpenAI senden' : 'OpenAI ist noch nicht eingerichtet').waitFor();
  await a.keyboard.press('Escape');
  await act(p, 'assist');
  await p.waitForSelector('.ai-box textarea');
  await p.getByText('API-Zugang', { exact: true }).click();
  await act(p, 'remove-key');
  await p.getByText('OpenAI ist noch nicht eingerichtet').waitFor();
  await p.keyboard.press('Escape');
  const list = 'Teamcheck ' + Date.now();
  await createTodo(a, list);
  await synced(a);
  await p.locator('.board-link').filter({ hasText: list }).click();
  await p.locator('#quick-title').fill('Entwurf');
  await addTodo(a, 'Besprechung vorbereiten');
  await synced(a);
  await p.getByText('Besprechung vorbereiten', { exact: true }).waitFor();
  assert.equal(await p.locator('#quick-title').inputValue(), 'Entwurf');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'quick-title');
  await p.locator('.simple-check').first().click();
  await synced(p);
  await a.locator('.simple-done .simple-row').waitFor();
  assert.equal(await a.locator('.simple-open .simple-row').count(), 0);
  await synced(p);
  const savedChats = () =>
    p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('prodo.chat.v1.')));
  assert.ok((await savedChats()).length > 0);
  await act(p, 'profile');
  await act(p, 'logout');
  // Sign-out reloads the document. Wait until the hosted login has initialized.
  await p.locator('#entry [name=login]').waitFor();
  assert.equal(await p.evaluate(() => !!team), false);
  assert.deepEqual(await savedChats(), []);
  assert.deepEqual(errors, []);
});
async function createTodo(p, name) {
  await act(p, 'board-add');
  await fill(p, 'label', name);
  if (name === 'Teamrunde') await screenshot(p, 'choose-board');
  assert.deepEqual(await p.locator('[name=layout]').evaluateAll((els) => els.map((el) => el.value)), [
    'kanban', 'todo', 'blank', 'editorial', 'event', 'software',
  ]);
  await p.locator('dialog label').filter({ hasText: 'To-do-Liste' }).click();
  await submit(p);
  await p.waitForSelector('#quick-title');
}
async function addTodo(p, text) {
  await p.locator('#quick-title').fill(text);
  await p.locator('#quick-title').press('Enter');
  await p.locator('.simple-row').filter({ hasText: text }).waitFor();
}
test('Freie Fläche verschiebt das Kanban in beide Richtungen', async (t) => {
  const b = await chromium.launch();
  t.after(() => b.close());
  const p = await tab(b);
  await p.setViewportSize({ width: 1024, height: 900 });
  await p.goto(local);
  await p.waitForSelector('#canvas.can-pan');
  const left = () => p.locator('#canvas').evaluate((el) => el.scrollLeft);
  // Use the canvas margin below the variable-height cards and their add buttons.
  const y = await p.locator('#canvas').evaluate((el) => el.getBoundingClientRect().bottom - 16);
  await p.mouse.move(890, y);
  await p.mouse.down();
  await p.mouse.move(530, 250, { steps: 10 });
  assert.ok((await left()) > 150);
  await p.mouse.up();
  assert.equal(await p.locator('.panning').count(), 0);
  assert.equal(await p.locator('dialog[open]').count(), 0);
  await p.mouse.move(340, y);
  await p.mouse.down();
  await p.mouse.move(930, 850, { steps: 8 });
  await p.mouse.up();
  assert.equal(await left(), 0);
  await p.locator('.task').first().click();
  await p.waitForSelector('dialog [name=title]');
  await p.keyboard.press('Escape');
  await p.locator('[data-id=list]').click();
  assert.equal(await p.locator('#canvas.can-pan').count(), 0);
  assert.deepEqual(errors, []);
});
test('To-do-Board, Schnelleingabe, Zuordnung, Abhaken, Archiv und Wiederöffnen', async (t) => {
  const b = await chromium.launch();
  t.after(() => b.close());
  const p = await tab(b);
  await p.goto(local);
  await createTodo(p, 'Teamrunde');
  assert.equal(await p.locator('.toolbar').count(), 0);
  await p.keyboard.press('n');
  await p.keyboard.type('Notizen ordnen');
  await p.keyboard.press('Enter');
  await p.getByText('Notizen ordnen', { exact: true }).waitFor();
  assert.equal(await p.evaluate(() => document.activeElement.id), 'quick-title');
  await addTodo(p, 'Präsentation gegenlesen');
  await addTodo(p, 'Raum reservieren');
  await p.locator('.simple-who').first().click();
  await p.locator('#menu button').first().click();
  await p.locator('.simple-who.assigned').waitFor();
  await p.locator('.simple-title').first().click();
  await fill(p, 'due', '2027-01-21');
  await fill(p, 'description', 'Vor dem Workshop');
  await submit(p);
  await p.locator('.simple-check').last().click();
  await p.waitForSelector('.simple-done .simple-row');
  await screenshot(p, 'todo');
  await p.reload();
  await p.locator('.simple-done .simple-row').waitFor();
  assert.equal(await p.locator('.simple-who.assigned').count(), 1);
  assert.equal(await p.locator('.simple-open .date').count(), 1);
  await p.locator('.simple-done .simple-check').click();
  assert.equal(await p.locator('.simple-open .simple-row').count(), 3);
  await p.locator('.simple-check').last().click();
  await act(p, 'board-menu');
  await p.getByText('Erledigte archivieren').click();
  await submit(p);
  assert.equal(await p.locator('.simple-done').count(), 0);
  await act(p, 'undo');
  await p.waitForSelector('.simple-done .simple-row');
  await p.setViewportSize({ width: 390, height: 760 });
  await screenshot(p, 'todo-mobile');
  assert.ok(await p.locator('#canvas').evaluate((el) => el.scrollWidth === el.clientWidth));
  await act(p, 'assist');
  await p.waitForSelector('.ai-box textarea');
  await p.getByText('Doppeltes finden').click();
  await screenshot(p, 'ai-mobile');
  assert.match(await p.locator('.ai-box textarea').inputValue(), /überschneiden/);
  assert.deepEqual(errors, []);
});
test('Desktop-Assistent bietet den API-Key direkt an und versendet Beispiele erst nach Klick', async (t) => {
  const b = await chromium.launch();
  t.after(() => b.close());
  const p = await tab(b);
  await p.addInitScript(() => {
    let configured = false;
    window.__TAURI__ = {
      core: {
        invoke: async (name, params) => {
          if (name === 'read_workspace') return { data: null, revision: 0 };
          if (name === 'write_workspace') return params.revision + 1;
          if (name === 'has_key') return configured;
          if (name === 'set_key') {
            configured = params.value === 'sk-test-only' && params.service === 'openai';
            return;
          }
          if (name === 'provider') {
            window.query = params.input.prompt;
            return { summary: 'Prüfung', actions: [] };
          }
          throw Error(name);
        },
      },
    };
  });
  await p.goto(local);
  await act(p, 'assist');
  await p.getByText('API-Key eingeben').waitFor();
  await screenshot(p, 'ai-first');
  await act(p, 'setup-ai');
  assert.equal(await p.locator('input[name=openai]').getAttribute('type'), 'password');
  await fill(p, 'openai', 'sk-test-only');
  await submit(p);
  await p.waitForSelector('.suggestions');
  assert.equal(await p.locator('.suggestions button').count(), 6);
  await p.getByText('Notizen aufteilen').click();
  assert.equal(await p.evaluate(() => window.query), undefined);
  await p.getByText('An OpenAI senden').click();
  await p.getByText('Prüfung', { exact: true }).waitFor();
  assert.match(await p.evaluate(() => window.query), /Notizen/);
  assert.deepEqual(errors, []);
});
test('Projektassistent · Dialog, Werkzeugplan, Rückfrage, Freigabe und Vorlagen', async (t) => {
  const b = await chromium.launch();
  t.after(() => b.close());
  const p = await tab(b);
  await p.addInitScript(() => {
    window.__TAURI__ = {
      core: {
        invoke: async (name, params) => {
          if (name === 'read_workspace') return { data: null, revision: 0 };
          if (name === 'write_workspace') return params.revision + 1;
          if (name === 'ai_model') return 'gpt-6.3-astra';
          if (name === 'has_key') return true;
          if (name === 'provider') {
            const { input } = params;
            window.lastRequest = input;
            const actions = [
              { kind: 'project', title: 'Organisationsverfügung', ref: 'p1' },
              {
                kind: 'board',
                ref: 'b1',
                project: 'p1',
                title: 'Abstimmung',
                layout: 'kanban',
                columns: [
                  { ref: 's1', title: 'Entwurf', done: false },
                  { ref: 's2', title: 'Prüfung', done: false },
                  { ref: 's3', title: 'Freigegeben', done: true },
                ],
              },
              {
                kind: 'create',
                ref: 'k1',
                column: 's1',
                title: 'Geltungsbereich klären',
                items: ['Bereiche festlegen'],
              },
              { kind: 'create', ref: 'k2', column: 's1', title: 'Verfügung vorbereiten' },
              { kind: 'edit', card: 'k2', field: 'depends', value: 'k1' },
              {
                kind: 'workflow',
                board: 'b1',
                title: 'Prüfung vorbereiten',
                trigger: 'enter',
                to: 's2',
                steps: [
                  { kind: 'assign', value: input.me },
                  { kind: 'workdays', value: input.draft.length ? '5' : '2' },
                ],
              },
            ];
            if (input.draft.length)
              actions.push(
                {
                  kind: 'board',
                  ref: 'b2',
                  project: 'p1',
                  title: 'Versand',
                  layout: 'todo',
                  columns: [
                    { ref: 'o', title: 'Offen', done: false },
                    { ref: 'e', title: 'Erledigt', done: true },
                  ],
                },
                { kind: 'create', ref: 'k3', column: 'o', title: 'Verteiler prüfen' },
              );
            return { summary: 'Entwurf ' + actions.length, actions };
          }
          throw Error(name);
        },
      },
    };
  });
  await p.goto(local);
  await act(p, 'assist');
  await p.waitForSelector('.ai-box textarea');
  assert.equal(await p.locator('[aria-label=Reasoning]').inputValue(), 'medium');
  await screenshot(p, 'v1-chat');
  await p.locator('.ai-box textarea').fill('Organisationsverfügung planen');
  await p.keyboard.press('Enter');
  await p.getByText('Entwurf 6').waitFor();
  assert.equal(await p.locator('.draft-box .tick').count(), 6);
  assert.equal(await p.locator('.project').count(), 2);
  await p.keyboard.press('Escape');
  await act(p, 'assist');
  await p.getByText('Entwurf 6').waitFor();
  await p.selectOption('[aria-label=Reasoning]', 'high');
  await p.locator('.ai-box textarea').fill('Bitte Versand ergänzen und fünf Arbeitstage vorsehen.');
  await p.keyboard.press('Enter');
  await p.getByText('Entwurf 8').waitFor();
  assert.deepEqual(
    await p.evaluate(() => [
      lastRequest.effort,
      lastRequest.draft.length,
      lastRequest.history.length,
      lastRequest.scope,
    ]),
    ['high', 6, 2, 'board'],
  );
  await screenshot(p, 'v1-draft');
  await p.locator('.draft-rule summary').click();
  await p.locator('.draft-rule input').fill('4');
  await p.locator('.draft-rule button').click();
  await p.getByText(/Änderungen auf einer Kopie/).waitFor();
  await p.locator('.draft-rule input').fill('5');
  await p.locator('.draft-box .tick input').nth(1).uncheck();
  assert.ok(await p.locator('.draft-box .primary').isDisabled());
  await p.locator('.draft-box .tick input').nth(1).check();
  await p.locator('.draft-box .primary').click();
  await p.getByRole('heading', { name: 'Abstimmung' }).waitFor();
  assert.equal(await p.locator('.waiting').count(), 1);
  assert.equal(await p.evaluate(() => board.rules[0].actions[1].value), '5');
  await p.locator('.task').last().click();
  await p.selectOption('[name=col]', { label: 'Freigegeben' });
  await submit(p);
  await p.getByText(/Zuerst erledigen/).waitFor();
  assert.equal(await p.locator('.lane').last().locator('.task').count(), 0);
  await p.locator('dialog[open] [name=col]').waitFor();
  await p.selectOption('[name=col]', { label: 'Prüfung' });
  await submit(p);
  assert.ok(
    await p.evaluate(() => board.columns[1].cards[0].due && board.columns[1].cards[0].who.length === 1),
  );
  assert.equal(await p.locator('[data-act=overview]').count(), 0);
  await p.locator('[data-act=project-menu]').last().click();
  await p.getByText('Als Vorlage speichern').click();
  await submit(p);
  await act(p, 'project-add');
  await p.locator('[data-template-index]').first().click();
  await fill(p, 'label', 'Organisation 2');
  await submit(p);
  assert.equal(await p.locator('.project').count(), 4);
  assert.ok(
    await p.evaluate(
      () =>
        !board.rules[0].enabled &&
        board.columns[1].cards[0].depends[0] === board.columns[0].cards[0].id &&
        !board.columns[1].cards[0].due,
    ),
  );
  await act(p, 'undo');
  assert.equal(await p.locator('.project').count(), 3);
  assert.deepEqual(errors, []);
});
test('Workflows · Testlauf, Karten- und Boardbuttons, Zeitplan, Protokoll', async (t) => {
  const b = await chromium.launch();
  t.after(() => b.close());
  const p = await tab(b);
  await p.goto(local);
  await act(p, 'board-add');
  await fill(p, 'label', 'Planung');
  await submit(p);
  await act(p, 'add');
  await fill(p, 'title', 'Entwurf testen');
  await submit(p);
  await act(p, 'rules');
  await fill(p, 'ruleName', 'Zur Prüfung');
  await p.selectOption('[name=trigger]', 'button');
  await p.selectOption('[name=action]', 'move');
  await p.selectOption('[name=value]', { label: 'In Prüfung' });
  await act(p, 'step-add');
  await p.locator('[name=action]').last().selectOption('workdays');
  await p.locator('[name=value]').last().fill('5');
  await act(p, 'try-rule');
  await p.locator('#trial').filter({ hasText: '2 Änderungen' }).waitFor();
  await screenshot(p, 'v1-workflow');
  assert.equal(await p.locator('.lane').first().locator('.task').count(), 1);
  await submit(p);
  await p.locator('.task').first().click();
  await act(p, 'card-run');
  await p.locator('.lane').nth(2).locator('.date').waitFor();
  await act(p, 'rules');
  await p.locator('.flow-history').first().waitFor();
  await act(p, 'new-rule');
  await fill(p, 'ruleName', 'Alle markieren');
  await p.selectOption('[name=trigger]', 'bulk');
  await p.selectOption('[name=action]', 'label');
  await p.selectOption('[name=value]', 'Feedback');
  await submit(p);
  await act(p, 'bulk-run');
  await submit(p);
  await p.locator('.task .tag').filter({ hasText: 'Feedback' }).waitFor();
  await act(p, 'rules');
  await act(p, 'repeat');
  await fill(p, 'ruleName', 'Wochenstart');
  await fill(p, 'next', await p.evaluate(() => wallClock(new Date(Date.now() - 120000))));
  await fill(p, 'value', 'Status {datum}');
  await submit(p);
  await p.evaluate(() => {
    localTimers();
    localTimers();
  });
  assert.equal(await p.locator('.task').count(), 2);
  await act(p, 'rules');
  await screenshot(p, 'v1-log');
  await p.keyboard.press('Escape');
  await p.waitForTimeout(200);
  await p.reload();
  await p.waitForSelector('.task');
  await p.evaluate(() => localTimers());
  assert.equal(await p.locator('.task').count(), 2);
  assert.deepEqual(errors, []);
});
test('Stream-Abbruch, Bereichsgrenzen und sichere Planvalidierung', async (t) => {
  const b = await chromium.launch();
  t.after(() => b.close());
  const p = await tab(b);
  await p.addInitScript(() => {
    let finish;
    window.__TAURI__ = {
      core: {
        Channel: class {},
        invoke: async (name, params) => {
          if (name === 'read_workspace') return { data: null, revision: 0 };
          if (name === 'write_workspace') return params.revision + 1;
          if (name === 'has_key') return true;
          if (name === 'ai_model') return 'gpt-6.3-astra';
          if (name === 'ai_stream') {
            window.requested = params.input;
            params.updates.onmessage('Text wird übertragen');
            return new Promise((resolve) => {
              finish = resolve;
            });
          }
          if (name === 'stop_ai') {
            window.stopped = true;
            finish({ summary: 'Verspätete Antwort', actions: [] });
            return;
          }
          throw Error(name);
        },
      },
    };
  });
  await p.goto(local);
  await act(p, 'assist');
  await p.locator('.ai-box textarea').fill('Was ist heute wichtig?');
  await p.keyboard.press('Enter');
  await p.getByText('Text wird übertragen').waitFor();
  await p.getByText('Abbrechen', { exact: true }).click();
  await p.getByText(/Abgebrochen/).waitFor();
  assert.equal(await p.evaluate(() => window.stopped), true);
  assert.equal(await p.getByText('Verspätete Antwort').count(), 0);
  assert.equal(await p.evaluate(() => window.requested.projects[0].boards.length), 1);
  await p.selectOption('[aria-label=Kontext]', 'project');
  assert.equal(await p.locator('.ai-box textarea').inputValue(), '');
  await p.keyboard.press('Escape');
  const checks = await p.evaluate(() => {
    const before = JSON.stringify(data);
    const test = (plan, scope = 'board') => {
      try {
        compilePlan(plan, scope);
        return false;
      } catch {
        return true;
      }
    };
    const a = rows(board)[0].c.id,
      b = rows(board)[1].c.id;
    const rename = { kind: 'rename', card: projectFor(board).boards[1].id, title: 'Neu' };
    return [
      test([rename]),
      !test([rename], 'project'),
      test([
        { kind: 'edit', card: a, field: 'depends', value: b },
        { kind: 'edit', card: b, field: 'depends', value: a },
      ]),
      test([{ kind: 'project', title: 'Leer', ref: 'x' }]),
      test([{ kind: 'delete' }]),
      JSON.stringify(data) === before,
    ];
  });
  assert.ok(checks.every(Boolean));
  assert.deepEqual(errors, []);
});
async function simulatedDesktop(t, options = {}) {
  const b = await chromium.launch();
  t.after(() => b.close());
  const p = await tab(b);
  await p.addInitScript(({ image }) => {
    const keys = new Map([['openai', true]]);
    window.calls = [];
    window.stops = 0;
    window.__TAURI__ = {
      core: {
        Channel: class {},
        invoke: async (name, params) => {
          if (name === 'read_workspace')
            return (
              JSON.parse(sessionStorage.getItem('mock-workspace') || 'null') || { data: null, revision: 0 }
            );
          if (name === 'write_workspace') {
            sessionStorage.setItem(
              'mock-workspace',
              JSON.stringify({ data: params.data, revision: params.revision + 1 }),
            );
            return params.revision + 1;
          }
          if (name === 'set_key') {
            keys.set(params.service, !!params.value);
            return;
          }
          if (name === 'has_key') return !!keys.get(params.service);
          if (name === 'ai_model') return 'gpt-6.3-astra';
          if (name === 'ai_stream') {
            window.calls.push(params.input);
            window.partial = params.updates.onmessage;
            return new Promise((resolve) => {
              window.finish = resolve;
            });
          }
          if (name === 'stop_ai') {
            window.stops++;
            return;
          }
          if (name === 'provider' && params.service === 'pexafy' && keys.get('pexafy')) {
            window.calls.push(params);
            return [{ image, url: 'https://www.pexels.com/photo/42', by: 'Sam' }];
          }
          throw Error(name);
        },
      },
    };
  }, options);
  await p.goto(local);
  await p.waitForSelector('.task');
  return p;
}
async function selectAvatar(p) {
  await p.locator('.photo-editor input[type=file]').setInputFiles(path.resolve('ui/assets/p2.jpg'));
  await p.locator('.photo-editor canvas').waitFor();
}
test('Avatar · Ausschnitt, Abbrechen, lokaler Neustart und Entfernen', async (t) => {
  const p = await simulatedDesktop(t);
  const avatar = p.locator('.profile img');
  const original = await avatar.getAttribute('src');
  await act(p, 'profile');
  await act(p, 'account');
  await p.locator('.photo-editor input[type=file]').setInputFiles({
    name: 'kaputt.png', mimeType: 'image/png', buffer: Buffer.from('not a picture'),
  });
  await p.locator('.form-feedback').waitFor();
  await selectAvatar(p);
  await p.locator('.photo-crop input').press('End');
  const canvas = p.locator('.photo-editor canvas');
  const before = await canvas.evaluate((el) => el.toDataURL());
  await canvas.press('ArrowDown');
  assert.notEqual(await canvas.evaluate((el) => el.toDataURL()), before);
  await p.keyboard.press('Escape');
  assert.equal(await avatar.getAttribute('src'), original);
  await act(p, 'settings');
  await act(p, 'account');
  await selectAvatar(p);
  await p.locator('.photo-crop input').press('PageUp');
  const box = await canvas.boundingBox();
  const start = await canvas.evaluate((el) => el.toDataURL());
  await p.mouse.move(box.x + 42, box.y + 42);
  await p.mouse.down();
  await p.mouse.move(box.x + 54, box.y + 50);
  await p.mouse.up();
  assert.notEqual(await canvas.evaluate((el) => el.toDataURL()), start);
  await screenshot(p, 'avatar-profile');
  await submit(p);
  const src = await avatar.getAttribute('src');
  assert.match(src, /^data:image\/webp;base64,/);
  assert.equal(await avatar.evaluate(async (el) => { await el.decode(); return el.naturalWidth; }), 192);
  assert.equal(await p.locator('.top-people img').first().getAttribute('src'), src);
  assert.ok(await p.locator('.task img.avatar[src^="data:"]').count());
  await p.evaluate(() => queue);
  await p.reload();
  assert.equal(await avatar.getAttribute('src'), src);
  await act(p, 'profile');
  await act(p, 'account');
  await p.getByText('Bild entfernen').click();
  await submit(p);
  await p.evaluate(() => queue);
  await p.reload();
  await p.locator('.profile .letters').waitFor();
  assert.deepEqual(errors, []);
});
test('Avatar · Team-Sync, Serverfehler, MCP und Entfernen', { skip: !url }, async (t) => {
  const b = await chromium.launch();
  t.after(() => b.close());
  const a = await openTeam(b);
  const other = await openTeam(b);
  await act(a, 'team');
  await a.locator('.people-list [data-act=account]').click();
  await selectAvatar(a);
  await a.route('**/api/avatar', (route) => route.fulfill({ status: 404 }), { times: 1 });
  await submit(a);
  await a.locator('.form-feedback').filter({ hasText: 'Teamserver' }).waitFor();
  await submit(a);
  await other.locator('.profile img').waitFor({ timeout: 10000 });
  assert.equal(await other.locator('.profile img').getAttribute('src'), await a.locator('.profile img').getAttribute('src'));
  const state = await a.evaluate(async () => {
    const { code } = await request('invite', { role: 'guest', scope: data.projects[0].id });
    const { token } = await request('register', {
      code, name: 'Gast mit Profilbild', login: crypto.randomUUID(), password: crypto.randomUUID(),
    }, team.url, '');
    const guest = (path, body) => request(path, body, team.url, token);
    const ownerPhoto = data.people[0].photo;
    const view = await guest('sync');
    const ownPhoto = view.people.find((p) => p.id === team.me.id).photo;
    const read = await guest('mcp', {});
    const snapshot = await request('sync', null, team.url, read.token);
    await guest('mcp', { revoke: true });
    await guest('avatar', { photo: ownerPhoto });
    const changed = await guest('sync');
    await guest('avatar', { photo: '' });
    const after = await guest('sync');
    await guest('logout', {});
    return {
      visible: !!ownerPhoto && ownPhoto === ownerPhoto,
      hiddenFromMcp: snapshot.people.every((p) => !p.photo),
      guestUpdated: changed.people[0].photo === ownerPhoto && !after.people[0].photo,
      ownerUnchanged: after.people.find((p) => p.id === team.me.id).photo === ownerPhoto,
    };
  });
  assert.deepEqual(state, { visible: true, hiddenFromMcp: true, guestUpdated: true, ownerUnchanged: true });
  await act(other, 'profile');
  await act(other, 'account');
  await other.getByText('Bild entfernen').click();
  await submit(other);
  await a.locator('.profile .letters').waitFor({ timeout: 10000 });
  assert.deepEqual(errors, []);
});
test('Chatverlauf · Eingabe, Hintergrund, Entwürfe, Verlaufsspalte und Wiederanlauf', async (t) => {
  const p = await simulatedDesktop(t);
  const input = p.getByLabel('Auftrag', { exact: true });
  const status = p.locator('.response-status time');
  await act(p, 'assist');
  await input.fill('Faschingsfeier im Jugendhaus');
  await input.press('Enter');
  await status.waitFor();
  assert.equal(await input.inputValue(), '');
  await p.evaluate(() => window.partial('Ich plane ein Fest.'));
  await p.getByText('Antwort wird vervollständigt …').waitFor();
  await input.fill('Noch ein Hinweis');
  await p.keyboard.press('Escape');
  await act(p, 'assist');
  await p.getByText('Ich plane ein Fest.').waitFor();
  assert.equal(await input.inputValue(), 'Noch ein Hinweis');
  await p.waitForFunction(() => document.querySelector('.response-status time')?.textContent !== '0:00');
  await screenshot(p, 'v11-progress');
  await p.locator('.panel-top [data-act=close]').click();
  await p.evaluate(() =>
    window.finish({
      summary: 'Plan für die Feier',
      actions: [
        { kind: 'create', column: window.calls[0].board.columns[0].id, title: 'Erste Aufgabe' },
        { kind: 'create', column: window.calls[0].board.columns[0].id, title: 'Zweite Aufgabe' },
      ],
    }),
  );
  await act(p, 'assist');
  await p.getByText('Plan für die Feier', { exact: true }).waitFor();
  assert.equal(await status.count(), 0);
  assert.equal(await p.evaluate(() => window.stops), 0);
  assert.equal(await input.inputValue(), 'Noch ein Hinweis');
  await p.locator('.draft-box .tick input').nth(1).uncheck();
  await p.getByText('Neuer Chat', { exact: true }).click();
  assert.equal(await input.inputValue(), '');
  await input.fill('Zweites Thema');
  await input.press('Enter');
  await status.waitFor();
  assert.deepEqual(await p.evaluate(() => window.calls[1].history), []);
  await p.locator('.history-open').filter({ hasText: 'Faschingsfeier' }).click();
  await p.evaluate(() => window.finish({ summary: 'Zweite Antwort', actions: [] }));
  assert.equal(await p.locator('.chat-assistant').textContent(), 'Plan für die Feier');
  await p.reload();
  await act(p, 'assist');
  await p.getByText('Plan für die Feier', { exact: true }).waitFor();
  assert.equal(await input.inputValue(), 'Noch ein Hinweis');
  assert.equal(await p.locator('.draft-box .tick input').nth(1).isChecked(), false);
  assert.equal(await p.locator('.history-open').count(), 2);
  await p.getByLabel('Optionen für Zweites Thema').click();
  await p.getByText('Umbenennen', { exact: true }).click();
  await p.getByLabel('Chatname').fill('Meine Fristen');
  await p.getByLabel('Chatname').press('Enter');
  await p.getByLabel('Chats durchsuchen').fill('Fristen');
  assert.equal(await p.locator('.history-open').count(), 1);
  await p.locator('.history-open').click();
  await p.getByText('Zweite Antwort').waitFor();
  await p.locator('.history-toggle').click();
  assert.equal(await p.locator('.conversation-list').count(), 0);
  await p.setViewportSize({ width: 390, height: 720 });
  await p.locator('.history-toggle').click();
  await p.getByLabel('Optionen für Meine Fristen').click();
  await p.getByText('Löschen', { exact: true }).click();
  await screenshot(p, 'v11-history-mobile');
  await p.getByText('Chat löschen', { exact: true }).click();
  await p.getByText('Plan für die Feier', { exact: true }).waitFor();
  assert.equal(await p.locator('.conversation-list').count(), 0);
  await input.press('Enter');
  await status.waitFor();
  await p.reload();
  await act(p, 'assist');
  await p.getByText('Anfrage unterbrochen.').waitFor();
  assert.equal(await p.evaluate(() => window.calls.length), 0);
  await p.getByText('Erneut senden').click();
  await status.waitFor();
  assert.equal(await p.evaluate(() => window.calls[0].prompt), 'Noch ein Hinweis');
  assert.equal(await p.evaluate(() => window.calls[0].history.length), 2);
  await p.evaluate(() => window.finish({ summary: 'Hinweis gelesen', actions: [] }));
  await p.getByText('Hinweis gelesen').waitFor();
  assert.equal(await p.locator('.chat-user').count(), 2);
  assert.deepEqual(errors, []);
});
test('Karten schützen · Außenklick, Escape, X, Abbrechen, Archiv, Felder, Dateien und Checkliste', async (t) => {
  const p = await simulatedDesktop(t);
  const modal = p.locator('.discard-confirm[open]');
  const drawer = p.locator('dialog.drawer[open]');
  const outside = () => p.mouse.click(125, 190);
  await act(p, 'add');
  await fill(p, 'title', 'Noch nicht gespeichert');
  await fill(p, 'description', 'Wichtige Details');
  await outside();
  await modal.waitFor();
  await screenshot(p, 'v11-discard');
  await modal.getByText('Weiter bearbeiten').click();
  assert.equal(await drawer.locator('[name=description]').inputValue(), 'Wichtige Details');
  await p.keyboard.press('Escape');
  await modal.waitFor();
  await p.keyboard.press('Escape');
  await modal.waitFor({ state: 'hidden' });
  await drawer.locator('.panel-top button').click();
  await modal.getByText('Weiter bearbeiten').click();
  await drawer.locator('.cancel').click();
  await modal.getByText('Verwerfen', { exact: true }).click();
  await drawer.waitFor({ state: 'hidden' });
  assert.equal(await p.locator('.task').filter({ hasText: 'Noch nicht gespeichert' }).count(), 0);
  assert.equal(
    await p.evaluate(() => allRows().some(({ c }) => c.title === 'Noch nicht gespeichert')),
    false,
  );
  await p.locator('.task').first().click();
  const original = await drawer.locator('[name=description]').inputValue();
  await fill(p, 'description', 'Vorübergehender Text');
  await fill(p, 'description', original);
  await outside();
  await drawer.waitFor({ state: 'hidden' });
  await p.locator('.task').first().click();
  await fill(p, 'next', 'Prüfpunkt');
  await drawer.locator('[name=next]').press('Enter');
  await outside();
  await modal.getByText('Weiter bearbeiten').click();
  await drawer.locator('[data-act=archive-card]').click();
  await modal.getByText('Verwerfen und archivieren').waitFor();
  await modal.getByText('Weiter bearbeiten').click();
  await submit(p);
  await p.locator('.task').first().click();
  await drawer.locator('#items [type=checkbox]').last().click();
  await outside();
  await modal.getByText('Verwerfen', { exact: true }).click();
  await p.locator('.task').first().click();
  assert.equal(await drawer.locator('#items [type=checkbox]').last().isChecked(), false);
  await drawer
    .locator('#attach')
    .setInputFiles({ name: 'Test.txt', mimeType: 'text/plain', buffer: Buffer.from('abc') });
  await drawer.getByText('Test.txt', { exact: true }).waitFor();
  await outside();
  await modal.getByText('Weiter bearbeiten').click();
  await drawer.getByText('Test.txt', { exact: true }).waitFor();
  await submit(p);
  assert.deepEqual(errors, []);
});
test('Karten · Label auf dem Bild, Textvorschau und formatierte Beschreibungen', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const p = await tab(browser);
  await p.goto(local);
  const card = p.locator('.task').filter({ has: p.locator('img.cover') }).first();
  const [cover, tag] = await Promise.all([card.locator('.cover').boundingBox(),card.locator('.tag').boundingBox()]);
  assert.ok(tag.x + tag.width <= cover.x + cover.width && tag.x > cover.x + cover.width/2);
  assert.ok(tag.y > cover.y && tag.y + tag.height < cover.y + cover.height/2);
  await card.click();
  const editor = p.locator('.ql-editor');
  const fmt = name => p.click('[data-format=' + name + ']');
  await fill(p, 'description', 'Sommerprogramm');
  await p.keyboard.press('End');
  await fmt('header');
  await p.keyboard.press('Enter');
  await p.click('.description-actions [value=bullet]');
  await fmt('bold');
  await p.keyboard.type('Datum');
  await fmt('bold');
  await p.keyboard.press('Enter');
  await fmt('italic');
  await p.keyboard.type('Uhrzeit');
  await fmt('italic');
  await p.keyboard.press('Enter');
  await p.click('.description-actions [value=ordered]');
  await p.keyboard.type('Test <img> ' + 'Text '.repeat(24));
  const before = await p.inputValue('[name=description]');
  assert.match(before,/^Sommerprogramm\nDatum\nUhrzeit\nTest <img>/);
  await submit(p);
  await p.evaluate(()=>queue);
  await p.reload();
  const preview = card.locator('strong + .card-excerpt');
  assert.equal(await preview.locator('img').count(),0);
  assert.match(await preview.textContent(),/^Sommerprogramm Datum Uhrzeit Test <img> .*…$/);
  assert.ok(await preview.evaluate(el => el.offsetHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight)*2)));
  await card.click();
  assert.equal(await p.inputValue('[name=description]'),before);
  assert.equal(await editor.locator('h2').textContent(), 'Sommerprogramm');
  assert.equal(await editor.locator('[data-list=bullet] strong').textContent(), 'Datum');
  assert.equal(await editor.locator('[data-list=bullet] em').textContent(), 'Uhrzeit');
  assert.equal(await editor.locator('[data-list=ordered]').count(),1);
  await editor.click();
  await p.keyboard.press('Control+a');
  await fmt('underline');
  await p.keyboard.press('Escape');
  await p.locator('.discard-action').click();
  await card.click();
  assert.equal(await editor.locator('u').count(),0);
  await p.click('[data-act=archive-card]');
  await act(p,'archive');
  await p.locator('.archive-open').filter({ hasText: 'Sommerprogramm' }).click();
  assert.equal(await editor.getAttribute('contenteditable'),'false');
  assert.equal(await editor.locator('h2').textContent(),'Sommerprogramm');
  assert.deepEqual(errors,[]);
});
test('Karten · letzte Formatierung dauerhaft entfernen', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const p = await tab(browser);
  await p.goto(local);
  const card = p.locator('.task').first();
  await card.click();
  await fill(p, 'description', 'Freigabe');
  for (const formatted of [true, false]) {
    await p.locator('.ql-editor').click();
    await p.keyboard.press('Control+a');
    await p.click('[data-format=strike]');
    await submit(p);
    await p.evaluate(() => queue);
    await p.reload();
    await card.click();
    assert.equal(await p.locator('.ql-editor s').count(), Number(formatted));
    assert.equal(await p.inputValue('[name=description]'), 'Freigabe');
  }
  assert.deepEqual(errors, []);
});
test('Kartenleiste · eigene Projektlabels, Farben, Fälligkeit, Verwerfen und Mobilansicht', async (t) => {
  const b = await chromium.launch();
  t.after(() => b.close());
  const p = await tab(b);
  await p.goto(local);
  await act(p, 'add');
  const tool = (id) => p.click('[data-tool=' + id + ']');
  const createLabel = async (name) => {
    await tool('label');
    await p.click('.label-editor summary');
    await p.fill('.new-label-name', name);
    await p.click('[data-color="#079e98"]');
    await p.click('.label-create button');
  };
  assert.equal(await p.locator('.card-tool:visible').count(), 5);
  assert.equal(await p.locator('.tool-pane:visible,.cv-section:visible,#attached:visible').count(), 0);
  await createLabel('Verwerfen');
  await p.keyboard.press('Escape');
  await p.locator('.discard-action').click();
  await act(p, 'add');
  await fill(p, 'title', 'Sommerprogramm');
  await createLabel('Kultur & Musik');
  await tool('due');
  await p.locator('.date-quick button').nth(1).click();
  const chooser = p.waitForEvent('filechooser');
  await tool('attach');
  await (await chooser).setFiles({ name: 'Probe.txt', mimeType: 'text/plain', buffer: Buffer.from('ok') });
  await p.locator('.attachment').waitFor();
  await submit(p);
  await p.evaluate(() => queue);
  await p.reload();
  const task = p.locator('.task').filter({ hasText: 'Sommerprogramm' });
  assert.equal(await task.locator('.tag').textContent(), 'Kultur & Musik');
  assert.equal(await task.locator('.tag').evaluate(el=>el.style.getPropertyValue('--label-color')), '#079e98');
  await task.click();
  assert.equal(await p.locator('[name=due]').inputValue(),await p.evaluate(()=>day(1)));
  assert.equal(await p.locator('.card-tool[data-tool=attach]').getAttribute('data-count'),'1');
  await p.setViewportSize({width:360,height:640});
  for (const key of ['canva','cover','label','due']) {
    await tool(key);
    const pane = p.locator('.tool-pane:visible');
    assert.equal(await pane.count(),1);
    assert.equal(await pane.evaluate(el=>el.scrollWidth <= el.clientWidth),true);
    await p.keyboard.press('Escape');
    await pane.waitFor({state:'hidden'});
  }
  await p.keyboard.press('Escape');
  await act(p,'add');
  await tool('label');
  assert.equal(await p.locator('.label-list').getByText('Verwerfen').count(),0);
  await p.locator('.label-list').getByText('Kultur & Musik').click();
  await createLabel('kultur & musik');
  await p.getByText('Dieses Label gibt es bereits.').waitFor();
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  await p.locator('.discard-action').click();
  await act(p,'filter');
  await p.selectOption('dialog [name=label]','Kultur & Musik');
  await submit(p);
  assert.equal(await p.locator('.task').count(),1);
  assert.deepEqual(errors, []);
});
test('Pexafy · Zugang aus der Karte, Suche, Bildnachweis, Verwerfen und Speichern', async (t) => {
  const image =
    'data:image/jpeg;base64,' + require('node:fs').readFileSync('ui/assets/berglicht.jpg', 'base64');
  const p = await simulatedDesktop(t, { image });
  await p.locator('.task').first().click();
  await p.click('[data-tool=cover]');
  await p.getByText('API-Key eingeben', { exact: true }).click();
  await p.getByLabel('Pexafy API-Key').fill('pexafy-test-only');
  await screenshot(p, 'v11-pexafy');
  await p.locator('.photo-key-form .plain').click();
  await p.getByText('Pexafy-Key hinterlegt').waitFor();
  await p.getByLabel('Fotos suchen').fill('Bühne mit bunten Lampen');
  await p.getByLabel('Fotos suchen').press('Enter');
  await p.locator('.photo-grid button').click();
  await p.locator('#imagebox small').filter({ hasText: 'via Pexafy' }).waitFor();
  assert.equal(await p.locator('#imagebox a').getAttribute('href'), 'https://www.pexels.com/photo/42');
  assert.deepEqual(await p.evaluate(() => window.calls), [
    { service: 'pexafy', input: { query: 'Bühne mit bunten Lampen' } },
  ]);
  await p.mouse.click(50, 90);
  await p.getByText('Weiter bearbeiten').click();
  await submit(p);
  await p.locator('.task').first().click();
  assert.match(await p.locator('#imagebox img').getAttribute('src'), /^data:image\/webp/);
  assert.equal(await p.locator('#imagebox a').textContent(), 'Sam · Pexels');
  assert.ok(
    await p.evaluate(
      () => !JSON.stringify([localStorage, sessionStorage, data]).includes('pexafy-test-only'),
    ),
  );
  await p.locator('#imagebox button').click();
  await p.keyboard.press('Escape');
  await p.getByText('Verwerfen', { exact: true }).click();
  await p.locator('.task').first().click();
  await p.locator('#imagebox a').waitFor();
  assert.deepEqual(errors, []);
});
test('Verlauf trennt Arbeitsbereiche und wechselt zum Board des Gesprächs', async (t) => {
  const p = await simulatedDesktop(t);
  await act(p, 'assist');
  const input = p.getByLabel('Auftrag', { exact: true });
  await input.fill('Aufgaben für die Website');
  await p.keyboard.press('Escape');
  await p.locator('.board-link').filter({ hasText: 'Brand Design' }).click();
  await act(p, 'assist');
  assert.equal(await input.inputValue(), '');
  await input.fill('Zweiter Entwurf');
  await p.locator('.history-open').filter({ hasText: 'Aufgaben für die Website' }).click();
  assert.equal(await input.inputValue(), 'Aufgaben für die Website');
  await input.press('Enter');
  await p.locator('.response-status time').waitFor();
  assert.equal(await p.evaluate(() => window.calls[0].board.name), 'Website Relaunch');
  await p.evaluate(() => window.finish({ summary: 'Nur im ersten Arbeitsbereich', actions: [] }));
  await p.getByText('Nur im ersten Arbeitsbereich').waitFor();
  await p.keyboard.press('Escape');
  await act(p, 'profile');
  await act(p, 'new-local');
  await fill(p, 'project', 'Unabhängig');
  await submit(p);
  await act(p, 'assist');
  await input.waitFor();
  assert.equal(await p.locator('.history-open').count(), 0);
  await p.keyboard.press('Escape');
  await act(p, 'profile');
  await act(p, 'other-local');
  await act(p, 'assist');
  await p.getByText('Nur im ersten Arbeitsbereich').waitFor();
  assert.equal(await p.locator('.history-open').count(), 2);
  assert.deepEqual(errors, []);
});
test('Archiv als Seite · Suche, Vorschau, Wiederherstellen, Gast und Boardfilter', async (t) => {
  const p = await simulatedDesktop(t);
  await p.evaluate(() => {
    const cards = rows(board);
    cards.slice(0, 4).forEach(({ c }) => archiveCard(c));
    cards[0].c.files = [{ name: 'Beispiel.txt', data: 'data:text/plain;base64,QQ==' }];
    const older = rows(allBoards()[1])[0].c;
    older.archived = true;
    render();
  });
  await act(p, 'board-menu');
  await p.getByText('Archiv öffnen', { exact: true }).click();
  assert.equal(await p.locator('.archive-row').count(), 4);
  assert.equal(await p.locator('dialog[open]').count(), 0);
  await act(p, 'archive-back');
  await act(p, 'archive');
  assert.equal(await p.locator('.archive-row').count(), 5);
  await screenshot(p, 'archive-view');
  const search = p.getByLabel('Archiv durchsuchen');
  await search.fill('Beispiel.txt');
  assert.equal(await p.locator('.archive-row').count(), 1);
  await p.locator('.archive-open').click();
  await p.locator('.archive-details .comment').first().waitFor();
  assert.equal(await p.locator('.archive-details input, .archive-details textarea').count(), 0);
  await p.locator('.archive-file').filter({ hasText: 'Beispiel.txt' }).waitFor();
  await screenshot(p, 'archive-detail');
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('.archive-row').count(), 1);
  await p.locator('.archive-open').click();
  await p.locator('dialog [data-act=restore]').click();
  assert.equal(await p.locator('.archive-row').count(), 0);
  await act(p, 'undo');
  assert.equal(await p.locator('.archive-row').count(), 1);
  await search.fill('');
  await p.setViewportSize({ width: 390, height: 780 });
  await screenshot(p, 'archive-mobile');
  assert.equal(await p.evaluate(() => canvas.scrollWidth <= canvas.clientWidth), true);
  await p.evaluate(() => { team = { me: { role: 'guest' } }; render(); });
  await p.locator('.archive-open').first().click();
  assert.equal(await p.locator('[data-act=restore]').count(), 0);
  assert.deepEqual(errors, []);
});
test('Arbeitsbereiche · nur lokale Daten nach Namensbestätigung löschen', async (t) => {
  const p = await simulatedDesktop(t);
  const create = async (label) => {
    await act(p, 'profile');
    await act(p, 'new-local');
    await fill(p, 'project', label);
    await submit(p);
  };
  await create('Koordination');
  await p.evaluate(() => {
    const owner = JSON.stringify(['local', data.people[0].id]);
    localStorage.setItem('prodo.chat.v1.' + encodeURIComponent(owner) + '.deletion-test','{}');
    localStorage.setItem('prodo.chat.v1.unrelated.keep','{}');
  });
  await create('Notizen');
  await act(p, 'profile');
  await screenshot(p, 'workspace-list');
  const remove = (name) => p.getByRole('button', { name: 'Lokalen Arbeitsbereich löschen · ' + name }).click();
  await remove('Koordination');
  await fill(p,'confirmLocal','Notizen');
  assert.ok(await p.locator('.delete-workspace [type=submit]').isDisabled());
  await p.keyboard.press('Escape');
  await act(p,'profile');
  await remove('Koordination');
  await fill(p,'confirmLocal','Koordination');
  await submit(p);
  await p.waitForFunction(() => vault.others.length === 1);
  await p.waitForFunction(() => !Object.keys(localStorage).some((key) => key.endsWith('.deletion-test')));
  assert.equal(await p.evaluate(() => localStorage.getItem('prodo.chat.v1.unrelated.keep')), '{}');
  await p.reload();
  await act(p,'profile');
  assert.equal(await p.locator('[data-act=delete-local]').count(),2);
  await remove('Notizen');
  await fill(p,'confirmLocal','Notizen');
  await submit(p);
  await p.waitForSelector('.task');
  await act(p,'profile');
  await remove('Auf diesem Gerät');
  await fill(p,'confirmLocal','Auf diesem Gerät');
  await submit(p);
  await p.waitForFunction(() => allRows().length === 0);
  await p.reload();
  await p.waitForSelector('h1');
  assert.equal(await p.evaluate(() => allRows().length),0);
  assert.deepEqual(errors, []);
});
test('Desktop-Sitzung · Neustart, Abwahl, Ablauf und getrennte Teamkopie', async (t) => {
  const b = await chromium.launch();
  t.after(() => b.close());
  const p = await tab(b);
  let stored = null;
  await p.exposeFunction('credential', ({action,url,id,token}) => {
    if (action === 'save') stored = {url,id,token};
    if (action === 'forget') stored = null;
    if (action === 'read' && stored?.url === url && stored?.id === id) return stored.token;
    return null;
  });
  await p.addInitScript(() => {
    window.__TAURI__ = { core: { invoke: async (method, args) => {
      if (method === 'team_session') return window.credential(args);
      if (method === 'read_workspace') return JSON.parse(sessionStorage.getItem('mock') || 'null') || { revision:0, data:null };
      if (method === 'write_workspace') {
        sessionStorage.setItem('mock', JSON.stringify({ data:args.data, revision:args.revision+1 }));
        return args.revision+1;
      }
    }}};
    window.WebSocket = class { close() {} };
  });
  await p.goto(local);
  await p.waitForSelector('.task');
  const snapshot = await p.evaluate(() => {
    const w=demo();
    return { tick: 1, items: pack(w), people: w.people, me: {id:w.people[0].id, role:'admin', teamName:'Testteam'} };
  });
  let expired = false;
  await p.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const value = path.endsWith('login') ? { token: 'test-session-token' } : snapshot;
    await route.fulfill({ json: expired ? {error:'Sitzung abgelaufen'} : value, status:expired ? 401 : 200,
      headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  const signIn = async () => {
    await act(p,'profile');
    await act(p,'login');
    await fill(p,'login','tester');
    await fill(p,'password','test-login-sample');
    await p.check('dialog [name=rememberLogin]');
    await submit(p);
    await synced(p);
  };
  const restart = async () => {
    await p.evaluate(async () => {await queue; sessionStorage.removeItem('prodo.session')});
    await p.reload();
    await p.waitForSelector('#connection');
  };
  await signIn();
  assert.equal(stored.token,'test-session-token');
  assert.equal(await p.evaluate(() => JSON.stringify(vault).includes('test-session-token')),false);
  await restart();
  await synced(p);
  await act(p,'profile');
  await screenshot(p,'workspace-connected');
  assert.equal(await p.locator('[data-act=delete-local]').count(),1);
  const before = await p.evaluate(() => JSON.stringify(vault.team));
  await act(p,'delete-local');
  await fill(p,'confirmLocal','Auf diesem Gerät');
  await submit(p);
  await p.waitForFunction(() => vault.local.projects[0].name === 'Mein Projekt');
  assert.equal(await p.evaluate(() => JSON.stringify(vault.team)), before);
  await act(p,'profile');
  await p.uncheck('#keep-session');
  await p.waitForFunction(() => !vault.team.rememberLogin);
  assert.equal(stored,null);
  await restart();
  await p.getByText('Neu anmelden', {exact:true}).waitFor();
  await signIn();
  expired = true;
  await restart();
  await p.getByText('Neu anmelden', {exact:true}).waitFor();
  await act(p,'profile');
  await p.locator('#sync-detail').filter({hasText:'abgelaufen'}).waitFor();
  assert.equal(stored,null);
  assert.deepEqual(errors,[]);
});
test('Kartenmenü · Rechtsklick, Tastatur, Boardwechsel, Rückgängig und Gastzugriff', async (t) => {
  const p = await simulatedDesktop(t);
  const source = p.locator('.task').filter({ hasText: 'Bildauswahl für die Startseite' });
  const original = await p.evaluate(() => board.columns[0].cards[0]);
  const menu = p.locator('#menu');
  const choose = (name) => menu.getByRole('button', { name, exact: true }).click();
  await source.locator('img.cover').click({ button: 'right' });
  await menu.waitFor();
  await screenshot(p, 'card-menu');
  await p.keyboard.press('Escape');
  assert.equal(await menu.isVisible(), false);
  await source.press('Shift+F10');
  await choose('Duplizieren');
  const copy = p.locator('.task').filter({ hasText: 'Kopie · Bildauswahl' });
  await copy.waitFor();
  assert.notEqual(await copy.getAttribute('data-id'), original.id);
  await act(p, 'undo');
  await source.click({ button: 'right' });
  await choose('Verschieben …');
  const boards = p.locator('dialog [name=boardId]');
  assert.deepEqual(await boards.locator('option').allTextContents(),
    ['Website Relaunch', 'Brand Design', 'Redaktionsplan']);
  await boards.selectOption({ label: 'Brand Design' });
  await p.selectOption('dialog [name=col]', { label: 'In Arbeit' });
  await p.selectOption('dialog [name=position]', 'top');
  await p.check('dialog [name=follow]');
  await screenshot(p, 'card-move');
  await submit(p);
  assert.equal(await p.evaluate(() => board.name), 'Brand Design');
  assert.deepEqual(await p.evaluate(() => board.columns[1].cards[0]), original);
  await act(p, 'undo');
  assert.equal(await p.evaluate(() => board.name), 'Website Relaunch');
  assert.deepEqual(await p.evaluate(() => board.columns[0].cards[0]), original);
  await source.click({ button: 'right' });
  await choose('Archivieren');
  assert.equal(await source.count(), 0);
  await act(p, 'undo');
  await p.evaluate(() => { team = { me: { role: 'guest' } }; });
  await source.click({ button: 'right' });
  assert.deepEqual(await menu.locator('button').allTextContents(), ['Karte öffnen']);
  assert.deepEqual(errors, []);
});
test('Kartenmenü · Blockierte Karte in eine To-do-Liste verschieben', async (t) => {
  const p = await simulatedDesktop(t);
  const title = 'SEO-Titel und Beschreibungen';
  await p.evaluate(() => {
    projectFor(board).boards.push(newBoard('Abstimmung', 2, 'todo'));
    board.columns[0].cards[1].depends = [board.columns[0].cards[0].id];
    render();
  });
  const card = p.locator('.task').filter({ hasText: title });
  const choose = (name) => p.locator('#menu').getByRole('button', { name, exact: true }).click();
  await card.click({ button: 'right' });
  await choose('Mir zuweisen');
  assert.ok(await p.evaluate(() => board.columns[0].cards[1].who.includes(data.people[0].id)));
  await card.click({ button: 'right' });
  await choose('Verschieben …');
  await p.selectOption('dialog [name=boardId]', { label: 'Abstimmung' });
  await p.selectOption('dialog [name=col]', { label: 'Erledigt' });
  await submit(p);
  await p.locator('.form-feedback').filter({ hasText: 'Zuerst erledigen' }).waitFor();
  await p.selectOption('dialog [name=col]', { label: 'Offen' });
  await p.check('dialog [name=follow]');
  await submit(p);
  await p.reload();
  const moved = p.locator('.simple-title').filter({ hasText: title });
  await moved.locator('.waiting').waitFor();
  await moved.click({ button: 'right' });
  await choose('Meine Zuweisung entfernen');
  assert.ok(await p.evaluate(() => !board.columns[0].cards[0].who.includes(data.people[0].id)));
  assert.deepEqual(errors, []);
});
test('Abhängigkeiten · Karte direkt wählen, Abbrechen, Bedingung, Verschieben und Zyklenschutz', async (t) => {
  const p = await simulatedDesktop(t);
  const card = (name) => p.locator('#canvas .task').filter({ hasText: name });
  const candidate = (name) => p.locator('.picker-canvas .task').filter({ hasText: name });
  const source = 'Startseite abstimmen',
    needed = 'Mobile Navigation umsetzen';
  const start = () =>
    p.getByText('Abhängigkeit hinzufügen', { exact: true }).filter({ visible: true }).click();
  const confirm = () => p.locator('.confirm-dependency').click();
  await card(source).click();
  await fill(p, 'description', 'Nach der technischen Prüfung');
  await fill(p, 'next', 'Freigabe');
  await start();
  assert.ok(await candidate(source).isDisabled());
  await candidate(needed).click();
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('[name=next]').inputValue(), 'Freigabe');
  assert.equal(await p.locator('.linked-task').count(), 0);
  await start();
  await candidate(needed).click();
  await p.selectOption('#require-kind', 'column');
  const review = await p.evaluate(() => board.columns[2].id);
  await p.selectOption('#require-target', review);
  await screenshot(p, 'v12-select');
  await confirm();
  assert.match(await p.locator('.linked-task').textContent(), /Wartet.*In Prüfung/);
  assert.equal(await p.locator('[name=description]').inputValue(), 'Nach der technischen Prüfung');
  await screenshot(p, 'v12-link');
  await start();
  assert.ok(await candidate(needed).isDisabled());
  await p.locator('.picker-cancel').click();
  await p.selectOption('[name=col]', { label: 'Erledigt' });
  await submit(p);
  await p.locator('.form-feedback').filter({ hasText: 'Wartet auf' }).waitFor();
  await p.selectOption('[name=col]', review);
  await submit(p);
  await card(source).locator('.waiting').waitFor();
  await card(needed).click();
  await start();
  assert.ok(await candidate(source).isDisabled());
  assert.match(await candidate(source).getAttribute('title'), /Kreis/);
  await p.locator('.picker-cancel').click();
  await p.selectOption('[name=col]', review);
  await submit(p);
  assert.equal(await card(source).locator('.waiting').count(), 0);
  await card(source).click();
  await p.locator('.link-state.met').waitFor();
  await p.locator('.edit-link').click();
  assert.equal(await p.locator('#require-target').inputValue(), review);
  await p.selectOption('#require-kind', 'board');
  await p.selectOption('#require-target', { label: 'Brand Design' });
  await confirm();
  await submit(p);
  await card(source).locator('.waiting').waitFor();
  await card(needed).click();
  await p.selectOption('[name=boardId]', { label: 'Brand Design' });
  await submit(p);
  assert.equal(await card(needed).count(), 0);
  assert.equal(await card(source).locator('.waiting').count(), 0);
  await p.reload();
  await card(source).click();
  await p.locator('.link-state.met').waitFor();
  assert.match(await p.locator('.link-rule').textContent(), /Brand Design/);
  await p.locator('.unlink').click();
  await p.keyboard.press('Escape');
  await p.getByText('Weiter bearbeiten').click();
  await submit(p);
  assert.deepEqual(
    await p.evaluate(() => rows(board).find((x) => x.c.title === 'Startseite abstimmen').c.depends),
    [],
  );
  assert.deepEqual(errors, []);
});
test('Abhängigkeiten · neue Karte, To-do-Liste, mobile Suche und Projektvorlage', async (t) => {
  const p = await simulatedDesktop(t);
  await act(p, 'add');
  await fill(p, 'title', 'Neuer Entwurf');
  await p.locator('.add-dependency').click();
  await p.setViewportSize({ width: 390, height: 790 });
  await p.getByLabel('Karten durchsuchen').fill('Wortmarke');
  await p.locator('.picker-canvas .task').click();
  await p.selectOption('#require-kind', 'board');
  await p.selectOption('#require-target', { label: 'Redaktionsplan' });
  await screenshot(p, 'v12-mobile');
  assert.ok(await p.locator('.dependency-stage').evaluate((el) => el.scrollWidth === el.clientWidth));
  await p.locator('.confirm-dependency').click();
  await p.setViewportSize({ width: 1420, height: 940 });
  await submit(p);
  await p.locator('#canvas .waiting').waitFor();
  const copy = await p.evaluate(() => {
    const clone = remapProject(structuredClone(projectFor(board)));
    const ref = projectRows(clone).find((x) => x.c.title === 'Wortmarke verfeinern').c;
    const c = projectRows(clone).find((x) => x.c.title === 'Neuer Entwurf').c;
    return c.depends[0] === ref.id && c.dependencyConditions[ref.id].target === clone.boards[2].id;
  });
  assert.equal(copy, true);
  await createTodo(p, 'Liste mit Links');
  await addTodo(p, 'Freigabe einholen');
  await p.locator('.simple-title').first().click();
  await p.locator('.add-dependency').click();
  await p.locator('.picker-board').filter({ hasText: 'Website Relaunch' }).click();
  await p.locator('.picker-canvas .task').filter({ hasText: 'SEO-Titel' }).click();
  await p.locator('.confirm-dependency').click();
  await submit(p);
  await p.locator('.simple-title .waiting').waitFor();
  await p.locator('.simple-check').first().click();
  await p.getByText(/Zuerst erledigen/).waitFor();
  assert.equal(await p.locator('.simple-done .simple-row').count(), 0);
  assert.deepEqual(errors, []);
});
test('Hover in der Kopfzeile bewegt nur das Warp-Muster des Assistenten', async (t) => {
  const b = await chromium.launch();
  t.after(() => b.close());
  const p = await tab(b);
  await p.goto(local);
  await p.waitForSelector('.top-people');
  await p.evaluate(async () => {
    data.people = [{ ...data.people[0], photo: '' }];
    renderHeader();
    await document.fonts.ready;
  });
  const team = p.locator('.top-people');
  const assistant = p.locator('.toptitle .echo');
  const colors = () =>
    team
      .locator('.avatar')
      .evaluateAll((avatars) => avatars.map((el) => getComputedStyle(el).backgroundColor));
  const warp = () =>
    assistant.evaluate((el) => {
      const arcs = getComputedStyle(el, '::before');
      const grain = getComputedStyle(el, '::after');
      return [arcs.backgroundImage, arcs.animationPlayState, grain.animationPlayState];
    });
  const teamBox = await team.boundingBox();
  const assistantBox = await assistant.boundingBox();
  const labelBox = await assistant.locator('span').boundingBox();
  const initial = await colors();
  assert.equal(initial.length, 2);
  await team.locator('.add').hover();
  await p.waitForTimeout(220);
  assert.deepEqual(await team.boundingBox(), teamBox);
  (await colors()).forEach((value, i) => assert.notEqual(value, initial[i]));
  const [idle] = await warp();
  await assistant.hover();
  await p.waitForTimeout(240);
  const [moving, arcs, grain] = await warp();
  assert.equal(arcs, 'running');
  assert.equal(grain, 'running');
  assert.notEqual(moving, 'none');
  assert.notEqual(moving, idle);
  assert.deepEqual(await assistant.boundingBox(), assistantBox);
  assert.deepEqual(await assistant.locator('span').boundingBox(), labelBox);
  await p.mouse.move(1, 1);
  await p.waitForTimeout(80);
  const [paused] = await warp();
  await p.waitForTimeout(150);
  assert.deepEqual(await warp(), [paused, 'paused', 'paused']);
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await assistant.hover();
  await p.waitForTimeout(200);
  assert.equal((await warp())[0], idle);
  assert.equal(await assistant.evaluate((el) => el.getAnimations({ subtree: true }).length), 0);
  assert.deepEqual(await assistant.boundingBox(), assistantBox);
  assert.deepEqual(errors, []);
});
test(
  'Web-Login sperrt alte Daten, Demo bleibt flüchtig, Betreiber lädt ein Team ein',
  { skip: !url || !process.env.PRODO_OPERATOR_TOKEN },
  async (t) => {
    const b = await chromium.launch();
    t.after(() => b.close());
    const p = await tab(b);
    p.setDefaultTimeout(9000);
    const fields = p.locator('#entry');
    const enter = async (name, value) => fields.locator('[name=' + name + ']').fill(value);
    const send = () => fields.locator('[type=submit]').click();
    await p.goto(url);
    await fields.locator('h1').waitFor();
    await p.keyboard.press('Escape');
    await p.keyboard.press('n');
    await p.mouse.click(10, 10);
    assert.equal(await p.locator('#shell').isVisible(), false);
    assert.equal(await p.locator('.task').count(), 0);
    await p.setViewportSize({ width: 390, height: 745 });
    await fields.locator('.entry-switch').click();
    await enter('code', 'ungültig');
    await enter('login', 'demo-test');
    await enter('password', password);
    await enter('label', 'Beispiel');
    await send();
    await fields.getByRole('alert').filter({ hasText: 'ungültig' }).waitFor();
    assert.ok(await fields.evaluate((el) => el.clientWidth === el.scrollWidth));
    await fields.locator('.entry-switch').click();
    await p.setViewportSize({ width: 1400, height: 930 });
    await fields.locator('.entry-demo').click();
    await act(p, 'add');
    await fill(p, 'title', 'Flüchtiger Test');
    await submit(p);
    await p.locator('.task').filter({ hasText: 'Flüchtiger Test' }).waitFor();
    assert.equal((await p.evaluate(() => indexedDB.databases())).length, 0);
    await p.locator('#demo-bar button').click();
    await fields.locator('.entry-admin').click();
    await enter('login', 'betreiber');
    await enter('password', password);
    await send();
    await p.locator('#create-team').click();
    const project = 'Webtest ' + Date.now();
    await fill(p, 'label', project);
    await submit(p);
    const code = await p.locator('dialog textarea[readonly]').inputValue();
    assert.ok(code.length >= 32);
    await act(p, 'close');
    await fields.getByText(project).waitFor();
    await screenshot(p, 'operator-test');
    await p.locator('#operator-logout').click();
    await fields.locator('form').waitFor();
    await p.goto(url + '/?einladung');
    await enter('code', code);
    await enter('label', 'Neue Leitung');
    await enter('login', crypto.randomUUID());
    await enter('password', password);
    await send();
    await p.locator('.lane').first().waitFor();
    assert.equal(await p.locator('.task').count(), 0);
    await act(p, 'team');
    await p.locator('dialog').getByText(project, { exact: true }).waitFor();
    await act(p, 'access');
    await submit(p);
    await p.locator('dialog textarea[readonly]').waitFor();
    await act(p, 'close');
    await p.reload();
    await p.locator('.lane').first().waitFor();
    await p.evaluate(() =>
      sessionStorage.setItem('prodo.session', JSON.stringify({ url: location.origin, token: 'expired' })),
    );
    await p.reload();
    await fields.getByText(/abgelaufen/).waitFor();
    assert.equal(await p.locator('.lane').count(), 0);
    await fields.locator('.entry-demo').click();
    assert.equal(await p.getByText('Neue Leitung').count(), 0);
    assert.equal(await p.getByText('Flüchtiger Test').count(), 0);
    assert.deepEqual(errors, []);
  },
);

test('Projekte · Avatar, Vorlagen im Zielprojekt, Archiv und Löschen', async (t) => {
  const b = await chromium.launch();
  t.after(() => b.close());
  const p = await tab(b);
  await p.goto(local);
  await p.locator('.lane').first().waitFor();
  assert.equal(await p.locator('#sidebar [data-act=team], [data-act=overview]').count(), 0);
  await act(p, 'profile');
  await p.locator('dialog [data-act=team]').click();
  await p.getByText('Lokale Profile für die Aufgabenverteilung.').waitFor();
  await p.keyboard.press('Escape');
  const menu = p.locator('#menu');
  const project = p.locator('.project').filter({ hasText: 'Kulturfestival' });
  await project.locator('[data-act=project-menu]').click();
  await menu.getByText('Board erstellen').click();
  assert.equal(await p.locator('.template-preview').count(), 6);
  await fill(p, 'label', 'Bühne');
  await p.getByText('Veranstaltung', { exact: true }).click();
  await p.setViewportSize({ width: 360, height: 740 });
  assert.ok(await p.locator('.panel-body').evaluate((node) => node.scrollWidth <= node.clientWidth));
  await submit(p);
  assert.deepEqual(await p.evaluate(() => [projectFor(board).name, board.name, board.columns.length,
    board.columns.at(-1).done, board.columns.at(-1).name]),
    ['Kulturfestival', 'Bühne', 5, true, 'Abgeschlossen']);
  await p.setViewportSize({ width: 1400, height: 940 });
  const archive = async (item) => {
    await item.locator('[data-act=project-menu]').click();
    await menu.getByText('Projekt archivieren').click();
    await submit(p);
  };
  await archive(project);
  assert.equal(await project.count(), 0);
  assert.deepEqual(await p.evaluate(() => {
    const base = pack(data);
    const copy = structuredClone(data);
    const removed = copy.projects.find((item) => item.archived);
    removed.boards[0].columns[0].cards.push(card('Offline'));
    const local = pack(copy);
    const remote = base.filter((entry) => entry.project !== removed.id);
    const { conflicts } = reconcile(base, local, remote);
    const keep = reconcile(base, local, remote, { [removed.id]: 'local' });
    const drop = reconcile(base, local, remote, { [removed.id]: 'remote' });
    return [conflicts.length, conflicts[0].project, keep.items.length === local.length,
      drop.items.length === remote.length, assistantScope('workspace').projects.length];
  }), [1, true, true, true, 1]);
  assert.equal(await p.evaluate(() => projectFor(board).name), 'Studio Nord');
  await archive(p.locator('.project'));
  await p.evaluate(() => queue);
  await p.reload();
  await p.locator('.archived-project').first().waitFor();
  assert.equal(await p.locator('.archived-project').count(), 2);
  assert.equal(await p.evaluate(() => allRows().length), 0);
  await p.getByLabel('Archiv durchsuchen').fill('Bühne');
  assert.equal(await p.locator('.archived-project').count(), 1);
  await act(p, 'restore-project');
  await project.getByText('Bühne').waitFor();
  await project.locator('[data-act=project-menu]').click();
  await menu.getByText('Projekt löschen').click();
  await fill(p, 'confirm', 'Falscher Name');
  assert.ok(await p.locator('dialog [type=submit]').isDisabled());
  await fill(p, 'confirm', 'Kulturfestival');
  await submit(p);
  assert.deepEqual(await p.evaluate(() => data.projects.map((x) => x.name)), ['Studio Nord']);
  await act(p, 'restore-project');
  await act(p, 'project-menu');
  await menu.getByText('Projekt löschen').click();
  await p.getByText(/Das letzte Projekt/).waitFor();
  assert.deepEqual(errors, []);
});

test('Teamprojekte · Archiv und Löschung erreichen beide Geräte', { skip: !url }, async (t) => {
  const b = await chromium.launch();
  t.after(() => b.close());
  const first = await openTeam(b), second = await openTeam(b);
  for (const p of [first, second]) p.setDefaultTimeout(12000);
  const title = 'Projekt ' + Date.now();
  const project = (page) => page.locator('.project').filter({ hasText: title });
  await act(first, 'project-add');
  await fill(first, 'label', title);
  await submit(first);
  await project(second).waitFor();
  await act(first, 'board-menu');
  await first.locator('#menu').getByText('Board archivieren').click();
  await submit(first);
  await project(second).locator('.board-link').waitFor({ state: 'detached' });
  await act(second, 'archive');
  await second.locator('.archived-board').filter({ hasText: title }).locator('[data-act=restore-board]').click();
  await project(first).locator('.board-link').waitFor({ state: 'attached' });
  await project(first).locator('[data-act=project-menu]').click();
  await first.locator('#menu').getByText('Projekt archivieren').click();
  await submit(first);
  await project(second).waitFor({ state: 'detached' });
  await act(second, 'archive');
  await second.locator('.archived-project').filter({ hasText: title }).locator('[data-act=restore-project]').click();
  await project(first).waitFor();
  await project(first).locator('[data-act=project-menu]').click();
  await first.locator('#menu').getByText('Projekt löschen').click();
  await fill(first, 'confirm', title);
  await submit(first);
  await project(first).waitFor({ state: 'detached' });
  await project(second).waitFor({ state: 'detached' });
  for (const p of [first, second]) {
    await synced(p);
    assert.ok(await p.evaluate((title) => !data.projects.some((x) => x.name === title), title));
  }
  assert.deepEqual(errors, []);
});

test('Boardarchiv · Seitenleiste, Abhängigkeiten, letztes Board und Wiederherstellung', async (t) => {
  const b = await chromium.launch();
  t.after(() => b.close());
  const p = await tab(b);
  await p.goto(local);
  await p.locator('.lane').first().waitFor();
  const original = await p.evaluate(() => {
    const other = projectFor(board).boards[1];
    const requirement = rows(other)[0].c;
    rows(board)[0].c.depends = [requirement.id];
    archiveCard(rows(other)[1].c);
    return JSON.stringify(other);
  });
  const chooseArchive = () => p.locator('#menu').getByText('Board archivieren', { exact: true }).click();
  const options = p.getByRole('button', { name: 'Boardoptionen · Brand Design' });
  await options.click();
  await chooseArchive();
  await p.keyboard.press('Escape');
  await options.click();
  await chooseArchive();
  await submit(p);
  assert.equal(await options.count(), 0);
  assert.deepEqual(await p.evaluate(() => [board.name, blockers(rows(board)[0].c).length,
    assistantScope('project').boards.length]), ['Website Relaunch', 1, 2]);
  await p.locator('.task').first().click();
  assert.equal(await p.locator('dialog [name=boardId] option').count(), 2);
  await p.keyboard.press('Escape');
  await p.evaluate(() => queue);
  await p.reload();
  await act(p, 'archive');
  assert.equal(await p.locator('.archive-row').count(), 1);
  await p.getByLabel('Archiv durchsuchen').fill('Studio Nord');
  await p.locator('.archived-board').getByText('Brand Design').waitFor();
  await p.setViewportSize({ width: 375, height: 750 });
  assert.ok(await p.evaluate(() => canvas.scrollWidth <= canvas.clientWidth));
  await act(p, 'restore-board');
  assert.equal(await p.evaluate(() => JSON.stringify(board)), original);
  await p.setViewportSize({ width: 1400, height: 940 });
  await act(p, 'board-menu');
  await chooseArchive();
  await submit(p);
  await act(p, 'undo');
  assert.equal(await p.evaluate(() => board.name), 'Brand Design');
  await act(p, 'profile');
  await act(p, 'new-local');
  await fill(p, 'project', 'Einzelprojekt');
  await submit(p);
  await act(p, 'board-menu');
  await chooseArchive();
  await submit(p);
  await p.locator('.archived-board').waitFor();
  assert.equal(await p.locator('.board-link').count(), 0);
  await act(p, 'board-add');
  await fill(p, 'label', 'Neustart');
  await submit(p);
  assert.equal(await p.evaluate(() => board.name), 'Neustart');
  await act(p, 'archive');
  await p.evaluate(() => { team = { me: { role: 'guest' } }; render(); });
  assert.equal(await p.locator('[data-act=restore-board], [data-act=board-options]').count(), 0);
  assert.deepEqual(errors, []);
});
