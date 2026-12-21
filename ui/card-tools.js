'use strict';
const labelColors = [
  ['Violett', '#8154da'],
  ['Blau', '#367ee4'],
  ['Türkis', '#079e98'],
  ['Grün', '#53a448'],
  ['Gelb', '#e7ac21'],
  ['Orange', '#ea792e'],
  ['Rot', '#e54b60'],
  ['Pink', '#cd54a3'],
];

function cardToolsMarkup(draft) {
  const button = (key, glyph, title) =>
    `<button type="button" class="card-tool ${key === 'canva' ? 'cv-add' : ''}" data-tool="${key}" aria-label="${title}"
      ${key === 'attach' ? '' : `aria-expanded="false" aria-controls="tool-${key}"`}>
      ${icon(glyph, 18)}<span class="tool-tip" aria-hidden="true">${title}</span></button>`;
  const pane = (key, title, body) =>
    `<section class="tool-pane" id="tool-${key}" hidden aria-label="${title}">
    <div class="tool-head"><b>${title}</b><button type="button" class="icon tool-close" aria-label="Menü schließen">${icon('X', 15)}</button></div>
    ${body}</section>`;
  return `<div class="card-tools">
    <div class="tool-row" role="group" aria-label="Kartenoptionen" ${guest() ? 'hidden' : ''}>
      ${button('label', 'Tag', 'Label')}
      ${button('due', 'CalendarDays', 'Fälligkeit')}
      ${button('cover', 'ImagePlus', 'Titelbild')}
      ${button('canva', 'Palette', 'Canva-Designs')}
      ${button('attach', 'Paperclip', 'Anhang hinzufügen')}
    </div>
    <div class="tool-values"></div>
    <input id="attach" type="file" hidden>
    <input id="cover-upload" hidden type="file" accept="image/png,image/jpeg,image/webp">
    ${input('label', draft.label, 'type="hidden"')}
    ${pane(
      'label',
      'Label',
      `<div class="label-list"></div>
      <details class="label-editor">
        <summary>${icon('Plus', 15)}Neues Label</summary>
        <input aria-label="Labelname" class="new-label-name" maxlength="32" placeholder="Labelname">
        <div class="label-colors" role="group" aria-label="Farbe">
          ${labelColors.map(([name, color]) => `<button type="button" data-color="${color}" title="${name}" aria-label="${name}" style="background:${color}">${icon('Check', 14)}</button>`).join('')}
          <input type="color" aria-label="Eigene Farbe" title="Eigene Farbe" value="${labelColors[0][1]}">
        </div>
        <div class="label-create"><span></span><button type="button" class="plain">Erstellen</button></div>
        <small class="label-error" role="alert"></small>
      </details>`,
    )}
    ${pane(
      'due',
      'Fälligkeit',
      `${field('Start', input('start', draft.start, 'type="date" min="0001-01-01" max="9999-12-31"'))}
      <label class="choice"><input type="checkbox" name="milestone" ${draft.milestone ? 'checked':''}>Meilenstein</label>
      <small>Fällig am</small>${input('due', draft.due, 'aria-label="Fällig am" type="date" min="0001-01-01" max="9999-12-31"')}
      <div class="date-quick">
        ${[
          [0, 'Heute'],
          [1, 'Morgen'],
          [7, 'In 7 Tagen'],
        ]
          .map(([n, name]) => `<button type="button" data-date="${day(n)}">${name}</button>`)
          .join('')}
      </div>
      <div class="line"><button type="button" class="text" data-date="">Entfernen</button>
      <div class="spacer"></div><button type="button" class="plain date-done">Fertig</button></div>`,
    )}
    ${pane(
      'cover',
      'Titelbild',
      `<button type="button" class="upload cover-add">${icon('Upload', 16)}Bild hochladen</button>
      <details id="pexels">
        <summary>${icon('Search', 15)}Bildersuche · Pexafy & Pexels</summary>
        <div class="line">
          <select aria-label="Bildersuche über"><option value="pexafy">Pexafy</option><option value="pexels">Pexels direkt</option></select>
          <input aria-label="Fotos suchen" placeholder="Suchbegriff" maxlength="96">
          <button type="button" class="plain">Suchen</button>
        </div>
        <div class="photo-access"></div>
        <div class="photo-grid" role="status"></div>
      </details>`,
    )}
    ${pane('canva', 'Canva-Designs', '')}
  </div>`;
}

