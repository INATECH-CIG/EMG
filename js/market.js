// Market logic: power plant types, their costs, and market clearing.
// Pure functions only (no DOM, no storage) so it is easy to read in class.
import { PYPSA, PYPSA_YEARS, PYPSA_META, PYPSA_SOURCES } from './techdata.js';

// Colours are listed in merit-order sequence and were checked for
// colour-blind separation between neighbours.
export const TECH = {
  solar:   { label: 'Solar PV',          short: 'Solar',   icon: '☀️', color: '#E3A008' },
  wind:    { label: 'Wind',              short: 'Wind',    icon: '🌬️', color: '#2F86D6' },
  nuclear: { label: 'Nuclear',           short: 'Nuclear', icon: '⚛️', color: '#C455A8' },
  lignite: { label: 'Lignite',           short: 'Lignite', icon: '🟫', color: '#A85C1A' },
  coal:    { label: 'Hard coal',         short: 'Coal',    icon: '🏭', color: '#0E9080' },
  ccgt:    { label: 'Gas (CCGT)',        short: 'CCGT',    icon: '🔥', color: '#F28E2B' },
  ocgt:    { label: 'Gas peaker (OCGT)', short: 'OCGT',    icon: '⚡', color: '#C93A3A' },
};
export const TECH_ORDER = ['solar', 'wind', 'nuclear', 'lignite', 'coal', 'ccgt', 'ocgt'];

export const CO2_PRICE = 30;      // €/t, part of every fossil plant's marginal cost
export const PRICE_CAP = 300;     // €/MWh, highest allowed bid and the price when demand cannot be covered
export const DISCOUNT_RATE = 0.07;
export const LIFETIME = 25;       // years

/**
 * One plant of each type is what a player can get. Per type:
 *   unit  : plant size (MW)
 *   capex : investment cost (€ per kW)
 *   fixed : fixed operation & maintenance, "opex" (€ per kW and year), paid whether or not the plant runs
 *   flh   : typical full-load hours per year (used for the LCOE)
 *   avail : share of the capacity that can produce in a round (wind and solar depend on the weather)
 *   fuel  : fuel price (€ per MWh of fuel)
 *   eff   : electrical efficiency
 *   ef    : emission factor of the fuel (t CO2 per MWh of fuel)
 *   vom   : variable operation & maintenance (€ per MWh of electricity)
 */
export const CATALOGUE = {
  solar:   { unit: 100, capex: 800,  fixed: 15, flh: 1000, avail: [0.15, 0.7], fuel: 0,   eff: 1,    ef: 0,    vom: 0 },
  wind:    { unit: 150, capex: 1500, fixed: 40, flh: 2500, avail: [0.2, 0.9],  fuel: 0,   eff: 1,    ef: 0,    vom: 0 },
  nuclear: { unit: 500, capex: 6000, fixed: 100, flh: 7500, avail: [1, 1],      fuel: 3.3, eff: 0.33, ef: 0,    vom: 0 },
  lignite: { unit: 400, capex: 1700, fixed: 40, flh: 6500, avail: [1, 1],      fuel: 4,   eff: 0.40, ef: 0.36, vom: 1 },
  coal:    { unit: 300, capex: 1500, fixed: 35, flh: 5500, avail: [1, 1],      fuel: 9,   eff: 0.42, ef: 0.34, vom: 2 },
  ccgt:    { unit: 250, capex: 800,  fixed: 20, flh: 4000, avail: [1, 1],      fuel: 33,  eff: 0.58, ef: 0.20, vom: 0 },
  ocgt:    { unit: 100, capex: 500,  fixed: 15, flh: 1000, avail: [1, 1],      fuel: 33,  eff: 0.38, ef: 0.20, vom: 3 },
};

/** Marginal cost in €/MWh of electricity: fuel ÷ efficiency + CO₂ price × emission factor ÷ efficiency + variable O&M. */
export function marginalCost(k, co2Price = CO2_PRICE) {
  const fuel = k.eff > 0 ? (k.fuel || 0) / k.eff : 0;
  const co2 = k.eff > 0 ? ((k.ef || 0) * co2Price) / k.eff : 0;
  return Math.round((fuel + co2 + (k.vom || 0)) * 10) / 10;
}

/** Annuity (capital recovery) factor: the share of the capex to pay back every year. */
export const annuity = (rate = DISCOUNT_RATE, life = LIFETIME) =>
  (rate === 0 ? 1 / life : (rate * (1 + rate) ** life) / ((1 + rate) ** life - 1));
const round1 = (x) => Math.round(x * 10) / 10;

/** LCOE (€/MWh): marginal cost plus the yearly capital and fixed costs spread over a typical year's energy. */
export function lcoe({ mc, capex, opex, capacity }, flh, life = LIFETIME, rate = DISCOUNT_RATE) {
  return round1(mc + (capex * annuity(rate, life) + opex) / (capacity * flh));
}

