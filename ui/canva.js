'use strict';
const canvaStates = [
  ['draft', 'Entwurf'],
  ['review', 'Zur Prüfung'],
  ['changes', 'Änderungen gewünscht'],
  ['approved', 'Freigegeben'],
  ['published', 'Veröffentlicht'],
];
const cvApi = (op, params = {}) => request('canva', { op, ...params });
const cvId = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
function canvaLink(value, type = 'share') {
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      url.href.length > (type === 'share' ? 2048 : 8192)
    )
      return;
    if (url.hostname === 'canva.link')
      return type === 'share' && /^\/[a-zA-Z0-9_-]{1,128}\/?$/.test(url.pathname) ? url.href : null;
    if (!['www.canva.com', 'canva.com'].includes(url.hostname)) return;
    if (type === 'login') return url.pathname === '/api/oauth/authorize' ? url.href : null;
    if (type === 'open' && url.pathname.startsWith('/api/design/')) return url.href;
    const [, path, id] = url.pathname.split('/');
    if (!['design', 'd'].includes(path) || !cvId(id)) return;
    return url.href;
  } catch {
    return;
  }
}
async function openCanva(value, type) {
  const url = canvaLink(value, type);
  if (!url) throw Error('Ungültiger Canva-Link.');
  if (invoke) return invoke('open_canva', { url });
  window.open(url, '_blank', 'noopener,noreferrer');
}
function canvaBadge(card) {
  if (!card.canva?.length) return '';
  const count = card.canva.length;
  const approved = card.canva.every((d) => ['approved', 'published'].includes(d.status));
  return `<span class="cv-badge ${approved ? 'cv-approved' : ''}" title="Canva · ${count} ${count === 1 ? 'Design' : 'Designs'}${approved ? ' · Freigegeben' : ''}">${icon('Palette', 14)}${count}</span>`;
}
// Fetch previews only for visible cards, using the current viewer's permissions.
let coverObserver;
function loadCanvaCovers() {
  coverObserver?.disconnect();
  if (!team || !session) return;
  const covers = new Map();
  for (const { c } of rows(board)) {
    const cover = c.canva?.find((d) => d.cover && cvId(d.id));
    if (cover) covers.set(c.id, cover.id);
  }
  if (!covers.size) return;
  const owner = team;
  let queue = Promise.resolve();
  const fetched = new Map();
  coverObserver = new IntersectionObserver((entries, observer) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      queue = queue
        .then(async () => {
          if (!target.isConnected || owner !== team || observer !== coverObserver) return;
          const id = covers.get(target.dataset.id);
          if (!fetched.has(id)) fetched.set(id, await cvApi('design', { id }));
          const { thumbnail } = fetched.get(id);
          if (
            !target.isConnected ||
            owner !== team ||
            !/^https:\/\/document-export\.canva\.com\//.test(thumbnail)
          )
            return;
          const img = new Image();
          img.alt = 'Canva-Vorschau';
          img.className = 'cover cv-cover';
          img.draggable = false;
          img.referrerPolicy = 'no-referrer';
          img.onload = () => {
            if (!target.isConnected || owner !== team) return;
            $('.cover', target)?.remove();
            target.prepend(img);
          };
          img.src = thumbnail;
        })
        .catch(() => {}); // Keep the normal card when offline or access was denied.
    }
  });
  for (const el of $$('.task', canvas)) if (covers.has(el.dataset.id)) coverObserver.observe(el);
}
function resetCanvaReview(c) {
  if (c.canva)
    c.canva = c.canva.map(({ id, title, url, preview }) => ({ id, title, url, preview, status: 'draft' }));
}
const cvError = (err) =>
  [404, 405].includes(err.status)
    ? 'Für die Canva-Suche benötigt dein Teamserver ein Update.'
    : err instanceof TypeError
      ? 'Keine Verbindung zum Teamserver.'
      : err.message || String(err);
const cvButton = (cls, label, key, kind = 'plain') =>
  `<button class="${kind} cv-${cls}" type="button" aria-label="${esc(label)}" title="${esc(label)}">${key ? icon(key, 16) : ''}${kind.includes('icon') ? '' : esc(label)}</button>`;
