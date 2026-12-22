'use strict';
// Pointer capture keeps a single opaque preview under the original grab point.
function boardDrag(e) {
  const node = e.target.closest('.board .task[data-act=card]');
  if (!node || guest() || dragging || pan || !e.isPrimary || e.button !== 0) return;
  const row = rows(board).find((x) => x.c.id === node.dataset.id);
  if (!row) return;
  const { b, col, c } = row,
    id = e.pointerId,
    rect = node.getBoundingClientRect();
  const control = new AbortController(),
    options = { signal: control.signal };
  let x = e.clientX,
    y = e.clientY,
    copy,
    space,
    target,
    frame;
  const dx = x - rect.left,
    dy = y - rect.top;
  function preview() {
    copy.style.left = x - dx + 'px';
    copy.style.top = y - dy + 'px';
    const bounds = canvas.getBoundingClientRect();
    target =
      x >= bounds.left &&
      x <= bounds.right &&
      y >= bounds.top &&
      y <= bounds.bottom &&
      $$('.lane', canvas).find((l) => {
        const r = l.getBoundingClientRect();
        return x >= r.left && x <= r.right;
      });
    if (!target) return;
    const stack = $('.stack', target),
      to = b.columns.find((k) => k.id === stack.dataset.col);
    const cmp = col !== to && cardSorts[sortKey(b, to)].compare;
    const entries = cmp && new Map(to.cards.map((a) => [a.id, a]));
    const next =
      $$('.task:not(.drag-source)', stack).find((n) => {
        if (cmp) return cmp(c, entries.get(n.dataset.id)) < 0;
        const r = n.getBoundingClientRect();
        return y < r.top + r.height / 2;
      }) || $('.new-card', stack);
    if (space.nextElementSibling !== next) {
      const positions = getPositions();
      stack.insertBefore(space, next);
      if (!reduced.matches)
        for (const n of $$('.stack .task:not(.drag-source)', canvas)) {
          const delta = positions.get(n.dataset.id).top - n.getBoundingClientRect().top;
          if (delta)
            n.animate([{ transform: 'translateY(' + delta + 'px)' }, { transform: 'none' }], {
              duration: 145,
              easing: 'ease-out',
            });
        }
    }
  }
  function scroll() {
    const r = canvas.getBoundingClientRect(),
      left = canvas.scrollLeft;
    canvas.scrollLeft += x < r.left + 36 ? -13 : x > r.right - 36 ? 13 : 0;
    let changed = left !== canvas.scrollLeft;
    if (target) {
      const stack = $('.stack', target),
        box = stack.getBoundingClientRect(),
        top = stack.scrollTop;
      stack.scrollTop += y < box.top + 26 ? -9 : y > box.bottom - 26 ? 9 : 0;
      changed ||= top !== stack.scrollTop;
    }
    if (changed) preview();
    frame = requestAnimationFrame(scroll);
  }
  function move(ev) {
    if (ev.pointerId !== id) return;
    x = ev.clientX;
    y = ev.clientY;
    if (!copy) {
      if (Math.hypot(x - e.clientX, y - e.clientY) < 5) return;
      if (!node.isConnected || board !== b || dragging || dialog.open) return finish(false);
      canvas.setPointerCapture(id);
      dragging = row;
      copy = node.cloneNode(true);
      copy.setAttribute('aria-hidden', 'true');
      copy.removeAttribute('data-act');
      copy.removeAttribute('data-id');
      copy.classList.add('dragging');
      copy.inert = true;
      copy.style.width = rect.width + 'px';
      space = document.createElement('div');
      space.className = 'slot';
      space.style.height = rect.height + 'px';
      node.before(space);
      node.classList.add('drag-source');
      document.body.append(copy);
      frame = requestAnimationFrame(scroll);
    }
    preview();
  }
  function finish(drop) {
    control.abort();
    cancelAnimationFrame(frame);
    if (!copy) return;
    dragging = null;
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    copy.remove();
    const to = target && b.columns.find((k) => k.id === space.parentNode?.dataset.col);
    const before = to && to.cards.find((item) => item.id === space.nextElementSibling?.dataset.id);
    space.remove();
    node.classList.remove('drag-source');
    if (drop && to && board === b && node.isConnected) {
      const active = orderedCards(b, col, (a) => !a.archived);
      const same = to === col && active.slice(active.indexOf(c) + 1).find(visible) === before;
      if (!same)
        change(
          col === to && sortKey(b, col) !== 'manual' ? 'Spalte manuell sortiert' : 'Karte verschoben',
          () => {
            if (col === to && sortKey(b, col) !== 'manual') {
              let i = 0;
              col.cards = col.cards.map((a) => (a.archived ? a : active[i++]));
              setCardSort(b, col, 'manual');
            }
            moveCard(b, c, col, to, before);
          },
          false,
        );
    }
    const final = $$('.task', canvas).find((n) => n.dataset.id === c.id);
    if (final && !reduced.matches) {
      // The scrolling stack clips its children above the first card.
      // Keep the preview on the body until it reaches the reserved space.
      const dest = final.getBoundingClientRect();
      copy.classList.replace('dragging', 'landing');
      document.body.append(copy);
      final.classList.add('landing-target');
      const landing = copy.animate(
        [{ transform: `translate(${dest.left - (x - dx)}px, ${dest.top - (y - dy)}px)` }],
        { duration: 155, easing: 'ease-out' },
      );
      landing.onfinish = landing.oncancel = () => {
        copy.remove();
        final.classList.remove('landing-target');
      };
    }
  }
  window.addEventListener('pointermove', move, options);
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
    window.addEventListener(
      name,
      (ev) => {
        if (ev.pointerId === id && (name !== 'lostpointercapture' || ev.target === canvas))
          finish(name === 'pointerup');
      },
      options,
    );
  window.addEventListener('blur', () => finish(false), options);
  window.addEventListener(
    'keydown',
    (ev) => {
      if (ev.key === 'Escape') finish(false);
    },
    options,
  );
}
canvas.addEventListener('pointerdown', boardDrag);
function readSchedule(c, fd) {
  const due = fd.get('due') || null,
    milestone = fd.has('milestone'),
    start = milestone ? null : fd.get('start') || null;
  if (((milestone || start) && !due) || (start && start > due)) {
    const date = $('[name=due]', dialog);
    if ($('#tool-due', dialog)?.hidden) $('[data-tool=due]', dialog).click();
    date.setCustomValidity(!due ? 'Bitte eine Fälligkeit wählen.' : 'Der Start liegt nach der Fälligkeit.');
    date.reportValidity();
    date.setCustomValidity('');
    return false;
  }
  Object.assign(c, { due, start, milestone });
  return true;
}
