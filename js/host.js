import { getStore, mode } from './store.js';
import { AI_STRATEGIES, makeAi, aiBids } from './ai.js';
import { TECH, PRICE_CAP, randomPlant, drawAvailability, clearMarket, defaultDemand } from './market.js';
import {
  $, esc, num, eur, price, roundKey, values, plantOf, techBadge, attachTooltips, download, resultsCsv,
  standings, owners, cleared, outdatedGameMessage,
} from './ui.js';
import { PHASE_LABEL, joinCard, lobbyList, resultsCard, availabilityKpis } from './views.js';

const store = await getStore();
const app = $('#app');
attachTooltips(app);

let code = new URLSearchParams(location.search).get('game')?.toUpperCase() || null;
let game = null;
let controlsKey = '';
let advancing = '';
let viewRound = null;
const gamePath = () => `games/${code}`;

if (code) start(); else renderCreate();

// ---------------------------------------------------------------------------
// Create game
// ---------------------------------------------------------------------------
function renderCreate() {
  const last = localStorage.getItem('mog_host_last');
  app.innerHTML = `
    ${mode === 'local' ? localBanner() : ''}
    ${last ? `<div class="card row"><span>Continue your last game <b>${esc(last)}</b>?</span><a class="btn secondary" href="host.html?game=${esc(last)}">Resume</a></div>` : ''}
    <form class="card" id="create">
      <h1>New game</h1>
      <p class="muted">Every player gets one random power plant and bids its electricity into the market each round.
        The market is cleared in merit order: cheapest bids first, until demand is covered.</p>
      <div class="form-grid">
        <div><label for="rounds">Number of rounds</label><input id="rounds" type="number" min="1" max="10" value="3"></div>
        <div><label for="pricing">Pricing rule</label><select id="pricing">
          <option value="uniform">Pay-as-clear: everyone gets the clearing price</option>
          <option value="pab">Pay-as-bid: everyone gets their own bid</option></select></div>
        <div><label for="nai">Computer players <span class="hint">(optional, more can be added later)</span></label>
          <input id="nai" type="number" min="0" max="10" value="0"></div>
        <div><label for="aistrat">How computer players bid</label><select id="aistrat">
          <option value="mixed">Mixed (marginal cost and random, in turn)</option>
          ${Object.entries(AI_STRATEGIES).map(([k, v]) => `<option value="${k}">${k[0].toUpperCase() + k.slice(1)}: ${esc(v)}</option>`).join('')}</select></div>
      </div>
      <p style="margin-top:1.2rem"><button class="big" type="submit">Create game</button></p>
    </form>`;
  $('#create').onsubmit = async (e) => {
    e.preventDefault();
    const config = {
      version: 2,
      rounds: Math.max(1, Math.min(10, +$('#rounds').value || 3)),
      pricing: $('#pricing').value,
      priceCap: PRICE_CAP,
    };
    code = await freeCode();
    const participants = {};
    const plants = {};
    const strategies = Object.keys(AI_STRATEGIES);
    for (let i = 0; i < Math.min(10, Math.max(0, +$('#nai').value || 0)); i++) {
      const s = $('#aistrat').value === 'mixed' ? strategies[i % strategies.length] : $('#aistrat').value;
      const id = `ai${i + 1}`;
      participants[id] = makeAi(i, s);
      plants[`p${id}`] = randomPlant(Object.values(plants), id);
    }
    await store.set(gamePath(), { code, config, participants, plants, meta: { phase: 'lobby', round: 0, createdAt: Date.now() } });
    history.replaceState(null, '', `host.html?game=${code}`);
    start();
  };
}

async function freeCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += letters[Math.floor(Math.random() * letters.length)];
    if (!(await store.get(`games/${c}/meta`))) return c;
  }
}

function localBanner() {
  return `<div class="banner"><b>Local demo mode.</b> No Firebase configured in <code>js/config.js</code>, so the game only
    syncs between tabs of <i>this</i> browser. Open the join link in a few more tabs to test.</div>`;
}

