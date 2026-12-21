(async () => {
  const send = (report) => window.__TAURI__.core.invoke('check_result', { report });
  try {
    const wait = async (selector) => {
      for (let i = 0; i < 60; i++) {
        const item = document.querySelector(selector);
        if (item) return item;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw Error(selector + ' fehlt. ' + document.body.innerText.slice(0, 250));
    };
    const lane = await wait('.lane');
    const titles = () => Array.from(document.querySelectorAll('.lane:first-child .task strong'), (el) => el.textContent);
    const original = titles();
    lane.querySelector('[data-act=col-menu]').click();
    (await wait('#menu [title="Spalte sortieren"]')).click();
    if ((await wait('#menu .sort-scope')).value !== lane.dataset.col) throw Error('Spaltenauswahl');
    (await wait('#menu [title="Titel A–Z"]')).click();
    if (JSON.stringify(titles()) !== JSON.stringify([...original].sort((a, b) => a.localeCompare(b, 'de'))))
      throw Error('Spaltensortierung');
    (await wait('.lane .sort-override')).click();
    await wait('#menu [aria-pressed=true][aria-label="Titel A–Z"]');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    (await wait('[data-act=undo]')).click();
    (await wait('.task')).click();
    (await wait('[data-tool=label]')).click();
    (await wait('.label-editor summary')).click();
    (await wait('.new-label-name')).value = 'Windows-Testlabel';
    (await wait('.label-create button')).click();
    const description = await wait('.description-editor .ql-editor');
    description.focus();
    (await wait('[data-format=header]')).click();
    (await wait('.cv-add')).click();
    const shortLink = 'https://canva.link/abc123xyz98765';
    (await wait('.cv-manual-body input')).value = shortLink;
    (await wait('.cv-attach')).click();
    (await wait('.cv-design .cv-thumb')).click();
    const mini = await wait('.cv-picture input[type=file]');
    const files = new DataTransfer();
    const surface = document.createElement('canvas');
    surface.getContext('2d').fillRect(0, 0, 120, 80);
    const sample = await new Promise(resolve => surface.toBlob(resolve));
    files.items.add(new File([sample], 'Test.png', { type: 'image/png' }));
    mini.files = files.files;
    mini.dispatchEvent(new Event('change'));
    await wait('.cv-thumb img');
    const approval = await wait('.cv-status');
    approval.value = 'changes';
    approval.dispatchEvent(new Event('change'));
    const comment = await wait('.cv-response');
    comment.value = 'Bitte Datum prüfen';
    comment.dispatchEvent(new Event('input'));
    (await wait('dialog [type=submit]')).click();
    (await wait('.task .cv-badge')).click();
    await wait('.cv-thumb img');
    if ((await wait('.cv-status')).value !== 'changes') throw Error('Canva-Verknüpfung');
    if ((await wait('.cv-note p')).textContent !== 'Bitte Datum prüfen') throw Error('Canva-Kommentar');
    (await wait('dialog [name=title]')).value = 'Windows-Test';
    (await wait('.panel-top [data-act=close]')).click();
    (await wait('.discard-confirm[open] .plain')).click();
    if ((await wait('dialog[open] [name=title]')).value !== 'Windows-Test') throw Error('Kartenschutz');
    (await wait('.add-dependency')).click();
    (await wait('.picker-canvas .task:not(:disabled)')).click();
    const condition = await wait('#require-kind');
    condition.value = 'column';
    condition.dispatchEvent(new Event('change'));
    (await wait('.confirm-dependency')).click();
    await wait('.linked-task .link-state.met');
    if ((await wait('dialog[open] [name=title]')).value !== 'Windows-Test') throw Error('Abhängigkeit');
    (await wait('dialog [type=submit]')).click();
    await new Promise((resolve) => setTimeout(resolve, 500));
    const snapshot = await window.__TAURI__.core.invoke('read_workspace');
    if (
      snapshot.revision < 2 ||
      !snapshot.data.includes('Windows-Test') ||
      !snapshot.data.includes('Windows-Testlabel') ||
      !snapshot.data.includes('customLabels') ||
      !snapshot.data.includes('descriptionStyle') ||
      !snapshot.data.includes(shortLink) ||
      !snapshot.data.includes('Bitte Datum prüfen') ||
      !snapshot.data.includes('dependencyConditions')
    )
      throw Error('SQLite-IPC');
    (await wait('[data-id=calendar]')).click();
    await wait('.month-grid button');
    (await wait('[data-act=board-add]')).click();
    if (document.querySelectorAll('dialog .template-preview').length !== 6) throw Error('Boardvorlagen');
    (await wait('dialog [name=label]')).value = 'Windows-Aufgaben';
    (await wait('dialog [name=layout][value=todo]')).click();
    (await wait('dialog [type=submit]')).click();
    const quick = await wait('#quick-title');
    quick.value = 'Haken testen';
    quick.dispatchEvent(new Event('input', { bubbles: true }));
    quick.form.requestSubmit();
    (await wait('.simple-check input')).click();
    await wait('.simple-done .simple-row');
    await new Promise((resolve) => setTimeout(resolve, 350));
    const updated = await window.__TAURI__.core.invoke('read_workspace');
    const todo = JSON.parse(updated.data).local.projects[0].boards.find((b) => b.layout === 'todo');
    if (todo?.columns.find((col) => col.done)?.cards[0]?.title !== 'Haken testen')
      throw Error('To-do-Speicherung');
    (await wait('[data-act=rules]')).click();
    const type = await wait('[name=trigger]');
    type.value = 'button';
    type.dispatchEvent(new Event('change'));
    (await wait('dialog [name=ruleName]')).value = 'Übernehmen';
    (await wait('dialog [type=submit]')).click();
    (await wait('.simple-title')).click();
    (await wait('dialog [data-act=card-run]')).click();
    await wait('.simple-who.assigned');
    (await wait('[data-act=board-menu]')).click();
    (await wait('#menu [title="Board archivieren"]')).click();
    (await wait('dialog[open] [type=submit]')).click();
    (await wait('#sidebar [data-act=archive]')).click();
    (await wait('[data-act=restore-board]')).click();
    await wait('.simple-who.assigned');
    (await wait('[data-act=profile]')).click();
    (await wait('dialog[open] [data-act=team]')).click();
    await wait('dialog[open][aria-label="Team"]');
    (await wait('.panel-top [data-act=close]')).click();
    (await wait('[data-act=project-menu]')).click();
    (await wait('#menu [title="Projekt archivieren"]')).click();
    (await wait('dialog[open] [type=submit]')).click();
    (await wait('#sidebar [data-act=archive]')).click();
    (await wait('[data-act=restore-project]')).click();
    if (document.querySelectorAll('.project').length !== 2) throw Error('Projekt wiederherstellen');
    await send(
      'OK · Native WebView2, Spaltensortierung, Canva-Miniatur, Label, formatierte Beschreibung, Kartenschutz, Abhängigkeit, SQLite-IPC, Kalender, To-do-Liste, Workflow, Boardvorlagen, Boardarchiv, Team, Projektarchiv',
    );
  } catch (e) {
    await send(String(e));
  }
})();
