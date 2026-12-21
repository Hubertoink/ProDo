'use strict';
const keyStorageHint = navigator.platform.startsWith('Linux')
  ? 'Persönliche Schlüssel werden im Linux-Schlüsselbund gespeichert. Alternativ kannst du die Umgebungsvariablen OPENAI_API_KEY, PEXAFY_API_KEY und PEXELS_API_KEY verwenden.'
  : 'Windows speichert persönliche Schlüssel in der Anmeldeinformationsverwaltung.';
let calendarMonth;
function calendarView() {
  const cards = orderedRows(board, (c) => visible(c) && c.due)
    .map(({ col, c }) => ({
      id: c.id,
      title: c.title,
      due: c.due,
      color: statusColors[col.color],
      done: !!c.completed,
    }));
  showCalendar(canvas, {
    cards,
    today: day(),
    initial: calendarMonth || day(),
    onMonth: (v) => (calendarMonth = v),
    onSelect: (id) => cardPanel(rows(board).find((x) => x.c.id === id)),
  });
}
const boardTemplates = {
  kanban: { name: 'Klassisches Kanban', theme: 0, counts: [3, 2, 1, 2] },
  todo: { name: 'To-do-Liste', theme: 2 },
  blank: { name: 'Leeres Board', theme: 5, columns: ['Aufgaben'] },
  editorial: { name: 'Redaktionsplan', theme: 3, columns: ['Ideen', 'Entwurf', 'Freigabe', 'Veröffentlicht'], counts: [2, 3, 2, 1] },
  event: { name: 'Veranstaltung', theme: 1, columns: ['Vorbereitung', 'Organisation', 'Vor Ort', 'Nachbereitung', 'Abgeschlossen'], counts: [1, 3, 2, 2, 1] },
  software: { name: 'Softwareprojekt', theme: 4, columns: ['Backlog', 'Entwicklung', 'Code-Review', 'Test', 'Fertig'], counts: [3, 2, 2, 1, 3] },
};
function templateBoard(key, name) {
  const { theme, columns } = boardTemplates[key];
  const b = newBoard(name, theme, key === 'todo' ? 'todo' : 'kanban');
  if (columns) b.columns = columns.map((title, i) => {
    const done = i > 0 && i === columns.length - 1;
    return column(title, done ? 3 : [0, 1, 2, 4][i], done);
  });
  return b;
}
function templateChoice(key) {
  const { name, theme, counts } = boardTemplates[key];
  const [, a, b, c] = themes[theme];
  const { columns } = templateBoard(key, name);
  const preview = counts ? columns.map((col, i) => `<span class="mini-lane" style="--dot:${statusColors[col.color]}">
    <i></i>${'<span></span>'.repeat(counts[i])}</span>`).join('')
    : key === 'todo' ? `<span class="mini-list">${[0, 0, 1].map((done) =>
        `<span>${icon(done ? 'CheckSquare' : 'Square', 12)}</span>`).join('')}</span>`
    : `<span class="mini-blank">${icon('Plus', 22)}</span>`;
  const detail = key === 'todo' ? 'Aufgaben zuweisen und abhaken'
    : key === 'blank' ? 'Mit einer eigenen Spalte starten' : columns.map((col) => col.name).join(' · ');
  return `<label>
    <span class="template-preview" aria-hidden="true" style="--a:${a};--b:${b};--c:${c}">${preview}</span>
    <span class="template-title"><input type="radio" name="layout" value="${key}" ${key === 'kanban' ? 'checked' : ''}>
      <b>${name}</b></span>
    <small>${detail}</small>
  </label>`;
}
function templatePanel(target) {
  if ((!board && !target) || guest()) return;
  const projectPicker = target ? '' : field('Projekt',
    select('project', activeProjects().map((p) => [p.id, p.name]), projectFor(board).id));
  panel(
    target ? 'Board erstellen' : 'Board aus Vorlage',
    `<div class="template-fields">${field('Name', nameInput())}${projectPicker}</div>
    <fieldset class="board-types board-templates">
      <legend>${target ? 'Board aus Vorlage' : 'Vorlage'}</legend>
      ${Object.keys(boardTemplates).map(templateChoice).join('')}
    </fieldset>`,
    'Erstellen',
    (fd) => {
      const project = target || activeProjects().find((p) => p.id === fd.get('project'));
      commit('Board erstellt', () => {
        board = templateBoard(fd.get('layout'), fd.get('label').trim());
        project.boards.push(board);
        folded.delete(project.id);
        filter = {};
        view = 'board';
      }, false);
    },
    'wide template-panel',
  );
}
async function provider(service, input, viaTeam = false) {
  if (invoke && !viaTeam) return invoke('provider', { service, input });
  if (!team || !session) throw Error('Bitte die Desktop-App nutzen oder mit einem Teamserver verbinden.');
  return request('provider', { service, input });
}
async function desktopTeamKey(service) {
  if (!team || !session || guest()) return;
  const status = await request(service + '-key').catch(() => null);
  if (status?.saved) return { ...status, viaTeam: true };
}
function teamKeyReadOnly(status) {
  return status.viaTeam || (!invoke && (status.canStore || status.saved) && team?.me.role !== 'admin');
}
function teamKeyInfo(name, status) {
  return status.configured
    ? name + ' ist für dein Team eingerichtet. Die Team-Admins verwalten den Zugang im Browser.'
    : 'Bitte einen Team-Admin, ' + name + ' für dein Team einzurichten.';
}
async function openAIStatus() {
  try {
    if (invoke) {
      const configured = await invoke('has_key', { service: 'openai' });
      const shared = !configured && await desktopTeamKey('openai');
      return {
        mode: 'desktop',
        configured,
        model: await invoke('ai_model').catch(() => undefined),
        ...shared,
      };
    }
    if (!team || !session) return { mode: 'local' };
    if (guest()) return { mode: 'guest' };
    const status = await request('openai-key');
    if (typeof status.configured === 'boolean') return { ...status, mode: 'web' };
  } catch {}
  return { mode: 'unavailable' };
}
function providerStorageHint(status) {
  if (invoke) return keyStorageHint;
  const detail = status.canStore
    ? `Der Server speichert den Schlüssel verschlüsselt für <b>${esc(team.me.teamName || "dein Team")}</b>. Alle Mitglieder außer Gästen können ihn nutzen und dabei Kosten verursachen. Nur Team-Admins können ihn ersetzen oder entfernen.`
    : 'Dieser Server unterstützt nur vorübergehende Schlüssel. Sie gelten für diese Sitzung bis zu einer Stunde.';
  return `Dein Schlüssel geht an <b>${esc(team.url)}</b>. ${detail}`;
}
function configureAI(status, prompt = '') {
  if (status.mode === 'local') return connectionPanel();
  if (teamKeyReadOnly(status)) return notify(teamKeyInfo('OpenAI', status));
  const scope = $('.ai-controls select[aria-label="Kontext"]', dialog)?.value || 'board';
  const native = status.mode === 'desktop';
  const form = panel(
    'OpenAI einrichten',
    field(
      'API-Key',
      input(
        'openai',
        '',
        'type="password" placeholder="sk-…" autofocus required maxlength="1024" autocomplete="off" spellcheck="false"',
      ),
    ) +
      `<p class="hint">${providerStorageHint(status)}</p>
    <p class="hint">Erst beim Senden einer Anfrage werden Boarddaten an OpenAI übertragen.${status.canStore ? '' : ' Dabei können Kosten entstehen.'}</p>`,
    native ? 'Speichern' : status.canStore ? 'Für Team speichern' : 'Für Sitzung verwenden',
    (fd, f) =>
      submitting(f, async () => {
        const key = fd.get('openai').trim();
        if (!/^[!-~]{1,1024}$/.test(key))
          throw Error('Bitte gib einen gültigen API-Key ohne Leerzeichen ein.');
        if (native) await invoke('set_key', { service: 'openai', value: key });
        else await request('openai-key', { key, persist: !!status.canStore });
        secret.value = '';
        if (f.isConnected && dialog.open) aiPanel(prompt, scope);
      }),
    '',
    status.saved || status.personal ? btn('remove-key', 'Trash2', 'OpenAI-Key entfernen', 'icon') : '',
  );
  const secret = $('[name=openai]', form);
  dialog.addEventListener(
    'close',
    () => {
      secret.value = '';
    },
    { once: true },
  );
  if (status.saved || status.personal)
    $('[data-act=remove-key]', form).onclick = () =>
      submitting(form, async () => {
        await request('openai-key', { key: '', persist: !!status.saved });
        if (form.isConnected && dialog.open) aiPanel(prompt, scope);
      });
}
function aiIntro(el, status, chat = false, getPrompt = () => '') {
  const { mode, configured } = status;
  const local = mode === 'local';
  const unavailable = mode === 'unavailable';
  const heading = configured
    ? 'Mit OpenAI arbeiten'
    : unavailable
      ? 'API-Zugang konnte nicht geprüft werden'
      : 'OpenAI ist noch nicht eingerichtet';
  const hint = teamKeyReadOnly(status)
    ? teamKeyInfo('OpenAI', status)
    : unavailable
      ? 'Prüfe die Verbindung und die Version deines Teamservers.'
      : local
        ? 'Hinterlege deinen API-Key in der Desktop-App oder melde dich am Teamserver an.'
        : configured
          ? 'Fristen prüfen, Aufgaben vorschlagen und Ergebnisse zusammenfassen.'
          : 'Mit OpenAI kannst du Aufgaben aus Notizen erstellen, Fristen prüfen und Ergebnisse zusammenfassen.';
  el.className = 'ai-intro';
  el.innerHTML = `<h3>${icon('Sparkles', 17)} ${heading}</h3>
    <p class="hint">${hint}</p>
    <div class="ai-links">${configured || teamKeyReadOnly(status) ? '' : unavailable ? btn('assist', 'RefreshCw', 'Erneut versuchen', 'text') : btn('setup-ai', local ? 'Globe' : 'Lock', local ? 'Teamserver verbinden' : 'API-Key eingeben', 'echo')}
    ${chat ? '' : btn('ask', configured ? 'Sparkles' : null, configured ? 'OpenAI fragen' : 'Beispiele ansehen', configured ? 'echo' : 'text')}</div>`;
  const setup = $('[data-act=setup-ai]', el);
  if (setup) setup.onclick = () => configureAI(status, getPrompt());
}
function photoCredit(photo) {
  const page = /^https:\/\/www\.pexels\.com\//.test(photo.url) ? photo.url : 'https://www.pexels.com/';
  return `<a target="_blank" rel="noopener noreferrer" href="${esc(page)}">${esc(photo.by)} · Pexels</a>${photo.via === 'pexafy' ? ' via Pexafy' : ''}`;
}
async function photoStatus() {
  if (invoke) {
    const [configured, pexels] = await Promise.all(
      ['pexafy', 'pexels'].map((service) => invoke('has_key', { service })),
    );
    const shared = !configured && await desktopTeamKey('pexafy');
    return { configured, ...shared, pexels };
  }
  if (!team || !session) throw Error('Bitte die Desktop-App nutzen oder mit einem Teamserver verbinden.');
  return request('pexafy-key');
}
// Keep key entry in the open card. No key field is part of the card's FormData.
function photoAccess(target, status, refresh) {
  if (teamKeyReadOnly(status)) {
    target.textContent = teamKeyInfo('Pexafy', status);
    return;
  }
  const configured = status.configured;
  const label = configured
    ? status.personal || status.saved || invoke
      ? 'Key verwalten'
      : status.canStore ? 'Team-Key einrichten' : 'Eigenen Key nutzen'
    : 'API-Key eingeben';
  target.innerHTML = `<div class="photo-key-status"><span>${configured ? 'Pexafy-Key hinterlegt' : 'Pexafy einrichten'}</span>
     <button type="button" class="text">${label}</button></div>`;
  $('button', target).onclick = () => {
    target.innerHTML = `<div class="photo-key-form">
      <strong>Pexafy</strong>
      <p class="hint">${providerStorageHint(status)}</p>
      <div class="photo-key-entry"><input type="password" maxlength="1024" aria-label="Pexafy API-Key" placeholder="Pexafy API-Key" autocomplete="off" spellcheck="false">
      <button type="button" class="plain">${invoke ? 'Key speichern' : status.canStore ? 'Für Team speichern' : 'Für Sitzung nutzen'}</button></div>
      <div class="photo-key-status"><a href="https://pexafy.com/dashboard/api-keys/create" target="_blank" rel="noopener noreferrer">API-Key erstellen</a>
      ${(invoke && configured) || status.personal || status.saved ? '<button type="button" class="text danger remove-key">Entfernen</button>' : ''}
      <button type="button" class="text key-back">Zurück</button></div>
      <p class="danger" role="alert"></p></div>`;
    const secret = $('input', target);
    const save = $('.plain', target);
    const remove = $('.remove-key', target);
    const back = $('.key-back', target);
    secret.focus();
    dialog.addEventListener(
      'close',
      () => {
        secret.value = '';
      },
      { once: true },
    );
    const write = async (deleting) => {
      const key = deleting ? '' : secret.value.trim();
      const error = $('[role=alert]', target);
      if (!deleting && !/^[!-~]{1,1024}$/.test(key)) {
        error.textContent = 'Gültigen API-Key ohne Leerzeichen eingeben.';
        return;
      }
      const buttons = $$('button', target);
      buttons.forEach((el) => (el.disabled = true));
      try {
        if (invoke) await invoke('set_key', { service: 'pexafy', value: key });
        else await request('pexafy-key', { key, persist: deleting ? !!status.saved : !!status.canStore });
        secret.value = '';
        await refresh();
      } catch (e) {
        error.textContent = String(e.message || e);
      } finally {
        buttons.forEach((el) => (el.disabled = false));
      }
    };
    save.onclick = () => write(false);
    if (remove) remove.onclick = () => write(true);
    back.onclick = () => photoAccess(target, status, refresh);
    secret.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        save.click();
      }
    };
  };
}
async function browserPhotoAccess(target) {
  if (!team || !session || guest()) return;
  try {
    const status = await photoStatus();
    photoAccess(target, status, () => browserPhotoAccess(target));
  } catch {
    target.textContent = 'Pexafy-Zugang konnte nicht geprüft werden.';
  }
}

