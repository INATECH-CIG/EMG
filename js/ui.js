// Shared UI helpers.
import { TECH } from './market.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const num = (x, d = 0) => (x == null || Number.isNaN(x) ? '–' : (Number(x) + 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
export const price = (x) => (x == null ? '–' : `${num(x, Number.isInteger(x) ? 0 : 1)} €/MWh`);
/** Money in €, abbreviated: €850, €12k, €1.2M. */
export const eur = (x) => {
  if (x == null || Number.isNaN(x)) return '–';
  const a = Math.abs(x), s = x < 0 ? '−' : '';
  if (a >= 1e6) return `${s}€${num(a / 1e6, a >= 1e8 ? 0 : 1)}M`;
  if (a >= 1e3) return `${s}€${num(a / 1e3, a >= 1e4 ? 0 : 1)}k`;
  return `${s}€${num(a)}`;
};

/** Games from earlier versions (with a shop and investment) can't be played with this code. */
export function outdatedGameMessage(game) {
  if (game?.config?.version === 2) return '';
  return `<div class="card"><h2>This game was created with an older version</h2>
    <p>Game <b>${esc(game?.code ?? '')}</b> was made before the simplified version, so it can't be played here.
    Please ask your instructor for the code of a new game.</p>
    <p class="small muted">Instructor: create a new game on <a href="host.html" onclick="localStorage.removeItem('mog_host_last')">host.html</a>.
    If you just updated the site, reload with Ctrl+F5 first.</p></div>`;
}

export const roundKey = (r) => `r${r}`;
export const values = (o) => (o ? Object.values(o) : []);

export const plantOf = (game, owner) => values(game.plants).find((p) => p.owner === owner) || null;
export const ownerName = (game, id) => game.participants?.[id]?.name ?? id;
export const owners = (game) => Object.keys(game.participants || {});

/** Rounds that have been cleared so far. */
export function cleared(game) {
  const out = [];
  for (let r = 1; r <= (game.meta?.round || 0); r++) if (game.rounds?.[roundKey(r)]?.result) out.push(r);
  return out;
}

/** Total profit per player over all cleared rounds, best first. */
export function standings(game) {
  const rows = {};
  for (const id of owners(game)) rows[id] = { id, name: ownerName(game, id), plant: plantOf(game, id), profit: 0, rounds: {} };
  for (const r of cleared(game)) {
    for (const [id, v] of Object.entries(game.rounds[roundKey(r)].result.perOwner || {})) {
      if (!rows[id]) continue;
      rows[id].profit += v.profit;
      rows[id].rounds[r] = v.profit;
    }
  }
  const list = Object.values(rows).sort((a, b) => b.profit - a.profit);
  list.forEach((row, i) => { row.rank = i > 0 && row.profit === list[i - 1].profit ? list[i - 1].rank : i + 1; });
  return list;
}

export function techBadge(tech) {
  const t = TECH[tech];
  return `<span class="tech"><i style="background:${t.color}"></i>${esc(t.label)}</span>`;
}

export function leaderboardTable(game, highlight) {
  const list = standings(game);
  return `<div class="scroll"><table class="tbl"><caption class="sr-only">Ranking by total profit</caption><thead><tr><th scope="col">#</th><th scope="col">Player</th><th scope="col">Plant</th><th scope="col" class="n">Total profit</th></tr></thead><tbody>
    ${list.map((r) => `<tr class="${r.id === highlight ? 'me' : ''}"><td>${r.rank}</td><td>${esc(r.name)}${r.id === highlight ? ' <span class="sr-only">(you)</span>' : ''}</td>
      <td>${r.plant ? techBadge(r.plant.tech) : ''}</td><td class="n strong ${r.profit < 0 ? 'neg' : ''}">${eur(r.profit)}</td></tr>`).join('')}
    </tbody></table></div>`;
}

/**
 * Text size for the room (projector page, and the host page in one-screen mode).
 * Buttons with data-scale="-10" / "10" change it; elements with class scale-val show it.
 * Remembered in this browser. textScale(false) puts the page back to normal size.
 */
