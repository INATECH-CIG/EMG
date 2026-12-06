import { getStore, mode } from './store.js';
import { AI_STRATEGIES, makeAi, aiBids } from './ai.js';
import {
  TECH, TECH_ORDER, FACTS, PRICE_CAP, randomPlant, drawAvailability, clearMarket, defaultDemand, defaultTechSettings, plantSlots,
} from './market.js';
import {
  $, esc, num, eur, price, roundKey, values, plantOf, techBadge, attachTooltips, download, resultsCsv,
  standings, owners, cleared, outdatedGameMessage, ico, announce,
} from './ui.js';
import { PHASE_LABEL, joinCard, lobbyList, resultsCard, availabilityKpis, progressSteps } from './views.js';

const store = await getStore();
const app = $('#app');
attachTooltips(app);

let code = new URLSearchParams(location.search).get('game')?.toUpperCase() || null;
let game = null;
let controlsKey = '';
let advancing = '';
let viewRound = null;
const gamePath = () => `games/${code}`;
// Advanced settings on the create form (see "Advanced settings" below).
const ADV_KEY = 'mog_host_advanced';
const RANGES = [
  ['capacity', 'Capacity', 'MW'],
  ['mc', 'Marginal cost', '€/MWh'],
  ['opex', 'Opex', 'M€/year'],
  ['capex', 'Capex', 'M€'],
  ['avail', 'Availability', '%'],
];
let adv = null;

if (code) start(); else renderCreate();

// ---------------------------------------------------------------------------
// Create game
// ---------------------------------------------------------------------------
function renderCreate() {
  const last = localStorage.getItem('mog_host_last');
  app.innerHTML = `
    ${mode === 'local' ? localBanner() : ''}
    ${last ? `<div class="card plain row"><span>Continue your last game <b>${esc(last)}</b>?</span><span class="spacer"></span><a class="btn" href="host.html?game=${esc(last)}">Resume game ${esc(last)}</a></div>` : ''}
    <form class="card" id="create" novalidate>
      <h1>New game</h1>
      <p class="lead">Every player gets one random power plant and bids its electricity into the market each round.
        The market is cleared in merit order: cheapest bids first, until demand is covered.</p>
      <div class="form-grid">
        <div><label for="rounds">Number of rounds</label><input id="rounds" type="number" inputmode="numeric" min="1" max="10" value="3" aria-describedby="rounds-help">
          <p class="field-help" id="rounds-help">1 to 10. You can end the game early.</p></div>
        <div><label for="pricing">Pricing rule</label><select id="pricing" aria-describedby="pricing-help">
          <option value="uniform">Pay-as-clear</option>
          <option value="pab">Pay-as-bid</option></select>
          <p class="field-help" id="pricing-help">Pay-as-clear: everyone gets the clearing price. Pay-as-bid: everyone gets their own bid.</p></div>
        <div><label for="nai">Computer players</label>
          <input id="nai" type="number" inputmode="numeric" min="0" max="10" value="0" aria-describedby="nai-help">
          <p class="field-help" id="nai-help">Optional. You can add more in the lobby.</p></div>
        <div><label for="aistrat">How computer players bid</label><select id="aistrat" aria-describedby="aistrat-help">
          <option value="mixed">Mixed</option>
          ${Object.keys(AI_STRATEGIES).map((k) => `<option value="${k}">${k[0].toUpperCase() + k.slice(1)}</option>`).join('')}</select>
          <p class="field-help" id="aistrat-help">${['Mixed: marginal cost and random, in turn.', ...Object.entries(AI_STRATEGIES).map(([k, v]) => `${k[0].toUpperCase() + k.slice(1)}: ${esc(v)}`)].join(' ')}</p></div>
      </div>
      <details class="adv" id="adv"><summary>Advanced settings <span class="hint">technologies, value ranges, what players see, extra fields</span></summary>
        <div id="adv-body"></div></details>
      <p id="create-err" class="error" role="alert"></p>
      <div class="btn-row"><button class="big" type="submit">Create game</button></div>
    </form>`;
  adv = loadAdvanced();
  renderAdvanced();
  $('#create').onsubmit = async (e) => {
    e.preventDefault();
    const settings = advancedConfig();
    if (typeof settings === 'string') { $('#adv').open = true; $('#create-err').textContent = settings; $('#create-err').scrollIntoView({ block: 'center' }); return; }
    $('#create-err').textContent = '';
    localStorage.setItem(ADV_KEY, JSON.stringify(adv));
    const config = {
      version: 2,
      rounds: Math.max(1, Math.min(10, +$('#rounds').value || 3)),
      pricing: $('#pricing').value,
      priceCap: PRICE_CAP,
      ...settings,
    };
    code = await freeCode();
    const participants = {};
    const plants = {};
    const strategies = Object.keys(AI_STRATEGIES);
    for (let i = 0; i < Math.min(10, Math.max(0, +$('#nai').value || 0)); i++) {
      const s = $('#aistrat').value === 'mixed' ? strategies[i % strategies.length] : $('#aistrat').value;
      const id = `ai${i + 1}`;
      const plant = randomPlant(Object.values(plants), id, config);
      if (!plant) { alert(`Only ${i} computer players were added: every technology has reached its maximum number of plants.`); break; }
      participants[id] = makeAi(i, s);
      plants[plant.id] = plant;
    }
    await store.set(gamePath(), { code, config, participants, plants, meta: { phase: 'lobby', round: 0, createdAt: Date.now() } });
    history.replaceState(null, '', `host.html?game=${code}`);
    start();
  };
}

