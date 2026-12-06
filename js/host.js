import { getStore, mode, GAME_MAX_AGE_H, rememberOwnGame, deleteGame, sweepOwnGames } from './store.js';
import { AI_STRATEGIES, MAX_AI, makeAi, aiBids } from './ai.js';
import {
  TECH, TECH_ORDER, FACTS, PRICE_CAP, CO2_PRICE, DISCOUNT_RATE, DATA_SOURCES, PYPSA_META, randomPlant, drawAvailability, clearMarket,
  defaultDemand, defaultTechSettings, plantSlots, techParams, paramSource, deriveFacts, lcoe, extraValue,
} from './market.js';
import {
  $, esc, num, eur, price, roundKey, values, plantOf, techBadge, attachTooltips, download, resultsCsv,
  standings, owners, cleared, outdatedGameMessage, ico, announce, textScale, scaleControls,
} from './ui.js';
import { PHASE_LABEL, joinCard, lobbyList, resultsCard, availabilityKpis, progressSteps, projectorParts, plantFactsList } from './views.js';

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
// Inputs of the "How?" calculator: [key, label, unit, help]
const CALC_INPUTS = [
  ['capex', 'Investment', '€/kW', 'Building cost per kW of capacity.'],
  ['fom', 'Fixed O&M', '% of investment / year', 'Staff, insurance, upkeep: paid every year.'],
  ['vom', 'Variable O&M', '€/MWh', 'Wear and consumables per MWh produced.'],
  ['fuel', 'Fuel price', '€/MWh of fuel', 'Price of the fuel energy (heat), not of the electricity.'],
  ['eff', 'Efficiency', '%', 'Share of the fuel energy that becomes electricity.'],
  ['ef', 'CO₂ intensity of the fuel', 't CO₂/MWh of fuel', 'CO₂ released per MWh of fuel burnt.'],
  ['unit', 'Plant size', 'MW', 'Capacity of one plant.'],
  ['flh', 'Full-load hours', 'h/year', 'Typical yearly running hours. Only used for the LCOE.'],
  ['life', 'Lifetime', 'years', 'Years over which the investment is paid back. Only used for the LCOE.'],
];
// Extra fields the host can add in one click, filled from the data per technology.
const DATA_EXTRAS = [
  { key: 'co2', label: 'CO₂ emissions', unit: 't/MWh', desc: 'CO₂ released per MWh of electricity.', d: 2, value: (p) => (p.eff > 0 ? p.ef / p.eff : 0) },
  { key: 'co2cost', label: 'CO₂ cost', unit: '€/MWh', desc: 'CO₂ price × emissions. Part of the marginal cost.', d: 1, value: (p, co2) => (p.eff > 0 ? (p.ef * co2) / p.eff : 0) },
  { key: 'fuel', label: 'Fuel cost', unit: '€/MWh', desc: 'Fuel price ÷ efficiency. Part of the marginal cost.', d: 1, value: (p) => (p.fuel > 0 && p.eff > 0 ? p.fuel / p.eff : null) },
  { key: 'eff', label: 'Efficiency', unit: '%', desc: 'Share of the fuel energy that becomes electricity.', d: 0, value: (p) => (p.fuel > 0 ? p.eff * 100 : null) },
  { key: 'life', label: 'Lifetime', unit: 'years', desc: 'Technical lifetime of the plant.', d: 0, value: (p) => p.life },
  { key: 'flh', label: 'Full-load hours', unit: 'h/year', desc: 'How many hours a year a plant like this typically runs at full power.', d: 0, value: (p) => p.flh },
];
let adv = null;
let calc = null;
let openField = '';   // the one field of step 3 that is unfolded ('' = none)
let pvTech = 'ccgt';  // technology shown in the student view preview
// One or two screens: a choice of this browser, not of the game.
const SCREENS_KEY = 'mog_host_screens';
let screens = localStorage.getItem(SCREENS_KEY) === 'one' ? 'one' : 'two';
let privOpen = false;
let deleted = false;  // set when the host deletes the game, so the page says so instead of "not found"