// ---------------------------------------------------------------------------
// Game flow: lobby → [bidding → results] × rounds → finished
// ---------------------------------------------------------------------------
function start() {
  localStorage.setItem('mog_host_last', code);
  $('#hdr-game').textContent = `Game ${code}`;
  app.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ai-add],[data-ai-del]');
    if (!b) return;
    if (b.dataset.aiAdd) addAi();
    else removeAi(b.dataset.aiDel);
  });
  app.addEventListener('change', (e) => {
    const s = e.target.closest('[data-ai-strat]');
    if (s) store.update(gamePath(), { [`participants/${s.dataset.aiStrat}/strategy`]: s.value });
  });
  store.subscribe(gamePath(), (g) => {
    if (!g) { app.innerHTML = `<div class="card"><h2>Game ${esc(code)} not found</h2><p><a href="host.html">Create a new game</a></p></div>`; return; }
    if (outdatedGameMessage(g)) {
      localStorage.removeItem('mog_host_last');
      app.innerHTML = `${outdatedGameMessage(g)}<p><a class="btn" href="host.html">Create a new game</a></p>`;
      return;
    }
    game = g;
    render();
    runAi();
  });
}

/**
 * Let the AI players bid once per round, as soon as bidding opens.
 * A flag in the round record makes sure a reload of this page doesn't make them bid twice.
 */
let aiKey = '';
function runAi() {
  const { phase, round } = game.meta;
  if (phase !== 'bidding') return;
  const rd = game.rounds?.[roundKey(round)];
  const key = `${round}`;
  if (!rd || rd.aiBid || aiKey === key) return;
  aiKey = key;
  const upd = aiBids(game);
  upd[`rounds/${roundKey(round)}/aiBid`] = true;
  store.update(gamePath(), upd).catch((e) => { aiKey = ''; console.error(e); });
}

async function addAi() {
  const strategies = Object.keys(AI_STRATEGIES);
  const n = owners(game).filter((id) => game.participants[id].ai).length;
  let k = n + 1;
  while (game.participants?.[`ai${k}`]) k++;
  const id = `ai${k}`;
  const plant = randomPlant(values(game.plants), id);
  await store.update(gamePath(), {
    [`participants/${id}`]: makeAi(n, strategies[n % strategies.length]),
    [`plants/${plant.id}`]: plant,
  });
}

async function removeAi(id) {
  await store.update(gamePath(), { [`participants/${id}`]: null, [`plants/p${id}`]: null });
}

async function openRound(r, demand) {
  advancing = '';
  await store.update(gamePath(), {
    [`rounds/${roundKey(r)}`]: { demand, avail: drawAvailability(), openedAt: Date.now() },
    'meta/phase': 'bidding',
    'meta/round': r,
  });
}

async function closeBidding() {
  const r = game.meta.round;
  const rd = game.rounds[roundKey(r)];
  const result = clearMarket({
    plants: values(game.plants), bids: rd.bids, demand: rd.demand, avail: rd.avail,
    priceCap: game.config.priceCap, pricing: game.config.pricing,
  });
  await store.update(gamePath(), {
    [`rounds/${roundKey(r)}/result`]: result,
    [`rounds/${roundKey(r)}/closedAt`]: Date.now(),
    'meta/phase': 'results',
  });
}

