// HTML building blocks shared by the host, projector and player pages.
import { TECH, TECH_ORDER, FACTS, shownFacts, extraFields } from './market.js';
import { meritOrderChart } from './charts.js';
import { esc, num, eur, price, roundKey, values, ownerName, techBadge, ico, standings, cleared, leaderboardTable } from './ui.js';

export const PHASE_LABEL = {
  lobby: 'Lobby: players joining',
  bidding: 'Bidding',
  results: 'Results',
  finished: 'Game over',
};

/** Where the game stands: Lobby · Round 1 · … · Game over. Text and ✓ marks, not only colour. */
export function progressSteps(game) {
  const { phase, round } = game.meta;
  const n = game.config.rounds;
  const steps = [{ label: 'Lobby', state: phase === 'lobby' ? 'now' : 'done' }];
  for (let r = 1; r <= n; r++) {
    let state = 'todo';
    if (r < round || (phase === 'finished' && r <= round)) state = 'done';
    else if (r === round && phase !== 'lobby') state = 'now';
    if (phase === 'finished' && r > round) state = 'skipped';  // the host ended the game early
    steps.push({ label: `Round ${r}`, state, sub: r === round && phase !== 'finished' ? (phase === 'bidding' ? 'bidding' : 'results') : '' });
  }
  steps.push({ label: 'Game over', state: phase === 'finished' ? 'now' : 'todo' });
  return `<ol class="progress" aria-label="Game progress">${steps.filter((s) => s.state !== 'skipped').map((s) =>
    `<li class="${s.state === 'done' ? 'done' : ''}"${s.state === 'now' ? ' aria-current="step"' : ''}>${esc(s.label)}${s.sub ? `: ${esc(s.sub)}` : ''}${s.state === 'done' ? '<span class="sr-only"> (done)</span>' : ''}</li>`).join('')}</ol>`;
}

export const joinUrl = (code) => new URL(`play.html?game=${code}`, location.href).href;

export function qrSvg(url) {
  if (!window.qrcode) return '';
  const q = window.qrcode(0, 'M');
  q.addData(url);
  q.make();
  return q.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
}

export function joinCard(game, big = true) {
  const url = joinUrl(game.code);
  const n = values(game.participants).filter((p) => !p.ai).length;
  if (!big) return `<p class="muted small">Join: <a href="${esc(url)}" target="_blank">${esc(url)}</a> · code <b>${esc(game.code)}</b> · ${n} joined</p>`;
  return `<section class="card join-card" aria-label="How to join">
    <div><h2>Join on your phone or laptop</h2><p class="muted" style="margin:0">Game code</p><div class="code" aria-label="Game code ${esc(game.code.split('').join(' '))}">${esc(game.code)}</div>
      <p style="margin-top:.5rem"><a href="${esc(url)}" target="_blank" rel="noopener">${esc(url)}</a></p><p class="muted">${n} joined</p></div>
    <div class="qr" role="img" aria-label="QR code for the join link">${qrSvg(url)}</div></section>`;
}

/** Players and the plant each one got. */
export function lobbyList(game) {
  const list = Object.entries(game.participants || {});
  const plantOwner = Object.fromEntries(values(game.plants).map((p) => [p.owner, p]));
  return `<div class="card"><h2>Players (${list.length})</h2>${list.length ? `<div class="scroll"><table class="tbl"><caption class="sr-only">Players and their plants</caption><tbody>${list.map(([id, p]) =>
    `<tr><td class="strong">${esc(p.name)}</td><td>${plantOwner[id] ? `${ico(TECH[plantOwner[id].tech].icon)} ${esc(TECH[plantOwner[id].tech].label)} · ${num(plantOwner[id].capacity)} MW` : ''}</td>
      <td class="muted">${p.ai ? 'computer player' : ''}</td></tr>`).join('')}</tbody></table></div>`
    : '<p class="muted">Waiting for players to join…</p>'}</div>`;
}

/** Weather: availability of the variable technologies this round. */
export function availabilityKpis(rd) {
  if (!rd?.avail) return '';
  return TECH_ORDER.filter((t) => rd.avail[t] != null && rd.avail[t] < 1).map((t) =>
    `<div class="kpi"><div class="v">${Math.round(rd.avail[t] * 100)}%</div><div class="k">${esc(TECH[t].label)} available this round</div></div>`).join('');
}

/** The numbers a player sees about their plant: the facts the host chose, then the host's extra fields. */
export function plantFactsList(p, config) {
  const M = (x) => `${num(x / 1e6, x >= 1e7 ? 0 : 1)}`;
  const value = {
    mc: () => `${num(p.mc, 1)} <small>€/MWh</small>`,
    opex: () => `${M(p.opex)} <small>M€ / year</small>`,
    capex: () => `${M(p.capex)} <small>M€</small>`,
    lcoe: () => `${num(p.lcoe, 1)} <small>€/MWh</small>`,
  };
  const fact = (k, v, d) => `<div class="fact"><div class="k">${esc(k)}</div><div class="v">${v}</div>${d ? `<div class="d">${esc(d)}</div>` : ''}</div>`;
  const items = shownFacts(config).map((f) => fact(FACTS[f].label, value[f](), FACTS[f].desc));
  for (const x of extraFields(config)) {
    const v = p.extras?.[x.id];
    if (v == null) continue;
    items.push(fact(x.label, `${typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 4, useGrouping: Math.abs(v) >= 1e4 }) : esc(v)}${x.unit ? ` <small>${esc(x.unit)}</small>` : ''}`, x.desc));
  }
  return items.length ? `<div class="facts4">${items.join('')}</div>` : '';
}