// ---------------------------------------------------------------------------
// Advanced settings. `adv` holds what the host typed (as text, so half-typed
// numbers survive); advancedConfig() turns it into game.config fields.
// ---------------------------------------------------------------------------

function defaultAdvanced() {
  const plants = {};
  for (const t of TECH_ORDER) {
    const d = defaultTechSettings(t);
    plants[t] = { enabled: true, count: '', ...Object.fromEntries(RANGES.map(([k]) => [k, d[k].map(String)])) };
  }
  return { plants, show: Object.fromEntries(Object.keys(FACTS).map((f) => [f, true])), extras: [] };
}

/** The host's last advanced settings (kept in this browser), or the defaults. */
function loadAdvanced() {
  const d = defaultAdvanced();
  try {
    const saved = JSON.parse(localStorage.getItem(ADV_KEY) || 'null');
    if (!saved) return d;
    for (const t of TECH_ORDER) d.plants[t] = { ...d.plants[t], ...saved.plants?.[t] };
    return { plants: d.plants, show: { ...d.show, ...saved.show }, extras: Array.isArray(saved.extras) ? saved.extras : [] };
  } catch { return d; }
}

function renderAdvanced() {
  const body = $('#adv-body');
  const P = adv.plants;
  const rangeCells = (t) => RANGES.map(([k, label, unit]) => `<td>
      <span class="cell-label" aria-hidden="true">${esc(label)} <span class="unit">${esc(unit)}</span></span>
      <div class="range" role="group" aria-label="${esc(`${TECH[t].label}: ${label} in ${unit}`)}">
      <input type="number" inputmode="decimal" step="any" min="0" data-t="${t}" data-k="${k}" data-i="0" value="${esc(P[t][k][0])}" aria-label="${esc(`${TECH[t].label} ${label} minimum, ${unit}`)}">
      <span class="dash" aria-hidden="true">–</span>
      <input type="number" inputmode="decimal" step="any" min="0" data-t="${t}" data-k="${k}" data-i="1" value="${esc(P[t][k][1])}" aria-label="${esc(`${TECH[t].label} ${label} maximum, ${unit}`)}"></div></td>`).join('');
  body.innerHTML = `
    <h3>Technologies</h3>
    <p class="small muted">Untick a technology to leave it out. <b>Max plants</b> limits how many players get that type (empty = no limit).
      Each value is a <b>min – max</b> range: every plant draws its own number in it. Use the same number twice for a fixed value.
      Availability below 100&nbsp;% is drawn again every round (the weather).</p>
    <div class="scroll adv-scroll"><table class="tbl adv-tbl"><caption class="sr-only">Technology settings</caption><thead><tr><th scope="col">Use</th><th scope="col">Technology</th><th scope="col">Max plants</th>
      ${RANGES.map(([, l, u]) => `<th scope="col">${esc(l)}<span class="unit">${esc(u)}, min – max</span></th>`).join('')}</tr></thead><tbody>
      ${TECH_ORDER.map((t) => `<tr class="${P[t].enabled ? '' : 'off'}">
        <td class="use"><label title="Use ${esc(TECH[t].label)}"><input type="checkbox" data-t="${t}" data-k="enabled" ${P[t].enabled ? 'checked' : ''} aria-label="Use ${esc(TECH[t].label)}"></label></td>
        <th scope="row" class="tname">${ico(TECH[t].icon)} ${esc(TECH[t].label)}${P[t].enabled ? '' : '<span class="sr-only"> (not used)</span>'}</th>
        <td><span class="cell-label" aria-hidden="true">Max plants</span><input type="number" inputmode="numeric" min="0" step="1" class="count" data-t="${t}" data-k="count" value="${esc(P[t].count)}" placeholder="no limit" aria-label="${esc(`${TECH[t].label} maximum number of plants (empty = no limit)`)}"></td>
        ${rangeCells(t)}</tr>`).join('')}
    </tbody></table></div>
    <p class="small muted" id="adv-sum"></p>

    <h3 style="margin-top:1rem">What players see about their plant</h3>
    <fieldset class="checks" style="border:0;padding:0;margin:0"><legend class="sr-only">Facts shown to players</legend>${Object.entries(FACTS).map(([f, x]) => `<label class="check"><input type="checkbox" data-show="${f}" ${adv.show[f] ? 'checked' : ''}> ${esc(x.label)}</label>`).join('')}</fieldset>
    <p class="small muted">Technology and capacity are always shown. You see everything on this page. Hiding the marginal cost makes bidding a guessing game: try it in a later game.</p>

    <h3 style="margin-top:1rem">Extra fields</h3>
    <p class="small muted">Add your own information to the plant card, e.g. <i>CO₂ emissions</i>, <i>Year built</i> or <i>Location</i>.
      Per technology, type a number (<code>50</code>), a range (<code>40-60</code>, each plant draws its own value) or any text. Leave it empty to not show the field for that type.</p>
    ${adv.extras.map((x, i) => `<div class="extra">
      <div class="form-grid">
        <div><label for="x${i}-label">Name</label><input id="x${i}-label" data-x="${i}" data-xk="label" value="${esc(x.label)}" maxlength="40" placeholder="e.g. CO₂ emissions"></div>
        <div><label for="x${i}-unit">Unit <span class="hint">(optional)</span></label><input id="x${i}-unit" data-x="${i}" data-xk="unit" value="${esc(x.unit)}" maxlength="20" placeholder="e.g. t/MWh"></div>
        <div><label for="x${i}-desc">Explanation <span class="hint">(optional)</span></label><input id="x${i}-desc" data-x="${i}" data-xk="desc" value="${esc(x.desc)}" maxlength="140"></div>
      </div>
      <div class="extra-vals">${TECH_ORDER.filter((t) => P[t].enabled).map((t) => `<div><label for="x${i}-${t}">${ico(TECH[t].icon)} ${esc(TECH[t].short)}</label>
        <input id="x${i}-${t}" data-x="${i}" data-xt="${t}" value="${esc(x.values?.[t] ?? '')}" maxlength="60"></div>`).join('')}</div>
      <p style="margin:.75rem 0 0"><button type="button" class="danger" data-xdel="${i}">Remove field${x.label ? ` “${esc(x.label)}”` : ''}</button></p></div>`).join('')}
    <div class="btn-row"><button type="button" class="secondary" id="xadd">+ Add field</button><span class="spacer"></span>
      <button type="button" class="ghost" id="advreset">Reset advanced settings to defaults</button></div>`;
  advSummary();
}

