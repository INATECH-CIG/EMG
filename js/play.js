// Player app: one plant, one bid per round. A status bar on top, everything else in one scrolling view.
import { getStore, mode, randomId, GAME_MAX_AGE_H } from './store.js';
import { TECH, randomPlant } from './market.js';
import { meritOrderChart } from './charts.js';
import {
  $, esc, num, eur, price, roundKey, values, plantOf, ownerName, attachTooltips, standings, cleared, outdatedGameMessage,
  leaderboardTable, ico, announce,
} from './ui.js';
import { PHASE_LABEL, plantFactsList, availabilityKpis, offersTable } from './views.js';

const store = await getStore();
const app = $('#app');
attachTooltips(app);

const code = new URLSearchParams(location.search).get('game')?.trim().toUpperCase();
if (!code) location.replace('index.html');
const meKey = `mog_me_${code}`;
// sessionStorage: one identity per browser tab (survives reloads; lets you test with several tabs).
let me = JSON.parse(sessionStorage.getItem(meKey) || 'null');
let game = null;
let viewKey = '';
let spokenKey = '';
const gamePath = `games/${code}`;

$('#hdr-game').textContent = code;
store.subscribe(gamePath, (g) => {
  game = g;
  if (!g) { showMessage(`<div class="card"><h2>Game “${esc(code)}” not found</h2><p>Check the code with your instructor. Games are deleted after class, or ${GAME_MAX_AGE_H} hours after they start.</p><p><a href="index.html">Back</a></p></div>`); return; }
  if (outdatedGameMessage(g)) { showMessage(outdatedGameMessage(g)); return; }
  if (!(me && g.participants?.[me.id])) { if (viewKey !== 'join') renderJoin(); return; }
  render();
});

function showMessage(html) {
  $('#status').innerHTML = '';
  app.innerHTML = `<div class="inner">${html}</div>`;
  viewKey = '';
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.style.display = 'block';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.style.display = 'none'; }, 2500);
}

// ---------------------------------------------------------------------------
// Suggested company names, so students needn't type their real name (data minimisation).
const NAME_ADJ = ['Bright', 'Swift', 'Bold', 'Calm', 'Clever', 'Golden', 'Silver', 'Green', 'Blue', 'Sunny', 'Windy', 'Stormy',
  'Quiet', 'Mighty', 'Lucky', 'Rapid', 'Steady', 'Brave', 'Polar', 'Northern', 'Coastal', 'Alpine', 'Electric', 'Cosmic',
  'Crystal', 'Amber', 'Iron', 'Copper'];
