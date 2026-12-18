'use strict';

// Only offer delivery when the selected server supports it. Older servers keep manual codes.
async function enableMail(root, url = location.origin) {
  try {
    if (!(await request('mail', null, url, '')).enabled || !root.isConnected) return;
    for (const el of $$('[data-mail]', root)) el.hidden = false;
  } catch {}
}
function inviteEmail() {
  return `<div data-mail hidden>${field('E-Mail-Adresse · optional', input('email', '', 'type="email" placeholder="Einladung per E-Mail senden" maxlength="254" autocomplete="off"'))}</div>`;
}
function wireInvite(form, url) {
  enableMail(form, url);
  const submit = $('[type=submit]', form);
  const label = submit.textContent;
  form.elements.email.oninput = () => {
    submit.textContent = form.elements.email.value.trim() ? 'Einladung senden' : label;
  };
}
function showInvitation(result, url, admin = false) {
  if (result.sent) {
    const form = panel(
      'Einladung verschickt',
      '<p>Der Mailserver hat die Einladung angenommen. Der Link gilt einmalig für sieben Tage.</p><button class="plain" type="button">Fertig</button>',
    );
    $('.plain', form).onclick = () => dialog.close();
    return;
  }
  displaySecret(
    admin ? 'Admin einladen' : 'Einladungscode',
    result.code,
    (result.sent === false ? 'E-Mail-Versand fehlgeschlagen. ' : '') +
      'Gib den Code mit ' +
      url +
      '/?einladung vertraulich weiter. Er gilt einmalig für sieben Tage und wird nur jetzt angezeigt.',
  );
}
function emailButton() {
  return '<button type="button" class="plain" hidden data-mail id="recovery-email">E-Mail für Passwort-Reset</button>';
}
function wireEmail(root, operator, token, url) {
  enableMail(root, url);
  const call = (action, body = {}) => request('mail', { operator, action, ...body }, url, token);
  $('#recovery-email', root).onclick = async () => {
    const form = panel(
      'Wiederherstellungsadresse',
      '<p class="hint" role="status">Adresse wird geprüft …</p>' +
        field(
          'E-Mail-Adresse',
          input('email', '', 'type="email" required maxlength="254" autocomplete="email"'),
        ) +
        field(
          'Aktuelles Passwort',
          input('password', '', 'type="password" required autocomplete="current-password"'),
        ),
      'Code senden',
      (fd, f) =>
        submitting(f, async () => {
          const email = fd.get('email').trim();
          await call('start', { email, password: fd.get('password') });
          if (!f.isConnected || !dialog.open) return;
          panel(
            'E-Mail bestätigen',
            `<p class="hint">Wir haben einen Code an ${esc(email)} geschickt. Er gilt 15 Minuten.</p>` +
              field(
                'Bestätigungscode',
                input(
                  'code',
                  '',
                  'autofocus required minlength="12" maxlength="12" autocomplete="one-time-code" spellcheck="false"',
                ),
              ),
            'Bestätigen',
            (data, verify) =>
              submitting(verify, async () => {
                await call('verify', { code: data.get('code') });
                if (!verify.isConnected || !dialog.open) return;
                const done = panel(
                  'E-Mail bestätigt',
                  '<p>Du kannst dein Passwort jetzt per E-Mail zurücksetzen.</p><button class="plain" type="button">Fertig</button>',
                );
                $('.plain', done).onclick = () => dialog.close();
              }),
          );
        }),
    );
    try {
      const { email } = await call('status');
      $('.hint', form).textContent = email
        ? 'Bestätigt · ' + email + '. Eine neue Adresse ersetzt sie erst nach Bestätigung.'
        : 'Hinterlege eine eigene Adresse, damit du dein Passwort bei Bedarf zurücksetzen kannst.';
    } catch (err) {
      feedback(form, err);
    }
  };
}
function forgotButton() {
  return '<button class="forgot-password" data-mail hidden type="button">Passwort vergessen?</button>';
}
function wireForgot(form, operator = false) {
  enableMail(form);
  $('.forgot-password', form).onclick = () =>
    passwordPage(form.parentElement, operator, null, form.elements.login.value);
}
function passwordPage(area, operator, code, login = '') {
  const title = code ? 'Neues Passwort' : 'Passwort vergessen?';
  document.title = title + ' · ProDo';
  const back = (op) => `<a class="entry-switch" href="${op ? '?verwaltung' : '/'}">Zurück zur Anmeldung</a>`;
  area.innerHTML = `<form class="entry-form">
    <h1 id="entry-heading">${title}</h1>
    <p class="hint">${code ? 'Nach dem Speichern werden alle Sitzungen dieses Kontos beendet.' : 'Gib deinen Benutzernamen für das ' + (operator ? 'Betreiberkonto' : 'Teamkonto') + ' ein. Du erhältst einen Link an deine bestätigte E-Mail-Adresse.'}</p>
    ${
      code
        ? field(
            'Neues Passwort · mindestens 12 Zeichen',
            input(
              'password',
              '',
              'type="password" required minlength="12" maxlength="160" autocomplete="new-password"',
            ),
          ) +
          field(
            'Passwort wiederholen',
            input(
              'again',
              '',
              'type="password" required minlength="12" maxlength="160" autocomplete="new-password"',
            ),
          )
        : field(
            'Benutzername',
            input(
              'login',
              login,
              'required minlength="3" maxlength="64" autocomplete="username" autocapitalize="none"',
            ),
          )
    }
    <p role="alert" class="entry-error"></p>
    <button class="echo" type="submit">${code ? 'Passwort speichern' : 'Link anfordern'}</button>
    ${back(operator)}
  </form>`;
  const form = $('form', area);
  $('input', form).focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (form.hasAttribute('aria-busy')) return;
    const values = Object.fromEntries(new FormData(form));
    const error = $('.entry-error', form);
    if (code && values.password !== values.again) {
      error.textContent = 'Die Passwörter stimmen nicht überein.';
      return;
    }
    error.textContent = '';
    form.setAttribute('aria-busy', 'true');
    try {
      const result = await request(
        code ? 'reset' : 'forgot',
        code ? { code, password: values.password } : { login: values.login, operator },
        location.origin,
        '',
      );
      if (code) sessionStorage.removeItem(result.operator ? 'prodo.operator' : 'prodo.session');
      area.innerHTML = `<div class="entry-form"><h1 id="entry-heading">${code ? 'Passwort gespeichert' : 'Postfach prüfen'}</h1><p role="status">${code ? 'Du kannst dich mit deinem neuen Passwort anmelden.' : 'Wenn dein Konto eine bestätigte Adresse hat, erhältst du einen Link. Er gilt 15 Minuten. Prüfe auch den Spam-Ordner.'}</p>${back(code ? result.operator : operator)}</div>`;
    } catch (err) {
      error.textContent = err.status ? err.message : 'Verbindung fehlgeschlagen.';
      form.removeAttribute('aria-busy');
    }
  };
}