async function providerNetwork(form) {
  const saved = await invoke('provider_proxy');
  if (typeof saved !== 'string' || !form.isConnected) return;
  const box = document.createElement('section');
  box.className = 'inset provider-network';
  box.innerHTML = `<h3>Netzwerk und Proxy</h3>
    <select aria-label="Proxy für KI und Bilder">
      <option value="system">Windows-Einstellungen verwenden</option>
      <option value="manual">Firmenproxy manuell eintragen</option>
    </select>
    <input aria-label="HTTP-Proxy" placeholder="http://proxy.example.org:8080" autocomplete="off" spellcheck="false" maxlength="267">
    <p class="hint">Der Test prüft OpenAI, Pexafy und den Bilddownload ohne API-Schlüssel oder Projektdaten.</p>
    <button class="plain" type="button">Netzwerk testen</button>
    <div role="status" aria-live="polite"></div>
    <details>
      <summary>Gespeicherte Zugänge prüfen</summary>
      <p>OpenAI ruft die Modellliste ab. Pexafy sucht nach „Natur“ und lädt ein Foto. Die Suche kann Kontingent verbrauchen.</p>
      <div class="line"><button class="plain" type="button" data-service="openai">OpenAI prüfen</button>
      <button class="plain" type="button" data-service="pexafy">Pexafy prüfen</button></div>
      <p aria-live="polite"></p>
    </details>`;
  const mode = $('select', box), address = $('input', box);
  const test = $('button', box), report = $('[role=status]', box);
  mode.value = saved ? 'manual' : 'system';
  address.value = saved;
  function reset() {
    address.hidden = mode.value === 'system';
    address.disabled = address.hidden;
    address.required = !address.hidden;
    report.replaceChildren();
    $('details [aria-live]', box).textContent = '';
  }
  reset();
  mode.onchange = address.oninput = reset;
  function value() {
    if (mode.value === 'system') return '';
    if (!address.value.trim()) throw Error('Bitte die HTTP-Proxy-Adresse der IT eingeben.');
    return address.value.trim();
  }
  for (const button of $$('details button', box)) {
    button.onclick = async () => {
      const service = button.dataset.service;
      const status = $('details [aria-live]', box);
      if (mode.value !== (saved ? 'manual' : 'system') || address.value.trim() !== saved ||
          $('[name=' + service + ']', form).value) {
        status.textContent = 'Bitte Änderungen vor der Zugangsprüfung speichern.';
        return;
      }
      const buttons = $$('details button', box);
      buttons.forEach((b) => (b.disabled = true));
      status.textContent = 'Zugang wird geprüft …';
      try {
        await invoke('test_provider_access', { service });
        status.textContent = service === 'openai'
          ? 'OpenAI hat das eingestellte Modell aufgelistet.'
          : 'Pexafy-Suche und Bilddownload erfolgreich.';
      } catch (err) {
        status.textContent = String(err?.message || err);
      } finally {
        buttons.forEach((b) => (b.disabled = false));
      }
    };
  }
  test.onclick = async () => {
    let proxy;
    try {
      proxy = value();
    } catch (err) {
      report.textContent = err.message;
      return;
    }
    report.replaceChildren();
    test.disabled = mode.disabled = address.disabled = true;
    test.textContent = 'Verbindung wird geprüft …';
    const targets = [
      ['openai', 'api.openai.com'],
      ['pexafy', 'api.pexafy.com'],
      ['images', 'images.pexels.com'],
    ];
    await Promise.all(targets.map(async ([service, host]) => {
      const row = document.createElement('p');
      row.textContent = host + ' · Prüfe …';
      report.append(row);
      try {
        await invoke('test_provider_network', { service, proxy });
        row.textContent = host + ' · Erreichbar';
        row.className = 'reachable';
      } catch (err) {
        row.textContent = host + ' · ' + String(err?.message || err);
        row.className = 'danger';
      }
    }));
    test.disabled = mode.disabled = false;
    address.disabled = address.hidden;
    test.textContent = 'Erneut testen';
    report.scrollIntoView({ block: 'nearest' });
  };
  $('.panel-body', form).append(box);
  return async () => {
    const proxy = value();
    if (proxy !== saved) await invoke('save_provider_proxy', { proxy });
  };
}
async function keyPanel() {
  if (inDemo) return demoOptions();
  if (!invoke) {
    const form = panel(
      'API-Zugang',
      '<div id="api-browser"></div><div class="photo-access"></div>',
    );
    const status = await openAIStatus();
    if (!form.isConnected || !dialog.open) return;
    const target = $('#api-browser', form);
    if (status.mode === 'guest') {
      target.textContent = 'Als Gast hast du keinen Zugriff auf die KI.';
      return;
    }
    browserPhotoAccess($('.photo-access', form));
    if (teamKeyReadOnly(status)) {
      target.textContent = teamKeyInfo('OpenAI', status);
    } else if (status.configured) {
      target.innerHTML = btn(
        'setup-ai',
        'Lock',
        status.saved
          ? 'OpenAI-Team-Key verwalten'
          : status.personal
            ? 'OpenAI-Key verwalten'
            : status.canStore ? 'OpenAI-Team-Key einrichten' : 'Persönlichen OpenAI-Key eingeben',
        'option',
      );
      $('button', target).onclick = () => configureAI(status);
    } else aiIntro(target, status, true);
    return;
  }
  const form = panel(
    'API-Zugang',
    `<p class="hint">${keyStorageHint} Leere Felder lassen vorhandene Schlüssel unverändert. Ohne eigenen Schlüssel verwendet ProDo in Teamprojekten den eingerichteten Teamzugang für OpenAI und Pexafy.</p>
    ${['openai', 'pexafy', 'pexels'].map((s) => field({ openai: 'OpenAI', pexafy: 'Pexafy', pexels: 'Pexels direkt' }[s], `<div class="line">${input(s, '', 'type="password" maxlength="1024" placeholder="API-Schlüssel" autocomplete="off"')}<button hidden type="button" class="icon" title="Schlüssel entfernen" data-remove="${s}">${icon('Trash2')}</button></div>`)).join('')}`,
    'Speichern',
    (fd, f) =>
      submitting(f, async () => {
        const saveNetwork = await network;
        if (saveNetwork) await saveNetwork();
        for (const [service, value] of fd) if (value.trim()) await invoke('set_key', { service, value });
        dialog.close();
        notify('API-Zugang gespeichert');
      }),
  );
  const network = providerNetwork(form).catch((err) => {
    if (form.isConnected) feedback(form, err);
  });
  for (const service of ['openai', 'pexafy', 'pexels']) {
    if (await invoke('has_key', { service })) {
      const target = $('[name=' + service + ']', form);
      target.placeholder = 'Schlüssel hinterlegt';
      const remove = $('[data-remove=' + service + ']', form);
      remove.hidden = false;
      remove.onclick = () =>
        submitting(form, async () => {
          await invoke('set_key', { service, value: '' });
          target.placeholder = 'API-Schlüssel';
          remove.hidden = true;
        });
    }
  }
}
function asData(file) {
  return new Promise((ok, fail) => {
    const reader = new FileReader();
    reader.onload = () => ok(reader.result);
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(file);
  });
}
async function downloadFile(name, url) {
  const filename = name.replace(/[\\/:*?"<>|]/g, '-');
  try {
    if (invoke) {
      await invoke('save_as', { name: filename, encoded: url.split(',')[1] });
      return;
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
  } catch (e) {
    if (dialog.open) feedback($('form', dialog), e);
    else notify(String(e));
  }
}
async function prepareImage(file) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1440 / Math.max(img.width, img.height)),
    out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(img.width * scale));
  out.height = Math.max(1, Math.round(img.height * scale));
  out.getContext('2d').drawImage(img, 0, 0, out.width, out.height);
  img.close();
  return out.toDataURL('image/webp', 0.86);
}
function extras(form, draft, showImage, updateTools) {
  draft.files ??= [];
  const fileInput = $('#attach', form),
    list = $('#attached', form);
  function paintFiles() {
    updateTools();
    list.innerHTML = draft.files
      .map(
        (f) =>
          `<div class="line attachment"><button type="button" class="text">${icon('Download', 16)}${esc(f.name)}</button>${guest() ? '' : btn('detach', 'X', 'Anhang entfernen', 'icon')}</div>`,
      )
      .join('');
    $$('.attachment', list).forEach((el, i) => {
      const f = draft.files[i];
      $('button', el).onclick = () => downloadFile(f.name, f.data);
      if (!guest())
        $('.icon', el).onclick = () => {
          draft.files.splice(i, 1);
          paintFiles();
        };
    });
  }
  paintFiles();
  fileInput.onchange = async () => {
    const file = fileInput.files[0];
    if (!file) return;
    const submit = $('[type=submit]', form);
    submit.disabled = true;
    try {
      if (
        file.size > 8 * 1024 * 1024 ||
        draft.files.reduce((a, x) => a + x.data.length, 0) + file.size * 1.34 > 21000000
      )
        throw Error('Maximal 8 MB pro Datei und 15 MB pro Karte.');
      draft.files.push({
        name: file.name,
        data: await asData(new Blob([file], { type: 'application/octet-stream' })),
      });
      paintFiles();
    } catch (e) {
      feedback(form, e);
    } finally {
      fileInput.value = '';
      submit.disabled = false;
    }
  };
  if (guest()) {
    for (const el of $$('input,textarea,select,button:not([data-act=close],.attachment .text)', form))
      el.disabled = true;
    $('.panel-foot', form).hidden = true;
    return;
  }
  const box = $('#pexels', form),
    query = $('input', box),
    results = $('.photo-grid', box);
  const search = $('.line button', box);
  const source = $('select', box);
  const access = $('.photo-access', box);
  let status,
    initialized = false,
    searching = false;
  function showAccess() {
    access.replaceChildren();
    if (source.value === 'pexafy') photoAccess(access, status, refresh);
    else if (!status.pexels)
      access.textContent = invoke
        ? 'Direkten Pexels-Key unter Einstellungen → OpenAI & Bildersuche eintragen.'
        : 'Der Teamserver benötigt einen Pexels-Key für die direkte Suche.';
  }
  async function refresh() {
    source.disabled = search.disabled = true;
    access.textContent = 'Zugang wird geprüft …';
    try {
      status = await photoStatus();
      if (!initialized && !status.configured && status.pexels) source.value = 'pexels';
      initialized = true;
      showAccess();
    } catch (e) {
      access.textContent = String(e.message || e);
    } finally {
      source.disabled = search.disabled = false;
    }
  }
  box.ontoggle = () => {
    if (box.open && !searching) refresh();
    else access.replaceChildren();
  };
  source.onchange = () => {
    results.replaceChildren();
    if (status) showAccess();
  };
  query.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      search.click();
    }
  };
  search.onclick = async () => {
    if (!query.value.trim()) return;
    const service = source.value;
    if (service === 'pexafy' && status && !status.configured) {
      if (!$('.photo-key-form', access)) $('button', access)?.click();
      $('input', access)?.focus();
      return;
    }
    searching = source.disabled = search.disabled = true;
    results.innerHTML = '<span class="response-status"><i class="thinking"></i>Fotos werden gesucht …</span>';
    try {
      const photos = await provider(service, { query: query.value.trim() }, service === 'pexafy' && status?.viaTeam);
      if (!form.isConnected || !dialog.open) return;
      results.innerHTML =
        photos
          .map(
            (
              p,
            ) => `<div><button type="button"><img alt="Foto von ${esc(p.by)}" src="${esc(p.image)}"></button>
        ${photoCredit({ ...p, via: service })}</div>`,
          )
          .join('') || 'Keine Bilder gefunden.';
      $$('button', results).forEach(
        (el, i) =>
          (el.onclick = async () => {
            const photo = photos[i];
            const submit = $('[type=submit]', form);
            submit.disabled = true;
            try {
              const bytes = Uint8Array.from(atob(photo.image.split(',')[1]), (c) => c.charCodeAt(0));
              draft.image = await prepareImage(
                new Blob([bytes], { type: photo.image.slice(5, photo.image.indexOf(';')) }),
              );
              draft.credit = { by: photo.by, url: photo.url, via: service };
              showImage();
              box.open = false;
            } catch (e) {
              feedback(form, e);
            } finally {
              submit.disabled = false;
            }
          }),
      );
    } catch (e) {
      results.textContent = String(e.message || e);
    } finally {
      searching = source.disabled = search.disabled = false;
      if (box.open && !access.childElementCount && status) showAccess();
    }
  };
}