const NAME_NOUN = ['Turbine', 'Dynamo', 'Volt', 'Watt', 'Spark', 'Grid', 'Current', 'Generator', 'Circuit', 'Pylon', 'Battery',
  'Beacon', 'Comet', 'Falcon', 'Otter', 'Badger', 'Fox', 'Lynx', 'Heron', 'Owl'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
function suggestName(taken) {
  for (let i = 0; i < 50; i++) {
    const n = `${pick(NAME_ADJ)} ${pick(NAME_NOUN)} Power`;
    if (!taken.has(n.toLowerCase())) return n;
  }
  return `Company ${randomId(3).toUpperCase()}`;
}

function renderJoin() {
  viewKey = 'join';
  $('#status').innerHTML = '';
  app.innerHTML = `<div class="inner" style="max-width:520px">
    ${mode === 'local' ? '<div class="banner">Local demo mode: this only works in tabs of the same browser as the host.</div>' : ''}
    <form class="card" id="join">
      <h1>Join the market</h1>
      <p class="muted">Game ${esc(code)}. You will get a power plant and sell its electricity in the market.</p>
      <label for="name">Your company name</label>
      <div class="row" style="flex-wrap:nowrap">
        <input id="name" required maxlength="28" autocomplete="off" aria-describedby="name-help" style="flex:1 1 auto">
        <button type="button" class="secondary" id="name-new" aria-label="Suggest another company name">${ico('🎲')} Another</button>
      </div>
      <p class="field-help" id="name-help">We suggest a name. You can change it, but please don't use your real name: everyone in the game and on the projector sees it.</p>
      <p><button class="big" type="submit">Get my power plant</button></p>
      <p class="small muted">${mode === 'local'
    ? 'Data protection: in demo mode everything stays in this browser.'
    : `Data protection: your company name and your bids are stored in a Google Firebase database in the EU for this game only.
        They are deleted after class, and the game is locked ${GAME_MAX_AGE_H} hours after it starts. No account, no e-mail.`}</p>
    </form></div>`;
  const taken = () => new Set(values(game.participants).map((p) => p.name.toLowerCase()));
  $('#name').value = suggestName(taken());
  $('#name-new').onclick = () => { $('#name').value = suggestName(taken()); announce(`Suggested name: ${$('#name').value}`); $('#name').focus(); };
  $('#name').focus();
  $('#name').select();
  $('#join').onsubmit = async (e) => {
    e.preventDefault();
    const name = $('#name').value.trim().slice(0, 28);
    if (!name) return;
    const id = randomId();
    const taken = values(game.participants).some((p) => p.name.toLowerCase() === name.toLowerCase());
    const display = taken ? `${name} (${id.slice(0, 3)})` : name;
    const plant = randomPlant(values(game.plants), id, game.config);
    if (!plant) {
      showMessage('<div class="card"><h2>All plants are taken</h2><p>Every power plant in this game already has an owner. Please tell your instructor.</p></div>');
      return;
    }
    await store.update(gamePath, {
      [`participants/${id}`]: { name: display, joinedAt: Date.now() },
      [`plants/${plant.id}`]: plant,
    });
    me = { id, name: display, owner: id };
    sessionStorage.setItem(meKey, JSON.stringify(me));
    viewKey = '';
    // Firebase may already have delivered the snapshot containing us.
    if (game.participants?.[id]) render();
  };
}

// ---------------------------------------------------------------------------
/** Tell screen reader users when the instructor moves the game on. */
function announcePhase() {
  const { phase, round } = game.meta;
  const key = `${phase}|${round}`;
  if (key === spokenKey) return;
  const first = !spokenKey;
  spokenKey = key;
  if (first && phase === 'lobby') return;
  const res = game.rounds?.[roundKey(round)]?.result;
  const msg = {
    lobby: 'Waiting for the instructor to start.',
    bidding: `Round ${round}: bidding is open. Enter your price.`,
    results: `Round ${round} results are in.${res ? ` Clearing price ${price(res.price)}.` : ''}`,
    finished: 'Game over. See the final ranking.',
  }[phase];
  if (msg) announce(msg);
}

function render() {
  const { phase, round } = game.meta;
  $('#hdr-me').textContent = ownerName(game, me.owner);
  announcePhase();
  renderStatus();
  const plant = plantOf(game, me.owner);
  if (phase === 'bidding') {
    // The bid form is only rebuilt when the round changes, so a typed bid survives updates.
    const key = `bid|${round}`;
    if (key !== viewKey) { viewKey = key; renderBidView(plant); }
    syncBidForm(plant);
  } else {
    viewKey = `${phase}|${round}`;
    const top = app.scrollTop;
    const tableOpen = !!app.querySelector('details[open]');
    app.innerHTML = `<div class="inner">${phase === 'lobby' ? lobbyView(plant) : resultView(plant)}</div>`;
    if (tableOpen && app.querySelector('details')) app.querySelector('details').open = true;
    app.scrollTop = top;
  }
}

function renderStatus() {
  const { phase, round } = game.meta;
  const c = game.config;
  const rd = game.rounds?.[roundKey(round)] || {};
  const plant = plantOf(game, me.owner);
  const s = standings(game).find((x) => x.id === me.owner);
  const step = { lobby: 'Waiting for the start', bidding: `${ico('📈')} Submit your bid`, results: `${ico('📊')} Market result`, finished: `${ico('🏁')} Game over` }[phase];
  let third = `<div class="stat"><div class="v">${c.rounds}</div><div class="k">rounds</div></div>`;
  if (phase === 'bidding') third = `<div class="stat"><div class="v">${num(rd.demand)} MW</div><div class="k">demand</div></div>`;
  if (phase === 'results' && rd.result) third = `<div class="stat"><div class="v">${price(rd.result.price)}</div><div class="k">clearing price</div></div>`;
  $('#status').innerHTML = `
    <div class="phase">${round ? `<span class="round">Round ${round} of ${c.rounds}</span>` : ''}<span>${step || PHASE_LABEL[phase]}</span></div>
    <div class="stats">
      <div class="stat"><div class="v">${plant ? `${ico(TECH[plant.tech].icon)} ${esc(TECH[plant.tech].short)}` : '–'}</div><div class="k">your plant</div></div>
      <div class="stat"><div class="v">${plant ? num(plant.capacity) : '–'} MW</div><div class="k">capacity</div></div>
      ${third}
      <div class="stat"><div class="v ${(s?.profit ?? 0) < 0 ? 'neg' : ''}">${eur(s?.profit ?? 0)}</div><div class="k">total profit${cleared(game).length && s ? ` · #${s.rank}` : ''}</div></div>
    </div>`;
}

/** Your power plant, with the four numbers that describe it. */
function plantCard(p) {
  if (!p) return '<div class="panel"><p class="muted">No plant assigned.</p></div>';
  const T = TECH[p.tech];
  return `<div class="panel"><div class="plant-head"><div class="icon" style="background:${T.color}26" aria-hidden="true">${T.icon}</div>
      <div><h2 style="margin:0">Your power plant: ${esc(T.label)}</h2><div class="muted small">${num(p.capacity)} MW installed</div></div></div>
    ${plantFactsList(p, game.config)}</div>`;
}

function lobbyView(p) {
  return `<div class="panel"><h2>Welcome, ${esc(ownerName(game, me.owner))}! ${ico('🎉')}</h2>
      <p>You run a power plant. Each round you tell the market <b>at what price</b> you are willing to sell your electricity.
      Offers are sorted from cheapest to most expensive and accepted until demand is covered. Wait for the instructor to start.</p></div>
    ${plantCard(p)}`;
}

function renderBidView(p) {
  const { round } = game.meta;
  const c = game.config;
  const rd = game.rounds?.[roundKey(round)] || {};
  const a = rd.avail?.[p?.tech] ?? 1;
  const prev = rd.bids?.[me.owner]?.[p?.id];
  app.innerHTML = `<div class="inner">
    <form class="panel" id="bidform" novalidate>
      <h2>Round ${round}: what price do you offer?</h2>
      <ul class="bid-facts">
        <li><span>Demand this round: <b>${num(rd.demand)} MW</b></span></li>
        <li><span>${a < 1 ? `Weather: your plant can produce <b>${Math.round(a * 100)}%</b> of its capacity (${num(p.capacity * a)} MW).` : `Your plant can offer <b>${num(p.capacity)} MW</b>.`}</span></li>
        <li><span>${c.pricing === 'pab' ? 'If accepted you are paid <b>your own bid</b>.' : 'If accepted you are paid the <b>clearing price</b>, whatever you bid.'}</span></li>
      </ul>
      <div class="bidrow"><div class="icon" aria-hidden="true">${TECH[p.tech].icon}</div>
        <div><div class="nm">${esc(TECH[p.tech].label)}</div><div class="fx">${num(p.capacity)} MW</div></div>
        <label class="bid-label" for="bid">Your bid <span class="hint">(0 – ${num(c.priceCap)} €/MWh)</span></label>
        <div class="bid-input"><input id="bid" type="number" inputmode="decimal" step="0.1" min="0" max="${c.priceCap}" value="${prev ?? ''}"
          placeholder="0" aria-describedby="bidmsg" autocomplete="off"><span class="unit" aria-hidden="true">€/MWh</span></div></div>
      <div class="bidbar"><button class="big" type="submit">Submit bid</button><span id="bidmsg" class="small" aria-live="polite"></span></div>
    </form>
    ${plantCard(p)}</div>`;
  $('#bidform').onsubmit = async (e) => {
    e.preventDefault();
    if (game.meta.phase !== 'bidding' || game.meta.round !== round) return;
    const v = Number($('#bid').value);
    if ($('#bid').value.trim() === '' || !Number.isFinite(v) || v < 0 || v > c.priceCap) {
      $('#bidmsg').innerHTML = `<span class="neg">⚠ Enter a price between 0 and ${num(c.priceCap)} €/MWh.</span>`;
      $('#bid').setAttribute('aria-invalid', 'true');
      $('#bid').focus(); return;
    }
    $('#bid').removeAttribute('aria-invalid');
    const rk = roundKey(round);
    await store.update(gamePath, {
      [`rounds/${rk}/bids/${me.owner}`]: { [p.id]: Math.round(v * 10) / 10 },
      [`rounds/${rk}/submittedBy/${me.owner}`]: { name: ownerName(game, me.owner), at: Date.now() },
    });
    toast(`Bid of ${price(Math.round(v * 10) / 10)} submitted ✓`);
  };
}

/** Submission status, and the submitted bid in the field if it is still empty (e.g. after a reload). */
function syncBidForm(p) {
  const rd = game.rounds?.[roundKey(game.meta.round)] || {};
  const msg = $('#bidmsg');
  if (!msg) return;
  if (rd.submittedBy?.[me.owner]) {
    if (!msg.querySelector('.ok')) msg.innerHTML = '<span class="pill ok">✓ Submitted</span> <span class="muted">You can change it until bidding closes.</span>';
  }
  else if (!msg.querySelector('.neg') && !msg.querySelector('.wait')) msg.innerHTML = '<span class="muted wait">Not submitted yet.</span>';
  const inp = $('#bid');
  const current = rd.bids?.[me.owner]?.[p?.id];
  if (inp && inp.value === '' && current != null) inp.value = current;
}

// ---------------------------------------------------------------------------
// Results: what happened to your plant, and why.
// ---------------------------------------------------------------------------
function plantLesson(o, res) {
  const P = res.price;
  const margin = (P - o.mc) * o.available;
  if (o.bid == null) return P > o.mc ? `${ico('🚫')} You did not bid, so your plant was not offered. At ${price(P)} it would have earned ${eur(margin)}.` : `${ico('🚫')} You did not bid, so your plant was not offered.`;
  if (o.dispatched <= 0) {
    if (o.bid > P && o.mc < P) return `${ico('❌')} Your bid (${price(o.bid)}) was above the clearing price, so your plant was left out, although it only costs ${price(o.mc)}. You missed ${eur(margin)}.`;
    return `✓ Not dispatched. The price (${price(P)}) was below your marginal cost (${price(o.mc)}), so staying off was right.`;
  }
  const paid = res.pricing === 'pab' ? o.bid : P;
  if (paid < o.mc) return `${ico('⚠️')} Produced at a loss: you got ${price(paid)} but it costs ${price(o.mc)}. Never bid below your marginal cost.`;
  if (o.bid === P && o.bid > o.mc) return `${ico('🎯')} Your plant <b>set the price</b>, with a mark-up of ${price(o.bid - o.mc)}. A little higher and it would have been left out.`;
  if (o.dispatched < o.available - 0.5) return `${ico('◐')} Partly dispatched (${num(o.dispatched)} of ${num(o.available)} MW): your plant was the last one needed.`;
  return `✓ Dispatched: you earned ${price(paid - o.mc)} on every MWh.`;
}

/** Draw the chart at about the size it is shown, so its labels stay readable on a phone. */
function chartWidth() {
  const w = (app.clientWidth || 640) - 64;
  return Math.round(Math.max(340, Math.min(640, innerWidth >= 820 ? w * 0.6 : w)));
}

function resultView(p) {
  const done = cleared(game);
  const r = game.meta.phase === 'results' ? game.meta.round : done[done.length - 1];
  const rd = game.rounds?.[roundKey(r)];
  const res = rd?.result;
  if (!res) return `<div class="panel"><p class="muted">${game.meta.phase === 'finished' ? 'No rounds were played.' : 'Clearing the market…'}</p></div>${plantCard(p)}`;
  const mine = [...(res.offers || []), ...(res.notOffered || [])].find((o) => o.owner === me.owner);
  const names = Object.fromEntries(Object.keys(game.participants || {}).map((id) => [id, ownerName(game, id)]));
  const s = standings(game).find((x) => x.id === me.owner);
  const head = game.meta.phase === 'finished'
    ? `<h2>${s.rank === 1 ? '🏆 You won!' : `You finished #${s.rank}`} · total profit ${eur(s.profit)}</h2>`
    : `<h2>Round ${r}: your profit <span class="${(mine?.profit ?? 0) < 0 ? 'neg' : 'pos'}">${eur(mine?.profit ?? 0)}</span></h2>`;
  return `<div class="cols">
    <div class="panel">${head}
      <p class="small muted" style="margin:0 0 .3rem">Clearing price ${price(res.price)} · demand ${num(res.demand)} MW${res.unserved > 0 ? ` · <b class="neg">${num(res.unserved)} MW not covered → price cap</b>` : ''}</p>
      ${meritOrderChart(res, { names, highlight: me.owner, width: chartWidth() })}
      ${offersTable(game, res, me.owner)}
      ${availabilityKpis(rd) ? `<div class="kpis" style="margin-top:.5rem">${availabilityKpis(rd)}</div>` : ''}</div>
    <div>
      ${mine ? `<div class="panel"><h2>What happened to your plant</h2>
        <p style="margin:.2rem 0">Bid ${mine.bid == null ? '–' : price(mine.bid)} · dispatched ${num(mine.dispatched)} of ${num(mine.available)} MW</p>
        <div class="lesson">${plantLesson(mine, res)}</div>
        <p class="small muted" style="margin:.4rem 0 0">Profit = (price you received − marginal cost) × MWh for this one hour. Capex and opex are not included: they are paid in any case.</p></div>` : ''}
      <div class="panel"><h2>Ranking</h2>${leaderboardTable(game, me.owner)}</div>
    </div></div>
    ${plantCard(p)}`;
}