const SCALE_KEY = 'mog_screen_scale';
let scaleOn = false;
const scaleNow = () => Math.min(200, Math.max(70, +localStorage.getItem(SCALE_KEY) || 100));
function applyScale() {
  const v = scaleNow();
  document.documentElement.style.fontSize = scaleOn ? `${v}%` : '';
  document.querySelectorAll('.scale-val').forEach((o) => { o.textContent = `${v}%`; });
}
export function textScale(on = true) {
  scaleOn = on;
  if (!textScale.bound) {
    textScale.bound = true;
    document.addEventListener('click', (e) => {
      const b = e.target.closest?.('[data-scale]');
      if (!b) return;
      localStorage.setItem(SCALE_KEY, Math.min(200, Math.max(70, scaleNow() + Number(b.dataset.scale))));
      applyScale();
    });
  }
  applyScale();
}
export const scaleControls = () => `<span class="scale-ctl" role="group" aria-label="Text size">
  <button type="button" class="icon-btn" data-scale="-10" aria-label="Smaller text">A−</button>
  <output class="scale-val" aria-live="polite">100%</output>
  <button type="button" class="icon-btn" data-scale="10" aria-label="Larger text">A+</button></span>`;

/** Decorative emoji: hidden from screen readers (the text label next to it says the same). */
export const ico = (e) => `<span class="ico" aria-hidden="true">${e}</span>`;

/**
 * Screen reader announcement (polite). Used for things that change without the user
 * doing anything, such as "Round 2: bidding is open", and for confirmations.
 */
export function announce(msg) {
  let el = document.getElementById('announcer');
  if (!el) {
    el = document.createElement('div');
    el.id = 'announcer';
    el.className = 'sr-only';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  el.textContent = '';
  setTimeout(() => { el.textContent = msg; }, 60);
}

/**
 * Tooltips for any element with a data-tip attribute inside root:
 * on mouse hover, on tap (phones and tablets), and on keyboard focus.
 */
export function attachTooltips(root) {
  let tip = $('#tooltip');
  if (!tip) { tip = document.createElement('div'); tip.id = 'tooltip'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip); }
  const hide = () => { tip.style.display = 'none'; };
  const place = (t, x0, y0) => {
    tip.innerHTML = t.dataset.tip;
    tip.style.display = 'block';
    const pad = 14, w = tip.offsetWidth, h = tip.offsetHeight;
    let x = x0 + pad, y = y0 + pad;
    if (x + w > innerWidth - 8) x = Math.max(8, x0 - w - pad);
    if (y + h > innerHeight - 8) y = Math.max(8, y0 - h - pad);
    tip.style.left = `${x}px`; tip.style.top = `${y}px`;
  };
  const at = (e) => {
    const t = e.target.closest?.('[data-tip]');
    if (!t || !root.contains(t)) { hide(); return; }
    place(t, e.clientX, e.clientY);
  };
  root.addEventListener('mousemove', at);
  root.addEventListener('click', at);
  root.addEventListener('mouseleave', hide);
  root.addEventListener('focusin', (e) => {
    const t = e.target.closest?.('[data-tip]');
    if (!t) { hide(); return; }
    const r = t.getBoundingClientRect();
    place(t, r.left + r.width / 2, r.top);
  });
  root.addEventListener('focusout', hide);
  document.addEventListener('scroll', hide, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
}

export function download(filename, text, type = 'text/csv') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** One row per plant per round: ready for pandas.read_csv(). */
export function resultsCsv(game) {
  const head = ['game', 'round', 'participant', 'plant_id', 'plant_name', 'technology', 'capacity_mw', 'available_mw',
    'marginal_cost_eur_mwh', 'bid_eur_mwh', 'dispatched_mw', 'clearing_price_eur_mwh', 'demand_mw', 'revenue_eur', 'cost_eur', 'profit_eur'];
  const lines = [head.join(',')];
  const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
  for (const r of cleared(game)) {
    const res = game.rounds[roundKey(r)].result;
    for (const o of [...(res.offers || []), ...(res.notOffered || [])]) {
      lines.push([game.code, r, q(ownerName(game, o.owner)), o.id, q(o.name), o.tech, o.capacity, o.available ?? o.capacity,
        o.mc, o.bid ?? '', o.dispatched, res.price, res.demand, o.revenue, o.cost, o.profit].join(','));
    }
  }
  return lines.join('\n');
}
