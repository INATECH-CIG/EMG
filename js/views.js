// HTML building blocks shared by the host, projector and player pages.
import { TECH, TECH_ORDER, FACTS, shownFacts, extraFields } from './market.js';
import { meritOrderChart } from './charts.js';
import { esc, num, eur, price, roundKey, values, ownerName, techBadge } from './ui.js';

export const PHASE_LABEL = {
  lobby: 'Lobby: players joining',
  bidding: 'Bidding',
  results: 'Results',
  finished: 'Game over',
};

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
  return `<div class="card row" style="justify-content:space-between">
    <div><h3>Join on your phone or laptop</h3><div class="code">${esc(game.code)}</div>
      <p><a href="${esc(url)}" target="_blank">${esc(url)}</a></p><p class="muted">${n} joined</p></div>
    <div class="qr">${qrSvg(url)}</div></div>`;
}

/** Players and the plant each one got. */
export function lobbyList(game) {
  const list = Object.entries(game.participants || {});
  const plantOwner = Object.fromEntries(values(game.plants).map((p) => [p.owner, p]));
  return `<div class="card"><h2>Players (${list.length})</h2>${list.length ? `<table class="tbl"><tbody>${list.map(([id, p]) =>
    `<tr><td class="strong">${esc(p.name)}</td><td>${plantOwner[id] ? `${TECH[plantOwner[id].tech].icon} ${esc(TECH[plantOwner[id].tech].label)} · ${num(plantOwner[id].capacity)} MW` : ''}</td>
      <td class="muted">${p.ai ? 'computer player' : ''}</td></tr>`).join('')}</tbody></table>`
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
    items.push(fact(x.label, `${typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 4 }) : esc(v)}${x.unit ? ` <small>${esc(x.unit)}</small>` : ''}`, x.desc));
  }
  return items.length ? `<div class="facts4">${items.join('')}</div>` : '';
}

/** Merit order, KPIs and (optionally) the full offer table for a cleared round. */
export function resultsCard(game, r, { table = false, highlight = null, width } = {}) {
  const rd = game.rounds[roundKey(r)];
  const res = rd.result;
  const offers = res.offers || [];
  const marginal = [...offers].reverse().find((o) => o.dispatched > 0);
  const names = Object.fromEntries(Object.keys(game.participants || {}).map((id) => [id, ownerName(game, id)]));
  const rows = [...offers, ...(res.notOffered || [])];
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
    ${table ? `<details style="margin-top:.75rem"><summary>Table of all offers</summary><div class="scroll"><table class="tbl"><thead><tr>
      <th>Player</th><th>Technology</th><th class="n">Available</th><th class="n">Marginal cost</th><th class="n">Bid</th><th class="n">Dispatched</th><th class="n">Profit</th></tr></thead><tbody>
      ${rows.map((o) => `<tr><td>${esc(names[o.owner] ?? o.owner)}</td><td>${techBadge(o.tech)}</td><td class="n">${num(o.available ?? o.capacity)} MW</td>
        <td class="n">${price(o.mc)}</td><td class="n">${o.bid == null ? 'no bid' : price(o.bid)}</td>
        <td class="n">${num(o.dispatched)} MW</td><td class="n ${o.profit < 0 ? 'neg' : ''}">${eur(o.profit)}</td></tr>`).join('')}
    </tbody></table></div></details>` : ''}</div>`;
}
