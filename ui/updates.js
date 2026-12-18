'use strict';

const updateReminder = 'prodo.remind';
let availableUpdate, versionCheck, reminderTimer;
function updateBadge() {
  const version = availableUpdate?.release?.version;
  if (!invoke || !version) return '';
  const [saved, until] = (localStorage.getItem(updateReminder) || '').split('|');
  if (version === saved && Number(until) > Date.now()) {
    clearTimeout(reminderTimer);
    reminderTimer = setTimeout(renderNav, Math.min(Number(until) - Date.now() + 100, 86400100));
    return '';
  }
  return btn('update', 'Download', 'Update ' + version, 'nav update-notice');
}
async function checkVersion() {
  if (!invoke) return;
  if (!versionCheck)
    versionCheck = invoke('check_update').finally(() => {
      versionCheck = null;
    });
  try {
    availableUpdate = await versionCheck;
    if (availableUpdate.release) renderNav();
    else $('.update-notice')?.remove();
    return availableUpdate;
  } catch (error) {
    // Background errors stay quiet. A manual check shows the reason and allows retry.
    return { error: String(error) };
  }
}
function updatePanel() {
  if (!invoke) return;
  const form = panel('Softwareupdate', '<div class="update-body" aria-live="polite"></div>');
  const box = $('.update-body', form);
  const close = $('.panel-top button', form);
  const active = () => dialog.open && form.isConnected;
  const action = (id, label, style = 'plain') =>
    `<button type="button" class="${style}" id="${id}">${label}</button>`;
  function status(title, text, symbol = 'RefreshCw', busy = false) {
    box.innerHTML = `<div class="update-title"><i class="${busy ? 'spinning' : ''}">${icon(symbol, 22)}</i>
      <div><h3>${esc(title)}</h3><p class="hint">${esc(text)}</p></div></div>`;
  }
  function error(message) {
    status('Update nicht möglich', message, 'Shield');
    box.insertAdjacentHTML('beforeend', action('retry-update', 'Erneut prüfen'));
    $('#retry-update', box).onclick = check;
  }
  async function check() {
    status('Suche nach Updates …', 'ProDo prüft die aktuelle Version auf GitHub.', 'RefreshCw', true);
    const result = await checkVersion();
    if (!active()) return;
    if (result.error) return error(result.error);
    if (!result.release) {
      status('ProDo ist aktuell', 'Du verwendest die neueste veröffentlichte Version.', 'Check');
      box.insertAdjacentHTML('beforeend', action('done-update', 'Fertig'));
      $('#done-update', box).onclick = () => dialog.close();
      return;
    }
    const { release, platform } = result;
    const arch = platform === 'arch';
    const note = arch
      ? 'Aktualisiere ProDo mit deinem System. Schließe die App vor dem Update.'
      : platform === 'portable'
        ? 'Das Update installiert ProDo für dein Windows-Konto und startet es neu. Die entpackte Kopie bleibt unverändert.'
        : 'ProDo startet nach der Installation neu. Schließe vorher den MCP-Adapter.';
    status('ProDo ' + release.version + ' ist verfügbar', note, 'Download');
    box.insertAdjacentHTML(
      'beforeend',
      `<div class="inset update-notes"><b>Was ist neu?</b><p>${esc(release.notes || 'Verbesserungen und Fehlerbehebungen')}</p></div>
      ${arch ? '<p class="hint">Falls noch nicht eingerichtet, aktiviere einmalig das ProDo-Repository mit <code>sudo prodo-repo enable</code>. Danach genügt</p><code>sudo pacman -Syu</code>' : ''}
      <div class="update-actions">${action('remind', 'Später erinnern', 'text')}${action('install-update', arch ? 'Befehl kopieren' : 'Jetzt aktualisieren', 'echo')}</div>`,
    );
    $('#remind', box).onclick = () => {
      localStorage.setItem(updateReminder, release.version + '|' + (Date.now() + 86400000));
      dialog.close();
      renderNav();
      notify('Erinnerung in 24 Stunden');
    };
    $('#install-update', box).onclick = async (e) => {
      if (arch) {
        const button = e.currentTarget;
        try {
          await navigator.clipboard.writeText('sudo pacman -Syu');
          button.textContent = 'Kopiert';
        } catch {
          button.textContent = 'Bitte manuell kopieren';
        }
        return;
      }
      close.disabled = true;
      dialog.oncancel = (event) => event.preventDefault();
      status('Update wird geladen …', 'Download wird vorbereitet.', 'Download');
      box.insertAdjacentHTML('beforeend', '<progress aria-label="Download" max="1"></progress>');
      const progress = new window.__TAURI__.core.Channel();
      const bar = $('progress', box);
      progress.onmessage = ({ received, total, phase }) => {
        if (!active() || !bar.isConnected) return;
        if (phase) {
          $('h3', box).textContent =
            phase === 'verify' ? 'Signatur wird geprüft …' : 'Update wird installiert …';
          $('.hint', box).textContent =
            phase === 'verify' ? 'Datei und Version werden geprüft.' : 'ProDo startet gleich neu.';
          bar.removeAttribute('value');
        } else {
          if (total) bar.value = received / total;
          const mb = (bytes) => (bytes / 1048576).toFixed(1).replace('.', ',');
          $('.hint', box).textContent = total
            ? mb(received) + ' von ' + mb(total) + ' MB · ' + Math.floor((100 * received) / total) + ' %'
            : mb(received) + ' MB';
        }
      };
      try {
        await queue;
        if (blocked || collisions)
          throw Error('Bitte sichere zuerst deine Änderungen und löse offene Konflikte.');
        await invoke('install_update', { version: release.version, progress });
      } catch (err) {
        if (active()) {
          close.disabled = false;
          dialog.oncancel = null;
          error(err.message || String(err));
        }
      }
    };
  }
  check();
}