function canvaSettings() {
  const account = team;
  const form = panel(
    'Canva',
    `<div class="cv-intro"><span class="cv-symbol">${icon('Palette', 24)}</span>
    <div><b>Canva-Designs</b><p class="hint">Verknüpfe Designs auf Karten und halte eure Freigaben fest.</p></div></div>
    <div class="cv-config" role="status"></div>`,
  );
  const box = $('.cv-config', form);
  if (!account || !session) {
    box.innerHTML = `<div class="inset"><h3>Mit Links arbeiten</h3><p>Öffne eine Karte und füge unter „Canva-Designs“ einen Link aus „Teilen“ ein. Dafür brauchst du keine Anmeldung bei ProDo.</p></div>
      <p class="hint">Für Designsuche, Ordner und aktuelle Vorschauen verbinde dich mit einem eingerichteten Teamserver.</p>
      ${btn('connection', 'Globe', 'Arbeitsbereich & Teamserver', 'plain')}`;
    return;
  }
  async function run(fn) {
    if (box.inert) return;
    box.inert = true;
    $('.form-feedback', form)?.remove();
    try {
      await fn();
    } catch (err) {
      feedback(form, cvError(err));
    } finally {
      box.inert = false;
    }
  }
  async function load() {
    box.textContent = 'Verbindung wird geprüft …';
    let status;
    try {
      status = await cvApi('status');
    } catch (e) {
      box.innerHTML = cvButton('retry', 'Erneut versuchen', 'RefreshCw');
      $('.cv-retry', box).onclick = () => run(load);
      throw e;
    }
    if (!status.configured) {
      box.innerHTML =
        '<div class="inset"><h3>Links sind verfügbar</h3><p>Für die Designsuche muss der Betreiber Canva auf dem Teamserver einrichten. Die Anleitung steht in docs/Canva.md.</p></div>';
      return;
    }
    const admin = account.me.role === 'admin';
    box.innerHTML = `
      ${
        admin
          ? `<div class="cv-config inset"><label class="tick"><input type="checkbox" class="cv-enable" ${status.enabled ? 'checked' : ''}>Canva für dieses Team aktivieren</label>
        ${field('Gemeinsamer Startordner · optional', `<input class="cv-folder" maxlength="1024" placeholder="Canva-Ordnerlink oder ID" value="${esc(status.folder)}">`)}
        <p>Der Ordner erscheint bei allen Mitgliedern. Die Zugriffsrechte vergibst du in Canva.</p>
        ${cvButton('apply', 'Teameinstellung speichern', 'Check')}
</div>`
          : ''
      }
      ${!status.enabled ? '<p class="hint">Die Canva-Suche ist für dieses Team deaktiviert. Links kannst du weiterhin einfügen.</p>' : ''}
      ${status.connected ? `<div><b>Persönliches Konto verbunden</b><p class="hint">Canva-Team-ID · ${esc(status.canvaTeam)}</p></div>` : ''}
      ${
        status.enabled
          ? `<p class="hint">ProDo liest die Namen, Vorschauen und Ordner deines Kontos. Deine Designs bleiben in Canva.</p>
      ${cvButton('connect', status.connected ? 'Konto neu verbinden' : 'Mit Canva verbinden', 'ExternalLink', 'primary')}`
          : ''
      }
      ${status.connected ? cvButton('disconnect', 'Verbindung trennen', 'X', 'text danger') : ''}`;
    if (admin)
      $('.cv-apply', box).onclick = () =>
        run(async () => {
          const raw = $('.cv-folder', box).value.trim();
          const folder =
            raw.match(/^https:\/\/(?:www\.)?canva\.com\/folder\/([\w-]+)(?:[\/?#]|$)/)?.[1] || raw;
          if (folder && !cvId(folder))
            throw Error('Bitte gib einen Canva-Ordnerlink oder eine Ordner-ID ein.');
          await cvApi('settings', { folder, enabled: $('.cv-enable', box).checked });
          renderCanvas();
          await load();
        });
    if (status.connected)
      $('.cv-disconnect', box).onclick = () =>
        run(async () => {
          const { revoked } = await cvApi('disconnect');
          renderCanvas();
          await load();
          if (!revoked)
            feedback(
              form,
              'Lokal getrennt. Bitte prüfe auch die Berechtigung unter „Verbundene Apps“ bei Canva.',
            );
        });
    if (status.enabled)
      $('.cv-connect', box).onclick = () =>
        run(async () => {
          const { url } = await cvApi('start');
          if (!form.isConnected || !dialog.open || team !== account) return;
          box.innerHTML = `<p>Bestätige die Verbindung bei Canva. Kopiere anschließend den einmaligen Code aus dem Browser hierher.</p>
        ${cvButton('launch', 'Canva im Browser öffnen', 'ExternalLink')}
        ${field('Bestätigungscode · fünf Minuten gültig', '<input class="cv-pin" maxlength="12" autocomplete="off" placeholder="Code einfügen">')}
        <div class="line">${cvButton('back', 'Zurück', '', 'cancel')}<div class="spacer"></div>${cvButton('confirm', 'Verbinden', 'Check', 'primary')}</div>`;
          $('.cv-launch', box).onclick = () => run(() => openCanva(url, 'login'));
          $('.cv-back', box).onclick = () => run(load);
          $('.cv-confirm', box).onclick = () =>
            run(async () => {
              const pin = $('.cv-pin', box).value.trim().toUpperCase();
              if (!/^[0-9A-F]{12}$/.test(pin))
                throw Error('Bitte den vollständigen Bestätigungscode eingeben.');
              await cvApi('connect', { pin });
              await load();
            });
          if (invoke) await openCanva(url, 'login');
          $('.cv-pin', box).focus();
        });
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    $('.cv-confirm', box)?.click();
  };
  run(load);
}

async function cvSmallImage(file) {
  if (!file || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 12 * 1024 ** 2)
    throw Error('Wähle ein PNG-, JPG- oder WebP-Bild bis 12 MB.');
  const image = await createImageBitmap(file);
  try {
    const surface = document.createElement('canvas');
    surface.width = surface.height = 192;
    const ctx = surface.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    const scale = 192 / Math.max(image.width, image.height);
    const w = image.width * scale,
      h = image.height * scale;
    ctx.drawImage(image, (192 - w) / 2, (192 - h) / 2, w, h);
    const value = surface.toDataURL('image/webp', 0.84);
    if (value.length > 65000 || !value.startsWith('data:image/webp;'))
      throw Error('Das Bild konnte nicht verkleinert werden.');
    return value;
  } finally {
    image.close();
  }
}
function cvPreview(url) {
  if (typeof url === 'string' && /^https:\/\/document-export\.canva\.com\//.test(url))
    return `<img loading="lazy" referrerpolicy="no-referrer" alt="" src="${esc(url)}">`;
  return icon('Palette', 20);
}
const cvTime = (at) => new Date(at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
function cvFeedback(note) {
  const author = person(note.author);
  const label = canvaStates.find(([key]) => key === note.status)?.[1];
  return `<div class="cv-note">${face(author)}<div>
    <small><b>${esc(author.name)}</b> · ${esc(label)} · ${esc(cvTime(note.at))}</small>
    <p>${esc(note.text)}</p></div></div>`;
}
function saveCanvaFeedback(form, draft) {
  $$('.cv-design', form).forEach((row, i) => {
    const text = $('.cv-response', row)?.value.trim();
    if (!text) return;
    const d = draft.canva[i];
    (d.feedback ??= []).push({ author: data.people[0].id, at: Date.now(), status: d.status, text });
  });
}
function bindCanva(form, draft, readOnly = guest(), tools) {
  const box = $('.cv-section', form);
  if (readOnly && !draft.canva?.length) return;
  box.innerHTML = `<div class="cv-head">${icon('Palette', 16)}Canva-Designs<div class="spacer"></div>
    ${readOnly || tools ? '' : cvButton('add', 'Verknüpfen', 'Plus', 'text')}</div>
    <div class="cv-designs"></div><div class="cv-picker" hidden></div><p class="cv-message hint" role="status" hidden></p>`;
  const designs = $('.cv-designs', box),
    picker = $('.cv-picker', box),
    msg = $('.cv-message', box);
  const toolPane = tools && $('#tool-canva', form);
  if (toolPane) toolPane.append(picker);
  const items = draft.canva || [];
  const live = new Map();
  const publicThumbs = new Map();
  const pendingPreviews = new Set();
  const replies = new WeakMap();
  const composing = new WeakSet();
  let expanded;
  // Public previews are ephemeral. Only an explicitly chosen image is saved.
  async function publicPreview(d) {
    if (!d.url || publicThumbs.has(d.url) || !canvaLink(d.url) || d.preview) return;
    const short = d.url.startsWith('https://canva.link/');
    if ((!short && !cvId(d.id)) || (!invoke && !(team && session))) return;
    publicThumbs.set(d.url, null);
    pendingPreviews.add(d.url);
    try {
      const src = invoke
        ? await invoke('canva_preview', { link: d.url })
        : (await cvApi('preview', { link: d.url })).thumbnail;
      const screen =
        typeof src === 'string' && /^https:\/\/www\.canva\.com\/design\/([\w-]{1,128})\/screen\?/.exec(src);
      if (
        !active() ||
        typeof src !== 'string' ||
        !((screen && (short || screen[1] === d.id)) || src.startsWith('https://document-export.canva.com/'))
      )
        return;
      publicThumbs.set(d.url, src);
    } catch {
      /* Private links can still use a manually chosen image. */
    } finally {
      pendingPreviews.delete(d.url);
      if (active() && items.includes(d)) paintThumb(d);
    }
  }
  function paintThumb(d) {
    const row = designs.children[items.indexOf(d)];
    if (!row) return;
    const thumb = $('.cv-thumb', row);
    thumb.removeAttribute('aria-busy');
    const manual =
      typeof d.preview === 'string' && d.preview.startsWith('data:image/webp;base64,') ? d.preview : null;
    const remote = live.get(d.id)?.thumbnail;
    const src =
      manual ||
      (typeof remote === 'string' && remote.startsWith('https://document-export.canva.com/')
        ? remote
        : publicThumbs.get(d.url));
    const fallback = () => {
      thumb.innerHTML = icon(readOnly ? 'Palette' : 'ImagePlus', 19) + (readOnly ? '' : '<span>Bild</span>');
      thumb.title = readOnly ? 'Keine Vorschau verfügbar' : 'Vorschau hinzufügen';
      thumb.setAttribute('aria-label', thumb.title + ' · ' + d.title);
      thumb.disabled = readOnly;
      $('.cv-large', row).hidden = true;
    };
    fallback();
    if (!src) {
      publicPreview(d);
      if (pendingPreviews.has(d.url)) {
        thumb.setAttribute('aria-busy', 'true');
        thumb.title = 'Vorschau wird geladen …';
      }
      return;
    }
    const image = new Image();
    image.alt = '';
    image.referrerPolicy = 'no-referrer';
    image.onload = () => {
      if (!row.isConnected) return;
      thumb.replaceChildren(image);
      thumb.disabled = false;
      thumb.title = 'Vorschau ansehen';
      thumb.setAttribute('aria-label', thumb.title + ' · ' + d.title);
      const large = $('.cv-large', row);
      large.hidden = false;
      large.replaceChildren(image.cloneNode());
    };
    image.onerror = fallback;
    image.src = src;
  }
  const waiting = new Set();
  const say = (message) => {
    if (toolPane) (toolPane.hidden ? box : toolPane).append(msg);
    msg.hidden = !message;
    msg.textContent = message || '';
  };
  const active = () => dialog.open && form.isConnected;
  const report = (err) => say(cvError(err));
  let access;
  const editingDesign = new WeakMap();
  function draw() {
    tools?.update();
    if (tools) $('.cv-head', box).hidden = !items.length;
    const field = document.activeElement;
    const editing = editingDesign.get(field);
    const resume = editing && [field.selectionStart, field.selectionEnd];
    designs.innerHTML = '';
    for (const d of items) {
      const row = document.createElement('div');
      row.className = 'cv-design';
      const remote = live.get(d.id);
      const changed =
        remote?.updated &&
        d.version &&
        remote.updated > d.version &&
        ['approved', 'published'].includes(d.status);
      const title = remote?.title || d.title;
      const time = remote?.updated ? new Date(remote.updated * 1000).toLocaleDateString('de-DE') : '';
      const notes = d.feedback || [];
      const latest = notes.at(-1);
      const review =
        d.by && d.at && !(latest?.author === d.by && latest.status === d.status && latest.at >= d.at)
          ? person(d.by).name + ' · ' + cvTime(d.at)
          : '';
      const changes = d.status === 'changes';
      const editor = !readOnly && notes.length < 100;
      const opened = changes || composing.has(d) || replies.get(d);
      row.innerHTML = `<div class="cv-main"><button class="cv-thumb" type="button" aria-expanded="${expanded === d}"></button>
       <div class="cv-info"><b>${esc(title)}</b><small>${time ? 'Geändert am ' + esc(time) : d.url ? 'Canva-Link' : 'Canva-Design'}</small></div>
       ${readOnly ? '' : cvButton('remove', 'Verknüpfung entfernen', 'X', 'icon')}</div>
       <div class="cv-picture" ${expanded === d ? '' : 'hidden'}>
         <div class="cv-large" hidden></div>
         ${
           readOnly
             ? ''
             : `<div class="line"><input type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="Vorschaubild auswählen">
         ${cvButton('pick', d.preview ? 'Bild ändern' : 'Bild auswählen', 'ImagePlus')}
         ${d.preview ? cvButton('clear', 'Bild entfernen', 'Trash2', 'text') : ''}</div>
         <small>Oder Screenshot mit Strg + V einfügen. ${team ? 'Eigene Vorschaubilder sind für alle mit Kartenzugriff sichtbar.' : 'Das Bild wird mit der Karte gespeichert.'}</small>`
         }
       </div>
       <div class="cv-controls"><select aria-label="Status · ${esc(title)}" class="cv-status cv-${esc(d.status)}" ${readOnly ? 'disabled' : ''}>
       ${canvaStates.map(([key, label]) => option(key, label, d.status)).join('')}</select>
       <div class="spacer"></div>${editor && !changes ? cvButton('comment', 'Kommentieren', 'MessageSquare', 'icon') : ''}
       ${cvButton('open', 'Öffnen', 'ExternalLink', 'text')}
       ${remote?.edit ? cvButton('edit', 'In Canva bearbeiten', 'Pencil', 'icon') : ''}</div>
       ${review ? `<small>${esc(review)}</small>` : ''}
       ${notes.length > 1 ? `<details class="cv-past"><summary>${notes.length - 1} frühere ${notes.length === 2 ? 'Rückmeldung' : 'Rückmeldungen'}</summary>${notes.slice(0, -1).map(cvFeedback).join('')}</details>` : ''}
       ${latest ? cvFeedback(latest) : ''}
       ${
         editor
           ? `<div class="cv-compose" ${opened ? '' : 'hidden'}>
         <div>${face(data.people[0])}<textarea class="cv-response" aria-label="Kommentar zu ${esc(title)}" placeholder="${changes ? 'Was soll geändert werden?' : 'Design kommentieren …'}" rows="2" maxlength="500"></textarea></div>
         <small>Wird mit der Karte in ProDo gespeichert.</small></div>`
           : ''
       }
       ${!readOnly && !editor ? '<small>100 Kommentare erreicht</small>' : ''}
       ${!readOnly && (d.cover || remote?.thumbnail) ? `<label class="tick"><input type="checkbox" class="cv-use-cover" ${d.cover ? 'checked' : ''}>Als Kartentitelbild anzeigen</label>` : ''}
       ${changed ? `<div class="cv-alert">Seit der Freigabe geändert.${readOnly ? '' : cvButton('review', 'Erneut prüfen', '', 'text')}</div>` : ''}`;
      designs.append(row);
      paintThumb(d);
      const thumb = $('.cv-thumb', row);
      thumb.onclick = () => {
        expanded = expanded === d ? null : d;
        for (const [index, el] of [...designs.children].entries()) {
          $('.cv-picture', el).hidden = items[index] !== expanded;
          $('.cv-thumb', el).setAttribute('aria-expanded', String(items[index] === expanded));
        }
        if (expanded) row.scrollIntoView({ block: 'nearest' });
      };
      const setStatus = (value) => {
        Object.assign(d, {
          status: value,
          by: data.people[0].id,
          at: Date.now(),
          version: remote?.updated || null,
        });
        draw();
        if (value === 'changes') $('.cv-response', designs.children[items.indexOf(d)])?.focus();
      };
      if (editor) {
        const reply = $('.cv-response', row);
        editingDesign.set(reply, d);
        const compose = $('.cv-compose', row);
        reply.value = replies.get(d) || '';
        reply.oninput = () => replies.set(d, reply.value);
        const toggle = $('.cv-comment', row);
        if (toggle) {
          toggle.setAttribute('aria-expanded', String(!compose.hidden));
          toggle.onclick = () => {
            compose.hidden = !compose.hidden && !reply.value;
            toggle.setAttribute('aria-expanded', String(!compose.hidden));
            if (compose.hidden) composing.delete(d);
            else {
              composing.add(d);
              reply.focus();
            }
          };
        }
        if (editing === d) {
          reply.focus({ preventScroll: true });
          reply.setSelectionRange(...resume);
        }
      }
      if (!readOnly) {
        const file = $('input[type=file]', row);
        $('.cv-pick', row).onclick = () => file.click();
        file.onchange = () => setImage(d, file.files[0]);
        if (d.preview)
          $('.cv-clear', row).onclick = () => {
            delete d.preview;
            expanded = null;
            draw();
          };
        $('.cv-status', row).onchange = (e) => setStatus(e.target.value);
        const cover = $('.cv-use-cover', row);
        if (cover)
          cover.onchange = () => {
            for (const other of items) delete other.cover;
            if (cover.checked) d.cover = true;
            draw();
          };
        if (changed) $('.cv-review', row).onclick = () => setStatus('review');
        $('.cv-remove', row).onclick = () => {
          if (expanded === d) expanded = null;
          items.splice(items.indexOf(d), 1);
          draw();
          say('');
        };
      }
      for (const action of ['open', 'edit']) {
        const button = $('.cv-' + action, row);
        if (!button) continue;
        button.onclick = async () => {
          try {
            const value = action === 'edit' ? remote?.edit : remote?.view || d.url;
            if (value) return await openCanva(value, remote?.view || action === 'edit' ? 'open' : 'share');
            if (!team || !session) throw Error('Verbinde dein Canva-Konto über die Einstellungen.');
            await refresh(d);
            if (live.get(d.id)?.view) say('Link aktualisiert. Jetzt auf „Öffnen“ klicken.');
          } catch (err) {
            report(err);
          }
        };
      }
    }
  }
  async function setImage(d, file) {
    if (!file || readOnly || !items.includes(d)) return;
    const submit = $('[type=submit]', form);
    if (submit.disabled) return;
    submit.disabled = true;
    say('Vorschau wird erstellt …');
    try {
      const result = await cvSmallImage(file);
      if (!active() || !items.includes(d)) return;
      d.preview = result;
      expanded = null;
      draw();
      say('');
    } catch {
      say('Bitte wähle ein lesbares PNG-, JPG- oder WebP-Bild bis 12 MB.');
    } finally {
      submit.disabled = false;
    }
  }
  if (!readOnly)
    form.addEventListener('paste', (e) => {
      const file = e.clipboardData?.files?.[0];
      if (!expanded || !file || !file.type.startsWith('image/')) return;
      e.preventDefault();
      setImage(expanded, file);
    });
  async function refresh(d) {
    if (!cvId(d.id) || waiting.has(d.id)) return;
    waiting.add(d.id);
    try {
      const info = await cvApi('design', { id: d.id });
      if (!active() || info.id !== d.id) return;
      live.set(d.id, info);
      draw();
    } catch (err) {
      if (!d.url && active()) report(err);
    } finally {
      waiting.delete(d.id);
    }
  }
  function linkKey(url) {
    return url?.startsWith('https://canva.link/') ? url.split(/[?#]/, 1)[0].replace(/\/$/, '') : url;
  }
  function attach(d, remote) {
    if (items.length >= 12) return say('Pro Karte sind bis zu zwölf Designs möglich.');
    if (items.some((saved) => (d.id ? saved.id === d.id : linkKey(saved.url) === linkKey(d.url))))
      return say('Dieses Design ist bereits verknüpft.');
    items.push(d);
    draft.canva = items;
    if (remote) live.set(d.id, remote);
    picker.hidden = true;
    picker.replaceChildren();
    tools?.close('canva', true);
    say('');
    draw();
    if (access?.connected && access.enabled) refresh(d);
    else if (!access && team && session && d.id) {
      cvApi('status')
        .then((status) => {
          access = status;
          if (active() && status.connected && status.enabled) refresh(d);
        })
        .catch(() => {});
    }
    designs.lastElementChild?.scrollIntoView({ block: 'nearest' });
  }
  draw();
  if (team && session && items.length) {
    cvApi('status')
      .then(async (status) => {
        access = status;
        if (status.connected && status.enabled) {
          for (const d of [...items]) if (active()) await refresh(d);
        } else if (active() && items.some((d) => !d.url))
          say('Für diese Designs verbinde Canva in den Einstellungen.');
      })
      .catch((err) => {
        if (items.some((d) => !d.url)) report(err);
      });
  }
  if (readOnly) return;
  form.addEventListener(
    'submit',
    (e) => {
      if (!$$('.cv-manual-body input', picker).some((el) => el.value.trim())) return;
      tools?.open('canva');
      $('.cv-manual', picker).click();
      $('.cv-attach', picker).click();
      if (!picker.hidden) {
        e.preventDefault();
        e.stopImmediatePropagation();
        msg.scrollIntoView({ block: 'nearest' });
      }
    },
    true,
  );
  $('.cv-add', form).onclick = () => {
    if (toolPane?.hidden) return;
    if (toolPane && !picker.hidden) {
      $('input:not([hidden])', picker)?.focus();
      return;
    }
    if (!picker.hidden) {
      picker.hidden = true;
      picker.replaceChildren();
      say('');
      return;
    }
    picker.hidden = false;
    picker.innerHTML = `<div class="cv-tabs">${cvButton('manual', 'Link einfügen', 'Link2', 'text')}${cvButton('search', 'Designs suchen', 'Search', 'text')}</div>
      <div class="cv-manual-body"><input maxlength="2048" placeholder="Canva-Link aus „Teilen“" aria-label="Canva-Link">
      <input maxlength="160" placeholder="Name, z. B. Flyer A5" aria-label="Designname">
      <small>${team ? 'Alle mit Kartenzugriff sehen den Link. ' : ''}${invoke || team ? 'ProDo fragt die Vorschau bei Canva ab.' : 'Prüfe die Freigabe in Canva.'}</small>
      ${cvButton('attach', 'Design verknüpfen', 'Plus', 'plain')}</div>
      <div class="cv-library" hidden></div>`;
    const body = $('.cv-manual-body', picker),
      library = $('.cv-library', picker);
    const [url, title] = $$('input', body);
    function tab(search) {
      body.hidden = search;
      library.hidden = !search;
      $('.cv-search', picker).classList.toggle('selected', search);
      $('.cv-manual', picker).classList.toggle('selected', !search);
      say('');
      if (!search) url.focus();
    }
    $('.cv-manual', picker).onclick = () => tab(false);
    $('.cv-search', picker).onclick = async () => {
      tab(true);
      if (!team || !session) {
        library.textContent =
          'Die Suche benötigt einen Teamserver mit Canva-Zugang. Lokal kannst du den Link aus „Teilen“ einfügen.';
        return;
      }
      library.textContent = 'Verbindung wird geprüft …';
      try {
        access = await cvApi('status');
        if (!library.isConnected) return;
        if (!access.connected || !access.enabled || !access.configured) {
          library.textContent =
            'Verbinde dein Konto unter Einstellungen → Canva. Speichere zuerst die Karte.';
          return;
        }
        canvaLibrary(library, access, attach);
      } catch (err) {
        library.textContent = cvError(err);
      }
    };
    $('.cv-attach', body).onclick = () => {
      const link = canvaLink(url.value.trim());
      if (!link) return say('Bitte einen gültigen Canva-Designlink aus „Teilen“ einfügen.');
      const parsed = new URL(link);
      const short = parsed.hostname === 'canva.link';
      const [, path, part] = parsed.pathname.split('/');
      attach({
        id: !short && path === 'design' ? part : '',
        url: link,
        title: title.value.trim() || (short ? 'Canva-Design' : 'Design · ' + part),
        status: 'draft',
      });
    };
    picker.onkeydown = (e) => {
      if (e.key === 'Enter' && e.target.matches('input')) {
        e.preventDefault();
        $(body.hidden ? '.cv-find' : '.cv-attach', picker)?.click();
      }
    };
    tab(false);
    picker.scrollIntoView({ block: 'nearest' });
  };
}

function canvaLibrary(box, status, attach) {
  const tabs = [
    ['any', 'Zuletzt geändert'],
    ['owned', 'Meine Designs'],
    ['shared', 'Mit mir geteilt'],
    ['root', 'Meine Ordner'],
  ];
  if (status.folder) tabs.push(['team', 'Teamordner']);
  box.innerHTML = `<select aria-label="Canva-Bereich">${tabs.map(([k, t]) => option(k, t, 'any')).join('')}</select>
    <div class="line"><input aria-label="Canva durchsuchen" placeholder="Design suchen …" maxlength="255">${cvButton('find', 'Suchen', 'Search', 'icon plain')}</div>
    <div class="cv-trail"></div><div class="cv-results" role="status"></div>
    ${cvButton('more', 'Mehr anzeigen', '', 'text')}`;
  const mode = $('select', box),
    query = $('input', box),
    more = $('.cv-more', box),
    results = $('.cv-results', box),
    trail = $('.cv-trail', box);
  let path = [],
    cursor = '',
    serial = 0;
  async function load(append = false) {
    const seq = ++serial;
    const folder = path.at(-1);
    query.parentElement.hidden = !!folder;
    trail.innerHTML = folder
      ? `${path.length > 1 ? cvButton('up', 'Zurück', '', 'text') : ''}<b>${esc(folder.title)}</b>`
      : '';
    if (path.length > 1)
      $('.cv-up', box).onclick = () => {
        path.pop();
        load();
      };
    if (!append) {
      results.innerHTML = '';
      cursor = '';
    }
    more.hidden = true;
    const info = document.createElement('p');
    info.textContent = 'Lade Designs …';
    results.append(info);
    try {
      const answer = await (folder
        ? cvApi('folder', { id: folder.id, cursor })
        : cvApi('list', { query: query.value.trim(), ownership: mode.value, cursor }));
      if (seq !== serial || !box.isConnected) return;
      info.remove();
      for (const entry of answer.items) {
        if (!cvId(entry.id)) continue;
        const el = document.createElement('button');
        const title = (entry.title || 'Ohne Titel').slice(0, 160);
        el.type = 'button';
        el.className = 'cv-result';
        el.title = title;
        el.innerHTML = `<span class="cv-thumb">${entry.folder ? icon('Folder', 21) : cvPreview(entry.thumbnail)}</span>
        <span>${esc(title)}</span>${icon(entry.folder ? 'ChevronRight' : 'Plus', 16)}`;
        el.onclick = () => {
          if (entry.folder) {
            path.push({ id: entry.id, title });
            load();
          } else attach({ id: entry.id, title, url: '', status: 'draft' }, entry);
        };
        results.append(el);
      }
      cursor = answer.cursor || '';
      more.hidden = !cursor;
      if (!results.children.length) results.textContent = 'Keine Designs gefunden.';
    } catch (err) {
      info.textContent = cvError(err);
    }
  }
  mode.onchange = () => {
    path = ['root', 'team'].includes(mode.value)
      ? [{ id: mode.value === 'team' ? status.folder : 'root', title: mode.selectedOptions[0].textContent }]
      : [];
    query.value = '';
    load();
  };
  $('.cv-find', box).onclick = () => load();
  more.onclick = () => load(true);
  load();
}
