'use strict';
// A whole day is a calendar coordinate, independent of DST and client time zone.
const timeline = { scale: 'week', anchor: null, project: false, board: null };
const dayNo = (s) => Date.parse(s + 'T00:00:00Z') / 86400000;
const dayISO = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
function planRange(anchor, scale) {
  const n = dayNo(anchor),
    d = new Date(n * 86400000);
  const monday = n - ((d.getUTCDay() + 6) % 7);
  const month = (i) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + i, 1) / 86400000;
  const ticks =
    scale === 'month'
      ? Array.from({ length: 13 }, (_, i) => month(i - 1))
      : scale === 'week'
        ? Array.from({ length: 13 }, (_, i) => monday + 7 * (i - 1))
        : Array.from({ length: 22 }, (_, i) => n - 3 + i);
  return { ticks, start: ticks[0], end: ticks.at(-1), step: ticks.at(-1) - ticks[0] };
}
function renderTimeline() {
  const p = projectFor(board);
  if (timeline.board !== board.id) {
    timeline.board = board.id;
    timeline.project = false;
    timeline.anchor = null;
  }
  const all = projectRows(p),
    index = new Map(all.map((x) => [x.c.id, x]));
  const tasks = all
    .filter((x) => !x.b.archived && (timeline.project || x.b === board) && visible(x.c))
    .sort((a, b) => (a.c.start || a.c.due || '9999').localeCompare(b.c.start || b.c.due || '9999'));
  const today = day(),
    scale = timeline.scale;
  if (!timeline.anchor) {
    const first = tasks.find((x) => x.c.due >= today) || tasks.find((x) => x.c.due);
    const date = first?.c.start || first?.c.due;
    timeline.anchor = date && Math.abs(dayNo(date) - dayNo(today)) > 60 ? date : today;
  }
  const { start, end, ticks, step } = planRange(timeline.anchor, scale);
  const pos = (n) => (100 * (n - start)) / step;
  const fmt = (n, opts) => new Date(n * 86400000).toLocaleDateString('de-DE', { ...opts, timeZone: 'UTC' });
  const month = (n) => fmt(n, { month: 'short', year: 'numeric' });
  const caption = month(start) === month(end - 1) ? month(start) : month(start) + ' – ' + month(end - 1);
  const axis = ticks
    .slice(0, -1)
    .map((t, i) => {
      const label =
        scale === 'month'
          ? fmt(t, { month: 'short' })
          : scale === 'week'
            ? fmt(t, { day: 'numeric', month: 'numeric' })
            : fmt(t, { weekday: 'short', day: 'numeric' });
      return `<span style="left:${pos(t)}%;width:${pos(ticks[i + 1]) - pos(t)}%">${label}</span>`;
    })
    .join('');
  const plan = tasks.map(({ c }) => {
    if (!c.due) return null;
    const a = dayNo(c.start || c.due),
      b = dayNo(c.due) + 1;
    if (!Number.isFinite(a + b) || a >= end || b <= start) return null;
    return { left: Math.max(0, pos(a)), right: Math.min(100, pos(b)), a, b };
  });
  const itemIndex = new Map(tasks.map((x, i) => [x.c.id, i]));
  const deadline = impactLink()?.due;
  const marker = (iso, cls, label) =>
    iso && dayNo(iso) >= start && dayNo(iso) < end
      ? `<i class="plan-line ${cls}" style="left:${pos(dayNo(iso) + 0.5)}%" title="${esc(label)}"></i>`
      : '';
  const old = $('.plan-scroll', canvas),
    top = old?.scrollTop || 0,
    left = old?.scrollLeft || 0;
  canvas.innerHTML = `<div class="plan-tools">
    <button class="icon" aria-label="Vorheriger Zeitraum" data-jump="-1">${icon('ChevronLeft')}</button>
    <button class="plain" data-jump="0">Heute</button>
    <button class="icon" aria-label="Nächster Zeitraum" data-jump="1">${icon('ChevronRight')}</button>
    <b>${caption}</b><div class="spacer"></div>
    <select aria-label="Umfang des Zeitplans">${option('board', 'Dieses Board', timeline.project ? '' : 'board')}${option('project', 'Ganzes Projekt', timeline.project ? 'project' : '')}</select>
    <div class="plan-scale">${[
      ['day', 'Tag'],
      ['week', 'Woche'],
      ['month', 'Monat'],
    ]
      .map(([key, title]) => `<button data-scale="${key}" aria-pressed="${key === scale}">${title}</button>`)
      .join('')}</div>
    </div>
    ${deadline ? `<button class="plan-deadline" data-date-focus="${esc(deadline)}">${icon('Link2', 14)} Frist der Maßnahme · ${esc(dateText(deadline))}${tasks.some((x) => x.b === board && x.c.due > deadline && !x.col.done) ? ' · Terminüberschreitung' : ''}</button>` : ''}
    <div class="plan-scroll"><div class="plan-grid ${scale}">
      <div class="plan-head"><strong>Aufgaben · ${tasks.length}</strong><div class="plan-axis">${axis}</div></div>
      <div class="plan-body">
      ${tasks
        .map(({ c, col, b }, i) => {
          const bar = plan[i],
            detail = c.milestone ? '◆ Meilenstein · ' : c.start ? dateText(c.start) + ' – ' : '';
          const label = detail + (c.due ? dateText(c.due) : 'Ohne Termin');
          const blocked = !col.done && blockers(c, index).length;
          return `<div class="plan-row" style="--status:${statusColors[col.color]}">
          <button class="plan-task" data-act="card" data-id="${esc(c.id)}" title="${esc(c.title)}">
            <i class="dot"></i><span><b>${esc(c.title)}</b><small>${esc((timeline.project ? b.name + ' · ' : '') + col.name + ' · ' + label)}</small></span>${blocked ? icon('Lock', 14) : ''}
          </button>
          <div class="plan-track" data-row="${i}">${
            bar
              ? `<button type="button" class="plan-bar ${c.milestone ? 'diamond' : ''} ${blocked ? 'waiting-bar' : ''}" style="left:${c.milestone ? (bar.left + bar.right) / 2 : bar.left}%;width:${bar.right - bar.left}%" title="${esc(c.title + ' · ' + label)}" aria-label="${esc(c.title + ' · ' + label)}">
             ${!c.milestone && !guest() ? '<i data-edge="start"></i><i data-edge="end"></i>' : ''}</button>`
              : c.due
                ? `<button data-date-focus="${esc(c.due)}" class="text">${dayNo(c.due) < start ? '← ' : ''}${esc(dateText(c.due))}${dayNo(c.due) >= end ? ' →' : ''}</button>`
                : `<button data-act="card" data-id="${esc(c.id)}" class="text">${guest() ? 'Ohne Termin' : '+ Termin planen'}</button>`
          }
          </div></div>`;
        })
        .join('')}
      <div class="plan-overlay">${marker(today, 'today-line', 'Heute')}${marker(deadline, 'deadline-line', 'Frist der Maßnahme')}<svg aria-hidden="true"></svg></div>
      </div></div>
    ${!tasks.length ? '<div class="empty">Keine Aufgaben in dieser Auswahl</div>' : ''}</div>
    <div class="plan-key"><span>◆ Meilenstein</span><span>└→ Abhängigkeit</span><span>${icon('Lock', 13)} Blockiert</span><span>│ Heute</span></div>`;
  const scroller = $('.plan-scroll', canvas);
  scroller.scrollTop = top;
  scroller.scrollLeft = left;
  for (const el of $$('[data-scale]', canvas))
    el.onclick = () => {
      timeline.scale = el.dataset.scale;
      renderTimeline();
    };
  for (const el of $$('[data-jump]', canvas))
    el.onclick = () => {
      const k = +el.dataset.jump;
      scroller.scrollLeft = 0;
      if (!k) timeline.anchor = today;
      else if (scale === 'month') {
        const d = new Date(timeline.anchor + 'T00:00:00Z');
        d.setUTCFullYear(d.getUTCFullYear() + k);
        timeline.anchor = d.toISOString().slice(0, 10);
      } else timeline.anchor = dayISO(dayNo(timeline.anchor) + k * step);
      renderTimeline();
    };
  for (const el of $$('[data-date-focus]', canvas))
    el.onclick = () => {
      scroller.scrollLeft = 0;
      timeline.anchor = el.dataset.dateFocus;
      renderTimeline();
    };
  $('select', canvas).onchange = (e) => {
    timeline.project = e.target.value === 'project';
    renderTimeline();
  };
  const svg = $('.plan-overlay svg', canvas);
  function lines() {
    const width = svg.getBoundingClientRect().width;
    const paths = [];
    for (const [i, { c }] of tasks.entries()) {
      if (!plan[i]) continue;
      for (const id of c.depends || []) {
        const j = itemIndex.get(id);
        if (!plan[j]) continue;
        const x = (plan[j].right * width) / 100,
          y = 30 + j * 60,
          u = (plan[i].left * width) / 100,
          v = 30 + i * 60;
        const bend = (v > y ? 30 : -30) + y;
        paths.push(`<path d="M${x} ${y}h6V${bend}H${u - 7}V${v}h6m-4 -4 4 4-4 4"/>`);
      }
    }
    svg.innerHTML = paths.join('');
  }
  lines();
  timeline.observer?.disconnect();
  timeline.observer = new ResizeObserver(lines);
  timeline.observer.observe(svg);
  if (!guest()) {
    for (const track of $$('.plan-track', canvas)) {
      const row = tasks[+track.dataset.row];
      if (row.c.due) continue;
      track.classList.add('plan-unscheduled');
      track.title = row.c.milestone ? 'Zum Termin ziehen' : 'Ziehen, um den Zeitraum festzulegen';
      track.onpointerdown = (e) => beginPlanDrag(e, row, start, step);
    }
  }
  for (const el of $$('.plan-bar', canvas)) {
    const row = tasks[+el.parentNode.dataset.row];
    el.onclick = () => (isSimple(row.b) ? listItemPanel : cardPanel)(row);
    el.onpointerdown = (e) => beginPlanDrag(e, row, start, step);
  }
}
function beginPlanDrag(e, row, start, step) {
  if (e.button !== 0 || guest() || dragging || !e.isPrimary) return;
  const handle = e.currentTarget,
    edge = e.target.dataset.edge,
    c = row.c,
    creating = !c.due,
    track = creating ? handle : handle.parentElement,
    bounds = track.getBoundingClientRect(),
    px = bounds.width / step;
  const dateAt = (x) => start + Math.max(0, Math.min(step - 1, Math.floor((x - bounds.left) / px)));
  const a = creating ? dateAt(e.clientX) : dayNo(c.start || c.due),
    b = creating ? a : dayNo(c.due),
    bar = creating ? document.createElement('span') : handle;
  const output = document.createElement('output');
  output.className = 'plan-preview';
  // Keep a plain click on "+ Termin planen" targeted at the button.
  (creating ? e.target : handle).setPointerCapture(e.pointerId);
  let from = a,
    to = b,
    moved = false;
  handle.onpointermove = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    const dx = ev.clientX - e.clientX,
      days = Math.round(dx / px);
    if (!moved && Math.abs(dx) < 4) return;
    if (creating && !moved) {
      bar.className = c.milestone ? 'plan-bar diamond' : 'plan-bar';
      track.append(bar);
    }
    dragging = row;
    moved = true;
    if (creating) {
      const current = dateAt(ev.clientX);
      from = c.milestone ? current : Math.min(a, current);
      to = c.milestone ? current : Math.max(a, current);
    } else {
      from = edge === 'end' ? a : Math.min(a + days, edge === 'start' ? b : Infinity);
      to = edge === 'start' ? b : Math.max(b + days, edge === 'end' ? a : -Infinity);
    }
    bar.style.left = (from - start + (c.milestone ? 0.5 : 0)) * px + 'px';
    bar.style.width = (to - from + 1) * px + 'px';
    output.textContent = dateText(dayISO(from)) + (from === to ? '' : ' – ' + dateText(dayISO(to)));
    output.style.left = Math.max(4, Math.min(innerWidth - 175, ev.clientX - 60)) + 'px';
    output.style.top = ev.clientY - 54 + 'px';
    document.body.append(output);
  };
  function finish(ok) {
    window.removeEventListener('keydown', key);
    window.removeEventListener('blur', cancel);
    handle.onpointermove = handle.onpointerup = handle.onlostpointercapture = handle.onpointercancel = null;
    output.remove();
    dragging = null;
    if (!moved) return;
    bar.onclick = null;
    if (!ok || (!creating && from === a && to === b) || !bar.isConnected) {
      if (bar.isConnected) renderTimeline();
      return;
    }
    if (
      !change(
        creating ? 'Termin geplant' : 'Zeitraum geändert',
        () => {
          c.start = c.milestone || ((creating || !c.start) && to === from) ? null : dayISO(from);
          c.due = dayISO(to);
        },
        false,
      ) &&
      bar.isConnected
    )
      renderTimeline();
  }
  const cancel = () => finish(false),
    key = (ev) => {
      if (ev.key === 'Escape') cancel();
    };
  window.addEventListener('keydown', key);
  window.addEventListener('blur', cancel);
  handle.onpointerup = () => finish(true);
  handle.onlostpointercapture = handle.onpointercancel = cancel;
}
