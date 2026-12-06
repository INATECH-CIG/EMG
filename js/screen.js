// Projector view: read-only, shows only information every player may see.
import { getStore } from './store.js';
import { $, esc, attachTooltips, outdatedGameMessage, textScale } from './ui.js';
import { PHASE_LABEL, projectorParts } from './views.js';

const store = await getStore();
const app = $('#app');
attachTooltips(app);
const code = new URLSearchParams(location.search).get('game')?.toUpperCase();

$('#hdr-game').textContent = `Game ${code}`;
// Text size for the room: the instructor sets it once per projector, it is remembered in this browser.
textScale(true);

store.subscribe(`games/${code}`, (game) => {
  if (!game) { app.innerHTML = `<div class="card"><h2>Game ${esc(code)} not found</h2><p>It may have been deleted at the end of class.</p></div>`; return; }
  if (outdatedGameMessage(game)) { app.innerHTML = outdatedGameMessage(game); return; }
  const { phase, round } = game.meta;
  $('#hdr-phase').textContent = round ? `Round ${round} / ${game.config.rounds} · ${PHASE_LABEL[phase]}` : PHASE_LABEL[phase];
  $('#hdr-phase').className = `pill ${phase === 'bidding' ? 'live' : ''}`;
  app.innerHTML = projectorParts(game).join('');
});