/** Run each transition at most once, even if a button is clicked twice. */
function advance(fn) {
  const key = `${game.meta.phase}|${game.meta.round}`;
  if (advancing === key) return;
  advancing = key;
  fn().catch((e) => { advancing = ''; alert(e.message); });
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------
function render() {
  const { phase, round } = game.meta;
  $('#hdr-phase').textContent = round ? `Round ${round} / ${game.config.rounds} · ${PHASE_LABEL[phase]}` : PHASE_LABEL[phase];
  $('#hdr-phase').className = `pill ${phase === 'bidding' ? 'live' : ''}`;
  // Controls are only re-rendered when the phase changes, so the demand input keeps focus.
  const key = `${phase}|${round}`;
  if (key !== controlsKey || !$('#controls')) {
    controlsKey = key;
    app.innerHTML = `${mode === 'local' ? localBanner() : ''}
      <div class="row toolbar"><a class="btn secondary" href="screen.html?game=${esc(code)}" target="_blank">📽️ Open projector screen</a>
        <span class="muted small">Share that window with the class. This page shows private data (live bids): keep it on your own screen.</span></div>
      <div id="join"></div><div class="card" id="controls"></div><div id="live"></div>`;
    renderControls();
  }
  $('#join').innerHTML = joinCard(game, phase === 'lobby');
  // Keep the suggested demand in step with the number of players, unless the host typed a value.
  const dem = $('#dem');
  if (dem) {
    dem.oninput = () => { dem.dataset.dirty = '1'; };
    if (!dem.dataset.dirty) dem.value = defaultDemand(game, phase === 'lobby' ? 1 : round + 1);
  }
  renderLive();
}

function renderControls() {
  const { phase, round } = game.meta;
  const c = game.config;
  const el = $('#controls');
  const openForm = (r, label) => `
    <div class="row">
      <label for="dem" style="margin:0">Round ${r} demand (MW)</label>
      <input id="dem" type="number" min="1" value="${defaultDemand(game, r)}" style="width:130px">
      <button id="open" class="big">${label}</button>
    </div>
    <p class="small muted" style="margin-bottom:0">Suggested from the installed capacity. Raise it to push expensive plants into the market, lower it to leave them out.</p>`;
  if (phase === 'lobby') {
    el.innerHTML = openForm(1, 'Start game: open bidding for round 1');
  } else if (phase === 'bidding') {
    el.innerHTML = `<div class="row"><button id="next" class="big">Close bidding &amp; clear market</button>
      <span class="muted">Players are submitting their bids.</span></div>`;
    $('#next').onclick = () => advance(closeBidding);
  } else if (phase === 'results') {
    el.innerHTML = round < c.rounds
      ? `${openForm(round + 1, `Open bidding for round ${round + 1}`)}<p class="small muted" style="margin-bottom:0">Or <a href="#" id="finish">end the game now</a>.</p>`
      : `<div class="row"><button id="finish" class="big">Finish game</button></div>`;
    $('#finish').onclick = (e) => { e.preventDefault(); store.update(gamePath(), { 'meta/phase': 'finished' }); };
  } else {
    el.innerHTML = `<div class="row"><h2 style="margin:0">Game over</h2><span class="spacer"></span>
      <button id="csv" class="secondary">Download results (CSV)</button>
      <a class="btn secondary" href="host.html" onclick="localStorage.removeItem('mog_host_last')">New game</a></div>`;
    $('#csv').onclick = () => download(`merit_order_game_${code}.csv`, resultsCsv(game));
  }
  const open = $('#open');
  if (open) {
    open.onclick = () => {
      if (!owners(game).length) { alert('Nobody has joined yet.'); return; }
      const r = phase === 'lobby' ? 1 : round + 1;
      advance(() => openRound(r, Math.max(1, Math.round(+$('#dem').value) || defaultDemand(game, r))));
    };
  }
}

function renderLive() {
  const { phase, round } = game.meta;
  const parts = [];
  if (phase === 'lobby') {
    parts.push(lobbyList(game));
    parts.push(aiCard());
  } else {
    const rd = game.rounds?.[roundKey(round)] || {};
    if (phase === 'bidding') {
      parts.push(`<div class="card"><h2>Round ${round}: bidding</h2><div class="kpis">
        <div class="kpi"><div class="v">${num(rd.demand)} MW</div><div class="k">demand</div></div>
        ${availabilityKpis(rd)}
        <div class="kpi"><div class="v">${Object.keys(rd.bids || {}).length} / ${owners(game).length}</div><div class="k">bids submitted</div></div></div></div>`);
    }
    parts.push(playersTable());
    const done = cleared(game);
    if (done.length && (phase === 'results' || phase === 'finished')) {
      const r = done.includes(viewRound) ? viewRound : done[done.length - 1];
      parts.push(`<div class="row">${done.length > 1 ? `<label for="roundsel" style="margin:0">Show round</label>
        <select id="roundsel" style="width:auto">${done.map((x) => `<option value="${x}" ${x === r ? 'selected' : ''}>Round ${x}</option>`).join('')}</select>` : ''}</div>`);
      parts.push(resultsCard(game, r, { table: true }));
    }
    if (phase === 'results') parts.push(aiCard());
  }
  $('#live').innerHTML = parts.join('');
  const sel = $('#roundsel');
  if (sel) sel.onchange = () => { viewRound = +sel.value; renderLive(); };
}

/** Add and configure computer players (remove only in the lobby). */
function aiCard() {
  const lobby = game.meta.phase === 'lobby';
  const ais = Object.entries(game.participants || {}).filter(([, p]) => p.ai);
  return `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">🤖 Computer players</h2>
      <button class="secondary" data-ai-add="1">+ Add computer player</button></div>
    <p class="small muted">Computer players get a random plant and bid as soon as bidding opens. They run in this browser, so keep this page open.</p>
    ${ais.length ? `<table class="tbl"><tbody>${ais.map(([id, p]) => `<tr><td class="strong">${esc(p.name)}</td>
      <td>${plantOf(game, id) ? techBadge(plantOf(game, id).tech) : ''}</td>
      <td><select data-ai-strat="${id}" style="width:auto">${Object.entries(AI_STRATEGIES).map(([k, v]) =>
        `<option value="${k}" ${p.strategy === k ? 'selected' : ''}>${k[0].toUpperCase() + k.slice(1)}: ${esc(v)}</option>`).join('')}</select></td>
      <td>${lobby ? `<button class="secondary" data-ai-del="${id}">Remove</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No computer players.</p>'}
  </div>`;
}

/** Private overview: every player's plant, live bid, and result. */
function playersTable() {
  const { phase, round } = game.meta;
  const rd = game.rounds?.[roundKey(round)] || {};
  const res = rd.result;
  const resById = Object.fromEntries([...(res?.offers || []), ...(res?.notOffered || [])].map((o) => [o.id, o]));
  const rows = standings(game).map((s) => {
    const p = s.plant;
    if (!p) return `<tr><td>${s.rank}</td><td class="strong">${esc(s.name)}</td><td colspan="7" class="muted">no plant</td></tr>`;
    const bid = rd.bids?.[s.id]?.[p.id];
    const o = resById[p.id];
    const a = Math.round((rd.avail?.[p.tech] ?? 1) * 100);
    return `<tr><td>${s.rank}</td><td class="strong">${esc(s.name)}</td><td>${techBadge(p.tech)}</td>
      <td class="n">${num(p.capacity * (rd.avail?.[p.tech] ?? 1))} / ${num(p.capacity)} MW${a < 100 ? ` (${a}%)` : ''}</td>
      <td class="n">${price(p.mc)}</td>
      <td class="n">${bid == null ? (phase === 'bidding' ? '<span class="pill">waiting</span>' : '<span class="muted">–</span>') : price(bid)}</td>
      <td class="n ${bid != null && bid - p.mc < 0 ? 'neg' : ''}">${bid == null ? '' : num(bid - p.mc, 1)}</td>
      <td class="n">${res ? `${o ? num(o.dispatched) : 0} MW` : ''}</td>
      <td class="n ${s.profit < 0 ? 'neg' : ''}">${eur(s.profit)}</td></tr>`;
  });
  return `<div class="card"><h2>Players <span class="muted small">(private${phase === 'bidding' ? ', live bids' : ''})</span></h2>
    <div class="scroll"><table class="tbl"><thead><tr><th>#</th><th>Player</th><th>Plant</th><th class="n">Available</th>
    <th class="n">Marginal cost</th><th class="n">Bid</th><th class="n">Mark-up</th><th class="n">${res ? `Dispatched R${round}` : 'Dispatched'}</th><th class="n">Total profit</th></tr></thead>
    <tbody>${rows.join('')}</tbody></table></div></div>`;
}