/**
 * Everything a player is told about their plant, for the default catalogue values.
 *   mc    : marginal cost (€/MWh): the cost of one more MWh. This is what matters for the bid.
 *   capex : investment (€), already spent
 *   opex  : fixed operating cost (€ per year), paid whether the plant runs or not
 *   lcoe  : levelised cost of electricity (€/MWh)
 */
export function plantFacts(tech) {
  const k = CATALOGUE[tech];
  const kw = k.unit * 1000;
  const f = { tech, capacity: k.unit, mc: marginalCost(k), capex: k.capex * kw, opex: k.fixed * kw, flh: k.flh };
  return { ...f, lcoe: lcoe(f, k.flh) };
}

// ---------------------------------------------------------------------------
// Where the numbers come from. A "data source" gives the engineering parameters
// of every technology; deriveFacts() turns them into the four numbers players see.
// ---------------------------------------------------------------------------

/** Data sources the host can start from: the game's own defaults, or PyPSA technology-data for a year. */
export const DATA_SOURCES = [
  { id: 'game', label: 'Game defaults', desc: 'Round, easy numbers. Merit order as in the textbook.' },
  ...PYPSA_YEARS.map((y) => ({ id: `pypsa-${y}`, label: `PyPSA ${y}`, year: y, desc: `PyPSA technology-data ${PYPSA_META.version}, cost assumptions for ${y}.` })),
];
export { PYPSA_META };

/**
 * Engineering parameters of one technology:
 *   unit MW, flh full-load hours per year, capex €/kW, fom % of capex per year, vom €/MWh_el,
 *   fuel €/MWh_th, eff efficiency (0–1), ef t CO₂ per MWh_th, life years.
 * Plant size and full-load hours are the game's in every source (PyPSA gives neither per plant).
 */
export function techParams(source, tech) {
  const k = CATALOGUE[tech];
  const base = { unit: k.unit, flh: k.flh };
  const year = DATA_SOURCES.find((d) => d.id === source)?.year;
  if (year) {
    const d = PYPSA[year][tech];
    return { ...base, capex: d.capex, fom: d.fom, vom: d.vom, fuel: d.fuel, eff: d.eff, ef: d.ef, life: d.life };
  }
  return { ...base, capex: k.capex, fom: (k.fixed / k.capex) * 100, vom: k.vom, fuel: k.fuel, eff: k.eff, ef: k.ef, life: LIFETIME };
}

/** Where a parameter comes from, for the host ("CCGT · investment · Danish Energy Agency"), or '' for the game defaults. */
export function paramSource(source, tech, key) {
  if (source === 'game') return '';
  if (key === 'unit' || key === 'flh') return 'Game default (not in PyPSA)';
  return PYPSA_SOURCES[tech]?.[key] ? `PyPSA: ${PYPSA_SOURCES[tech][key]}` : 'Not in PyPSA for this technology';
}

/**
 * The four numbers a player sees, built from engineering parameters, with every step kept
 * so the host can see how they come about.
 *   mc    = fuel ÷ eff + CO₂ price × ef ÷ eff + vom          (€/MWh)
 *   capex = capex €/kW × size                                (€)
 *   opex  = capex × fom %                                    (€/year)
 *   lcoe  = mc + (capex × annuity + opex) ÷ (size × flh)     (€/MWh)
 */
export function deriveFacts(p, { co2 = CO2_PRICE, rate = DISCOUNT_RATE } = {}) {
  const fuel = p.eff > 0 ? (p.fuel || 0) / p.eff : 0;
  const carbon = p.eff > 0 ? ((p.ef || 0) * co2) / p.eff : 0;
  const mc = round1(fuel + carbon + (p.vom || 0));
  const capex = p.capex * p.unit * 1000;
  const opex = (capex * p.fom) / 100;
  const f = { capacity: p.unit, mc, capex, opex };
  return { ...f, lcoe: lcoe(f, p.flh, p.life, rate), parts: { fuel, carbon, vom: p.vom || 0, annuity: annuity(rate, p.life) } };
}

// ---------------------------------------------------------------------------
// Host settings (advanced): which technologies, how many of each, value ranges,
// which facts players see, and extra fields. Stored in game.config.
// ---------------------------------------------------------------------------

/** The facts a player can be shown about their plant, in display order. */
export const FACTS = {
  mc:    { label: 'Marginal cost', unit: '€/MWh', desc: 'What one more MWh costs to produce (fuel, CO₂, variable upkeep).' },
  opex:  { label: 'Opex (fixed)',  unit: 'M€ / year', desc: 'Staff and upkeep. Paid even if the plant does not run.' },
  capex: { label: 'Capex',         unit: 'M€', desc: 'What it cost to build. Already spent.' },
  lcoe:  { label: 'LCOE',          unit: '€/MWh', desc: 'Average full cost per MWh over its life, including capex and opex.' },
};

