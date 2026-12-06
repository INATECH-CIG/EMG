// Computer-controlled players. They run in the host's browser and submit their bid
// as soon as bidding opens. Each AI owns one plant, like the students.
import { PRICE_CAP } from './market.js';
import { roundKey, values, owners } from './ui.js';

export const AI_NAMES = ['Volta Power', 'Ampère Energie', 'Watt & Co', 'Faraday Werke', 'Ohm Utilities', 'Joule Energy',
  'Kirchhoff Strom', 'Siemens Light', 'Hertz Generation', 'Coulomb Power'];

/** Most computer players a game can have. */
export const MAX_AI = 40;

export const AI_STRATEGIES = {
  competitive: 'bids its marginal cost',
  random: 'bids a random price',
};

/** New AI participant entry. */
export function makeAi(index, strategy) {
  return { name: `🤖 ${AI_NAMES[index % AI_NAMES.length]}${index >= AI_NAMES.length ? ` ${Math.floor(index / AI_NAMES.length) + 1}` : ''}`, ai: true, strategy };
}

/** Bids according to each AI player's strategy. Returns a database update. */
export function aiBids(game) {
  const rk = roundKey(game.meta.round);
  const upd = {};
  const clamp = (v) => Math.round(Math.min(PRICE_CAP, Math.max(0, v)) * 10) / 10;
  for (const id of owners(game).filter((o) => game.participants[o]?.ai)) {
    const strategy = game.participants[id].strategy || 'competitive';
    const bids = {};
    for (const p of values(game.plants).filter((x) => x.owner === id)) {
      // Random: anything from 0 up to about twice the marginal cost (at least 60 €/MWh wide).
      bids[p.id] = clamp(strategy === 'random' ? Math.random() * Math.max(2 * p.mc, 60) : p.mc);
    }
    if (!Object.keys(bids).length) continue;
    upd[`rounds/${rk}/bids/${id}`] = bids;
    upd[`rounds/${rk}/submittedBy/${id}`] = { name: 'AI', at: Date.now() };
  }
  return upd;
}
