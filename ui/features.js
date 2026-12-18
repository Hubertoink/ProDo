'use strict';
const keyStorageHint = navigator.platform.startsWith('Linux')
  ? 'Persönliche Schlüssel werden im Linux-Schlüsselbund gespeichert. Alternativ kannst du die Umgebungsvariablen OPENAI_API_KEY, PEXAFY_API_KEY und PEXELS_API_KEY verwenden.'
  : 'Windows speichert persönliche Schlüssel in der Anmeldeinformationsverwaltung.';
let calendarMonth;
function calendarView() {
  const cards = rows(board)
    .filter(({ c }) => visible(c) && c.due)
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
function templatePanel() {
  const templates = [
    ['Klassisches Kanban', ['Offen', 'In Arbeit', 'In Prüfung', 'Erledigt']],
    ['Redaktionsplan', ['Ideen', 'Entwurf', 'Freigabe', 'Veröffentlicht']],
    ['Veranstaltung', ['Vorbereitung', 'Organisation', 'Vor Ort', 'Nachbereitung', 'Abgeschlossen']],
    ['Softwareprojekt', ['Backlog', 'Entwicklung', 'Code-Review', 'Test', 'Fertig']],
    ['Leeres Board', ['Aufgaben']],
    ['To-do-Liste', ['Offen', 'Erledigt'], 'todo'],
  ];
  const p = projectFor(board);
  panel(
    'Board aus Vorlage',
    field('Boardname', nameInput()) +
      field(
        'Vorlage',
        select(
          'template',
          templates.map(([name], i) => [String(i), name]),
        ),
      ) +
      field(
        'Projekt',
        select(
          'project',
          data.projects.map((x) => [x.id, x.name]),
          p.id,
        ),
      ),
    'Erstellen',
    (fd) => {
      const project = data.projects.find((x) => x.id === fd.get('project'));
      commit(
        'Board erstellt',
        () => {
          const [, names, layout] = templates[Number(fd.get('template'))];
          board = newBoard(fd.get('label').trim(), randomTheme(project), layout);
          board.columns = names.map((name, i) =>
            column(
              name,
              i === names.length - 1 && i ? 3 : [0, 1, 2, 4, 5][i],
              i > 0 && i === names.length - 1,
            ),
          );
          project.boards.push(board);
          folded.delete(project.id);
          filter = {};
          view = 'board';
        },
        false,
      );
    },
  );
}
async function provider(service, input) {
  if (invoke) return invoke('provider', { service, input });
  if (!team || !session) throw Error('Bitte die Desktop-App nutzen oder mit einem Teamserver verbinden.');
  return request('provider', { service, input });
}
async function openAIStatus() {
  try {
    if (invoke)
      return {
        mode: 'desktop',
        configured: await invoke('has_key', { service: 'openai' }),
        model: await invoke('ai_model').catch(() => undefined),
      };
    if (!team || !session) return { mode: 'local' };
    if (guest()) return { mode: 'guest' };
    const status = await request('openai-key');
    if (typeof status.configured === 'boolean') return { ...status, mode: 'web' };
  } catch {}
  return { mode: 'unavailable' };
}
function configureAI(status, prompt = '') {
  if (status.mode === 'local') return connectionPanel();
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
      `<p class="hint">${native ? keyStorageHint : 'Dein Schlüssel geht an <b>' + esc(team.url) + '</b>. Nutze nur einen vertrauenswürdigen Teamserver. Er hält den Schlüssel für diese Sitzung bis zu einer Stunde im Arbeitsspeicher. Beim Abmelden wird er entfernt.'}</p>
    <p class="hint">Erst wenn du eine Anfrage sendest, werden Boarddaten an OpenAI übertragen. Dabei können Kosten entstehen.</p>`,
    native ? 'Speichern' : 'Für Sitzung verwenden',
    (fd, f) =>
      submitting(f, async () => {
        const key = fd.get('openai').trim();
        if (!/^[!-~]{1,1024}$/.test(key))
          throw Error('Bitte gib einen gültigen API-Key ohne Leerzeichen ein.');
        if (native) await invoke('set_key', { service: 'openai', value: key });
        else await request('openai-key', { key });
        secret.value = '';
        if (f.isConnected && dialog.open) aiPanel(prompt, scope);
      }),
    '',
    status.personal ? btn('remove-key', 'Trash2', 'Sitzungsschlüssel entfernen', 'icon') : '',
  );
  const secret = $('[name=openai]', form);
  dialog.addEventListener(
    'close',
    () => {
      secret.value = '';
    },
    { once: true },
  );
  if (status.personal)
    $('[data-act=remove-key]', form).onclick = () =>
      submitting(form, async () => {
        await request('openai-key', { key: '' });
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
  const hint = unavailable
    ? 'Prüfe die Verbindung und die Version deines Teamservers.'
    : local
      ? 'Hinterlege deinen API-Key in der Desktop-App oder melde dich am Teamserver an.'
      : configured
        ? 'Fristen prüfen, Aufgaben vorschlagen und Ergebnisse zusammenfassen.'
        : 'Mit deinem API-Key kannst du Aufgaben aus Notizen erstellen, Fristen prüfen und Ergebnisse zusammenfassen.';
  el.className = 'ai-intro';
  el.innerHTML = `<h3>${icon('Sparkles', 17)} ${heading}</h3>
    <p class="hint">${hint}</p>
    <div class="ai-links">${configured ? '' : unavailable ? btn('assist', 'RefreshCw', 'Erneut versuchen', 'text') : btn('setup-ai', local ? 'Globe' : 'Lock', local ? 'Teamserver verbinden' : 'API-Key eingeben', 'echo')}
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
    return { configured, pexels };
  }
  if (!team || !session) throw Error('Bitte die Desktop-App nutzen oder mit einem Teamserver verbinden.');
  return request('pexafy-key');
}
// Keep key entry in the open card. No key field is part of the card's FormData.
function photoAccess(target, status, refresh) {
  const configured = status.configured;
  const label = configured
    ? status.personal || invoke
      ? 'Key verwalten'
      : 'Eigenen Key nutzen'
    : 'API-Key eingeben';
  target.innerHTML = `<div class="photo-key-status"><span>${configured ? 'Pexafy-Key hinterlegt' : 'Pexafy einrichten'}</span>
     <button type="button" class="text">${label}</button></div>`;
  $('button', target).onclick = () => {
    target.innerHTML = `<div class="photo-key-form">
      <strong>Pexafy</strong>
      <p class="hint">${invoke ? keyStorageHint : 'Dein Schlüssel geht an ' + esc(team.url) + '. Nur bei einem vertrauenswürdigen Server verwenden. Er bleibt bis zu einer Stunde im Arbeitsspeicher.'}</p>
      <div class="photo-key-entry"><input type="password" maxlength="1024" aria-label="Pexafy API-Key" placeholder="Pexafy API-Key" autocomplete="off" spellcheck="false">
      <button type="button" class="plain">${invoke ? 'Key speichern' : 'Für Sitzung nutzen'}</button></div>
      <div class="photo-key-status"><a href="https://pexafy.com/dashboard/api-keys/create" target="_blank" rel="noopener noreferrer">API-Key erstellen</a>
      ${(invoke && configured) || status.personal ? '<button type="button" class="text danger remove-key">Entfernen</button>' : ''}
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
        else await request('pexafy-key', { key });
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

async function keyPanel() {
  if (inDemo) return demoOptions();
  if (!invoke) {
    const form = panel(
      'API-Zugang',
      '<div id="api-browser"></div><div class="photo-access"></div><p class="hint">Gemeinsame Schlüssel für OpenAI, Pexafy und Pexels kann der Administrator auf dem Teamserver hinterlegen.</p>',
    );
    const status = await openAIStatus();
    if (!form.isConnected || !dialog.open) return;
    const target = $('#api-browser', form);
    if (status.mode === 'guest') {
      target.textContent = 'Als Gast hast du keinen Zugriff auf die KI.';
      return;
    }
    browserPhotoAccess($('.photo-access', form));
    if (status.configured) {
      target.innerHTML = btn(
        'setup-ai',
        'Lock',
        status.personal ? 'Sitzungsschlüssel verwalten' : 'Persönlichen API-Key eingeben',
        'option',
      );
      $('button', target).onclick = () => configureAI(status);
    } else aiIntro(target, status, true);
    return;
  }
  const form = panel(
    'API-Zugang',
    `<p class="hint">${keyStorageHint} Leere Felder lassen vorhandene Schlüssel unverändert.</p>
    ${['openai', 'pexafy', 'pexels'].map((s) => field({ openai: 'OpenAI', pexafy: 'Pexafy', pexels: 'Pexels direkt' }[s], `<div class="line">${input(s, '', 'type="password" maxlength="1024" placeholder="API-Schlüssel" autocomplete="off"')}<button hidden type="button" class="icon" title="Schlüssel entfernen" data-remove="${s}">${icon('Trash2')}</button></div>`)).join('')}`,
    'Speichern',
    (fd, f) =>
      submitting(f, async () => {
        for (const [service, value] of fd) if (value.trim()) await invoke('set_key', { service, value });
        dialog.close();
        notify('API-Zugang gespeichert');
      }),
  );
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
function extras(form, draft, showImage) {
  draft.files ??= [];
  const fileInput = $('#attach', form),
    list = $('#attached', form);
  function paintFiles() {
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
      const photos = await provider(service, { query: query.value.trim() });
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