/**
 * Default settings for one technology, from CATALOGUE. Ranges are [min, max] in the units the host sees:
 * capacity MW, mc €/MWh, opex M€/year, capex M€, avail % of capacity. count missing = no limit.
 */
export function defaultTechSettings(tech) {
  const f = plantFacts(tech);
  const k = CATALOGUE[tech];
  const fixed = (x) => [x, x];
  return {
    enabled: true,
    capacity: fixed(f.capacity),
    mc: fixed(f.mc),
    opex: fixed(round1(f.opex / 1e6)),
    capex: fixed(round1(f.capex / 1e6)),
    avail: [Math.round(k.avail[0] * 100), Math.round(k.avail[1] * 100)],
    flh: k.flh,
    life: LIFETIME,
  };
}

/** Settings per technology for a game (games without advanced settings use the defaults). */
export function techSettings(config, tech) {
  return config?.plants?.[tech] || defaultTechSettings(tech);
}
export const enabledTechs = (config) => TECH_ORDER.filter((t) => techSettings(config, t).enabled !== false);

/** Which facts players see (all of them unless the host turned some off). */
export function shownFacts(config) {
  return Object.keys(FACTS).filter((f) => config?.show?.[f] !== false);
}

/** Extra fields the host added, in order: [{id, label, unit, desc, values: {tech: text}}]. */
export const extraFields = (config) => (config?.extras ? Object.values(config.extras) : []).filter((x) => x && x.label);

const draw = ([lo, hi], rand, step) => {
  const v = lo === hi ? lo : lo + rand() * (hi - lo);
  return Math.round(v / step) * step;
};

/**
 * Value of an extra field for one plant. The host types one of
 *   "50"        a number, the same for every plant of this type
 *   "40-60"     a range: each plant draws its own value
 *   anything else, shown as text (e.g. "Germany", "built 1998")
 * Empty: not shown for this type.
 */
export function extraValue(text, rand = Math.random) {
  const t = String(text ?? '').trim();
  if (!t) return null;
  const n = String.raw`-?\d+(?:[.,]\d+)?`;
  const dec = (x) => (x.split(/[.,]/)[1] || '').length;
  const toNum = (x) => Number(x.replace(',', '.'));
  let m = t.match(new RegExp(`^(${n})$`));
  if (m) return toNum(m[1]);
  m = t.match(new RegExp(`^(${n})\\s*(?:-|–|to)\\s*(${n})$`));
  if (m) {
    let [lo, hi] = [toNum(m[1]), toNum(m[2])];
    if (lo > hi) [lo, hi] = [hi, lo];
    const d = Math.max(dec(m[1]), dec(m[2]));
    return Math.round((lo + rand() * (hi - lo)) * 10 ** d) / 10 ** d;
  }
  return t;
}

/** Build one plant of a technology, drawing every value from the host's ranges. */
export function makePlant(tech, config, rand = Math.random) {
  const s = techSettings(config, tech);
  const capacity = Math.max(1, draw(s.capacity, rand, 1));
  const f = {
    tech,
    capacity,
    mc: Math.max(0, round1(draw(s.mc, rand, 0.1))),
    opex: Math.max(0, round1(draw(s.opex, rand, 0.1))) * 1e6,
    capex: Math.max(0, round1(draw(s.capex, rand, 0.1))) * 1e6,
  };
  const extras = {};
  for (const x of extraFields(config)) {
    const v = extraValue(x.values?.[tech], rand);
    if (v !== null) extras[x.id] = v;
  }
  const lc = lcoe(f, s.flh || CATALOGUE[tech].flh, s.life || LIFETIME, config?.rate ?? DISCOUNT_RATE);
  return { ...f, lcoe: lc, ...(Object.keys(extras).length ? { extras } : {}) };
}

/**
 * How many plants of each type there are and how many may still be handed out.
 * left is Infinity for types without a limit.
 */
export function plantSlots(existingPlants, config) {
  const out = {};
  for (const t of enabledTechs(config)) {
    const max = techSettings(config, t).count;
    const used = existingPlants.filter((p) => p.tech === t).length;
    out[t] = { used, max: max ?? null, left: max == null ? Infinity : Math.max(0, max - used) };
  }
  return out;
}

/**
 * A random plant for a new player, or null when every type has reached the host's limit.
 * Types that are still rare in the market are drawn first,
 * so a class gets a good mix of technologies instead of five wind farms.
 */
export function randomPlant(existingPlants, owner, config, rand = Math.random) {
  const slots = plantSlots(existingPlants, config);
  const open = Object.keys(slots).filter((t) => slots[t].left > 0);
  if (!open.length) return null;
  const fewest = Math.min(...open.map((t) => slots[t].used));
  const options = open.filter((t) => slots[t].used === fewest);
  const tech = options[Math.floor(rand() * options.length)];
  return { id: `p${owner}`, owner, name: TECH[tech].label, ...makePlant(tech, config, rand) };
}

