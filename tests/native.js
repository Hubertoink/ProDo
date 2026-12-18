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
    (await wait('.task')).click();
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
      !snapshot.data.includes('dependencyConditions')
    )
      throw Error('SQLite-IPC');
    (await wait('[data-id=calendar]')).click();
    await wait('.month-grid button');
    (await wait('[data-act=board-add]')).click();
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
    (await wait('[data-act=overview]')).click();
    await wait('.metrics');
    await send(
      'OK · Native WebView2, Kartenschutz, Abhängigkeit, SQLite-IPC, Kalender, To-do-Liste, Workflow, Übersicht',
    );
  } catch (e) {
    await send(String(e));
  }
})();