function bindCardTools(form, draft, b) {
  const tools = $('.card-tools', form),
    project = projectFor(b);
  const label = $('[name=label]', tools),
    date = $('[name=due]', tools);
  const catalog = projectLabels(project).slice();
  const values = $('.tool-values', tools);
  const button = (key) => $('[data-tool="' + key + '"]', tools);
  const pane = (key) => $('#tool-' + key, tools);
  const picker = $('#pexels', tools);
  const list = $('.label-list', tools);
  const editor = $('.label-editor', tools);
  const name = $('.new-label-name', tools),
    color = $('[type=color]', tools);
  const error = $('.label-error', tools);
  let current = '';
  const tag = (value) => {
    const own = catalog.find((l) => l.name === value);
    return own ? customTag(value, own.color) : labelTag(value, b);
  };
  function update() {
    const states = {
      label: label.value,
      due: date.value,
      cover: draft.image,
      canva: draft.canva?.length,
      attach: draft.files?.length,
    };
    for (const [key, value] of Object.entries(states)) {
      button(key).classList.toggle('has-value', !!value);
      if (typeof value === 'number' && value) button(key).dataset.count = value;
      else delete button(key).dataset.count;
    }
    values.innerHTML =
      (label.value
        ? `<button type="button" data-edit="label" aria-label="Label ändern">${tag(label.value)}</button>`
        : '') +
      (date.value
        ? `<button type="button" data-edit="due" aria-label="Fälligkeit ändern">${icon('CalendarDays', 14)}${esc(($('[name=milestone]',tools).checked ? '◆ ' : $('[name=start]',tools).value ? dateText($('[name=start]',tools).value)+' – ' : '') + dateText(date.value))}</button>`
        : '');
    if (guest()) for (const el of $$('button', values)) el.disabled = true;
  }
  function close(key, focus = false) {
    if (!current || (key && key !== current)) return;
    const trigger = button(current);
    pane(current).hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    if (current === 'cover') picker.open = false;
    current = '';
    if (focus) trigger.focus({ preventScroll: true });
  }
  function open(key) {
    if (guest() || current === key) return;
    close();
    current = key;
    button(key).setAttribute('aria-expanded', 'true');
    const pop = pane(key);
    pop.hidden = false;
    if (key === 'label') {
      drawLabels();
      const active = $('[aria-pressed=true]', list);
      if (active) list.scrollTop = active.offsetTop - list.offsetTop - 48;
    }
    if (key === 'cover') picker.open = true;
    if (key === 'due') date.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      if (current === key && pop.isConnected) pop.scrollIntoView({ block: 'nearest' });
    });
  }
  for (const el of $$('.card-tool', tools)) {
    const key = el.dataset.tool;
    el.addEventListener('click', () => {
      if (current === key) return close(key, true);
      if (key === 'attach') {
        close();
        $('#attach', tools).click();
      } else open(key);
    });
  }
  for (const el of $$('.tool-close', tools)) el.onclick = () => close(current, true);
  values.onclick = (e) => {
    const el = e.target.closest('[data-edit]');
    if (el) button(el.dataset.edit).click();
  };
  form.addEventListener(
    'pointerdown',
    (e) => {
      if (!tools.contains(e.target)) close();
    },
    true,
  );
  form.addEventListener('focusin', (e) => {
    if (!tools.contains(e.target)) close();
  });
  form.addEventListener(
    'keydown',
    (e) => {
      if (current && e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close(current, true);
      }
    },
    true,
  );
  date.oninput = update;
  $('[name=start]',tools).oninput=update;
  $('[name=milestone]',tools).onchange=update;
  date.oninvalid = () => open('due');
  $('[name=start]',tools).oninvalid=()=>open('due');
  date.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      close('due', true);
    }
  };
  $('.date-done', tools).onclick = () => {
    if (date.reportValidity()) close('due', true);
  };
  for (const el of $$('[data-date]', tools))
    el.onclick = () => {
      date.value = el.dataset.date;
      if (!date.value) { $('[name=start]',tools).value=''; $('[name=milestone]',tools).checked=false; }
      update();
      close('due', true);
    };
  function choose(value) {
    label.value = value;
    update();
    close('label', true);
  }
  function drawLabels() {
    const names = ['', ...catalog.map((l) => l.name), ...Object.keys(labels)];
    if (!names.includes(label.value)) names.push(label.value);
    list.innerHTML = names
      .map(
        (l) =>
          `<button type="button" aria-pressed="${l === label.value}">${l ? tag(l) : 'Ohne Label'}${l === label.value ? icon('Check', 16) : ''}</button>`,
      )
      .join('');
    $$('button', list).forEach((el, i) => (el.onclick = () => choose(names[i])));
  }
  function preview() {
    error.textContent = '';
    for (const el of $$('[data-color]', editor))
      el.setAttribute('aria-pressed', String(color.value === el.dataset.color));
    $('.label-create span', editor).innerHTML = customTag(name.value.trim() || 'Vorschau', color.value);
  }
  for (const el of $$('[data-color]', editor))
    el.onclick = () => {
      color.value = el.dataset.color;
      preview();
    };
  name.oninput = color.oninput = preview;
  editor.ontoggle = () => {
    if (!editor.open) return;
    preview();
    name.focus({ preventScroll: true });
    pane('label').scrollTop = pane('label').scrollHeight;
    pane('label').scrollIntoView({ block: 'nearest' });
  };
  function create() {
    const text = name.value.trim().normalize('NFC');
    const names = [...Object.keys(labels), ...catalog.map((l) => l.name)];
    if (!text || text.length > 32 || new TextEncoder().encode(text).length > 80)
      error.textContent = text ? 'Bitte kürze den Namen.' : 'Gib einen Namen ein.';
    else if (names.some((l) => l.toLocaleLowerCase('de') === text.toLocaleLowerCase('de')))
      error.textContent = 'Dieses Label gibt es bereits.';
    else if (catalog.length >= 100) error.textContent = 'Maximal 100 eigene Labels pro Projekt.';
    else {
      catalog.unshift({ name: text, color: color.value });
      tools.dataset.customLabels = JSON.stringify(catalog);
      name.value = '';
      editor.open = false;
      choose(text);
      return;
    }
    name.focus();
  }
  $('.label-create button', editor).onclick = create;
  name.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      create();
    }
  };
  update();
  return {
    open,
    close,
    update,
    save() {
      if (tools.dataset.customLabels) project.customLabels = catalog;
    },
  };
}
