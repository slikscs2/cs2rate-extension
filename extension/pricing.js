import { isDoppler } from './phase-icons.js';

const PRICE_LIST = 'https://csfloat.com/api/v1/listings/price-list';
const BOARD_ORIGINS = ['https://csboard.com', 'https://csboard.trade'];
const MAX_AGE = 5 * 60 * 1000;
const validPrice = cents => Number.isSafeInteger(cents) && cents > 0;
let refreshRequest;

async function getFeed(url, signal) {
  const response = await fetch(url, { signal, credentials: 'omit', cache: 'no-store', redirect: 'error' });
  if (!response.ok) throw new Error('CSFloat HTTP ' + response.status);
  const body = await response.json();
  const list = Array.isArray(body) ? body : body?.data;
  if (!Array.isArray(list) || !list.length) throw new Error('Empty CSFloat price list');
  return list.filter(row => typeof row?.market_hash_name === 'string').map(row => {
    const { market_hash_name, min_price, paint_index, phase_name } = row;
    return { market_hash_name, min_price, paint_index, phase_name };
  });
}

async function getReferences(origin) {
  const response = await fetch(origin + '/api/extension/prices', {
    signal: AbortSignal.timeout(7000), credentials: 'omit', cache: 'no-cache', redirect: 'follow',
  });
  if (!response.ok) throw new Error('CSBoard HTTP ' + response.status);
  const data = await response.json();
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid CSBoard prices');
  const quotes = Object.fromEntries(Object.entries(data).flatMap(([name, row]) => {
    const values = [row?.cf, row?.s, row?.bo].map(value => validPrice(value) ? value : null);
    return values.some(value => value !== null) ? [[name, values]] : [];
  }));
  if (!Object.keys(quotes).length) throw new Error('Empty CSBoard prices');
  return quotes;
}

export function fetchPrices(force = false) {
  refreshRequest ??= readPrices(force).finally(() => { refreshRequest = undefined; });
  return refreshRequest;
}

async function readPrices(force) {
  const { priceCache, referenceCache } = await chrome.storage.local.get(['priceCache', 'referenceCache']);
  const now = Date.now();
  const recent = cache => cache && now - cache.updated < MAX_AGE;
  const [direct, reference] = await Promise.allSettled([
    !force && recent(priceCache) ? priceCache : Promise.all([
      getFeed(PRICE_LIST, AbortSignal.timeout(12000)),
      getFeed(PRICE_LIST + '/doppler', AbortSignal.timeout(12000)),
    ]).then(([regular, doppler]) => ({ regular, doppler, updated: Date.now() })),
    !force && recent(referenceCache) ? referenceCache :
      getReferences(BOARD_ORIGINS[0]).catch(() => getReferences(BOARD_ORIGINS[1]))
        .then(quotes => ({ quotes, updated: Date.now() })),
  ]);
  const saved = {};
  const primary = direct.status === 'fulfilled' ? direct.value : priceCache;
  const secondary = reference.status === 'fulfilled' ? reference.value : referenceCache;
  if (primary && primary !== priceCache) saved.priceCache = primary;
  if (secondary && secondary !== referenceCache) saved.referenceCache = secondary;
  if (Object.keys(saved).length) {
    // Keep this refresh usable even if Chrome cannot persist the cache.
    await chrome.storage.local.set(saved).catch(() => {});
  }
  if (!primary && !secondary) throw new Error('No price feeds available');
  return {
    regular: primary?.regular ?? [],
    doppler: primary?.doppler ?? [],
    references: secondary?.quotes,
    updated: Math.max(primary?.updated ?? 0, secondary?.updated ?? 0),
    stale: Boolean((primary && direct.status === 'rejected') || (secondary && reference.status === 'rejected')),
    directStale: direct.status === 'rejected',
    referenceStale: reference.status === 'rejected',
  };
}

export function indexPrices({ regular, doppler, references = {}, directStale = false, referenceStale = false }) {
  const byName = new Map(regular.map(row => [row.market_hash_name, row.min_price]));
  const byPaint = new Map(doppler.map(row => [row.market_hash_name + '\n' + row.paint_index, row]));
  const byPhase = new Map(doppler.map(row => [row.market_hash_name + '\n' + row.phase_name, row]));
  return { byName, byPaint, byPhase, references, directStale, referenceStale };
}

export function priceItem(item, { byName, byPaint, byPhase, references, directStale, referenceStale }) {
  if (item.app !== 730 || !item.name) {
    return { ...item, cents: null, reason: item.app ? 'noCS2' : 'unknown' };
  }
  const doppler = isDoppler(item.name);
  const phaseRow = doppler && (byPaint.get(item.name + '\n' + item.paint) ??
    byPhase.get(item.name + '\n' + item.phase));
  const phase = phaseRow?.phase_name || item.phase;
  const referenceKey = doppler ? phase && item.name + ' - ' + phase : item.name;
  const [reference, steam, buff] = referenceKey && Object.hasOwn(references, referenceKey) ? references[referenceKey] : [];
  const direct = doppler ? phaseRow?.min_price : byName.get(item.name);
  const valid = cents => validPrice(cents) && Number.isSafeInteger(cents * item.quantity);
  const useReference = valid(reference) && (!valid(direct) || (directStale && !referenceStale));
  const selected = useReference ? reference : direct;
  return {
    ...item, phase, paint: item.paint ?? phaseRow?.paint_index,
    cents: valid(selected) ? selected : null,
    steamCents: valid(steam) ? steam : null,
    buffCents: valid(buff) ? buff : null,
    reference: useReference,
    reason: doppler && !phase ? 'phaseUnknown' : 'priceMissing',
  };
}