// ---------------------------------------------------------------------------
// Create game
// ---------------------------------------------------------------------------
function renderCreate() {
  const last = localStorage.getItem('mog_host_last');
  const screenChoice = (value, title, text) => `<label class="choice"><input type="radio" name="screens" value="${value}" ${screens === value ? 'checked' : ''}>
    <span><b>${title}</b><span class="hint">${text}</span></span></label>`;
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
          <input id="nai" type="number" inputmode="numeric" min="0" max="${MAX_AI}" value="5" aria-describedby="nai-help">
          <p class="field-help" id="nai-help">0 to ${MAX_AI}. You can add or remove them in the lobby.</p></div>
        <div><label for="aistrat">How computer players bid</label><select id="aistrat" aria-describedby="aistrat-help">
          <option value="competitive" selected>Competitive</option>
          <option value="mixed">Mixed</option>
          <option value="random">Random</option></select>
          <p class="field-help" id="aistrat-help">Competitive: ${esc(AI_STRATEGIES.competitive)}. Mixed: marginal cost and random, in turn. Random: ${esc(AI_STRATEGIES.random)}.</p></div>
      </div>
      <fieldset class="screens"><legend>How will you show the game?</legend>
        ${screenChoice('two', `${ico('💻')} + ${ico('📽️')} Two screens`, 'Your laptop shows the controls and the live bids. A second window on the projector shows only the public view. Windows + P → <i>Extend</i>, drag the window to the projector, press F11.')}
        ${screenChoice('one', `${ico('📽️')} One screen`, 'Everything on the screen the class sees, with your buttons in a small bar at the top. Live bids stay hidden unless you open them.')}
        <p class="field-help">You can switch at any time during the game.</p>
      </fieldset>
      <details class="adv" id="adv"><summary>Advanced settings <span class="hint">real cost data, technologies, value ranges, what players see, extra fields</span></summary>
        <div id="adv-body"></div></details>
      <p id="create-err" class="error" role="alert"></p>
      <div class="btn-row"><button class="big" type="submit">Create game</button></div>
    </form>
    <dialog id="calc" class="calc" aria-labelledby="calc-title"></dialog>`;
  adv = loadAdvanced();
  ensureDataExtras();
  renderAdvanced();
  $('#create').onsubmit = async (e) => {
    e.preventDefault();
    const settings = advancedConfig();
    if (typeof settings === 'string') { $('#adv').open = true; $('#create-err').textContent = settings; $('#create-err').scrollIntoView({ block: 'center' }); return; }
    $('#create-err').textContent = '';
    localStorage.setItem(ADV_KEY, JSON.stringify(adv));
    screens = $('#create input[name="screens"]:checked')?.value === 'one' ? 'one' : 'two';
    localStorage.setItem(SCREENS_KEY, screens);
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
    for (let i = 0; i < Math.min(MAX_AI, Math.max(0, Math.floor(+$('#nai').value) || 0)); i++) {
      const s = $('#aistrat').value === 'mixed' ? strategies[i % strategies.length] : $('#aistrat').value;
      const id = `ai${i + 1}`;
      const plant = randomPlant(Object.values(plants), id, config);
      if (!plant) { alert(`Only ${i} computer players were added: every technology has reached its maximum number of plants.`); break; }
      participants[id] = makeAi(i, s);
      plants[plant.id] = plant;
    }
    const createdAt = Date.now();
    rememberOwnGame(code, createdAt);
    await store.set(gamePath(), { code, config, participants, plants, meta: { phase: 'lobby', round: 0, createdAt } });
    history.replaceState(null, '', `host.html?game=${code}`);
    start();
  };
}

// ---------------------------------------------------------------------------
// Advanced settings. `adv` holds what the host typed (as text, so half-typed
// numbers survive); advancedConfig() turns it into game.config fields.
//   adv.plants : per technology the table row (ranges as text, count, enabled, flh, life)
//   adv.data   : the data set the table was filled from, the CO₂ price, discount rate,
//                spread, and per technology the engineering parameters behind the numbers
// ---------------------------------------------------------------------------

function defaultData() {
  return {
    source: 'game', co2: String(CO2_PRICE), rate: String(Math.round(DISCOUNT_RATE * 1000) / 10), spread: '0',
    applied: 'Game defaults', sig: `game|${CO2_PRICE}|${Math.round(DISCOUNT_RATE * 1000) / 10}|0`, edited: false,
    params: Object.fromEntries(TECH_ORDER.map((t) => [t, techParams('game', t)])),
  };
}

function defaultAdvanced() {
  const plants = {};
  for (const t of TECH_ORDER) {
    const d = defaultTechSettings(t);
    plants[t] = { enabled: true, count: '', flh: d.flh, life: d.life, ...Object.fromEntries(RANGES.map(([k]) => [k, d[k].map(String)])) };
  }
  return { plants, show: Object.fromEntries(Object.keys(FACTS).map((f) => [f, true])), extras: [], data: defaultData() };
}

/** The host's last advanced settings (kept in this browser), or the defaults. */
function loadAdvanced() {
  const d = defaultAdvanced();
  try {
    const saved = JSON.parse(localStorage.getItem(ADV_KEY) || 'null');
    if (!saved) return d;
    for (const t of TECH_ORDER) d.plants[t] = { ...d.plants[t], ...saved.plants?.[t] };
    const data = { ...d.data, ...saved.data, params: { ...d.data.params } };
    for (const t of TECH_ORDER) data.params[t] = { ...d.data.params[t], ...saved.data?.params?.[t] };
    return { plants: d.plants, show: { ...d.show, ...saved.show }, extras: Array.isArray(saved.extras) ? saved.extras : [], data };
  } catch { return d; }
}

const nf = (x, d = 1) => (Number.isFinite(x) ? x.toLocaleString('en-US', { maximumFractionDigits: d }) : '–');
const r1 = (x) => Math.round(x * 10) / 10;
const sourceLabel = (id) => DATA_SOURCES.find((s) => s.id === id)?.label ?? id;
const dataSig = (D) => [D.source, D.co2, D.rate, D.spread].map((x) => String(x).trim()).join('|');
const dataLabel = (D) => `${sourceLabel(D.source)} · CO₂ ${D.co2} €/t · discount rate ${D.rate} %${+D.spread ? ` · ±${D.spread} % spread` : ''}`;
const dataNums = () => ({ co2: Number(adv.data.co2), rate: Number(adv.data.rate) / 100, spread: Number(adv.data.spread) / 100 });

function renderAdvanced() {
  const body = $('#adv-body');
  const P = adv.plants;
  const D = adv.data;
  const rangeCells = (t) => RANGES.map(([k, label, unit]) => `<td>
      <span class="cell-label" aria-hidden="true">${esc(label)} <span class="unit">${esc(unit)}</span></span>
      <div class="range" role="group" aria-label="${esc(`${TECH[t].label}: ${label} in ${unit}`)}">
      <input type="number" inputmode="decimal" step="any" min="0" data-t="${t}" data-k="${k}" data-i="0" value="${esc(P[t][k][0])}" aria-label="${esc(`${TECH[t].label} ${label} minimum, ${unit}`)}">
      <span class="dash" aria-hidden="true">–</span>
      <input type="number" inputmode="decimal" step="any" min="0" data-t="${t}" data-k="${k}" data-i="1" value="${esc(P[t][k][1])}" aria-label="${esc(`${TECH[t].label} ${label} maximum, ${unit}`)}"></div></td>`).join('');
  body.innerHTML = `
    <h3><span class="stepnum" aria-hidden="true">1</span> Start from a data set</h3>
    <p class="small muted">Fills marginal cost, opex and capex of every technology in one click. Each number is calculated from engineering
      data (investment, fuel price, efficiency, CO₂…): click <b>How?</b> next to a technology to see and change that calculation.</p>
    <div class="data-bar">
      <div><label for="d-source">Data</label><select id="d-source" data-d="source" aria-describedby="d-help">
        ${DATA_SOURCES.map((s) => `<option value="${s.id}" ${D.source === s.id ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</select></div>
      <div><label for="d-co2">CO₂ price <span class="hint">€/t</span></label><input id="d-co2" data-d="co2" type="number" inputmode="decimal" min="0" step="any" value="${esc(D.co2)}" aria-describedby="d-help"></div>
      <div><label for="d-rate">Discount rate <span class="hint">%</span></label><input id="d-rate" data-d="rate" type="number" inputmode="decimal" min="0" max="30" step="any" value="${esc(D.rate)}" aria-describedby="d-help"></div>
      <div><label for="d-spread">Spread <span class="hint">± %</span></label><input id="d-spread" data-d="spread" type="number" inputmode="numeric" min="0" max="90" step="1" value="${esc(D.spread)}" aria-describedby="d-help"></div>
      <div class="data-go"><button type="button" id="d-apply"></button></div>
    </div>
    <p class="field-help" id="d-help"><span id="d-desc"></span>
      CO₂ price: the EU ETS price was about 65–90 €/t in 2023–2025. Discount rate: only changes the LCOE.
      Spread: <b>10</b> lets every plant draw its own costs within ±10 %, so two plants of the same type differ.</p>
    <p class="small prov" id="d-prov"></p>

    <h3><span class="stepnum" aria-hidden="true">2</span> Technologies</h3>
    <p class="small muted">Untick a technology to leave it out. <b>Max plants</b> limits how many players get that type (empty = no limit).
      Each value is a <b>min – max</b> range: every plant draws its own number in it. Use the same number twice for a fixed value.
      Availability below 100&nbsp;% is drawn again every round (the weather).</p>
    <div class="scroll adv-scroll"><table class="tbl adv-tbl"><caption class="sr-only">Technology settings</caption><thead><tr><th scope="col">Use</th><th scope="col">Technology</th><th scope="col">Max plants</th>
      ${RANGES.map(([, l, u]) => `<th scope="col">${esc(l)}<span class="unit">${esc(u)}, min – max</span></th>`).join('')}</tr></thead><tbody>
      ${TECH_ORDER.map((t) => `<tr class="${P[t].enabled ? '' : 'off'}">
        <td class="use"><label title="Use ${esc(TECH[t].label)}"><input type="checkbox" data-t="${t}" data-k="enabled" ${P[t].enabled ? 'checked' : ''} aria-label="Use ${esc(TECH[t].label)}"></label></td>
        <th scope="row" class="tname"><span class="tn">${ico(TECH[t].icon)} ${esc(TECH[t].label)}${P[t].enabled ? '' : '<span class="sr-only"> (not used)</span>'}</span>
          <button type="button" class="ghost how" data-calc="${t}" aria-label="How are the ${esc(TECH[t].label)} numbers calculated?" aria-haspopup="dialog">${ico('🧮')} How?</button></th>
        <td><span class="cell-label" aria-hidden="true">Max plants</span><input type="number" inputmode="numeric" min="0" step="1" class="count" data-t="${t}" data-k="count" value="${esc(P[t].count)}" placeholder="no limit" aria-label="${esc(`${TECH[t].label} maximum number of plants (empty = no limit)`)}"></td>
        ${rangeCells(t)}</tr>`).join('')}
    </tbody></table></div>
    <p class="small muted" id="adv-sum"></p>
    <div class="merit-wrap"><p class="small strong" id="mp-title">Merit order with these values <span class="muted">(cheapest marginal cost first)</span></p><div id="merit-prev"></div></div>

    <div class="players-see"><div class="ps-main">
    ${fieldsSection()}
    </div>
    <aside class="ps-preview" aria-labelledby="pv-title">
      <div class="row" style="justify-content:space-between;gap:var(--s2)"><p class="small strong" id="pv-title" style="margin:0">${ico('📱')} Student view preview</p>
        <select id="pv-tech" aria-label="Technology shown in the preview">${TECH_ORDER.filter((t) => P[t].enabled).map((t) =>
          `<option value="${t}" ${pvTech === t ? 'selected' : ''}>${esc(TECH[t].short)}</option>`).join('')}</select></div>
      <div class="pv-frame" id="pv-card" aria-live="polite"></div>
      <p class="hint small" style="margin:.4rem 0 0">Example plant: the middle of each range.</p>
    </aside></div>
    <div class="btn-row"><span class="spacer"></span><button type="button" class="ghost" id="advreset">Reset advanced settings to defaults</button></div>`;
  advSummary();
  dataStatus();
}

/** Live parts of the advanced section: summary line and merit-order preview. */
function advSummary() {
  const on = TECH_ORDER.filter((t) => adv.plants[t].enabled);
  const counts = on.map((t) => adv.plants[t].count);
  const total = counts.every((c) => String(c).trim() !== '') ? counts.reduce((s, c) => s + (+c || 0), 0) : null;
  $('#adv-sum').textContent = `${on.length} of ${TECH_ORDER.length} technologies in the game · `
    + (total == null ? 'no limit on the number of players' : `room for ${total} players (computer players included)`);
  const rows = on.map((t) => {
    const [a, b] = adv.plants[t].mc.map((v) => (String(v).trim() === '' ? NaN : Number(v)));
    const lo = Number.isFinite(a) ? a : b, hi = Number.isFinite(b) ? b : a;
    return { t, lo: Math.min(lo, hi), hi: Math.max(lo, hi) };
  }).filter((r) => Number.isFinite(r.lo)).sort((x, y) => (x.lo + x.hi) - (y.lo + y.hi));
  $('#merit-prev').innerHTML = `<ol class="merit-preview" aria-labelledby="mp-title">${rows.map((r) => `<li style="--c:${TECH[r.t].color}">
    <span class="nm">${ico(TECH[r.t].icon)} ${esc(TECH[r.t].short)}</span><span class="v">${r.lo === r.hi ? nf(r.lo) : `${nf(r.lo)}–${nf(r.hi)}`} <small>€/MWh</small></span></li>`).join('')}</ol>`;
  for (const k of Object.keys(FACTS)) { const el = $(`#sum-${k}`); if (el) el.innerHTML = fieldSummary(k); }
  const lv = $('#lcoe-vals');
  if (lv) {
    lv.innerHTML = `<div class="extra-vals">${on.map((t) => `<div><span class="lbl">${ico(TECH[t].icon)} ${esc(TECH[t].short)}</span>
      <div class="ro">${nf(previewPlant(t).lcoe)} <small>€/MWh</small></div></div>`).join('')}</div>`;
  }
  renderPreview();
}

/**
 * Step 3: every line of the student's plant card in one list. Each field has a tick box
 * (students see it) and folds open to set its value per technology. One field open at a time.
 *   basic     : marginal cost, opex, capex (same values as the table) and LCOE (calculated)
 *   from data : CO₂ emissions, efficiency… calculated from the data set
 *   your own  : fields the host adds
 */
function fieldsSection() {
  const P = adv.plants;
  const on = TECH_ORDER.filter((t) => P[t].enabled);
  const row = (key, checked, attr, label, body) => `<div class="field-row${checked ? '' : ' off'}">
    <label class="field-check"><input type="checkbox" ${attr} ${checked ? 'checked' : ''} aria-label="Students see: ${esc(label)}"></label>
    <details class="field" data-fk="${key}" ${openField === key ? 'open' : ''}><summary><span id="sum-${key}">${fieldSummary(key)}</span></summary>
      <div class="field-body">${body}</div></details></div>`;
  const rangeInputs = (k, unit) => `<div class="extra-vals wide">${on.map((t) => `<div><span class="lbl">${ico(TECH[t].icon)} ${esc(TECH[t].short)}</span>
    <div class="range" role="group" aria-label="${esc(`${TECH[t].label}: ${FACTS[k].label} in ${unit}`)}">
      <input type="number" inputmode="decimal" step="any" min="0" data-t="${t}" data-k="${k}" data-i="0" value="${esc(P[t][k][0])}" aria-label="${esc(`${TECH[t].label} ${FACTS[k].label} minimum`)}">
      <span class="dash" aria-hidden="true">–</span>
      <input type="number" inputmode="decimal" step="any" min="0" data-t="${t}" data-k="${k}" data-i="1" value="${esc(P[t][k][1])}" aria-label="${esc(`${TECH[t].label} ${FACTS[k].label} maximum`)}"></div></div>`).join('')}</div>`;
  const units = { mc: '€/MWh', opex: 'M€/year', capex: 'M€' };
  const basic = Object.keys(FACTS).map((k) => row(k, adv.show[k] !== false, `data-show="${k}"`, FACTS[k].label, k === 'lcoe'
    ? `<p class="small muted">${esc(FACTS.lcoe.desc)} Calculated from marginal cost, opex and capex: change those, or use 🧮 How? in the table.</p><div id="lcoe-vals"></div>`
    : `<p class="small muted">${esc(FACTS[k].desc)} Min – max in ${units[k]}, the same numbers as in the Technologies table.</p>${rangeInputs(k, units[k])}`)).join('');
  const extraBody = (x, i) => `<div class="form-grid">
      <div><label for="x${i}-label">Name</label><input id="x${i}-label" data-x="${i}" data-xk="label" value="${esc(x.label)}" maxlength="40" placeholder="e.g. Year built"></div>
      <div><label for="x${i}-unit">Unit <span class="hint">(optional)</span></label><input id="x${i}-unit" data-x="${i}" data-xk="unit" value="${esc(x.unit)}" maxlength="20" placeholder="e.g. t/MWh"></div>
      <div><label for="x${i}-desc">Explanation <span class="hint">(optional)</span></label><input id="x${i}-desc" data-x="${i}" data-xk="desc" value="${esc(x.desc)}" maxlength="140"></div>
    </div>
    <p class="small muted" style="margin:.25rem 0 0">${x.data
    ? 'Calculated from the data set. Filling the table again recalculates it (your own edits are then replaced).'
    : 'Per technology: a number (<code>50</code>), a range (<code>40-60</code>, each plant draws its own value) or any text.'} Empty = not shown for that technology.</p>
    <div class="extra-vals">${on.map((t) => `<div><label for="x${i}-${t}">${ico(TECH[t].icon)} ${esc(TECH[t].short)}</label>
      <input id="x${i}-${t}" data-x="${i}" data-xt="${t}" value="${esc(x.values?.[t] ?? '')}" maxlength="60"></div>`).join('')}</div>
    ${x.data ? '' : `<p style="margin:.75rem 0 0"><button type="button" class="danger" data-xdel="${i}">Remove field${x.label ? ` “${esc(x.label)}”` : ''}</button></p>`}`;
  const extraRow = (x, i) => row(`x${i}`, x.show !== false, `data-xshow="${i}"`, x.label || 'New field', extraBody(x, i));
  const fromData = adv.extras.map((x, i) => (x.data ? extraRow(x, i) : '')).join('');
  const own = adv.extras.map((x, i) => (x.data ? '' : extraRow(x, i))).join('');
  return `<h3><span class="stepnum" aria-hidden="true">3</span> The student's plant card</h3>
    <p class="small muted">Tick what students see. Click a field to set its value for each technology. Technology and capacity are always shown;
      you see everything on this page. Hiding the marginal cost makes bidding a guessing game: try it in a later game.</p>
    <div class="fields">
      <p class="field-group">Basic</p>${basic}
      <p class="field-group">From the data</p>${fromData}
      <p class="field-group">Your own</p>${own || '<p class="small muted" style="margin:0 0 var(--s2)">None yet, e.g. <i>Year built</i> or <i>Location</i>.</p>'}
    </div>
    <div class="btn-row" style="margin-top:var(--s2)"><button type="button" class="secondary" id="xadd">+ Add your own field</button></div>`;
}

/** One line for a folded field: name, unit, and its values across technologies or how many technologies have it. */
function fieldSummary(key) {
  const on = TECH_ORDER.filter((t) => adv.plants[t].enabled);
  if (FACTS[key]) {
    const unit = { mc: '€/MWh', opex: 'M€/year', capex: 'M€', lcoe: '€/MWh' }[key];
    const vals = key === 'lcoe'
      ? on.map((t) => previewPlant(t).lcoe)
      : on.flatMap((t) => adv.plants[t][key].map((v) => (String(v).trim() === '' ? NaN : Number(v)))).filter(Number.isFinite);
    const lo = Math.min(...vals), hi = Math.max(...vals);
    return `<b>${esc(FACTS[key].label)}</b> <span class="muted">(${unit})</span>`
      + (vals.length ? ` <span class="hint">· ${lo === hi ? nf(lo) : `${nf(lo)} to ${nf(hi)}`} across technologies</span>` : '');
  }
  const x = adv.extras[+key.slice(1)];
  const filled = on.filter((t) => String(x.values?.[t] ?? '').trim()).length;
  return `<b>${esc(x.label?.trim() || 'New field')}</b>${x.unit?.trim() ? ` <span class="muted">(${esc(x.unit.trim())})</span>` : ''}`
    + ` <span class="hint">· for ${filled} of ${on.length} technologies</span>`;
}

/** Example plant of a technology for the preview: the middle of each range. */
function previewPlant(t) {
  const a = adv.plants[t];
  const mid = (k) => {
    const [lo, hi] = a[k].map((v) => (String(v).trim() === '' ? NaN : Number(v)));
    const x = Number.isFinite(lo) && Number.isFinite(hi) ? (lo + hi) / 2 : (Number.isFinite(lo) ? lo : hi);
    return Number.isFinite(x) ? Math.max(0, x) : 0;
  };
  const f = { tech: t, capacity: Math.max(1, Math.round(mid('capacity'))), mc: r1(mid('mc')), opex: mid('opex') * 1e6, capex: mid('capex') * 1e6 };
  const rate = Number(adv.data.rate) / 100;
  return { ...f, lcoe: lcoe(f, +a.flh || 1000, +a.life || 25, Number.isFinite(rate) ? rate : DISCOUNT_RATE) };
}

/** Create the data fields that are not in the list yet (hidden), with values from the data set. */
function ensureDataExtras() {
  const { co2 } = dataNums();
  for (const def of DATA_EXTRAS) {
    if (adv.extras.some((x) => x.data === def.key)) continue;
    const x = { label: def.label, unit: def.unit, desc: def.desc, data: def.key, show: false, values: {} };
    for (const t of TECH_ORDER) {
      const v = def.value(adv.data.params[t], Number.isFinite(co2) ? co2 : CO2_PRICE);
      if (v != null && Number.isFinite(v)) x.values[t] = String(Math.round(v * 10 ** def.d) / 10 ** def.d);
    }
    adv.extras.push(x);
  }
  // Data fields first, in their usual order, then the host's own (keeps the plant card tidy).
  const rank = (x) => (x.data ? DATA_EXTRAS.findIndex((d) => d.key === x.data) : DATA_EXTRAS.length);
  adv.extras = adv.extras.map((x, i) => [x, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([x]) => x);
}

/**
 * Small preview of the student's plant card for one technology, with the facts the host shows
 * and the extra fields. Values are the middle of each range (ranges in extra fields too).
 */
function renderPreview() {
  const box = $('#pv-card');
  if (!box) return;
  const on = TECH_ORDER.filter((t) => adv.plants[t].enabled);
  if (!on.includes(pvTech)) pvTech = on[0];
  if (!pvTech) { box.innerHTML = '<p class="muted small">No technology in the game.</p>'; return; }
  const p = { ...previewPlant(pvTech), extras: {} };
  const shown = adv.extras.filter((x) => x.show !== false && String(x.label).trim());
  const extras = shown.map((x, i) => ({ id: `x${i + 1}`, label: x.label.trim(), unit: x.unit?.trim(), desc: x.desc?.trim() }));
  shown.forEach((x, i) => {
    const v = extraValue(x.values?.[pvTech], () => 0.5);
    if (v !== null) p.extras[`x${i + 1}`] = v;
  });
  const T = TECH[pvTech];
  const facts = plantFactsList(p, { show: adv.show, extras });
  box.innerHTML = `<div class="panel"><div class="plant-head"><div class="icon" style="background:${T.color}26" aria-hidden="true">${T.icon}</div>
    <div><div class="strong">Your power plant: ${esc(T.label)}</div><div class="muted small">${num(p.capacity)} MW installed</div></div></div>
    ${facts || '<p class="muted small" style="margin:0">Only technology and capacity are shown.</p>'}</div>`;
}

/** Fields of step 3 fold like an accordion: opening one closes the others, so the page stays short. */
document.addEventListener('toggle', (e) => {
  const d = e.target;
  if (!(d instanceof HTMLDetailsElement) || !d.matches('#adv-body details.field')) return;
  if (d.open) {
    openField = d.dataset.fk;
    document.querySelectorAll('#adv-body details.field[open]').forEach((o) => { if (o !== d) o.open = false; });
  } else if (openField === d.dataset.fk) openField = '';
}, true);

/** The "Fill table" button and the line saying where the table's numbers come from. */
function dataStatus() {
  const D = adv.data;
  const pending = dataSig(D) !== D.sig;
  const b = $('#d-apply');
  b.className = pending ? '' : 'secondary';
  b.textContent = pending ? 'Fill table' : 'Fill table again';
  $('#d-prov').innerHTML = `${pending ? `<span class="pill warn">Not applied yet</span> Press <b>Fill table</b> to use ${esc(sourceLabel(D.source))}. ` : ''}`
    + `Table now: <b>${esc(D.applied)}</b>${D.edited ? ' · <span class="muted">changed by hand since</span>' : ''}.`
    + ` <span class="muted">PyPSA data: <a href="${esc(PYPSA_META.url)}" target="_blank" rel="noopener">PyPSA technology-data</a> ${esc(PYPSA_META.version)} (${esc(PYPSA_META.license.split(' ')[0])}), ${esc(PYPSA_META.currency)}.</span>`;
  $('#d-desc').textContent = DATA_SOURCES.find((s) => s.id === D.source)?.desc ?? '';
}

/** Check the CO₂ price, discount rate and spread; returns an error message or ''. */
function dataError() {
  const { co2, rate, spread } = dataNums();
  if (String(adv.data.co2).trim() === '' || !Number.isFinite(co2) || co2 < 0) return 'Enter a CO₂ price of 0 €/t or more.';
  if (String(adv.data.rate).trim() === '' || !Number.isFinite(rate) || rate < 0 || rate > 0.3) return 'Enter a discount rate between 0 and 30 %.';
  if (!Number.isFinite(spread) || spread < 0 || spread > 0.9) return 'Enter a spread between 0 and 90 %.';
  return '';
}

/** Put the numbers derived from a technology's engineering parameters into its table row. */
function fillTech(t) {
  const { co2, rate, spread } = dataNums();
  const p = adv.data.params[t];
  const f = deriveFacts(p, { co2, rate });
  const rng = (v) => (spread ? [r1(v * (1 - spread)), r1(v * (1 + spread))] : [r1(v), r1(v)]).map(String);
  Object.assign(adv.plants[t], {
    capacity: [String(p.unit), String(p.unit)], mc: rng(f.mc), opex: rng(f.opex / 1e6), capex: rng(f.capex / 1e6), flh: p.flh, life: p.life,
  });
}

/** Refill the extra fields that came from the data (after the data or a calculation changed). */
function refreshDataExtras() {
  const { co2 } = dataNums();
  for (const x of adv.extras) {
    const def = DATA_EXTRAS.find((d) => d.key === x.data);
    if (!def) continue;
    x.values = {};
    for (const t of TECH_ORDER) {
      const v = def.value(adv.data.params[t], co2);
      if (v != null && Number.isFinite(v)) x.values[t] = String(Math.round(v * 10 ** def.d) / 10 ** def.d);
    }
  }
}

function applyData() {
  const err = dataError();
  if (err) { $('#create-err').textContent = err; $('#d-co2').focus(); return; }
  $('#create-err').textContent = '';
  if (adv.data.edited && !confirm('Replace the numbers you changed by hand in the table?')) return;
  for (const t of TECH_ORDER) { adv.data.params[t] = techParams(adv.data.source, t); fillTech(t); }
  refreshDataExtras();
  Object.assign(adv.data, { applied: dataLabel(adv.data), sig: dataSig(adv.data), edited: false });
  renderAdvanced();
  $('#d-apply').focus();
  announce(`Table filled from ${adv.data.applied}.`);
}

/** One handler for every input in the advanced section (event delegation, set up once). */
document.addEventListener('input', (e) => {
  const el = e.target;
  if (!adv) return;
  if (el.closest('#calc')) { calcInput(el); return; }
  if (!el.closest('#adv-body')) return;
  const { t, k, i, show, x, xk, xt, d, xshow } = el.dataset;
  if (t && k === 'enabled') {
    adv.plants[t].enabled = el.checked;
    renderAdvanced();
    $(`#adv-body input[data-t="${t}"][data-k="enabled"]`)?.focus();
    return;
  }
  if (el.id === 'pv-tech') { pvTech = el.value; renderPreview(); return; }
  if (d) { adv.data[d] = el.value; dataStatus(); return; }
  if (t && k === 'count') adv.plants[t].count = el.value;
  else if (t && k) {
    adv.plants[t][k][+i] = el.value;
    // The same value can be edited in the table and in step 3: keep both in step.
    document.querySelectorAll(`#adv-body input[data-t="${t}"][data-k="${k}"][data-i="${i}"]`).forEach((o) => { if (o !== el) o.value = el.value; });
    if (k !== 'avail' && !adv.data.edited) { adv.data.edited = true; dataStatus(); }
  } else if (show || xshow != null) {
    if (show) adv.show[show] = el.checked; else adv.extras[+xshow].show = el.checked;
    el.closest('.field-row')?.classList.toggle('off', !el.checked);
  }
  else if (x != null && xk) adv.extras[+x][xk] = el.value;
  else if (x != null && xt) { (adv.extras[+x].values ||= {})[xt] = el.value; pvTech = xt; const s = $('#pv-tech'); if (s) s.value = xt; }
  if (x != null) $(`#sum-x${x}`).innerHTML = fieldSummary(`x${x}`);
  advSummary();
});
document.addEventListener('click', (e) => {
  if (!adv) return;
  if (e.target.closest('#calc')) { calcClick(e); return; }
  if (!e.target.closest('#adv-body')) return;
  const b = e.target.closest('button');
  if (!b) return;
  let focus = null;
  if (b.id === 'd-apply') { applyData(); return; }
  if (b.dataset.calc) { openCalc(b.dataset.calc); return; }
  if (b.id === 'xadd') {
    adv.extras.push({ label: '', unit: '', desc: '', show: true, values: {} });
    openField = `x${adv.extras.length - 1}`;
    focus = `#x${adv.extras.length - 1}-label`;
  } else if (b.dataset.xdel != null) {
    const del = +b.dataset.xdel;
    adv.extras.splice(del, 1);
    const n = openField.startsWith('x') ? +openField.slice(1) : -1;
    openField = n === del ? '' : n > del ? `x${n - 1}` : openField;
    focus = '#xadd';
  } else if (b.id === 'advreset') {
    if (!confirm('Reset all advanced settings to the defaults?')) return;
    adv = defaultAdvanced(); ensureDataExtras(); openField = ''; focus = '#advreset';
  }
  else return;
  renderAdvanced();
  if (focus) $(focus)?.focus();
});

// ---------------------------------------------------------------------------
// "How?" calculator: shows how the four numbers of one technology are built
// from its engineering parameters, and lets the host change them.
// ---------------------------------------------------------------------------
const toInput = (k, v) => String(k === 'eff' ? Math.round(v * 100000) / 1000 : Math.round(v * 10000) / 10000);

function openCalc(t) {
  calc = { tech: t, p: Object.fromEntries(CALC_INPUTS.map(([k]) => [k, toInput(k, adv.data.params[t][k])])) };
  renderCalc();
  const dlg = $('#calc');
  if (!dlg.open) dlg.showModal();
  $('#calc input')?.focus();
}

/** The calculator's inputs as numbers (efficiency as a share), or an error message. */
function calcParams() {
  const p = {};
  for (const [k, label] of CALC_INPUTS) {
    const raw = String(calc.p[k]).trim();
    const v = Number(raw);
    if (raw === '' || !Number.isFinite(v) || v < 0) return `${label}: enter a number of 0 or more.`;
    p[k] = k === 'eff' ? v / 100 : v;
  }
  if (p.unit <= 0 || p.flh <= 0 || p.life <= 0) return 'Plant size, full-load hours and lifetime must be above 0.';
  if (p.flh > 8760) return 'Full-load hours: a year has 8760 hours.';
  if ((p.fuel > 0 || p.ef > 0) && (p.eff <= 0 || p.eff > 1)) return 'Efficiency: enter a value above 0 and up to 100 %.';
  return p;
}

function renderCalc() {
  const t = calc.tech;
  const D = adv.data;
  const src = D.source;
  $('#calc').innerHTML = `<form method="dialog" class="calc-form">
    <div class="calc-head"><h2 id="calc-title">${ico(TECH[t].icon)} ${esc(TECH[t].label)}: how the numbers are made</h2>
      <button type="button" class="icon-btn" data-cclose aria-label="Close">✕</button></div>
    <p class="small muted" style="margin-top:0">Data: <b>${esc(sourceLabel(src))}</b> · CO₂ price <b>${esc(D.co2)} €/t</b> · discount rate <b>${esc(D.rate)} %</b>
      (change these under “Start from a data set”). Change any input: the results update as you type.</p>
    <div class="calc-grid">
      <fieldset class="calc-in"><legend>Inputs</legend>
        ${CALC_INPUTS.map(([k, label, unit, help]) => {
          const s = paramSource(src, t, k);
          return `<div class="calc-field"><label for="c-${k}">${esc(label)} <span class="hint">${esc(unit)}</span></label>
          <input id="c-${k}" data-c="${k}" type="number" inputmode="decimal" step="any" min="0" value="${esc(calc.p[k])}" aria-describedby="c-${k}-h">
          <p class="field-help" id="c-${k}-h">${esc(help)}${s ? `<br><span class="src">${esc(s)}</span>` : ''}</p></div>`;
        }).join('')}
      </fieldset>
      <div class="calc-out" id="calc-out" aria-live="polite"></div>
    </div>
    <p class="error" id="calc-err" role="alert"></p>
    <div class="btn-row"><button type="button" class="ghost" data-creset>Back to ${esc(sourceLabel(src))} values</button><span class="spacer"></span>
      <button type="button" class="secondary" data-cclose>Cancel</button>
      <button type="button" data-cuse>Use these values${+D.spread ? ` (±${esc(D.spread)} %)` : ''}</button></div>
  </form>`;
  calcOut();
}

function calcOut() {
  const p = calcParams();
  const out = $('#calc-out');
  if (typeof p === 'string') { out.innerHTML = `<p class="neg">${esc(p)}</p>`; return; }
  const { co2, rate } = dataNums();
  const f = deriveFacts(p, { co2, rate });
  const { parts } = f;
  const now = adv.plants[calc.tech];
  const hidden = (k) => (adv.show[k] ? '' : ' <span class="pill">hidden from players</span>');
  const range = (k) => (now[k][0] === now[k][1] ? now[k][0] : `${now[k][0]}–${now[k][1]}`);
  const block = (k, title, value, unit, how) => `<div class="calc-res"><div class="k">${title}${hidden(k)}</div>
    <div class="v">${value} <small>${unit}</small></div><div class="how">${how}</div>${now[k] ? `<div class="now">In the table now: ${esc(range(k))} ${unit}</div>` : ''}</div>`;
  const M = (x) => nf(x / 1e6);
  out.innerHTML = `<h3 class="sr-only">Results</h3>
    ${block('mc', 'Marginal cost', nf(f.mc), '€/MWh', p.eff > 0 && (p.fuel > 0 || p.ef > 0)
      ? `fuel ${nf(p.fuel, 2)} ÷ ${nf(p.eff, 3)} = <b>${nf(parts.fuel)}</b><br>+ CO₂ ${nf(co2)} × ${nf(p.ef, 3)} ÷ ${nf(p.eff, 3)} = <b>${nf(parts.carbon)}</b><br>+ variable O&amp;M <b>${nf(parts.vom, 2)}</b>`
      : `No fuel and no CO₂: only variable O&amp;M <b>${nf(parts.vom, 2)}</b>`)}
    ${block('capex', 'Capex', M(f.capex), 'M€', `${nf(p.capex, 0)} €/kW × ${nf(p.unit, 0)} MW`)}
    ${block('opex', 'Opex (fixed)', M(f.opex), 'M€/year', `${M(f.capex)} M€ capex × ${nf(p.fom, 2)} %`)}
    ${block('lcoe', 'LCOE', nf(f.lcoe), '€/MWh', `${nf(f.mc)} + (${M(f.capex)} M€ × ${nf(parts.annuity * 100, 2)} % + ${M(f.opex)} M€) ÷ (${nf(p.unit, 0)} MW × ${nf(p.flh, 0)} h)<br><span class="muted">${nf(parts.annuity * 100, 2)} % = annuity for ${nf(p.life, 0)} years at ${nf(rate * 100)} %</span>`)}`;
}

function calcInput(el) {
  if (!calc || !el.dataset.c) return;
  calc.p[el.dataset.c] = el.value;
  calcOut();
}

function calcClick(e) {
  const b = e.target.closest('button');
  if (!b || !calc) return;
  const dlg = $('#calc');
  const t = calc.tech;
  if (b.dataset.cclose != null) { dlg.close(); return; }
  if (b.dataset.creset != null) {
    const src = techParams(adv.data.source, t);
    calc.p = Object.fromEntries(CALC_INPUTS.map(([k]) => [k, toInput(k, src[k])]));
    renderCalc();
    $('#calc input')?.focus();
    return;
  }
  if (b.dataset.cuse != null) {
    const p = calcParams();
    const err = typeof p === 'string' ? p : dataError();
    if (err) { $('#calc-err').textContent = err; return; }
    adv.data.params[t] = p;
    fillTech(t);
    refreshDataExtras();
    adv.data.edited = true;
    dlg.close();
    renderAdvanced();
    $(`#adv-body [data-calc="${t}"]`)?.focus();
    announce(`${TECH[t].label}: the calculated values are in the table.`);
  }
}

/** game.config fields from the advanced settings, or an error message for the host. */
function advancedConfig() {
  const err = dataError();
  if (err) return err;
  const plants = {};
  for (const t of TECH_ORDER) {
    const a = adv.plants[t];
    const def = defaultTechSettings(t);
    const out = { enabled: !!a.enabled, flh: +a.flh || def.flh, life: +a.life || def.life };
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
    .filter((x) => x.show !== false && String(x.label).trim())
    .map((x, i) => ({
      id: `x${i + 1}`,
      label: x.label.trim(),
      ...(x.unit?.trim() ? { unit: x.unit.trim() } : {}),
      ...(x.desc?.trim() ? { desc: x.desc.trim() } : {}),
      values: Object.fromEntries(TECH_ORDER.filter((t) => plants[t].enabled && String(x.values?.[t] ?? '').trim()).map((t) => [t, String(x.values[t]).trim()])),
    }));
  const { co2, rate } = dataNums();
  return {
    plants, show: { ...adv.show }, ...(extras.length ? { extras } : {}),
    rate, co2Price: co2, source: adv.data.applied + (adv.data.edited ? ' (changed by hand)' : ''),
  };
}

async function freeCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += letters[Math.floor(Math.random() * letters.length)];
    let meta;
    try { meta = await store.get(`games/${c}/meta`); } catch {
      // Locked: a game older than GAME_MAX_AGE_H nobody deleted yet. The rules allow deleting it; then the code is free.
      try { await store.set(`games/${c}`, null); return c; } catch { continue; }
    }
    if (!meta) return c;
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
    if (!g) {
      app.innerHTML = deleted
        ? `<div class="card"><h2>Game ${esc(code)} deleted</h2><p>All names, bids and results of this game were removed from the database.</p><p><a class="btn" href="host.html">Create a new game</a></p></div>`
        : `<div class="card"><h2>Game ${esc(code)} not found</h2><p>It may have been deleted: games are removed after class or ${GAME_MAX_AGE_H} hours after they start.</p><p><a href="host.html">Create a new game</a></p></div>`;
      return;
    }
    // A game opened on this host page belongs to this browser: remember it so it is deleted once it is old.
    if (g.meta?.createdAt) rememberOwnGame(code, g.meta.createdAt);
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
  const n = owners(game).filter((id) => game.participants[id].ai).length;
  if (n >= MAX_AI) { alert(`At most ${MAX_AI} computer players.`); return; }
  let k = n + 1;
  while (game.participants?.[`ai${k}`]) k++;
  const id = `ai${k}`;
  const plant = randomPlant(values(game.plants), id, game.config);
  if (!plant) { alert('No plant left: every technology has reached its maximum number of plants.'); return; }
  await store.update(gamePath(), {
    [`participants/${id}`]: makeAi(n, 'competitive'),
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
  const one = screens === 'one';
  const key = `${phase}|${round}|${screens}`;
  if (key !== controlsKey || !$('#controls')) {
    controlsKey = key;
    privOpen = false;
    // One screen: the class sees this page, so it looks like the projector page and the host's buttons sit in a bar on top.
    document.body.classList.toggle('projector', one);
    document.body.classList.toggle('one-screen', one);
    textScale(one);
    const switchBtn = `<button type="button" class="ghost" id="screens-switch">${one ? `${ico('💻')} Use two screens` : `${ico('📽️')} Use one screen`}</button>`;
    app.innerHTML = `${mode === 'local' ? localBanner() : ''}
      <h1 class="sr-only">Host game ${esc(code)}</h1>
      ${one
    ? `<div class="row toolbar compact-tools">${scaleControls()}<span class="spacer"></span>${switchBtn}</div>
      <section class="card next-step compact" id="controls" aria-labelledby="next-title"></section><div id="live"></div>`
    : `<div id="progress"></div>
      <div class="row toolbar"><a class="btn secondary" href="screen.html?game=${esc(code)}" target="_blank" rel="noopener">${ico('📽️')} Open projector screen<span class="sr-only"> (opens in a new window)</span></a>
        <span class="muted small" style="flex:1 1 280px">Show that window to the class. This page shows private data (live bids): keep it on your own screen.</span>${switchBtn}</div>
      <section class="card next-step" id="controls" aria-labelledby="next-title"></section><div id="join"></div><div id="live"></div>`}`;
    $('#screens-switch').onclick = () => {
      screens = one ? 'two' : 'one';
      localStorage.setItem(SCREENS_KEY, screens);
      render();
      $('#screens-switch')?.focus();
      announce(screens === 'one' ? 'One screen: this page is now the class view.' : 'Two screens: open the projector screen for the class.');
    };
    renderControls();
    if (phase !== 'lobby') announce(round ? `Round ${round}: ${PHASE_LABEL[phase]}` : PHASE_LABEL[phase]);
  }
  if (!one) {
    $('#progress').innerHTML = progressSteps(game);
    $('#join').innerHTML = joinCard(game, phase === 'lobby');
  }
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
      <button id="del" class="danger" aria-describedby="del-help">Delete game data</button>
      <a class="btn" href="host.html" onclick="localStorage.removeItem('mog_host_last')">New game</a></div>
      <p class="field-help" id="del-help">When you are done discussing: removes the players' names, bids and results from the database.
        Otherwise the game is locked after ${GAME_MAX_AGE_H} hours and deleted the next time you open the host page.</p>`;
    $('#csv').onclick = () => download(`merit_order_game_${code}.csv`, resultsCsv(game));
    $('#del').onclick = async () => {
      if (!confirm(`Delete game ${code} now?\n\nThis removes all names, bids and results from the database, and the students' and projector screens go blank. Download the CSV first if you need the results.`)) return;
      deleted = true;
      try { await deleteGame(store, code); announce(`Game ${code} deleted.`); } catch (e) { deleted = false; alert(e.message); }
    };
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

/**
 * One-screen mode: the class view, plus the host's private tools in a panel that
 * stays closed (and closes again at every phase change) so bids don't appear on the wall by accident.
 */
function renderOneScreen() {
  const { phase } = game.meta;
  const lobby = phase === 'lobby';
  const tools = lobby ? `${slotsCard()}${aiCard()}` : `${playersTable()}${phase === 'results' ? aiCard() : ''}`;
  const title = lobby ? `${ico('🛠️')} Host tools: computer players` : `${ico('🔒')} Host only: every plant, live bids and profits`;
  const warn = lobby ? '' : '<span class="hint">Everyone can see it when open</span>';
  $('#live').innerHTML = `${projectorParts(game).join('')}
    <details class="private" id="priv" ${privOpen ? 'open' : ''}><summary>${title} ${warn}</summary><div class="private-body">${tools}</div></details>`;
  $('#priv').ontoggle = () => { privOpen = $('#priv').open; };
}

function renderLive() {
  if (screens === 'one') { renderOneScreen(); return; }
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

// Start (at the end, so every constant above is defined).
// The instructor password is checked on index.html; js/hostlock.js in host.html's <head> sends locked browsers there.
// Data protection: delete this browser's own games that are older than GAME_MAX_AGE_H.
sweepOwnGames(store);
if (code) start(); else renderCreate();
