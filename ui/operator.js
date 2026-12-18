'use strict';

// Operator credentials and sessions never enter the board client.
async function startOperator(page, stop) {
  const storage = 'prodo.operator';
  let token = sessionStorage.getItem(storage) || '';
  const call = (path, body) => request('operator' + path, body, location.origin, token);
  const area = $('.entry-panel', page);
  document.title = 'Verwaltung · ProDo';
  try {
    if (token) {
      try {
        return showTeams((await call('/teams')).teams);
      } catch (err) {
        if (err.status !== 401) throw err;
        sessionStorage.removeItem(storage);
        token = '';
      }
    }
    const { configured, enabled } = await call('');
    if (!enabled) {
      area.innerHTML =
        '<h1 id="entry-heading">Verwaltung</h1><p class="hint">Der Betreiberzugang ist auf diesem Server deaktiviert.</p><a class="entry-switch" href="/">Zur Team-Anmeldung</a>';
      return;
    }
    area.innerHTML = `<form class="entry-form">
      <h1 id="entry-heading">${configured ? 'Verwaltung' : 'Betreiberkonto einrichten'}</h1>
      ${configured ? '' : field('Einrichtungscode für Betreiber', input('code', '', 'type="password" required autocomplete="off" maxlength="256"'))}
      ${field('Benutzername', input('login', '', 'required minlength="3" maxlength="64" autocomplete="username" autocapitalize="none" spellcheck="false"'))}
      ${field(
        configured ? 'Passwort' : 'Passwort · mindestens 12 Zeichen',
        `<div class="entry-input">${icon('LockKeyhole', 18)}
        ${input('password', '', `type="password" required minlength="12" maxlength="160" autocomplete="${configured ? 'current-password' : 'new-password'}"`)}
        <button type="button" class="entry-eye" aria-label="Passwort anzeigen">${icon('Eye', 18)}</button></div>`,
      )}
      ${configured ? forgotButton() : ''}
      <p class="entry-error" role="alert"></p>
      <button type="submit" class="echo">${configured ? 'Anmelden' : 'Betreiberkonto erstellen'}${icon('ArrowRight', 18)}</button>
      <a class="entry-switch" href="/">Zur Team-Anmeldung</a>
    </form>`;
    const form = $('form', area);
    passwordToggle(form);
    if (configured) wireForgot(form, true);
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (form.hasAttribute('aria-busy')) return;
      const fields = Object.fromEntries(new FormData(form));
      form.setAttribute('aria-busy', 'true');
      for (const field of form.elements) field.disabled = true;
      try {
        const result = await call('', fields);
        token = result.token;
        sessionStorage.setItem(storage, token);
        showTeams((await call('/teams')).teams);
      } catch (err) {
        $('.entry-error', form).textContent =
          err.status === 401
            ? 'Benutzername oder Passwort stimmt nicht.'
            : err.status === 403
              ? 'Der Einrichtungscode ist ungültig oder bereits verwendet.'
              : err.status
                ? err.message
                : 'Verbindung fehlgeschlagen.';
        form.removeAttribute('aria-busy');
        for (const field of form.elements) field.disabled = false;
      }
    };
  } catch {
    area.innerHTML =
      '<h1 id="entry-heading">Verwaltung</h1><p class="hint">Verbindung fehlgeschlagen.</p><a href="?verwaltung">Erneut versuchen</a>';
  }
  async function change(body) {
    try {
      const result = await call('/teams', body);
      // Display a newly issued code even when the subsequent refresh fails.
      if (result.code || result.sent) showInvitation(result, location.origin, true);
      else dialog.close();
      try {
        showTeams((await call('/teams')).teams);
      } catch {
        $('.ops-message', page).textContent =
          'Team gespeichert. Lade die Seite neu, um die Liste zu aktualisieren.';
      }
    } catch (err) {
      if (err.status === 401) {
        sessionStorage.removeItem(storage);
        location.reload();
        return;
      }
      throw err;
    }
  }
  function showTeams(teams) {
    stop();
    document.title = 'Teams · ProDo';
    page.innerHTML = `<div class="ops">
      <div class="ops-bar"><div><img src="assets/prodo.svg" width="30" height="30" alt="">ProDo</div>
        <a href="/">Zum Team-Login</a>
        ${emailButton()}
        <button class="plain" id="operator-logout">${icon('Lock', 15)} Abmelden</button>
      </div>
      <div class="ops-heading"><h1 id="entry-heading">Teams</h1>
        <button class="primary" id="create-team">${icon('Plus')} Team anlegen</button></div>
      <p class="ops-message" role="status"></p>
      <ul>${teams
        .map(
          (t) => `<li data-team="${esc(t.id)}">
        <i>${icon('Users', 20)}</i>
        <div><b>${esc(t.name)}</b><small>${t.id === 'default' ? 'Hauptteam · ' : ''}${!t.active ? 'Gesperrt' : t.claimed ? 'Aktiv' : t.id === 'default' ? 'Einrichtung ausstehend' : t.invited ? 'Einladung offen' : 'Code abgelaufen'}</small></div>
        <div class="ops-actions">
          ${t.active && !t.claimed && t.id !== 'default' ? '<button type="button" data-action="reissue" class="text">Neuer Code</button>' : ''}
          <button type="button" data-action="rename" aria-label="Team umbenennen" title="Team umbenennen" class="icon">${icon('Pencil', 16)}</button>
          <button type="button" data-action="${t.active ? 'suspend' : 'resume'}" class="plain">${t.active ? 'Sperren' : 'Freigeben'}</button>
        </div></li>`,
        )
        .join('')}</ul>
    </div>`;
    wireEmail(page, true, token, location.origin);
    $('#operator-logout').onclick = async () => {
      try {
        await call('/logout', {});
      } finally {
        sessionStorage.removeItem(storage);
        location.reload();
      }
    };
    $('#create-team').onclick = () =>
      wireInvite(
        panel(
          'Team anlegen',
          field('Teamname', nameInput()) +
            inviteEmail() +
            '<p class="hint">Die erste Teamleitung verwaltet die Mitglieder. Ohne E-Mail-Adresse erhältst du einen einmaligen Einladungscode.</p>',
          'Team und Code erstellen',
          (fd, form) =>
            submitting(form, () =>
              change({
                action: 'create',
                name: fd.get('label'),
                email: fd.get('email'),
              }),
            ),
        ),
      );
    for (const button of $$('[data-action]', page))
      button.onclick = () => {
        const t = teams.find((t) => t.id === button.closest('li').dataset.team);
        const action = button.dataset.action;
        const [title, content, submit] = {
          rename: ['Team umbenennen', field('Name', nameInput(t.name)), 'Speichern'],
          reissue: ['Neuer Admin-Code', 'Der bisherige Code wird ungültig.', 'Code erstellen'],
          suspend: [
            'Team sperren',
            'Alle Sitzungen, Einladungen und MCP-Zugänge verfallen. Projekte bleiben gespeichert.',
            'Team sperren',
          ],
          resume: ['Team freigeben', 'Die Mitglieder können sich wieder anmelden.', 'Team freigeben'],
        }[action];
        const form = panel(
          title,
          action === 'rename'
            ? content
            : `<h3>${esc(t.name)}</h3><p class="hint">${content}</p>${action === 'reissue' ? inviteEmail() : ''}`,
          submit,
          (fd, form) =>
            submitting(form, () =>
              change({
                action,
                id: t.id,
                ...(action === 'rename'
                  ? { name: fd.get('label') }
                  : action === 'reissue'
                    ? { email: fd.get('email') }
                    : {}),
              }),
            ),
        );
        if (action === 'reissue') wireInvite(form);
      };
  }
}
