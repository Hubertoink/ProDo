'use strict';
// Same deterministic rules in WebView2, browsers and the server's isolated JS context.
// The caller supplies wall-clock time, available people and a fresh UUID source.
const Flow = (() => {
  const triggers = [
    'enter',
    'created',
    'moved',
    'completed',
    'updated',
    'checked',
    'due',
    'schedule',
    'button',
    'bulk',
  ];
  const actions = ['assign', 'label', 'due', 'workdays', 'item', 'move', 'create', 'archive', 'sort'];
  const stamp = (date, n, work = false) => {
    const d = new Date(date + 'T12:00:00Z');
    if (work) {
      for (let i = 0; i < n;) {
        d.setUTCDate(d.getUTCDate() + 1);
        if (![0, 6].includes(d.getUTCDay())) i++;
      }
    } else d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  function normalize(r) {
    return r.actions
      ? r
      : {
          id: r.id,
          enabled: r.enabled !== false,
          trigger: 'enter',
          to: r.to,
          name: 'Beim Spaltenwechsel',
          actions: [{ kind: r.action, value: r.value }],
        };
  }
  const col = (b, id) => b.columns.find((c) => c.id === id);
  const all = (b) => b.columns.flatMap((k) => k.cards.filter((c) => !c.archived).map((c) => ({ c, k })));
  const validTime = (s) =>
    typeof s === 'string' &&
    /^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(s) &&
    Number.isFinite(Date.parse(s + ':00Z')) &&
    stamp(s.slice(0, 10), 0) === s.slice(0, 10);
  function validate(b, r, users) {
    if (
      !triggers.includes(r.trigger) ||
      !r.name?.trim() ||
      r.name.length > 80 ||
      !Array.isArray(r.actions) ||
      !r.actions.length ||
      r.actions.length > 12
    )
      return 'Name, Auslöser und 1 bis 12 Aktionen sind erforderlich.';
    if (r.to && !col(b, r.to)) return 'Die gewählte Spalte fehlt.';
    if (r.person && !users.includes(r.person)) return 'Person im Filter nicht verfügbar.';
    if (
      r.trigger === 'schedule' &&
      (!validTime(r.next) || !Number.isInteger(r.interval) || r.interval < 1 || r.interval > 365)
    )
      return 'Start und Intervall prüfen.';
    if (
      r.trigger === 'due' &&
      (!Number.isInteger(r.offset) || Math.abs(r.offset) > 365 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time))
    )
      return 'Zeitpunkt prüfen.';
    for (const a of r.actions) {
      if (!actions.includes(a.kind) || typeof a.value !== 'string' || a.value.length > 240)
        return 'Ungültige Aktion.';
      if (['label', 'item', 'create'].includes(a.kind) && !a.value.trim())
        return 'Bitte eine Bezeichnung eingeben.';
      if (a.kind === 'label' && a.value.length > 32) return 'Label ist zu lang.';
      if ((a.kind === 'move' && !col(b, a.value)) || (a.kind === 'create' && !col(b, a.dest)))
        return 'Zielspalte fehlt.';
      if ((a.kind === 'assign' && !users.includes(a.value)) || (a.owner && !users.includes(a.owner)))
        return 'Zuständige Person fehlt oder ist inaktiv.';
      if (['due', 'workdays'].includes(a.kind) && !/^(0|[1-9]\d{0,2})$/.test(a.value))
        return 'Anzahl der Tage prüfen.';
    }
    return '';
  }
  function match(r, k, c, today) {
    return (
      !c.archived &&
      (!r.to || r.to === k.id) &&
      (!r.label || r.label === c.label) &&
      (!r.person || c.who.includes(r.person)) &&
      (!r.condition ||
        {
          open: !k.done,
          done: k.done,
          undated: !c.due,
          unassigned: !c.who.length,
          late: c.due && c.due < today && !k.done,
        }[r.condition])
    );
  }
  function record(b, r, now, count, error, subject) {
    const log = { rule: r.id, name: r.name, time: now, count, error, subject };
    b.runLog = [log, ...(Array.isArray(b.runLog) ? b.runLog : [])].slice(0, 40);
    return log;
  }
  // Shared by the card editor, the board and scheduled rules in QuickJS.
  // Stored links without a condition keep the original completion requirement.
  function satisfied(condition, location) {
    if (!location) return false;
    if (!condition) return location.done;
    return ['board', 'column'].includes(condition.kind) && location[condition.kind] === condition.target;
  }
  function execute(b, rule, ctx, source, scheduledDate) {
    const r = normalize(rule),
      { now, users, uid } = ctx,
      today = scheduledDate || now.slice(0, 10);
    const problem = validate(b, r, users);
    if (problem) return record(b, r, now, 0, problem, '');
    const targets = (source || all(b)).filter(({ k, c }) => match(r, k, c, today));
    if (r.actions.some((a) => a.kind === 'move' && col(b, a.value).done)) {
      const locations = new Map(ctx.locations?.());
      // The board may be a trial copy, or have changed in an earlier rule.
      for (const k of b.columns)
        for (const c of k.cards) locations.set(c.id, { board: b.id, column: k.id, done: k.done });
      const blocked = targets.find(({ c }) =>
        c.depends?.some((id) => !satisfied(c.dependencyConditions?.[id], locations.get(id))),
      );
      if (blocked) return record(b, r, now, 0, 'Offene Voraussetzung · ' + blocked.c.title, blocked.c.title);
    }
    const once = !source && ['bulk', 'schedule'].includes(r.trigger);
    let count = 0;
    const add = (a, c) => {
      const title = a.value
        .replaceAll('{datum}', today)
        .replaceAll('{karte}', () => c?.title || b.name)
        .slice(0, 240);
      const dest = col(b, a.dest);
      dest.cards.push({
        id: uid(),
        title,
        label: '',
        who: a.owner ? [a.owner] : [],
        due: null,
        description: '',
        image: '',
        items: [],
        result: '',
        comments: [],
        completed: dest.done ? today : '',
        archived: false,
      });
      count++;
    };
    for (const a of r.actions) {
      if (a.kind === 'create' && once) {
        if (targets.length || !(r.condition || r.label || r.person)) add(a);
        continue;
      }
      if (a.kind === 'sort') {
        for (const k of new Set(targets.map((x) => x.k))) {
          const matches = new Set(targets.filter((x) => x.k === k).map((x) => x.c));
          const sorted = k.cards
            .filter((c) => matches.has(c))
            .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
          let i = 0;
          k.cards = k.cards.map((c) => {
            if (!matches.has(c)) return c;
            const next = sorted[i++];
            if (next !== c) count++;
            return next;
          });
        }
        continue;
      }
      for (const pair of targets) {
        const { c, k } = pair;
        if (a.kind === 'create') {
          add(a, c);
          continue;
        }
        if (a.kind === 'assign' && !c.who.includes(a.value)) {
          c.who.push(a.value);
          count++;
        }
        if (a.kind === 'label' && c.label !== a.value) {
          c.label = a.value;
          count++;
        }
        if ((a.kind === 'due' || a.kind === 'workdays') && !c.due) {
          c.due = stamp(today, Number(a.value), a.kind === 'workdays');
          count++;
        }
        if (a.kind === 'item' && !c.items.some((t) => t.text === a.value)) {
          c.items.push({ text: a.value, done: false });
          count++;
        }
        if (a.kind === 'archive' && !c.archived) {
          c.archived = true;
          c.archivedAt = now.slice(0, 10);
          count++;
        }
        if (a.kind === 'move' && k.id !== a.value) {
          const dest = col(b, a.value);
          k.cards.splice(k.cards.indexOf(c), 1);
          dest.cards.push(c);
          pair.k = dest;
          c.completed = dest.done ? c.completed || today : '';
          count++;
        }
      }
    }
    return record(
      b,
      r,
      now,
      count,
      '',
      targets.length === 1 ? targets[0].c.title : targets.length + ' Treffer',
    );
  }
  // Only user edits trigger event rules. Rule effects do not recursively trigger more rules.
  function edits(b, old, ctx) {
    if (!b.rules.length) return;
    const pending = [];
    for (const { k, c } of all(b)) {
      const prior = old.get(c.id),
        moved = prior && prior.k.id !== k.id;
      const event = {
        enter: !prior || moved,
        created: !prior,
        moved,
        completed: k.done && !prior?.k.done,
        checked:
          prior &&
          c.items.length &&
          c.items.every((i) => i.done) &&
          (!prior.c.items.length || !prior.c.items.every((i) => i.done)),
        updated: prior && (moved || JSON.stringify(prior.c) !== JSON.stringify(c)),
      };
      for (const rule of b.rules) {
        const r = normalize(rule);
        if (r.enabled && event[r.trigger] && match(r, k, c, ctx.now.slice(0, 10))) pending.push([r, c]);
      }
    }
    for (const [r, c] of pending) {
      const k = b.columns.find((x) => x.cards.includes(c));
      if (k && match(r, k, c, ctx.now.slice(0, 10))) execute(b, r, ctx, [{ k, c }]);
    }
  }
  function timers(b, ctx) {
    const { now, users } = ctx;
    let changed = false;
    for (const r of b.rules) {
      if (!r.enabled || !['schedule', 'due'].includes(r.trigger)) continue;
      const issue = validate(b, r, users);
      if (issue) {
        record(b, r, now, 0, issue, '');
        r.enabled = false;
        changed = true;
        continue;
      }
      if (r.trigger === 'schedule') {
        // Bound each catch-up batch. Persist the next run in the same commit as the changes.
        for (let n = 0; r.next <= now && n < 12; n++) {
          const date = r.next.slice(0, 10);
          execute(b, r, ctx, null, date);
          r.next = stamp(date, r.interval) + r.next.slice(10);
          changed = true;
        }
      } else {
        const due = all(b).filter(({ k, c }) => {
          if (
            k.done ||
            !c.due ||
            !validTime(c.due + 'T00:00') ||
            c.fired?.[r.id] === c.due ||
            !match(r, k, c, now.slice(0, 10))
          )
            return false;
          const when = stamp(c.due, r.offset) + 'T' + r.time;
          return when <= now && (!r.start || when >= r.start);
        });
        if (due.length) {
          for (const { c } of due) c.fired = { ...c.fired, [r.id]: c.due };
          execute(b, r, ctx, due);
          changed = true;
        }
      }
    }
    return changed;
  }
  return { triggers, actions, normalize, validate, match, all, edits, execute, timers, stamp, satisfied };
})();
