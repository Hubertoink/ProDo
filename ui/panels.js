'use strict';
const input = (name, value = '', extra = '') => `<input name="${name}" value="${esc(value)}" ${extra}>`;
const option = (val, label, selected) =>
  `<option value="${esc(val)}" ${val === selected ? 'selected' : ''}>${esc(label)}</option>`;
const select = (name, options, value = '') =>
  `<select name="${name}">${options.map(([k, t]) => option(k, t, value)).join('')}</select>`;
const field = (label, html) => `<label class="field"><span>${esc(label)}</span>${html}</label>`;
const personOptions = () => data.people.map((p) => [p.id, p.name]);
const labelOptions = () => labelNames(projectFor(board)).map((l) => [l, l]);
const nameInput = (value = '') =>
  input('label', value, 'required pattern=".*\\S.*" autofocus maxlength="80" autocomplete="off"');
const contentBox = (name, value, placeholder) =>
  `<textarea rows="3" maxlength="16000" name="${name}" placeholder="${placeholder}">${esc(value)}</textarea>`;
function descriptionField(title, placeholder, readOnly = guest()) {
  const control = (key, name, glyph, value='') =>
    `<button type="button" data-format="${key}" value="${value}" aria-pressed="false" title="${name}" aria-label="${name}">${glyph}</button>`;
  return `<div class="field description-field">
    <div class="description-head"><span>${esc(title)}</span>
      ${readOnly ? '' : `<div class="description-actions" role="group" aria-label="Textformatierung">
        ${control('header','Überschrift','H')}
        ${control('bold','Fett','B')}
        ${control('italic','Kursiv','I')}
        ${control('underline','Unterstreichen','U')}
        ${control('strike','Durchstreichen','S')}
        ${control('list','Aufzählung',icon('List',16),'bullet')}
        ${control('list','Nummerierte Liste','<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 6h11M10 12h11M10 18h11M3 5l2-1v6M3 15a2 2 0 1 1 3.5 1.3L3 20h4"/></svg>','ordered')}
      </div>`}
    </div>
    <div class="description-editor" data-label="${esc(title)}" data-placeholder="${esc(placeholder)}"></div>
    <textarea hidden name="description"></textarea><input type="hidden" name="descriptionStyle">
    <small class="description-error" role="alert" hidden>Bitte kürze den Text auf maximal 16.000 Zeichen.</small></div>`;
}
function saveDescription(card, fd) {
  const text = fd.get('description');
  card.description = text.trim() ? text : '';
  if (card.description && fd.get('descriptionStyle')) card.descriptionStyle = JSON.parse(fd.get('descriptionStyle'));
  else delete card.descriptionStyle;
}
function panel(title, body, saveText = '', onSubmit, kind = '', left = '') {
  unmountAssistant();
  closeMenu();
  shell.classList.remove('show-nav');
  dialog.oncancel = null;
  dialog.className = kind;
  dialog.setAttribute('aria-label', title);
  dialog.innerHTML = `<form>
    <div class="panel-top"><h2>${esc(title)}</h2>${btn('close', 'X', 'Schließen')}</div>
    <div class="panel-body">${body}</div>
    ${saveText ? `<div class="panel-foot">${left}<div class="spacer"></div><button type="button" class="cancel" data-act="close">Abbrechen</button><button type="submit" class="primary">${esc(saveText)}</button></div>` : ''}
    </form>`;
  for (const x of $$('[data-act=close]', dialog)) x.onclick = dismissPanel;
  const form = $('form', dialog);
  form.onsubmit = (e) => {
    e.preventDefault();
    if (onSubmit) onSubmit(new FormData(form), form);
  };
  if (!dialog.open) dialog.showModal();
  $('.panel-body', dialog).scrollTop = 0;
  ($('[autofocus]', form) || $('.panel-top button', form)).focus({ preventScroll: true });
  return form;
}
function dismissPanel() {
  // Use the same cancel event for backdrop, X, Abbrechen and native Escape.
  if (dialog.requestClose) dialog.requestClose();
  else if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
}
dialog.addEventListener('click', (e) => {
  if (e.target !== dialog) return;
  const r = dialog.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dismissPanel();
});
function commit(msg, fn, animate = true, events = true) {
  dialog.close();
  return change(msg, fn, animate, events);
}
function randomTheme(p) {
  const pool = themes.map((_, i) => i).filter((i) => p.boards.every((b) => b.theme !== i));
  return pool.length
    ? pool[Math.floor(Math.random() * pool.length)]
    : Math.floor(Math.random() * themes.length);
}
function namePanel(type, item) {
  panel(
    type + (item ? ' umbenennen' : ' erstellen'),
    field('Name', nameInput(item?.name)) + (item ? '' : boardTypePicker(type)),
    item ? 'Speichern' : 'Erstellen',
    (fd) => {
      const name = fd.get('label').trim();
      commit(
        type + (item ? ' umbenannt' : ' erstellt'),
        () => {
          if (item) {
            item.name = name;
            return;
          }
          const layout = fd.get('layout');
          const p = { id: uid(), name, boards: [] };
          board = newBoard(boardTypes[layout].name, randomTheme(p), layout);
          p.boards.push(board);
          data.projects.push(p);
          folded.delete(p.id);
          view = 'board';
          filter = {};
        },
        false,
      );
    },
  );
}
function columnMenu(t, col) {
  const cols = board.columns,
    i = cols.indexOf(col);
  function shift(pos) {
    change('Spalte verschoben', () => {
      cols.splice(i, 1);
      cols.splice(pos, 0, col);
    });
  }
  popup(t, [
    ['Pencil', 'Spalte bearbeiten', () => columnPanel(col)],
    i > 0 && ['ArrowLeft', 'Nach links', () => shift(i - 1)],
    i < cols.length - 1 && ['ArrowRight', 'Nach rechts', () => shift(i + 1)],
    ['ArrowUpDown', 'Spalte sortieren', () => sortMenu(t, col)],
    col.cards.some((c) => !c.archived) && [
      'Archive',
      'Alle Karten archivieren',
      () => {
        panel(
          'Karten archivieren?',
          `<p>Alle Karten aus „${esc(col.name)}“ kommen ins Archiv. Du kannst sie dort wiederherstellen.</p>`,
          'Archivieren',
          () => commit('Karten archiviert', () => col.cards.forEach(archiveCard)),
        );
      },
    ],
    cols.length > 1 &&
      !col.cards.length &&
      !board.rules.some(
        (r) =>
          r.to === col.id ||
          r.actions?.some((a) => a.dest === col.id || (a.kind === 'move' && a.value === col.id)),
      ) && ['Trash2', 'Spalte entfernen', () => change('Spalte entfernt', () => cols.splice(i, 1)), 'danger'],
  ]);
}
function columnPanel(col) {
  const colors = statusColors
    .map(
      (v, i) =>
        `<label class="color"><input type="radio" name="color" value="${i}" aria-label="${['Grau', 'Blau', 'Orange', 'Grün', 'Violett', 'Rosa'][i]}" ${(col?.color ?? 4) === i ? 'checked' : ''}><i style="background:${v}"></i></label>`,
    )
    .join('');
  panel(
    col ? 'Spalte bearbeiten' : 'Neue Spalte',
    `${field('Name', nameInput(col?.name))}<div class="hue">${colors}</div>
    <label class="tick"><input type="checkbox" name="done" ${col?.done ? 'checked' : ''}>Karten dieser Spalte als erledigt zählen</label>`,
    col ? 'Speichern' : 'Spalte erstellen',
    (fd) => {
      const name = fd.get('label').trim(),
        color = Number(fd.get('color')),
        done = fd.has('done');
      commit(col ? 'Spalte gespeichert' : 'Spalte erstellt', () => {
        if (col) {
          Object.assign(col, { name, color, done });
          col.cards.forEach((c) => (c.completed = done ? c.completed || day() : ''));
        } else {
          board.columns.push(column(name, color, done));
          view = 'board';
        }
      });
      if (!col) canvas.scrollLeft = canvas.scrollWidth;
    },
  );
}
function themePanel() {
  panel(
    'Hintergrund',
    `<div class="themes">${themes.map(([name, a, b, c], i) => `<button type="button" title="${name}" class="${i === board.theme ? 'chosen' : ''}" style="background:radial-gradient(ellipse at 94% 90%,${c},transparent 65%),linear-gradient(45deg,${a},${b})">${name}</button>`).join('')}</div>`,
  );
  $$('.themes button', dialog).forEach(
    (el, i) => (el.onclick = () => commit('Hintergrund geändert', () => (board.theme = i))),
  );
}
function teamPanel() {
  panel(
    'Team',
    `<p class="hint">Lokale Profile für die Aufgabenverteilung.</p>${btn('connection', 'Globe', 'Mit Teamserver verbinden', 'plain')}<div>
    ${data.people.map((p, i) => `<button class="row" type="button" data-act="person" data-id="${p.id}">${face(p)}<span class="row-title">${esc(p.name)}${i ? '' : ' · Ich'}</span>${icon('Pencil', 15)}</button>`).join('')}</div>
    ${btn('person', 'Plus', 'Person hinzufügen', 'plain')}`,
  );
}
function protectCard(form, draft, card, archiveAction = 'archive-card') {
  // Only named card fields are saved. The photo query and credentials have no name.
  const values = () => JSON.stringify([Array.from(new FormData(form)), draft.items, draft.canva,
    $$('.cv-manual-body input, .cv-response, .new-label-name',form).map(el=>el.value).filter(Boolean),
    $('.card-tools', form)?.dataset.customLabels]);
  const original = values(),
    image = draft.image,
    credit = draft.credit,
    files = (draft.files || []).slice();
  const changed = () =>
    values() !== original ||
    image !== draft.image ||
    draft.credit !== credit ||
    files.length !== (draft.files?.length || 0) ||
    files.some((f, i) => draft.files[i] !== f) ||
    $('[type=submit]', form).disabled;
  function confirmDiscard(archive = false) {
    const prompt = document.createElement('dialog');
    prompt.className = 'discard-confirm';
    prompt.setAttribute('aria-labelledby', 'discard-heading');
    prompt.setAttribute('aria-describedby', 'discard-info');
    prompt.innerHTML = `<h2 id="discard-heading">Änderungen verwerfen?</h2>
      <p class="hint" id="discard-info">${archive ? 'Die Karte wird ohne deine letzten Änderungen archiviert.' : card ? 'Deine Änderungen an dieser Karte sind noch nicht gespeichert.' : 'Diese neue Karte ist noch nicht gespeichert.'}</p>
      <div class="line"><button type="button" class="plain" autofocus>Weiter bearbeiten</button>
      <button type="button" class="discard-action">${archive ? 'Verwerfen und archivieren' : 'Verwerfen'}</button></div>`;
    document.body.append(prompt);
    prompt.onclose = () => prompt.remove();
    $('.plain', prompt).onclick = () => prompt.close();
    $('.discard-action', prompt).onclick = () => {
      prompt.close();
      if (archive) commit('Karte archiviert', () => archiveCard(card));
      else dialog.close();
    };
    prompt.showModal();
  }
  dialog.oncancel = (event) => {
    if (!changed()) return;
    event.preventDefault();
    confirmDiscard();
  };
  if (card)
    $('[data-act=' + archiveAction + ']', form).onclick = () => {
      if (changed()) confirmDiscard(true);
      else commit('Karte archiviert', () => archiveCard(card));
    };
}
function moveCardPanel({ b, col, c }) {
  const project = projectFor(b);
  const form = panel(
    'Karte verschieben',
    `<div class="inset"><h3>${esc(c.title)}</h3><p>${esc(project.name)} · ${esc(b.name)} · ${esc(col.name)}</p></div>
     ${field('Zielboard', select('boardId', activeBoards(project).map((x) => [x.id, x.name]), b.id))}
     ${field('Zielspalte', select('col', []))}
     ${field('Position', select('position', [['bottom', 'Ganz unten'], ['top', 'Ganz oben']]))}
     <label class="tick" hidden><input type="checkbox" name="follow">Zielboard öffnen</label>`,
    'Verschieben',
    (fd) => {
      const target = activeBoards(project).find((x) => x.id === fd.get('boardId'));
      const dest = target?.columns.find((k) => k.id === fd.get('col'));
      if (!dest || !projectFor(b) || !col.cards.includes(c)) {
        feedback(form, 'Karte oder Ziel hat sich geändert. Bitte neu öffnen.');
        return;
      }
      const waiting = dest.done && !col.done && blockers(c)[0];
      if (waiting) {
        const condition = c.dependencyConditions?.[waiting.c.id];
        feedback(form, condition
          ? 'Wartet auf ' + waiting.c.title + ' · ' + conditionText(project, condition)
          : 'Zuerst erledigen · ' + waiting.c.title);
        return;
      }
      const first = fd.get('position') === 'top' ? dest.cards[0] : null;
      const moved = commit('Karte verschoben · ' + target.name + ' · ' + dest.name,
        () => moveCard(target, c, col, dest, first));
      if (moved && target !== b && fd.has('follow')) {
        selectBoard(target);
        $$('.task, .simple-title', canvas).find((el) => el.dataset.id === c.id)
          ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    },
  );
  const chooser = $('[name=boardId]', form);
  const columns = $('[name=col]', form);
  const follow = $('[name=follow]', form);
  chooser.onchange = () => {
    const target = boardForCard(form, b);
    const preferred = target === b ? col :
      target.columns.find((k) => k.done === col.done && k.name === col.name) ||
      target.columns.find((k) => k.done === col.done) || target.columns[0];
    columns.innerHTML = target.columns.map((k) => option(k.id, k.name, preferred.id)).join('');
    follow.closest('label').hidden = target === b;
  };
  chooser.onchange();
  chooser.focus();
}
function cardPanel({ b, col, c }) {
  const draft = c ? structuredClone(c) : card('');
  const people = data.people
    .filter((p) => p.active !== false || draft.who.includes(p.id))
    .map(
      (p) =>
        `<label class="choice"><input name="who" type="checkbox" value="${p.id}" ${draft.who.includes(p.id) ? 'checked' : ''}><span>${face(p)}${esc(p.name)}</span></label>`,
    )
    .join('');
  const form = panel(
    c ? b.name : 'Neue Karte',
    `
    ${input('title', draft.title, 'class="title-field" required pattern=".*\\S.*" maxlength="240" aria-label="Titel" placeholder="Kartentitel" ' + (c ? '' : 'autofocus'))}
    ${field('Spalte', select('col', b.columns.map(x => [x.id, x.name]), col.id))}
    ${cardToolsMarkup(draft)}
    <div id="imagebox"></div>
    <div id="attached"></div>
    <div class="cv-section"></div>
    <div class="field"><span>Zuständig</span><div class="choices">${people}</div></div>
    ${dependencyPicker()}
    ${descriptionField('Beschreibung', 'Details und Notizen …')}
    <div class="field"><span>Checkliste</span><div id="items"></div>
      <div class="line">${input('next', '', 'placeholder="Neuer Punkt" maxlength="250" aria-label="Neuer Punkt"')}${btn('item', 'Plus', 'Punkt hinzufügen', 'icon plain')}</div>
    </div>
    ${field('Ergebnis', contentBox('result', draft.result, 'Was wurde entschieden oder umgesetzt?'))}
    <div class="field"><span>Kommentare</span>
      ${draft.comments.map((o) => `<div class="comment">${face(person(o.author))}<div><b>${esc(person(o.author).name)}</b><p>${esc(o.text)}</p></div></div>`).join('')}
      ${input('comment', '', 'placeholder="Kommentar schreiben …" maxlength="1500" aria-label="Kommentar schreiben"')}
    </div>`,
    c ? 'Speichern' : 'Karte erstellen',
    (fd) => {
      const target = boardForCard(form, b);
      const dest = target.columns.find((x) => x.id === fd.get('col'));
      if (!canSaveDependencies(form, fd, projectFor(b), c, col, dest)) return;
      saveCanvaFeedback(form, draft);
      draft.title = fd.get('title').trim();
      draft.who = fd.getAll('who');
      readDependencies(fd, draft);
      if (!readSchedule(draft,fd)) return;
      saveDescription(draft, fd);
      for (const field of ['label', 'result']) draft[field] = fd.get(field).trim();
      draft.items = draft.items.filter((x) => x.text.trim());
      if (fd.get('next').trim()) draft.items.push({ text: fd.get('next').trim(), done: false });
      if (fd.get('comment').trim())
        draft.comments.push({ text: fd.get('comment').trim(), author: data.people[0].id });
      commit(
        target !== b ? 'Karte verschoben · ' + target.name : c ? 'Karte gespeichert' : 'Karte erstellt',
        () => {
          tools.save();
          if (!c) {
            dest.cards.push(draft);
            onEntry(b, draft, dest);
          } else {
            Object.assign(c, draft);
            if (!draft.descriptionStyle) delete c.descriptionStyle;
            if (dest !== col) moveCard(b, c, col, dest);
          }
          if (c && target === b) runButton(form, b, c);
          if (b === board && !visible(draft)) filter = {};
        },
        true,
        !form.dataset.run,
      );
      if (!c && view === 'board')
        $('.task[data-id="' + draft.id + '"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    },
    'drawer',
    c ? btn('archive-card', 'Archive', 'Archivieren', 'icon') : '',
  );
  cardButtons(form, b, c);
  bindCardLocation(form, b, col, c);
  bindDependencies(form, b, draft);
  const items = $('#items', form);
  function drawItems() {
    items.innerHTML = draft.items
      .map(
        (t) =>
          `<div class="line"><input type="checkbox" aria-label="Erledigt" ${t.done ? 'checked' : ''}>${input('point', t.text, 'maxlength="250" aria-label="Punkt bearbeiten"')}${btn('delete-item', 'X', 'Punkt entfernen', 'icon', '', 14)}</div>`,
      )
      .join('');
    $$('.line', items).forEach((el, i) => {
      $('[type=checkbox]', el).onchange = (e) => (draft.items[i].done = e.target.checked);
      $('[name=point]', el).oninput = (e) => (draft.items[i].text = e.target.value);
      $('button', el).onclick = () => {
        draft.items.splice(i, 1);
        drawItems();
      };
    });
  }
  drawItems();
  const next = $('[name=next]', form);
  function addItem() {
    if (!next.value.trim()) return;
    draft.items.push({ text: next.value.trim(), done: false });
    next.value = '';
    drawItems();
    next.focus();
  }
  next.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addItem();
    }
  };
  $('[data-act=item]', form).onclick = addItem;
  const tools = bindCardTools(form, draft, b);
  const picker = $('#cover-upload', form),
    imagebox = $('#imagebox', form);
  function showImage() {
    tools.update();
    if (draft.image) tools.close('cover', true);
    imagebox.innerHTML = draft.image
      ? `<img alt="Titelbild" src="${esc(draft.image)}">${draft.credit ? '<small>' + photoCredit(draft.credit) + '</small>' : ''}${btn('remove', 'X', 'Titelbild entfernen', 'icon plain')}`
      : '';
    if (draft.image)
      $('button', imagebox).onclick = () => {
        draft.image = '';
        delete draft.credit;
        showImage();
      };
  }
  showImage();
  extras(form, draft, showImage, tools.update);
  bindCanva(form, draft, guest(), tools);
  bindDescription(form, draft, guest());
  if (!guest()) protectCard(form, draft, c);
  $('.cover-add', form).onclick = () => picker.click();
  picker.onchange = async () => {
    const file = picker.files[0];
    if (!file) return;
    const submit = $('[type=submit]', form);
    submit.disabled = true;
    try {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 8000000)
        throw Error();
      draft.image = await prepareImage(file);
      delete draft.credit;
      showImage();
    } catch {
      tools.close('cover');
      feedback(form, new Error('Bitte ein gültiges JPG, PNG oder WebP bis 8 MB wählen.'));
    } finally {
      submit.disabled = false;
      picker.value = '';
    }
  };
}
function findPanel(mine = false) {
  const matches = mine
    ? assigned().sort((x, y) => dueOrder(x.c, y.c))
    : allRows().filter((x) => !x.c.archived);
  const form = panel(
    mine ? 'Meine Aufgaben' : 'Suche',
    `${input('query', '', 'autofocus placeholder="Karte, Projekt oder Board suchen …" aria-label="Suchbegriff"')}<div class="matches"></div>`,
    '',
    null,
    'wide',
  );
  const query = $('[name=query]', form);
  function update() {
    const term = query.value.toLocaleLowerCase().trim();
    $('.matches', form).innerHTML = results(
      matches.filter(({ b, c }) =>
        [b.name, projectFor(b).name, c.title, c.description, c.result, ...(c.canva || []).map(d=>d.title)].some((t) =>
          t.toLocaleLowerCase().includes(term),
        ),
      ),
    );
  }
  query.oninput = update;
  update();
}
function filterPanel() {
  const form = panel(
    'Karten filtern',
    field('Zuständig', select('who', [['', 'Alle Personen'], ...personOptions()], filter.who)) +
      field('Label', select('label', [['', 'Alle Labels'], ...labelOptions()], filter.label)) +
      field('Canva', select('canva', [['', 'Alle Karten'], ['any', 'Mit Canva-Design'], ...canvaStates], filter.canva)) +
      field(
        'Fälligkeit',
        select(
          'due',
          [
            ['', 'Alle Karten'],
            ['today', 'Heute'],
            ['over', 'Überfällig'],
            ['none', 'Ohne Termin'],
          ],
          filter.due,
        ),
      ),
    'Anwenden',
    (fd) => {
      filter = Object.fromEntries(fd);
      dialog.close();
      render();
    },
    '',
    btn('reset', 'RotateCcw', 'Zurücksetzen', 'text'),
  );
  $('[data-act=reset]', form).onclick = () => {
    filter = {};
    dialog.close();
    render();
  };
}
function sortMenu(t, column) {
  const scope = document.createElement('select');
  scope.className = 'sort-scope';
  scope.setAttribute('aria-label', 'Welche Spalten sortieren?');
  scope.add(new Option('Board-Standard', ''));
  for (const col of board.columns) scope.add(new Option(col.name, col.id));
  scope.value = column?.id ?? '';
  const selectedColumn = () => board.columns.find((col) => col.id === scope.value);
  const keys = Object.keys(cardSorts);
  function sort(key) {
    const col = selectedColumn();
    if (sortKey(board, col) === key) return;
    const message = !col ? 'Board-Sortierung geändert'
      : key === sortKey(board) ? 'Board-Sortierung übernommen' : 'Spaltensortierung geändert';
    change(message, () => setCardSort(board, col, key));
  }
  const choices = keys.map((key) => {
    const { icon, name } = cardSorts[key];
    return [icon, name, () => sort(key), 'sort-choice'];
  });
  popup(t, choices, null, scope);
  const buttons = $$('.sort-choice', menu);
  function highlight() {
    const col = selectedColumn();
    const active = sortKey(board, col);
    buttons.forEach((button, i) => {
      const current = keys[i] === active;
      const standard = col && keys[i] === sortKey(board);
      button.setAttribute('aria-pressed', String(current));
      if (standard) button.setAttribute('aria-description', 'Board-Standard');
      else button.removeAttribute('aria-description');
      button.setAttribute('title', cardSorts[keys[i]].name + (standard ? ' · Board-Standard' : ''));
      $('.sort-default', button).hidden = !standard;
    });
  }
  for (const button of buttons)
    button.insertAdjacentHTML('beforeend', '<small class="sort-default" aria-hidden="true">Board</small>' + icon('Check', 15));
  scope.onchange = highlight;
  highlight();
  $('.sort-choice[aria-pressed=true]', menu).focus({ preventScroll: true });
}
function exportDocs() {
  const text = [
    '# ' + board.name,
    ...docs().map(
      ({ c }) =>
        `## ${c.title}\n\n${c.completed} · ${c.who.map((id) => person(id).name).join(', ')}\n\n${c.result}`,
    ),
  ].join('\n\n');
  asData(new Blob([text], { type: 'text/markdown;charset=utf-8' })).then((url) =>
    downloadFile(board.name + '.md', url),
  );
}
function assistPanel() {
  const missing = pending(board).filter((x) => !x.c.due || !x.c.who.length);
  const plans = [];
  for (const col of board.columns.filter((x) => !x.done)) {
    const cards = col.cards.filter((c) => !c.archived);
    const sorted = cards.slice().sort(dueOrder);
    if (sorted.some((c, i) => c !== cards[i])) plans.push({ col, sorted });
  }
  const form = panel(
    'Assistent',
    `${inDemo ? '' : btn('ask', 'Sparkles', 'Zum Chat', 'echo')}
    ${isSimple(board) && !plans.length ? '' : '<p class="hint">Lokale Prüfung · ohne Datenübertragung</p>'}
    ${isSimple(board) ? '' : `<div><h3>Fehlende Angaben</h3>${missing.map(({ c }) => `<button type="button" class="row" data-act="card" data-id="${c.id}"><span class="row-title"><b>${esc(c.title)}</b><small>${[!c.due && 'Ohne Termin', !c.who.length && 'Nicht zugewiesen'].filter(Boolean).join(' · ')}</small></span>${icon('ChevronRight')}</button>`).join('') || '<p class="hint">Alle offenen Karten haben Termin und Zuständigkeit.</p>'}</div>`}
    ${
      isSimple(board) && !plans.length
        ? ''
        : `<div><h3>Nach Fälligkeit sortieren</h3>
    ${
      plans
        .map(
          (
            { col, sorted },
            i,
          ) => `<div class="plan"><label class="tick"><input type="checkbox" name="apply" value="${i}" checked>${esc(col.name)}</label>
      ${sorted.map((c, k) => `<div class="line"><small>${k + 1}</small><span class="row-title">${esc(c.title)}</span>${shortDate(c.due, false) || '<small>Ohne Termin</small>'}</div>`).join('')}</div>`,
        )
        .join('') || '<p class="hint">Alle offenen Spalten sind bereits sortiert.</p>'
    }</div>`
    }`,
    plans.length ? 'Auswahl übernehmen' : '',
    (fd) => {
      commit('Reihenfolge übernommen', () => {
        for (const i of fd.getAll('apply')) {
          const { col, sorted } = plans[i];
          col.cards = [...sorted, ...col.cards.filter((c) => c.archived)];
        }
      });
    },
    'assistant',
  );
  const boxes = $$('[name=apply]', form);
  for (const el of boxes)
    el.onchange = () => ($('[type=submit]', form).disabled = !boxes.some((node) => node.checked));
}
function settingsPanel() {
  panel(
    'Einstellungen',
    `<div>
    ${board && !guest() ? btn('colors', 'Palette', 'Board-Hintergrund', 'option') : ''}
    ${btn('connection', 'Globe', 'Arbeitsbereich & Teamserver', 'option')}
    ${btn('account', 'User', 'Mein Profil', 'option')}
    ${team && session && !guest() && team.me.impactEnabled ? btn('impact-settings','Link2','ImpactO verbinden','option') : ''}
    ${btn('team', 'Users', 'Team verwalten', 'option')}
    </div>
    <div>${board && !guest() ? btn('template', 'Layers', 'Board aus Vorlage', 'option') : ''}${btn('canva-settings', 'Palette', 'Canva', 'option')}${btn('keys', 'Lock', 'OpenAI & Bildersuche', 'option')}${btn('mcp', 'Workflow', 'MCP-Zugriff', 'option')}</div>
    <div class="inset"><h3>ProDo 1.8.1</h3><p>${invoke ? 'Desktop · SQLite' : 'Browser · IndexedDB'} · ${esc(statusText)}</p></div>
    ${invoke ? btn('update', 'RefreshCw', 'Nach Updates suchen', 'option') : ''}
    <div class="line"><span class="row-title">Neue Karte</span><kbd>N</kbd></div>
    <div class="line"><span class="row-title">Suche</span><kbd>Strg K</kbd></div>
    <div class="line"><span class="row-title">Rückgängig</span><kbd>Strg Z</kbd></div>`,
  );
  const colors = $('[data-act=colors]', dialog);
  if (colors) colors.onclick = themePanel;
}
