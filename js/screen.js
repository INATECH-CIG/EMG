// Projector view: read-only, shows only information every player may see.
import { getStore } from './store.js';
import { $, esc, num, eur, roundKey, leaderboardTable, attachTooltips, standings, cleared, values, outdatedGameMessage } from './ui.js';
import { PHASE_LABEL, joinCard, lobbyList, availabilityKpis, resultsCard } from './views.js';

const store = await getStore();
const app = $('#app');
attachTooltips(app);
const code = new URLSearchParams(location.search).get('game')?.toUpperCase();
let game = null;

$('#hdr-game').textContent = `Game ${code}`;
store.subscribe(`games/${code}`, (g) => {
  game = g;
  if (!g) { app.innerHTML = `<div class="card"><h2>Game ${esc(code)} not found</h2></div>`; return; }
  if (outdatedGameMessage(g)) { app.innerHTML = outdatedGameMessage(g); return; }
  render();
});

function render() {
  const { phase, round } = game.meta;
  const c = game.config;
  $('#hdr-phase').textContent = round ? `Round ${round} / ${c.rounds} · ${PHASE_LABEL[phase]}` : PHASE_LABEL[phase];
  $('#hdr-phase').className = `pill ${phase === 'bidding' ? 'live' : ''}`;
  const rd = game.rounds?.[roundKey(round)] || {};
  const st = standings(game);
  const parts = [joinCard(game, phase === 'lobby')];

  if (phase === 'lobby') {
    parts.push(lobbyList(game));
    parts.push(`<div class="card"><h2>How it works</h2><ol class="steps">
      <li>Everyone gets one <b>power plant</b> with its own costs.</li>
      <li>Each round you submit a <b>bid</b>: the price in €/MWh at which you sell your electricity.</li>
      <li>The market sorts all bids from cheapest to most expensive (the <b>merit order</b>) and accepts them until <b>demand</b> is covered.</li>
      <li>The last accepted bid sets the <b>clearing price</b>. Accepted plants earn the price minus their marginal cost.</li></ol></div>`);
  }
  if (phase === 'bidding') {
    const bids = rd.bids || {};
    parts.push(`<div class="card"><h1>Round ${round}: submit your bid 📈</h1><div class="kpis">
      <div class="kpi"><div class="v">${num(rd.demand)} MW</div><div class="k">demand this round</div></div>
      ${availabilityKpis(rd)}
      <div class="kpi"><div class="v">${Object.keys(bids).length} / ${st.length}</div><div class="k">bids submitted</div></div></div>
      <h3 style="margin-top:1rem">Submitted</h3><div class="members">${st.map((f) =>
        `<span class="${bids[f.id] ? 'done' : ''}">${bids[f.id] ? '✓ ' : ''}${esc(f.name)}</span>`).join('')}</div></div>`);
  }
  if (phase === 'results' || phase === 'finished') {
    const r = phase === 'results' ? round : cleared(game).slice(-1)[0];
    if (phase === 'finished') {
      parts.push(`<div class="card"><h1>🏆 Final ranking</h1><div class="kpis">${st.slice(0, 3).map((f, i) =>
        `<div class="kpi"><div class="v">${['🥇', '🥈', '🥉'][i]} ${esc(f.name)}</div><div class="k">total profit ${esc(eur(f.profit))}</div></div>`).join('')}</div></div>`);
    }
    if (r) parts.push(resultsCard(game, r, {}));
    parts.push(`<div class="card"><h2>Ranking</h2><div class="scroll">${leaderboardTable(game)}</div></div>`);
  }
  app.innerHTML = parts.join('');
}