/** Draw this round's availability for every technology in the game (only those with a range vary). */
export function drawAvailability(config, rand = Math.random) {
  const out = {};
  for (const tech of enabledTechs(config)) {
    const [lo, hi] = techSettings(config, tech).avail.map((x) => x / 100);
    out[tech] = lo === hi ? lo : Math.round((lo + rand() * (hi - lo)) * 100) / 100;
  }
  return out;
}

/** Suggested demand for round r: a share of all installed capacity, varying a little from round to round. */
const DEMAND_SHARE = [0.6, 0.7, 0.8, 0.65, 0.9];
export function defaultDemand(game, r) {
  const total = Object.values(game.plants || {}).reduce((s, p) => s + p.capacity, 0);
  const share = DEMAND_SHARE[(r - 1) % DEMAND_SHARE.length];
  return Math.max(10, Math.round((total * share) / 10) * 10);
}

/**
 * Clear the market for one hour.
 *
 * plants  : [{id, owner, tech, capacity, mc}]
 * bids    : {ownerId: {plantId: price}}
 * demand  : inelastic demand in MW
 * avail   : {tech: share of capacity available this round}
 * pricing : 'uniform' (pay-as-clear) or 'pab' (pay-as-bid)
 *
 * Offers are sorted by price (the merit order) and accepted until demand is
 * met. The last accepted offer sets the clearing price. Offers at exactly the
 * marginal price share the remaining demand pro rata. If supply is short,
 * the price goes to the price cap. Plants without a bid are not offered.
 */
export function clearMarket({ plants, bids, demand, avail = {}, priceCap = PRICE_CAP, pricing = 'uniform' }) {
  const offers = [];
  const notOffered = [];
  for (const p of plants) {
    const available = p.capacity * (avail[p.tech] ?? 1);
    const bid = bids?.[p.owner]?.[p.id];
    if (bid === undefined || bid === null || Number.isNaN(Number(bid))) { notOffered.push({ ...p, available }); continue; }
    if (available <= 0) { notOffered.push({ ...p, available, bid: Number(bid) }); continue; }
    offers.push({ ...p, available, bid: Number(bid) });
  }
  // Merit order; on equal prices the cheaper plant is drawn first in the chart.
  offers.sort((a, b) => a.bid - b.bid || a.mc - b.mc);

  let remaining = demand;
  let price = null;
  let i = 0;
  while (i < offers.length && remaining > 1e-9) {
    let j = i, groupCap = 0;
    while (j < offers.length && offers[j].bid === offers[i].bid) groupCap += offers[j++].available;
    const share = Math.min(1, remaining / groupCap);
    for (let k = i; k < j; k++) offers[k].dispatched = offers[k].available * share;
    remaining -= groupCap * share;
    price = offers[i].bid;
    i = j;
  }
  for (; i < offers.length; i++) offers[i].dispatched = 0;
  const unserved = Math.max(0, remaining);
  if (unserved > 1e-9) price = priceCap; // scarcity pricing
  if (price === null) price = 0;

  const perOwner = {};
  const all = [...offers, ...notOffered.map((p) => ({ ...p, bid: p.bid ?? null, dispatched: 0 }))];
  for (const o of all) {
    const paid = pricing === 'pab' ? o.bid : price;
    o.revenue = o.dispatched > 0 ? o.dispatched * paid : 0;
    o.cost = o.dispatched * o.mc;
    o.profit = o.revenue - o.cost;
    const r = (perOwner[o.owner] ||= { revenue: 0, cost: 0, profit: 0, dispatched: 0 });
    r.revenue += o.revenue; r.cost += o.cost; r.profit += o.profit; r.dispatched += o.dispatched;
  }
  const round2 = (x) => Math.round(x * 100) / 100;
  const clean = (o) => ({
    id: o.id, owner: o.owner, name: o.name, tech: o.tech, capacity: o.capacity, available: round2(o.available), mc: o.mc,
    bid: o.bid ?? null, dispatched: round2(o.dispatched),
    revenue: Math.round(o.revenue), cost: Math.round(o.cost), profit: Math.round(o.profit),
  });
  return {
    price,
    demand: round2(demand),
    unserved: round2(unserved),
    pricing,
    offers: offers.map(clean),
    notOffered: all.slice(offers.length).map(clean),
    perOwner: Object.fromEntries(Object.entries(perOwner).map(([k, v]) =>
      [k, { revenue: Math.round(v.revenue), cost: Math.round(v.cost), profit: Math.round(v.profit), dispatched: round2(v.dispatched) }])),
  };
}
