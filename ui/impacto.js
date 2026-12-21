'use strict';
// Read the fragment before the hosted login removes it. No session data in URLs.
let requestedBoard = new URLSearchParams(location.hash.slice(1)).get('board');
function impactTarget() {
  if (!requestedBoard || !team || !session) return;
  const found = allBoards().find((b) => b.id === requestedBoard);
  requestedBoard = null;
  if (found) {
    board = found;
    filter = {};
    view = 'board';
    folded.delete(projectFor(board).id);
  } else notify('Dieses Board ist nicht verfügbar.');
}
function impactLink() {
  return team && session && !guest() && team.me.impact?.boards?.[board?.id];
}
function impactHeader() {
  const link = impactLink();
  if (!link) return;
  const favorite = $('header .star');
  favorite.insertAdjacentHTML('beforebegin', btn('impact-info', 'Link2', 'ImpactO', 'plain impact-chip'));
  $('.impact-chip').onclick = () => {
    const target = new URL(team.me.impact.url);
    if (
      !(
        target.protocol === 'https:' ||
        (target.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(target.hostname))
      ) ||
      !uuidPattern.test(link.item)
    )
      return;
    target.hash = 'measure=' + link.item;
    const owner = link.owner && data.people.find((x) => x.id === link.owner);
    const form = panel(
      'Maßnahme in ImpactO',
      `<div class="inset">
      <small>${esc(link.goal || 'Maßnahme')} · ${esc(link.period)}</small>
      <h3>${esc(link.title)}</h3>
      <p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(link.description)}</p>
      ${link.due ? '<p>Frist · ' + esc(dateText(link.due)) + '</p>' : ''}
      ${owner ? '<p>Zuständig · ' + esc(owner.name) + '</p>' : ''}
      </div><button type="button" class="primary">${icon('ExternalLink')}In ImpactO öffnen</button>`,
    );
    $('.primary', form).onclick = async () => {
      if (invoke)
        try {
          await invoke('open_impacto', { url: target.href });
        } catch (err) {
          notify(String(err));
        }
      else window.open(target.href, '_blank', 'noopener,noreferrer');
    };
  };
}
function impactSettings() {
  const connected = !!team?.me.impact;
  const form = panel(
    'ImpactO',
    `<div class="inset"><h3>${connected ? 'Konto verbunden' : 'Konto verbinden'}</h3>
    <p>${connected ? 'Beim Trennen bleiben Projekte und Boards erhalten.' : 'Erstelle einen einmaligen Code und trage ihn in ImpactO unter Einstellungen ein. Der Code gilt zehn Minuten.'}</p>
    </div><button type="button" class="plain">${connected ? 'Verbindung trennen' : 'Code erstellen'}</button>
    <div class="impact-code"></div>`,
  );
  const action = $('.plain', form),
    box = $('.impact-code', form);
  action.onclick = async () => {
    action.disabled = true;
    try {
      const answer = await request('impacto/code', { disconnect: connected });
      if (connected) {
        team.me.impact = null;
        dialog.close();
        render();
        scheduleSync();
        notify('Verbindung getrennt');
        return;
      }
      box.innerHTML = `<small>Für ${esc(answer.url)} · Nicht weitergeben</small>
        <input aria-label="Verbindungscode" readonly value="${esc(answer.code)}">
        <button type="button" class="text">Code kopieren</button>`;
      $('button', box).onclick = async (ev) => {
        const el = ev.currentTarget;
        try {
          await navigator.clipboard.writeText(answer.code);
          el.textContent = 'Kopiert';
        } catch {
          $('input', box).select();
        }
      };
    } catch (error) {
      box.textContent = error.message;
    } finally {
      action.disabled = false;
    }
  };
}