function advSummary() {
  const on = TECH_ORDER.filter((t) => adv.plants[t].enabled);
  const counts = on.map((t) => adv.plants[t].count);
  const total = counts.every((c) => String(c).trim() !== '') ? counts.reduce((s, c) => s + (+c || 0), 0) : null;
  $('#adv-sum').textContent = `${on.length} of ${TECH_ORDER.length} technologies in the game · `
    + (total == null ? 'no limit on the number of players' : `room for ${total} players (computer players included)`);
}

/** One handler for every input in the advanced section (event delegation, set up once). */
document.addEventListener('input', (e) => {
  const el = e.target;
  if (!adv || !el.closest('#adv-body')) return;
  const { t, k, i, show, x, xk, xt } = el.dataset;
  if (t && k === 'enabled') {
    adv.plants[t].enabled = el.checked;
    renderAdvanced();
    $(`#adv-body input[data-t="${t}"][data-k="enabled"]`)?.focus();
    return;
  }
  if (t && k === 'count') adv.plants[t].count = el.value;
  else if (t && k) adv.plants[t][k][+i] = el.value;
  else if (show) adv.show[show] = el.checked;
  else if (x != null && xk) adv.extras[+x][xk] = el.value;
  else if (x != null && xt) (adv.extras[+x].values ||= {})[xt] = el.value;
  advSummary();
});
document.addEventListener('click', (e) => {
  if (!adv || !e.target.closest('#adv-body')) return;
  const b = e.target.closest('button');
  if (!b) return;
  let focus = null;
  if (b.id === 'xadd') { adv.extras.push({ label: '', unit: '', desc: '', values: {} }); focus = `#x${adv.extras.length - 1}-label`; }
  else if (b.dataset.xdel != null) { adv.extras.splice(+b.dataset.xdel, 1); focus = '#xadd'; }
  else if (b.id === 'advreset') { if (!confirm('Reset all advanced settings to the defaults?')) return; adv = defaultAdvanced(); focus = '#advreset'; }
  else return;
  renderAdvanced();
  if (focus) $(focus)?.focus();
});

