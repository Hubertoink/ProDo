import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const config = JSON.parse(readFileSync('tauri.conf.json'));
const { version } = config;
assert.match(version, /^\d+\.\d+\.\d+$/);
const base = 'https://github.com/Hubertoink/ProDo/releases/download/v' + version + '/';
const assets = 'dist/';
const notes = readFileSync('docs/Release.md', 'utf8').trim();
const changes = notes.split('## Änderungen\n')[1]?.split('\n## ')[0].trim();
assert.ok(changes && changes.length <= 2400);
const names = {
  'windows-x86_64': 'ProDo-' + version + '-Setup-x64.exe',
  'linux-x86_64': 'ProDo-' + version + '-x86_64.AppImage',
};
const arch = 'prodo-' + version + '-1-x86_64.pkg.tar.zst';
const expected = [
  ...Object.values(names),
  'ProDo-' + version + '-Windows-x64.zip',
  'ProDo-' + version + '-Server.zip',
  arch,
  arch + '.sig',
  'prodo.db',
  'prodo.db.sig',
  'prodo.files',
  'prodo.files.sig',
  'prodo.asc',
];
const manifest = {
  version,
  notes: changes.replaceAll(/^- /gm, '• '),
  pub_date: new Date().toISOString(),
  platforms: {},
};
const decode = (s) => Buffer.from(s, 'base64').toString('utf8');
const pub = decode(config.plugins.updater.pubkey).trim().split('\n')[1];
for (const [target, file] of Object.entries(names)) {
  const sig = readFileSync(assets + file + '.sig', 'utf8').trim();
  const raw = decode(sig);
  assert.ok(
    raw
      .split('\n')[2]
      .split('\t')
      .includes('version:' + version),
    'Signierte Version fehlt',
  );
  writeFileSync('target/verify.sig', raw);
  execFileSync('minisign', ['-Vm', assets + file, '-P', pub, '-x', 'target/verify.sig'], {
    stdio: 'inherit',
  });
  manifest.platforms[target] = { url: base + file, signature: sig };
  expected.push(file + '.sig');
}
writeFileSync(assets + 'latest.json', JSON.stringify(manifest, null, 2) + '\n');
expected.push('latest.json');
assert.deepEqual(readdirSync(assets).sort(), expected.sort());
writeFileSync(
  assets + 'SHA256SUMS.txt',
  expected
    .map(
      (name) =>
        createHash('sha256')
          .update(readFileSync(assets + name))
          .digest('hex') +
        '  ' +
        name +
        '\n',
    )
    .join(''),
);
writeFileSync(
  'target/release-notes.md',
  notes
    .replaceAll('{version}', version)
    .replaceAll('{base}', base)
    .replaceAll('{sha}', process.env.GITHUB_SHA),
);
