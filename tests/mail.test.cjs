// Run with PRODO_MAIL_TEST_BIN set to a locally built prodo-server.
// Uses only a temporary PostgreSQL container and a loopback TLS SMTP sink.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const { join } = require('node:path');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require('playwright-core');

test(
  'SMTP über TLS, Einladungslink, verifizierte Konten und Einmal-Reset',
  { skip: !process.env.PRODO_MAIL_TEST_BIN, timeout: 90000 },
  async (t) => {
    const dir = fs.mkdtempSync(join(require('node:os').tmpdir(), 'prodo-mail-'));
    const openssl = (...args) =>
      execFileSync(process.env.OPENSSL_BIN || 'openssl', args, { cwd: dir, stdio: 'pipe' });
    const read = (file) => fs.readFileSync(join(dir, file));
    const mail = [];
    let proc, db, browser;
    const smtp = require('node:tls').createServer();
    t.after(async () => {
      await browser?.close();
      proc?.kill();
      smtp.close();
      if (db) execFileSync('docker', ['rm', '-f', '-v', db]);
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    });
    openssl(
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=Test CA',
      '-keyout',
      'ca.key',
      '-out',
      'ca.crt',
    );
    openssl(
      'req',
      '-new',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-subj',
      '/CN=localhost',
      '-keyout',
      'server.key',
      '-out',
      'server.csr',
    );
    fs.writeFileSync(join(dir, 'ext'), 'subjectAltName=IP:127.0.0.1\nbasicConstraints=CA:FALSE\n');
    openssl(
      'x509',
      '-req',
      '-in',
      'server.csr',
      '-CA',
      'ca.crt',
      '-CAkey',
      'ca.key',
      '-CAcreateserial',
      '-days',
      '1',
      '-extfile',
      'ext',
      '-out',
      'server.crt',
    );
    smtp.setSecureContext({ key: read('server.key'), cert: read('server.crt') });
    smtp.on('secureConnection', (socket) => {
      const reply = (s) => socket.write(s + '\r\n');
      reply('220 localhost');
      let body = null,
        authenticated = false;
      require('node:readline')
        .createInterface({ input: socket, crlfDelay: Infinity })
        .on('error', (err) => {
          // A rejected recipient can cause an immediate client disconnect.
          if (err.code !== 'ECONNRESET') throw err;
        })
        .on('line', (line) => {
          if (body !== null) {
            if (line !== '.') {
              body += line + '\r\n';
              return;
            }
            const encoded = body.split('\r\n\r\n').slice(1).join('\r\n\r\n');
            mail.push(
              /encoding: base64/i.test(body)
                ? Buffer.from(encoded, 'base64').toString()
                : encoded.replace(/=\r\n/g, '').replace(/=3D/g, '='),
            );
            body = null;
            reply('250 accepted');
          } else if (line.startsWith('EHLO')) reply('250-localhost\r\n250 AUTH PLAIN');
          else if (
            line.startsWith('AUTH PLAIN ') &&
            Buffer.from(line.slice(11), 'base64').toString() === '\0test\0testing'
          ) {
            authenticated = true;
            reply('235 OK');
          } else if (line === 'QUIT') socket.end('221 bye\r\n');
          else if (!authenticated) reply('530 no');
          else if (line === 'DATA') {
            body = '';
            reply('354 go');
          } else if (line.includes('bounce@')) reply('550 rejected');
          else reply('250 OK');
        });
    });
    smtp.listen(0, '127.0.0.1');
    await once(smtp, 'listening');
    const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
    const pw = crypto.randomUUID();
    db = docker(
      'run',
      '-d',
      '--rm',
      '-e',
      'POSTGRES_PASSWORD=' + pw,
      '-p',
      '127.0.0.1::5432',
      'postgres:17-alpine',
    );
    const port = docker('port', db, '5432/tcp').split(':').pop();
    const opCode = crypto.randomUUID();
    const bind = '127.0.0.1:48973',
      url = 'http://' + bind;
    proc = spawn(process.env.PRODO_MAIL_TEST_BIN, [], {
      stdio: 'inherit',
      env: {
        ...process.env,
        DATABASE_URL: 'postgresql://postgres:' + pw + '@127.0.0.1:' + port + '/postgres',
        PRODO_FILES: dir,
        PRODO_OPERATOR_TOKEN: opCode,
        PRODO_SETUP_TOKEN: crypto.randomUUID(),
        PRODO_BIND: bind,
        PRODO_SMTP_HOST: '127.0.0.1',
        PRODO_SMTP_USER: 'test',
        PRODO_SMTP_PASSWORD: 'testing',
        PRODO_MAIL_FROM: 'test@example.invalid',
        PRODO_PUBLIC_URL: 'https://demo.invalid',
        PRODO_SMTP_PORT: String(smtp.address().port),
        PRODO_SMTP_CA: join(dir, 'ca.crt'),
      },
    });
    for (let i = 0; i < 80; i++) {
      if (proc.exitCode !== null) assert.fail('Server failed');
      if (
        await fetch(url + '/health')
          .then((r) => r.ok)
          .catch(() => false)
      )
        break;
      await delay(250);
    }
    async function api(path, token, body, status = 200) {
      const res = await fetch(url + '/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (token || '') },
        body: JSON.stringify(body),
      });
      assert.equal(res.status, status, path);
      return res.json();
    }
    async function message(re) {
      for (let i = 0; i < 100 && !mail.length; i++) await delay(60);
      const match = mail.shift()?.match(re);
      assert.ok(match, 'Expected ' + re);
      return match[1];
    }
    const login = 'lea',
      password = crypto.randomUUID(),
      email = 'test@example.invalid';
    const op = (await api('operator', null, { login, password, code: opCode })).token;
    const invited = await api('operator/teams', op, { action: 'create', name: 'Test', email });
    assert.equal(invited.sent, true);
    assert.equal(invited.code, undefined);
    const invitation = await message(/https:\/\/demo.invalid\/\?einladung#code=([a-f0-9]{64})/);
    browser = await chromium.launch();
    const page = await browser.newPage();
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    const fill = (name, v) => page.locator('#entry [name=' + name + ']').fill(v);
    const submit = () => page.locator('#entry [type=submit]').click();
    await page.goto(url + '/?einladung#code=' + invitation);
    await page.locator('#entry [name=code]').waitFor();
    assert.equal(await page.locator('#entry [name=code]').inputValue(), invitation);
    assert.equal(new URL(page.url()).hash, '');
    await fill('label', 'Lea');
    await fill('login', login);
    await fill('password', password);
    await submit();
    await page.locator('.lane').first().waitFor();
    const team = (await api('login', null, { login, password })).token;
    await api('register', null, { name: 'Lea', login: 'other', password, code: invitation }, 403);
    const mcp = (await api('mcp', team, {})).token;
    await api('mail', mcp, { action: 'status', operator: false }, 403);
    await api('mail', team, { action: 'status', operator: true }, 401);
    await api(
      'invite',
      team,
      { email: 'test@example.invalid\r\nBcc: other@example.invalid', role: 'member' },
      400,
    );
    const fallback = await api('invite', team, { role: 'guest', email: 'bounce@example.invalid' });
    assert.equal(fallback.sent, false);
    assert.ok(fallback.code);
    await page.locator('[data-act=team]').first().click();
    await page.locator('dialog #recovery-email').click();
    await page.locator('dialog [name=email]').fill(email);
    await page.locator('dialog [name=password]').fill(password);
    await page.locator('dialog [type=submit]').click();
    await page.locator('dialog [name=code]').fill(await message(/\b([0-9A-F]{12})\b/));
    await page.locator('dialog [type=submit]').click();
    await page.getByText('E-Mail bestätigt', { exact: true }).waitFor();
    await api('mail', op, { action: 'start', operator: true, email, password });
    const verify = await message(/\b([0-9A-F]{12})\b/);
    await api('mail', team, { action: 'verify', operator: false, code: verify }, 400);
    await api('mail', op, { action: 'verify', operator: true, code: verify });
    await api('mail', op, { action: 'verify', operator: true, code: verify }, 400);
    assert.deepEqual(await api('forgot', null, { login: 'unknown', operator: true }), { ok: true });
    for (const operator of [false, true]) {
      const path = operator ? 'operator' : 'login';
      const fresh = crypto.randomUUID();
      await page.evaluate(() => sessionStorage.clear());
      await page.goto(url + (operator ? '/?verwaltung' : '/'));
      await page.locator('.forgot-password').click();
      await fill('login', login);
      await submit();
      await page.getByText('Postfach prüfen').waitFor();
      const code = await message(/https:\/\/demo.invalid\/\?passwort#code=([a-f0-9]{64})/);
      await page.goto(url + '/?passwort#code=' + code);
      await fill('password', fresh);
      await fill('again', fresh);
      await submit();
      await page.getByText('Passwort gespeichert').waitFor();
      await api('reset', null, { code, password }, 400);
      await api(path, null, { login, password }, 401);
      await api(path, null, { login, password: fresh });
      await api('sync', team, undefined, 401);
      await api('sync', mcp, undefined, 401);
      await api('operator/teams', op, undefined, operator ? 401 : 200);
    }
    assert.deepEqual(errors, []);
  },
);