export function summarizePrices(items, field = 'cents') {
  let cents = 0;
  let missing = 0;
  let count = 0;
  for (const item of items) {
    count += item.quantity;
    if (item[field] == null) missing += item.quantity;
    else cents += item[field] * item.quantity;
  }
  return { cents, missing, count };
}

export function calculate(give, get, fee) {
  const sum = items => items.reduce((total, item) => total + (item.cents ?? 0) * item.quantity, 0);
  const outgoing = sum(give);
  const incoming = sum(get);
  const known = [...give, ...get].every(item => item.cents !== null);
  if (!known || give.length + get.length === 0) {
    return { outgoing, incoming, complete: false };
  }
  return calculateTotals(outgoing, incoming, fee);
}

function calculateTotals(outgoing, incoming, fee) {
  const net = proceeds(incoming, fee);
  const profit = net - outgoing;
  return { outgoing, incoming, net, profit, margin: outgoing ? profit / outgoing : null, complete: true };
}

function proceeds(cents, fee) {
  return Math.round(cents * retainedTenths(fee) / 1000);
}

function retainedTenths(fee) {
  return 1000 - Math.round(fee * 10);
}

function grossForNet(net, retention) {
  return Math.max(0, Math.ceil((net * 1000 - 500) / retention));
}

export function makeStressTest(totals, side, item, fee) {
  if (!totals.complete || !item.cents || !item.quantity) return null;
  const received = side === 'get';
  const quantity = item.quantity;
  const rest = (received ? totals.incoming : totals.outgoing) - item.cents * quantity;
  const retention = retainedTenths(fee);
  const goal = calculateThreshold(true);
  const noLoss = calculateThreshold(false);
  return { goal, noLoss, evaluate };

  function calculateThreshold(forGoal) {
    if (received) {
      if (forGoal && !totals.outgoing) return { state: 'noMargin' };
      const target = forGoal ? Math.ceil(totals.outgoing * 105 / 100) : totals.outgoing;
      if (!retention) return { state: target ? 'impossible' : 'always' };
      const minimum = Math.ceil((grossForNet(target, retention) - rest) / quantity);
      return minimum > 0 ? { cents: minimum, bound: 'min' } : { state: 'always' };
    }

    const maxOutgoing = forGoal ? Math.floor(totals.net * 100 / 105) : totals.net;
    const maximum = Math.floor((maxOutgoing - rest) / quantity);
    if (maximum < 0 || (forGoal && !rest && maximum === 0)) return { state: 'impossible' };
    return { cents: maximum, bound: 'max' };
  }

  function evaluate(cents) {
    const sideValue = rest + cents * quantity;
    return received ? calculateTotals(totals.outgoing, sideValue, fee)
      : calculateTotals(sideValue, totals.incoming, fee);
  }
}

export function calculateTopUp(give, get, totals, fee) {
  if (!totals.complete || !totals.outgoing) return null;
  const { outgoing, incoming, net } = totals;
  const retention = retainedTenths(fee);
  if (!retention) return { impossible: true };

  const targetNet = Math.ceil(outgoing * 105 / 100);
  const minIncoming = grossForNet(targetNet, retention);
  const maxOutgoing = Math.floor(net * 100 / 105);
  const below = net < targetNet;
  const add = below ? minIncoming - incoming : maxOutgoing - outgoing;
  const remove = below ? outgoing - maxOutgoing : incoming - minIncoming;
  if (!below && !add && !remove) return { reached: true };

  let candidate;
  for (const item of below ? give : get) {
    // Choose a quantity of one item type that leaves the result closest to +5%
    // while still meeting it. An empty outgoing side has no percentage return.
    const quantity = below ? Math.ceil(remove / item.cents) : Math.min(item.quantity, Math.floor(remove / item.cents));
    if (quantity <= 0 || quantity > item.quantity) continue;
    const value = item.cents * quantity;
    const adjustedOutgoing = below ? outgoing - value : outgoing;
    if (!adjustedOutgoing) continue;
    const adjustedNet = below ? net : proceeds(incoming - value, fee);
    if (adjustedNet < Math.ceil(adjustedOutgoing * 105 / 100)) continue;
    const margin = (adjustedNet - adjustedOutgoing) / adjustedOutgoing;
    if (!candidate || margin < candidate.margin) candidate = { item, quantity, value, margin };
  }
  return { below, add, remove: below && !maxOutgoing ? null : remove, candidate };
}