/** game.config fields from the advanced settings, or an error message for the host. */
function advancedConfig() {
  const plants = {};
  for (const t of TECH_ORDER) {
    const a = adv.plants[t];
    const out = { enabled: !!a.enabled };
    for (const [k, label] of RANGES) {
      const [lo, hi] = a[k].map((v) => (String(v).trim() === '' ? NaN : Number(v)));
      const lo2 = Number.isFinite(lo) ? lo : hi, hi2 = Number.isFinite(hi) ? hi : lo;
      if (!Number.isFinite(lo2)) return `${TECH[t].label}: enter a value for ${label}.`;
      if (lo2 < 0 || hi2 < 0) return `${TECH[t].label}: ${label} can't be negative.`;
      out[k] = [Math.min(lo2, hi2), Math.max(lo2, hi2)];
    }
    if (out.capacity[0] <= 0) return `${TECH[t].label}: capacity must be above 0 MW.`;
    if (out.avail[1] > 100) return `${TECH[t].label}: availability can't be above 100 %.`;
    if (String(a.count).trim() !== '') {
      const c = Math.floor(Number(a.count));
      if (!Number.isFinite(c) || c < 0) return `${TECH[t].label}: max plants must be 0 or more (empty = no limit).`;
      out.count = c;
    }
    plants[t] = out;
  }
  const open = TECH_ORDER.filter((t) => plants[t].enabled && plants[t].count !== 0);
  if (!open.length) return 'Choose at least one technology (with max plants above 0).';
  const extras = adv.extras
    .filter((x) => String(x.label).trim())
    .map((x, i) => ({
      id: `x${i + 1}`,
      label: x.label.trim(),
      ...(x.unit?.trim() ? { unit: x.unit.trim() } : {}),
      ...(x.desc?.trim() ? { desc: x.desc.trim() } : {}),
      values: Object.fromEntries(TECH_ORDER.filter((t) => plants[t].enabled && String(x.values?.[t] ?? '').trim()).map((t) => [t, String(x.values[t]).trim()])),
    }));
  return { plants, show: { ...adv.show }, ...(extras.length ? { extras } : {}) };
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
  const plant = randomPlant(values(game.plants), id, game.config);
  if (!plant) { alert('No plant left: every technology has reached its maximum number of plants.'); return; }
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
    [`rounds/${roundKey(r)}`]: { demand, avail: drawAvailability(game.config), openedAt: Date.now() },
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
      <h1 class="sr-only">Host game ${esc(code)}</h1>
      <div id="progress"></div>
      <div class="row toolbar"><a class="btn secondary" href="screen.html?game=${esc(code)}" target="_blank" rel="noopener">${ico('📽️')} Open projector screen<span class="sr-only"> (opens in a new window)</span></a>
        <span class="muted small" style="flex:1 1 280px">Show that window to the class. This page shows private data (live bids): keep it on your own screen.</span></div>
      <section class="card next-step" id="controls" aria-labelledby="next-title"></section><div id="join"></div><div id="live"></div>`;
    renderControls();
    if (phase !== 'lobby') announce(round ? `Round ${round}: ${PHASE_LABEL[phase]}` : PHASE_LABEL[phase]);
  }
  $('#progress').innerHTML = progressSteps(game);
  $('#join').innerHTML = joinCard(game, phase === 'lobby');
  // Keep the suggested demand in step with the number of players, unless the host typed a value.
  const dem = $('#dem');
  if (dem) {
    dem.oninput = () => { dem.dataset.dirty = '1'; };
    if (!dem.dataset.dirty) dem.value = defaultDemand(game, phase === 'lobby' ? 1 : round + 1);
  }
  const lc = $('#lobby-count');
  if (lc) lc.textContent = lobbyCount();
  const bc = $('#bid-count');
  if (bc) bc.textContent = `${Object.keys(game.rounds?.[roundKey(round)]?.bids || {}).length} of ${owners(game).length} bids in.`;
  renderLive();
}

function lobbyCount() {
  const n = owners(game).length;
  return n ? `${n} player${n === 1 ? ' has' : 's have'} joined.` : 'Nobody has joined yet. Show the projector screen so students can scan the QR code.';
}

function renderControls() {
  const { phase, round } = game.meta;
  const c = game.config;
  const el = $('#controls');
  const head = (title) => `<p class="eyebrow">Next step</p><h2 id="next-title">${title}</h2>`;
  const openForm = (r, label) => `
    <div class="row" style="align-items:flex-end">
      <div style="flex:0 1 200px"><label for="dem">Round ${r} demand (MW)</label>
        <input id="dem" type="number" inputmode="numeric" min="1" value="${defaultDemand(game, r)}" aria-describedby="dem-help"></div>
      <button id="open" class="big">${label}</button>
    </div>
    <p class="field-help" id="dem-help">Suggested from the installed capacity. Raise it to push expensive plants into the market, lower it to leave them out.</p>`;
  if (phase === 'lobby') {
    el.innerHTML = `${head('Wait for players, then start')}
      <p class="muted" id="lobby-count" aria-live="polite">${lobbyCount()}</p>
      ${openForm(1, 'Start game: open round 1')}`;
  } else if (phase === 'bidding') {
    const rd = game.rounds?.[roundKey(round)] || {};
    el.innerHTML = `${head(`Round ${round}: collect bids`)}
      <div class="row"><button id="next" class="big">Close bidding &amp; clear market</button>
      <span class="muted" id="bid-count" aria-live="polite">${Object.keys(rd.bids || {}).length} of ${owners(game).length} bids in.</span></div>`;
    $('#next').onclick = () => advance(closeBidding);
  } else if (phase === 'results') {
    el.innerHTML = round < c.rounds
      ? `${head(`Discuss round ${round}, then open round ${round + 1}`)}${openForm(round + 1, `Open round ${round + 1}`)}
        <p class="small" style="margin-top:.75rem">Or <button type="button" class="ghost" id="finish">end the game now</button></p>`
      : `${head('Last round done')}<div class="row"><button id="finish" class="big">Finish game and show final ranking</button></div>`;
    $('#finish').onclick = (e) => {
      e.preventDefault();
      if (round < c.rounds && !confirm(`End the game after round ${round} of ${c.rounds}?`)) return;
      store.update(gamePath(), { 'meta/phase': 'finished' });
    };
  } else {
    el.innerHTML = `<h2 id="next-title">Game over</h2><p class="muted">The final ranking is on the projector screen.</p><div class="row">
      <button id="csv" class="secondary">Download results (CSV)</button>
      <a class="btn" href="host.html" onclick="localStorage.removeItem('mog_host_last')">New game</a></div>`;
    $('#csv').onclick = () => download(`merit_order_game_${code}.csv`, resultsCsv(game));
  }
  const open = $('#open');
  if (open) {
    open.onclick = () => {
      if (!owners(game).length) { alert('Nobody has joined yet. Add a computer player or wait for students to join.'); return; }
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
    parts.push(slotsCard());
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
      parts.push(`<div class="row">${done.length > 1 ? `<label for="roundsel">Show round</label>
        <select id="roundsel" style="width:auto">${done.map((x) => `<option value="${x}" ${x === r ? 'selected' : ''}>Round ${x}</option>`).join('')}</select>` : ''}</div>`);
      parts.push(resultsCard(game, r, { table: true }));
    }
    if (phase === 'results') parts.push(aiCard());
  }
  $('#live').innerHTML = parts.join('');
  const sel = $('#roundsel');
  if (sel) sel.onchange = () => { viewRound = +sel.value; renderLive(); };
}

/** Plants left per technology, when the host set a maximum for any of them. */
function slotsCard() {
  const slots = Object.fromEntries(Object.entries(plantSlots(values(game.plants), game.config)).filter(([, s]) => s.max !== 0));
  if (Object.values(slots).every((s) => s.max == null)) return '';
  const full = Object.values(slots).every((s) => s.left === 0);
  return `<div class="card"><h2>Plants handed out</h2><div class="kpis">${Object.entries(slots).map(([t, s]) =>
    `<div class="kpi small-kpi"><div class="v">${s.used}${s.max == null ? '' : ` / ${s.max}`}</div><div class="k">${ico(TECH[t].icon)} ${esc(TECH[t].label)}</div></div>`).join('')}</div>
    ${full ? '<p class="neg" style="margin-bottom:0"><b>All plants are taken.</b> New players can\'t join this game.</p>' : ''}</div>`;
}

/** Add and configure computer players (remove only in the lobby). */
function aiCard() {
  const lobby = game.meta.phase === 'lobby';
  const ais = Object.entries(game.participants || {}).filter(([, p]) => p.ai);
  return `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">${ico('🤖')} Computer players</h2>
      <button class="secondary" data-ai-add="1">+ Add computer player</button></div>
    <p class="small muted">Computer players get a random plant and bid as soon as bidding opens. They run in this browser, so keep this page open.</p>
    ${ais.length ? `<div class="scroll"><table class="tbl"><caption class="sr-only">Computer players</caption><tbody>${ais.map(([id, p]) => `<tr><td class="strong">${esc(p.name)}</td>
      <td>${plantOf(game, id) ? techBadge(plantOf(game, id).tech) : ''}</td>
      <td><select data-ai-strat="${id}" style="width:auto;min-width:12rem" aria-label="How ${esc(p.name)} bids">${Object.entries(AI_STRATEGIES).map(([k, v]) =>
        `<option value="${k}" ${p.strategy === k ? 'selected' : ''}>${k[0].toUpperCase() + k.slice(1)}: ${esc(v)}</option>`).join('')}</select></td>
      <td>${lobby ? `<button class="danger" data-ai-del="${id}" aria-label="Remove ${esc(p.name)}">Remove</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No computer players.</p>'}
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
      <td class="n">${bid == null ? (phase === 'bidding' ? '<span class="pill">⏳ waiting</span>' : '<span class="muted">–</span>') : price(bid)}</td>
      <td class="n ${bid != null && bid - p.mc < 0 ? 'neg' : ''}">${bid == null ? '' : num(bid - p.mc, 1)}</td>
      <td class="n">${res ? `${o ? num(o.dispatched) : 0} MW` : ''}</td>
      <td class="n ${s.profit < 0 ? 'neg' : ''}">${eur(s.profit)}</td></tr>`;
  });
  return `<div class="card"><h2>Players <span class="muted small">(private${phase === 'bidding' ? ', live bids' : ''})</span></h2>
    <div class="scroll" tabindex="0" role="region" aria-label="Players table"><table class="tbl"><thead><tr><th scope="col">#</th><th scope="col">Player</th><th scope="col">Plant</th><th scope="col" class="n">Available</th>
    <th scope="col" class="n">Marginal cost</th><th scope="col" class="n">Bid</th><th scope="col" class="n">Mark-up</th><th scope="col" class="n">${res ? `Dispatched R${round}` : 'Dispatched'}</th><th scope="col" class="n">Total profit</th></tr></thead>
    <tbody>${rows.join('')}</tbody></table></div></div>`;
}