/** Every offer of a round as a table: the text alternative to the merit-order chart. */
export function offersTable(game, res, highlight = null) {
  const names = Object.fromEntries(Object.keys(game.participants || {}).map((id) => [id, ownerName(game, id)]));
  const rows = [...(res.offers || []), ...(res.notOffered || [])];
  return `<details style="margin-top:.75rem"><summary>Table of all offers</summary><div class="scroll" tabindex="0" role="region" aria-label="Table of all offers"><table class="tbl"><thead><tr>
      <th scope="col">Player</th><th scope="col">Technology</th><th scope="col" class="n">Available</th><th scope="col" class="n">Marginal cost</th><th scope="col" class="n">Bid</th><th scope="col" class="n">Dispatched</th><th scope="col" class="n">Profit</th></tr></thead><tbody>
      ${rows.map((o) => `<tr class="${highlight && o.owner === highlight ? 'me' : ''}"><td>${esc(names[o.owner] ?? o.owner)}${highlight && o.owner === highlight ? ' <span class="sr-only">(you)</span>' : ''}</td><td>${techBadge(o.tech)}</td><td class="n">${num(o.available ?? o.capacity)} MW</td>
        <td class="n">${price(o.mc)}</td><td class="n">${o.bid == null ? 'no bid' : price(o.bid)}</td>
        <td class="n">${num(o.dispatched)} MW</td><td class="n ${o.profit < 0 ? 'neg' : ''}">${eur(o.profit)}</td></tr>`).join('')}
    </tbody></table></div></details>`;
}

/** Merit order, KPIs and (optionally) the full offer table for a cleared round. */
export function resultsCard(game, r, { table = false, highlight = null, width } = {}) {
  const rd = game.rounds[roundKey(r)];
  const res = rd.result;
  const offers = res.offers || [];
  const marginal = [...offers].reverse().find((o) => o.dispatched > 0);
  const names = Object.fromEntries(Object.keys(game.participants || {}).map((id) => [id, ownerName(game, id)]));
  return `<div class="card">
    <h2>Round ${r}: market result</h2>
    <div class="kpis">
      <div class="kpi"><div class="v">${price(res.price)}</div><div class="k">clearing price</div></div>
      <div class="kpi"><div class="v">${num(res.demand)} MW</div><div class="k">demand</div></div>
      <div class="kpi"><div class="v">${marginal ? esc(TECH[marginal.tech].label) : '–'}</div><div class="k">price-setting plant</div></div>
      ${availabilityKpis(rd)}
      ${res.unserved > 0 ? `<div class="kpi"><div class="v neg">${num(res.unserved)} MW</div><div class="k">demand not covered → price cap!</div></div>` : ''}
    </div>
    <div style="margin-top:1rem">${meritOrderChart(res, { names, highlight, width })}</div>
    ${table ? offersTable(game, res, highlight) : ''}</div>`;
}

/**
 * Everything the class sees, as a list of HTML blocks: used by the projector page
 * and by the host page in one-screen mode. Only public information.
 */
export function projectorParts(game) {
  const { phase, round } = game.meta;
  const rd = game.rounds?.[roundKey(round)] || {};
  const st = standings(game);
  const parts = [progressSteps(game), joinCard(game, phase === 'lobby')];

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
    parts.push(`<div class="card"><h1>Round ${round}: submit your bid ${ico('📈')}</h1><div class="kpis">
      <div class="kpi"><div class="v">${num(rd.demand)} MW</div><div class="k">demand this round</div></div>
      ${availabilityKpis(rd)}
      <div class="kpi"><div class="v">${Object.keys(bids).length} / ${st.length}</div><div class="k">bids submitted</div></div></div>
      <h2 style="margin-top:1.5rem">Who has bid</h2><ul class="members">${st.map((f) =>
        `<li class="${bids[f.id] ? 'done' : ''}">${bids[f.id] ? '✓ ' : ''}${esc(f.name)}<span class="sr-only">${bids[f.id] ? ': bid submitted' : ': waiting'}</span></li>`).join('')}</ul></div>`);
  }
  if (phase === 'results' || phase === 'finished') {
    const r = phase === 'results' ? round : cleared(game).slice(-1)[0];
    if (phase === 'finished') {
      parts.push(`<div class="card"><h1>${ico('🏆')} Final ranking</h1><div class="kpis">${st.slice(0, 3).map((f, i) =>
        `<div class="kpi"><div class="v">${ico(['🥇', '🥈', '🥉'][i])}<span class="sr-only">Place ${i + 1}: </span> ${esc(f.name)}</div><div class="k">total profit ${esc(eur(f.profit))}</div></div>`).join('')}</div></div>`);
    }
    if (r) parts.push(resultsCard(game, r, {}));
    parts.push(`<div class="card"><h2>Ranking</h2><div class="scroll">${leaderboardTable(game)}</div></div>`);
  }
  return parts;
}
