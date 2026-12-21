'use strict';
const roleNames = { admin: 'Administrator', member: 'Mitglied', guest: 'Gast' };
const roleOptions = Object.entries(roleNames);
const deviceLabel = invoke ? 'Auf diesem Gerät' : 'In diesem Browser';
function feedback(form, error) {
  let msg = $('.form-feedback', form);
  if (!msg) {
    msg = document.createElement('p');
    msg.className = 'form-feedback danger';
    msg.setAttribute('role', 'alert');
    $('.panel-body', form).prepend(msg);
  }
  msg.textContent =
    error instanceof TypeError
      ? 'Verbindung fehlgeschlagen. Serveradresse prüfen.'
      : String(error?.message || error);
  msg.scrollIntoView({ block: 'nearest' });
}
async function submitting(form, fn) {
  if (form.dataset.busy) return;
  form.dataset.busy = '1';
  const submit = $('[type=submit]', form);
  if (submit) submit.disabled = true;
  try {
    await fn();
  } catch (err) {
    feedback(form, err);
  } finally {
    delete form.dataset.busy;
    if (submit) submit.disabled = false;
  }
}
function displaySecret(title, key, info) {
  const form = panel(
    title,
    `<p class="hint">${esc(info)}</p><textarea readonly aria-label="Code" rows="3">${esc(key)}</textarea>${btn('copy-code', 'Copy', 'Kopieren', 'plain')}`,
  );
  $('[data-act=copy-code]', form).onclick = async (e) => {
    const button = e.currentTarget;
    try {
      await navigator.clipboard.writeText(key);
      button.textContent = 'Kopiert';
    } catch {
      $('textarea', form).select();
    }
  };
}
function emptyLocal(name, personName, layout) {
  return {
    schema: 1,
    title: name,
    people: [{ id: uid(), name: personName }],
    projects: [{ id: uid(), name: name || 'Mein Projekt', boards: [newBoard('Aufgaben', 0, layout)] }],
  };
}
function localChoice(w, index) {
  const name = w.title || deviceLabel;
  const current = index === 0;
  return `<div class="workspace-local">
    ${btn(current ? 'go-local' : 'other-local', 'HardDrive', name,
      'option ' + (current && !team ? 'selected' : ''), current ? '' : index - 1)}
    ${btn('delete-local', 'Trash2', 'Lokalen Arbeitsbereich löschen · ' + name, 'icon', index)}
  </div>`;
}
function deleteLocal(w) {
  if (hosted || !w || w === vault.team?.workspace || blocked) return;
  const name = w.title || deviceLabel;
  const boards = w.projects.flatMap((p) => p.boards);
  const next = w === vault.local ? vault.others?.[0] : vault.local;
  const form = panel(
    'Lokalen Arbeitsbereich löschen?',
    `<div class="inset"><h3>${esc(name)}</h3>
      <p>Projekte · ${w.projects.length}　 Boards · ${boards.length}　 Karten · ${boards.flatMap(rows).length}</p></div>
    <p>Alle lokalen Projekte, Karten, Anhänge und Chats in diesem Arbeitsbereich werden endgültig gelöscht. Deine Teamdaten bleiben erhalten.</p>
    ${next ? '' : '<p class="hint">Anschließend wird ein leerer lokaler Arbeitsbereich angelegt.</p>'}
    ${field('Zum Bestätigen „' + name + '“ eingeben', input('confirmLocal', '', 'required autocomplete="off"'))}`,
    'Endgültig löschen',
    (fd, f) => submitting(f, async () => {
      if (fd.get('confirmLocal') !== name || blocked) throw Error('Bitte den Namen genau eingeben.');
      const current = w === vault.local;
      if (!current && !vault.others?.includes(w)) throw Error('Arbeitsbereich nicht mehr vorhanden.');
      const owner = w.people[0].id;
      if (current) vault.local = vault.others?.shift() || emptyLocal('', 'Ich', 'kanban');
      else vault.others.splice(vault.others.indexOf(w), 1);
      if (current && !team) switchWorkspace(null);
      else {
        dialog.close();
        save(false);
      }
      await queue;
      if (blocked) return;
      clearListDrafts(boards);
      clearChats(JSON.stringify(['local', owner]));
      localStorage.removeItem('prodo.last.' + owner);
      notify('Lokaler Arbeitsbereich gelöscht');
    }),
    'delete-workspace',
  );
  const confirm = $('[name=confirmLocal]', form);
  const submit = $('[type=submit]', form);
  submit.disabled = true;
  confirm.oninput = () => (submit.disabled = confirm.value !== name);
  confirm.focus();
}
function connectionPanel() {
  if (inDemo) return demoOptions();
  const cache = vault.team;
  const locals = hosted ? [] : [vault.local, ...(vault.others || [])];
  const form = panel(
    'Arbeitsbereich',
    `<div class="workspace-choice">
    ${locals.map(localChoice).join('')}
    ${cache ? btn('go-team', 'Users', cache.workspace.people[0].name + ' · ' + new URL(cache.url).host, 'option ' + (team ? 'selected' : '')) : ''}
    </div>
    ${
      team
        ? `<div class="inset">
      <h3>${esc(team.me.teamName || 'Team')} · ${roleNames[team.me.role]}</h3>
      <p>${esc(team.url)}</p><p id="sync-detail" role="status">${esc([statusText, statusDetail].filter(Boolean).join(' · '))}</p>
    </div>${session ? btn('refresh', 'RefreshCw', 'Jetzt synchronisieren', 'plain') : btn('login', 'User', 'Erneut anmelden', 'plain')}
    ${btn('account', 'User', 'Mein Profil', 'option')}
    ${btn('team', 'Users', 'Team', 'option')}
    ${invoke && session ? `<label class="tick"><input id="keep-session" type="checkbox" ${team.rememberLogin ? 'checked' : ''}>Auf diesem Gerät angemeldet bleiben</label>` : ''}
    ${vault.local && activeProjects(vault.local).length && team.me.role !== 'guest' && !team.me.scope ? btn('import-project', 'FolderPlus', 'Lokales Projekt ins Team kopieren', 'option') : ''}
    ${btn('logout', 'Lock', 'Abmelden und Teamkopie entfernen', 'option danger')}`
        : `<div class="inset"><h3>Lokaler Modus</h3><p>Projekte bleiben auf diesem Gerät. Beim Verbinden werden keine lokalen Boards hochgeladen.</p></div>
    ${btn('account', 'User', 'Mein Profil', 'option')}
    ${btn('team', 'Users', 'Team', 'option')}
    ${btn('new-local', 'Plus', 'Leeren Arbeitsbereich erstellen', 'option')}
    ${btn('login', 'Globe', 'Mit Teamserver verbinden', 'plain')}
    ${btn('signup', 'UserPlus', 'Einladung oder Einrichtungscode verwenden', 'option')}`
    }`,
  );
  if (!hosted) $('[data-act=go-local]', form).onclick = () => switchWorkspace(null);
  for (const el of $$('[data-act=delete-local]', form))
    el.onclick = () => deleteLocal(locals[Number(el.dataset.id)]);
  $$('[data-act=other-local]', form).forEach(
    (el) =>
      (el.onclick = () => {
        const i = Number(el.dataset.id);
        [vault.local, vault.others[i]] = [vault.others[i], vault.local];
        switchWorkspace(null);
      }),
  );
  const create = $('[data-act=new-local]', form);
  if (create)
    create.onclick = () =>
      panel(
        'Neuer Arbeitsbereich',
        field('Dein Name', nameInput(vault.local.people[0].name)) +
          field('Erstes Projekt', input('project', '', 'required maxlength="80" placeholder="Projektname"')) +
          boardTypePicker('Projekt') +
          '<p class="hint">Der bisherige Arbeitsbereich bleibt über dein Profil erreichbar.</p>',
        'Erstellen',
        (fd) => {
          const name = fd.get('project').trim();
          if (!name) return;
          vault.others ??= [];
          vault.others.push(vault.local);
          vault.local = emptyLocal(name, fd.get('label').trim(), fd.get('layout'));
          switchWorkspace(null);
        },
      );
  if (cache) $('[data-act=go-team]', form).onclick = () => switchWorkspace(cache);
  if (!team) return;
  const keep = $('#keep-session', form);
  if (keep) keep.onchange = async () => {
    const active = session;
    keep.disabled = true;
    try {
      await desktopSession(keep.checked ? 'save' : 'forget', cache, keep.checked ? active : undefined);
      if (session !== active || cache !== vault.team) return;
      cache.rememberLogin = keep.checked;
      save(false);
    } catch (error) {
      keep.checked = !!cache.rememberLogin;
      feedback(form, error);
    } finally {
      keep.disabled = false;
    }
  };
  const refresh = $('[data-act=refresh]', form);
  if (refresh)
    refresh.onclick = () => {
      dialog.close();
      scheduleSync(10);
    };
  $('[data-act=logout]', form).onclick = () => {
    if (compare(team.base, pack(data)).length) {
      feedback(form, 'Es gibt nicht synchronisierte Änderungen. Bitte zuerst verbinden und synchronisieren.');
      return;
    }
    submitting(form, async () => {
      if (session) {
        try {
          await request('logout', {});
        } catch (err) {
          if (err.status !== 401) throw err;
        }
      }
      if (invoke && team.rememberLogin) await desktopSession('forget', team);
      clearListDrafts();
      clearChats(chatOwner());
      session = '';
      loginReason = '';
      sessionStorage.removeItem('prodo.session');
      vault.team = null;
      if (hosted) return lockWebSession(true);
      switchWorkspace(null);
    });
  };
}
function loginPanel(register) {
  const url =
    vault.team?.url || (!invoke && location.protocol !== 'file:' ? location.origin : 'http://127.0.0.1:4781');
  panel(
    register ? 'Teamzugang einrichten' : 'Mit Team verbinden',
    `
    ${field('Serveradresse', input('url', url, 'type="url" required placeholder="https://prodo.example.de"'))}
    ${register ? field('Einladung oder Einrichtungscode', input('code', '', 'type="password" required autocomplete="off"')) + field('Anzeigename', nameInput()) : ''}
    ${field('Benutzername', input('login', '', 'required minlength="3" maxlength="64" autocomplete="username"'))}
    ${field(register ? 'Passwort · mindestens 12 Zeichen' : 'Passwort', input('password', '', `required type="password" minlength="${register ? 12 : 1}" maxlength="160" autocomplete="${register ? 'new-password' : 'current-password'}"`))}
    ${invoke ? `<label class="tick"><input type="checkbox" name="rememberLogin" ${vault.team?.rememberLogin === false ? '' : 'checked'}>Auf diesem Gerät angemeldet bleiben</label>
      <p class="hint">Nur auf einem persönlichen Gerät aktivieren. ProDo speichert den Sitzungsschlüssel im Systemschlüsselbund bis zur Abmeldung oder bis die Sitzung abläuft.</p>` : ''}
    <p class="hint">${deviceLabel} wird eine Kopie für die Offline-Nutzung gespeichert. Abmelden entfernt diese Kopie.</p>
    ${register ? btn('login', 'User', 'Zur Anmeldung', 'text') : btn('signup', 'UserPlus', 'Einladung oder Einrichtungscode verwenden', 'text')}`,
    register ? 'Zugang erstellen' : 'Anmelden',
    (fd, form) =>
      submitting(form, async () => {
        const values = Object.fromEntries(fd);
        const rememberLogin = !!invoke && fd.has('rememberLogin');
        delete values.rememberLogin;
        const url = serverURL(values.url);
        delete values.url;
        if (register) {
          values.name = values.label;
          delete values.label;
        }
        const saved = vault.team;
        if (saved && (register || saved.url !== url))
          throw Error('Bitte zuerst die bisherige Teamkopie über Arbeitsbereich abmelden.');
        const response = await request(register ? 'register' : 'login', values, url, '');
        const snapshot = await request('sync', null, url, response.token);
        if (!form.isConnected || !dialog.open) return;
        if (saved && saved.url === url && saved.me.id === snapshot.me.id) {
          // Keep the old merge base until sync has compared offline edits.
          saved.tick = -1;
        } else {
          if (saved) {
            await request('logout', {}, url, response.token);
            throw Error('Bitte zuerst die bisherige Teamkopie über Arbeitsbereich abmelden.');
          }
          const workspace = unpack(snapshot.items, snapshot.people);
          vault.team = {
            url,
            workspace,
            base: structuredClone(pack(workspace, snapshot.items)),
            me: snapshot.me,
            tick: snapshot.tick,
          };
        }
        let warning = '';
        if (rememberLogin || (invoke && vault.team.rememberLogin)) {
          try {
            await desktopSession(rememberLogin ? 'save' : 'forget', vault.team, rememberLogin ? response.token : undefined);
          } catch {
            warning = 'Schlüsselverwaltung nicht verfügbar. Anmeldung gilt nur für dieses Fenster.';
          }
        }
        vault.team.rememberLogin = rememberLogin && !warning;
        loginReason = '';
        session = response.token;
        sessionStorage.setItem('prodo.session', JSON.stringify({ token: session, url, id: snapshot.me.id }));
        switchWorkspace(vault.team);
        if (warning) notify(warning);
      }),
  );
}
function teamAdmin() {
  const admin = team.me.role === 'admin';
  const form = panel(
    team.me.teamName || 'Team',
    `<div class="people-list">${data.people
      .map(
        (
          p,
        ) => `<button type="button" class="row" ${p.id === team.me.id ? 'data-act="account"' : admin ? 'data-act="access"' : 'disabled'} data-id="${p.id}">
    ${face(p)}<span class="row-title"><b>${esc(p.name)}</b>
    <small>${p.active ? esc(roleNames[p.role] || 'Team') : 'Deaktiviert'}${p.scope ? ' · ' + esc(data.projects.find((x) => x.id === p.scope)?.name) : ''}</small></span>
    ${p.id === team.me.id ? 'Ich ' + icon('Pencil', 15) : admin ? icon('Settings2') : ''}</button>`,
      )
      .join('')}</div>
    ${admin ? btn('access', 'UserPlus', 'Person einladen', 'plain') : ''}
    ${emailButton()}
    ${btn('connection', 'Globe', 'Arbeitsbereich wechseln', 'option')}`,
  );
  if (session) wireEmail(form, false, session, team.url);
}
function accessPanel(p) {
  const form = panel(
    p ? p.name : 'Person einladen',
    `
    ${field('Rolle', select('role', roleOptions, p?.role || 'member'))}
    ${field('Projektzugriff', select('scope', [['', 'Alle Projekte'], ...data.projects.filter((x) => !x.archived || x.id === p?.scope).map((x) => [x.id, x.name])], p?.scope || ''))}
    ${p ? '' : inviteEmail()}
    ${p ? `<label class="tick"><input name="active" type="checkbox" ${p.active ? 'checked' : ''}>Zugang aktiv</label>` : '<p class="hint">Ein Code gilt sieben Tage und kann einmal verwendet werden.</p>'}`,
    p ? 'Speichern' : 'Code erstellen',
    (fd, f) =>
      submitting(f, async () => {
        const role = fd.get('role'),
          scope = fd.get('scope') || null;
        if (p) {
          await request('access', {
            role,
            scope,
            id: p.id,
            active: fd.has('active'),
          });
          dialog.close();
          notify('Zugang aktualisiert');
          scheduleSync(10);
        } else {
          const url = team.url;
          const result = await request('invite', {
            role,
            scope,
            email: fd.get('email'),
          });
          showInvitation(result, url);
        }
      }),
  );
  const role = $('[name=role]', form),
    scope = $('[name=scope]', form);
  role.onchange = () => {
    scope.disabled = role.value === 'admin';
    if (scope.disabled) scope.value = '';
  };
  role.onchange();
  if (!p) wireInvite(form, team.url);
}
function importPanel() {
  panel(
    'Projekt ins Team kopieren',
    `${field(
      'Lokales Projekt',
      select(
        'project',
        activeProjects(vault.local).map((p) => [p.id, p.name]),
      ),
    )}
    <p class="hint">Alle Boards, Karten, Kommentare und Anhänge dieses Projekts werden übertragen. Die Ausgangskopie bleibt erhalten. Lokale Zuständigkeiten und Regeln für Personen werden entfernt. Kommentare werden mit dem ursprünglichen Anzeigenamen übernommen.</p>`,
    'Kopie erstellen',
    (fd) => {
      const p = structuredClone(vault.local.projects.find((x) => x.id === fd.get('project')));
      remapProject(p, true);
      const names = new Map(vault.local.people.map((x) => [x.id, x.name]));
      for (const { c } of projectRows(p)) {
        c.who = [];
        resetCanvaReview(c);
        c.comments = c.comments.map((comment) => ({
          author: team.me.id,
          text: ('[' + (names.get(comment.author) || 'Lokal') + '] ' + comment.text).slice(0, 1500),
        }));
      }
      commit(
        'Teamkopie angelegt',
        () => {
          data.projects.push(p);
          board = activeBoards(p)[0] || allBoards()[0];
          view = 'board';
          filter = {};
        },
        false,
      );
    },
  );
}
function mcpPanel() {
  const adapter = navigator.platform.startsWith('Linux') ? 'prodo-mcp' : 'prodo-mcp.exe';
  const form = panel(
    'MCP-Zugriff',
    `<p class="hint">ProDo stellt Boards und Aufgaben schreibgeschützt über den Adapter ${adapter} bereit.</p>
    <div class="inset"><h3>${team ? 'Teamserver' : 'Lokale Projekte'}</h3>
    <code>${adapter} ${team ? '--team ' + esc(team.url) : '--local'}</code>
    <p>${team ? 'Den Leseschlüssel als PRODO_MCP_TOKEN im MCP-Client hinterlegen.' : 'Der Client erhält Zugriff auf den ausgewählten lokalen Arbeitsbereich. Teamdaten bleiben ausgeschlossen.'}</p></div>
    ${team ? btn('mcp-create', 'Lock', 'Leseschlüssel neu erstellen', 'plain') + btn('mcp-delete', 'X', 'Leseschlüssel widerrufen', 'text') : ''}`,
  );
  if (team) {
    $('[data-act=mcp-create]', form).onclick = () =>
      submitting(form, async () =>
        displaySecret(
          'MCP-Leseschlüssel',
          (await request('mcp', {})).token,
          '30 Tage gültig. Der vorherige Schlüssel ist ungültig.',
        ),
      );
    $('[data-act=mcp-delete]', form).onclick = () =>
      submitting(form, async () => {
        await request('mcp', { revoke: true });
        dialog.close();
        notify('Zugriff widerrufen');
      });
  }
}
