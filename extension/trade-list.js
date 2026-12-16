import { calculate, indexPrices, priceItem, summarizePrices } from './pricing.js';
import { withDetails } from './details.js';
import { clearBadge, paintBadge } from './tile-badges.js';
import { percentage, refreshRates, showRateNote, t, watchPreferences } from './preferences.js';
import { csfloatLabel, marketTotals, referenceNote } from './quote-labels.js';
import { readClassDescription } from './steam-hover.js';
import { iconPhase } from './phase-icons.js';

const cardSelector = '.tradeoffer[id^="tradeofferid_"]';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const incomingList = !/\/tradeoffers\/sent\/?$/.test(location.pathname);

function findItem(tile, items, tileCount) {
  const identity = tile.getAttribute('data-economy-item') ?? '';
  const asset = /^(\d+)\/(\d+)\/(\d+)\/\d+$/.exec(identity);
  if (asset) return items.find(item => item.app === Number(asset[1]) && item.key === asset[2] + ':' + asset[3]);
  const classInfo = /^classinfo\/(\d+)\/(\d+)(?:\/(\d+))?(?:\/)?$/.exec(identity);
  if (!classInfo) return !identity && tileCount === 1 && items.length === 1 ? items[0] : undefined;
  const key = [classInfo[1], classInfo[2], classInfo[3] ?? '0'].join('/');
  const matches = items.filter(item => item.classKey === key);
  if (matches.length <= 1) return matches[0];
  // Class IDs can be shared by multiple copies with different floats.
  const [first, ...others] = matches;
  return {
    ...first,
    cents: others.every(item => item.cents === first.cents && item.quantity === first.quantity) ? first.cents : null,
    reference: matches.some(item => item.reference),
    steamCents: others.every(item => item.steamCents === first.steamCents) ? first.steamCents : null,
    buffCents: others.every(item => item.buffCents === first.buffCents) ? first.buffCents : null,
    phase: others.every(item => item.phase === first.phase) ? first.phase : undefined,
    float: others.every(item => item.float === first.float) ? first.float : undefined,
    fade: others.every(item => item.fade === first.fade) ? first.fade : undefined,
    seed: others.every(item => item.seed === first.seed) ? first.seed : undefined,
    stickers: others.every(item => item.stickers === first.stickers) ? first.stickers : undefined,
    charms: others.every(item => item.charms === first.charms) ? first.charms : undefined,
  };
}

export function setupOfferList({ send, money, priceText, node }) {
  const cards = new WeakMap();
  const pending = new Set();
  const controls = node('div', 'stc-inline stc-inventory stc-offer-controls');
  const coverage = node('span', 'stc-note');
  const order = node('select');
  controls.append(coverage, order);
  let sequence = 0;
  let reading = false;
  let priceRequest = false;
  let feed;
  let quotes;
  let fee = 2;

  function offerResult(totals, incomplete) {
    const result = node('div', 'stc-incoming-result');
    let key = 'incomingNoQuote';
    if (totals.complete && !incomplete) {
      const tone = totals.profit > 0 ? 'gain' : totals.profit < 0 ? 'loss' : 'even';
      result.dataset.result = tone;
      key = incomingList ? { gain: 'incomingGain', loss: 'incomingLoss', even: 'incomingEven' }[tone] : 'net';
    }
    result.append(node('span', 'stc-incoming-label', t(key)));
    if (result.dataset.result) {
      const value = money(totals.profit, true);
      const amounts = node('div', 'stc-incoming-amount');
      amounts.append(node('strong', '', value));
      if (totals.margin !== null) amounts.append(node('span', '', percentage(totals.margin)));
      result.append(amounts);
    }
    return result;
  }

  function render(entry) {
    const { card, marker, offer } = entry;
    if (!card.isConnected) return;
    marker.replaceChildren();
    const price = item => {
      const details = withDetails(item);
      return quotes ? priceItem(details, quotes) : { ...details, cents: null };
    };
    const tiles = [...card.querySelectorAll('.trade_item')];
    if (!offer) {
      marker.textContent = t(entry.tileItems?.size ? 'visibleQuotes' : entry.failed ? 'listUnavailable' : 'reading');
      for (const tile of tiles) {
        const item = entry.tileItems?.get(tile);
        if (item?.name) paintBadge(tile, price(item), money, true);
      }
      return;
    }
    const give = offer.give.map(price);
    const get = offer.get.map(price);
    const totals = calculate(give, get, fee);
    entry.totals = totals.complete && !entry.incomplete && !entry.inactive ? totals : null;
    const items = [...give, ...get];
    marker.append(offerResult(totals, entry.incomplete));
    const spans = [csfloatLabel(items), t('give') + ' ' + priceText(summarizePrices(give)),
      t('get') + ' ' + priceText(summarizePrices(get))];
    if (entry.incomplete) spans.push(t('partial'));
    if (feed?.stale) spans.push(t('cached'));
    const breakdown = node('div', 'stc-offer-breakdown');
    breakdown.append(...spans.map(value => node('span', '', value)));
    marker.append(breakdown);
    for (const [label, rows] of [['give', give], ['get', get]]) {
      const markets = marketTotals(rows, priceText);
      if (markets.length) marker.append(node('div', 'stc-note stc-alternatives', t(label) + ' · ' + markets.join(' · ')));
    }
    const sourceNote = referenceNote(items);
    if (sourceNote) marker.append(node('div', 'stc-note', sourceNote));
    const rate = node('div', 'stc-note stc-rate');
    showRateNote(rate);
    marker.append(rate);
    for (const tile of tiles) {
      const side = tile.closest('.tradeoffer_items');
      const sideItems = side?.classList.contains('primary') ? (incomingList ? get : give) :
        side?.classList.contains('secondary') ? (incomingList ? give : get) : items;
      const sideCount = side?.querySelectorAll('.trade_item').length ?? tiles.length;
      const match = findItem(tile, sideItems, sideCount);
      const fallback = entry.tileItems?.get(tile);
      const item = match?.name ? match : fallback && price(fallback);
      if (item?.app === 730 && item.name) paintBadge(tile, item, money, true);
      else clearBadge(tile);
    }
  }

  async function readVisibleTiles(entry) {
    const tiles = [...entry.card.querySelectorAll('.trade_item')];
    const native = await send('read-list-tiles', { id: entry.id }).catch(() => null);
    const results = new Map();
    // Keep series of accepted offers from making a burst of Steam requests.
    for (let start = 0; start < tiles.length && entry.card.isConnected; start += 4) {
      await Promise.all(tiles.slice(start, start + 4).map(async (tile, offset) => {
        const exact = native?.[start + offset];
        const identity = tile.getAttribute('data-economy-item');
        const description = exact?.name ? exact : await readClassDescription(identity);
        if (!description?.name) return;
        const icon = tile.querySelector('img')?.src;
        results.set(tile, { ...description, ...Object.fromEntries(Object.entries(exact ?? {})
          .filter(([, value]) => value != null && value !== '')),
          icon: iconPhase(icon) ? icon : exact?.icon || description.icon,
        });
      }));
      entry.tileItems = results;
      render(entry);
    }
    return results;
  }

  function updateAll() {
    for (const card of document.querySelectorAll(cardSelector)) {
      const entry = cards.get(card);
      if (entry) render(entry);
    }
    updateSummary();
  }

  function updateSummary() {
    const entries = [...document.querySelectorAll(cardSelector)].map(card => cards.get(card)).filter(Boolean);
    const active = entries.filter(entry => !entry.inactive);
    const valued = active.filter(entry => entry.totals);
    const field = order.value;
    coverage.textContent = t('offerCoverage', {
      priced: valued.length, total: active.length, positive: valued.filter(entry => entry.totals.profit > 0).length,
    });
    for (const [value, key] of [['', 'steamOrder'], ['profit', 'offerSortProfit'], ['margin', 'offerSortMargin']]) {
      const option = new Option(t(key), value);
      if (!order.querySelector('option[value="' + value + '"]')) order.append(option);
      else order.querySelector('option[value="' + value + '"]').textContent = option.textContent;
    }
    order.setAttribute('aria-label', t('sorting'));
    if (!entries.length) return;
    if (!controls.isConnected) entries[0].card.before(controls);
    const parents = Map.groupBy(entries, entry => entry.card.parentElement);
    for (const group of parents.values()) {
      const value = entry => field ? entry.totals?.[field] ?? -Infinity : 0;
      const next = [...group].sort((a, b) => value(b) - value(a) || a.sequence - b.sequence);
      if (next.every((entry, index) => entry === group[index])) continue;
      const positions = group.map(({ card }) => {
        const position = document.createComment('CS2RATE');
        card.before(position);
        return position;
      });
      next.forEach(({ card }, index) => positions[index].replaceWith(card));
    }
  }
  order.addEventListener('change', updateSummary);

  async function refreshPrices() {
    if (priceRequest) return;
    priceRequest = true;
    try {
      const data = await send('prices');
      if (data.updated !== feed?.updated || data.directStale !== feed?.directStale ||
          data.referenceStale !== feed?.referenceStale) {
        feed = data;
        quotes = indexPrices(data);
        updateAll();
      }
    } catch {
      // Item metadata remains useful while CSFloat is temporarily unavailable.
    } finally {
      priceRequest = false;
    }
  }

  async function readCard(entry) {
    if (entry.inactive) {
      const items = await readVisibleTiles(entry);
      entry.failed = !items.size;
      render(entry);
      return;
    }
    const frame = node('iframe');
    frame.id = 'stc-offer-reader';
    frame.title = t('offerData');
    frame.setAttribute('sandbox', 'allow-same-origin allow-scripts');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:900px;height:720px;border:0;pointer-events:none';
    frame.src = 'https://steamcommunity.com/tradeoffer/' + entry.id + '/';
    document.body.append(frame);
    let best;
    let itemsRead = 0;
    let bestMetadata = -1;
    const visibleCount = entry.card.querySelectorAll('.trade_item[data-economy-item]').length;
    try {
      for (let attempt = 0; attempt < 18 && entry.card.isConnected; attempt += 1) {
        await sleep(350);
        const result = await send('read-list-entry', { id: entry.id });
        if (!result) continue;
        const items = [...result.give, ...result.get];
        if (!items.length && visibleCount) continue;
        const metadata = items.reduce((sum, item) => sum + Number(Boolean(item.name)) * 4 +
          Number(Boolean(item.inspect || item.properties?.length)) * 2 + Number(Boolean(item.icon)), 0);
        if (items.length > itemsRead || (items.length === itemsRead && metadata >= bestMetadata)) {
          best = result;
          itemsRead = items.length;
          bestMetadata = metadata;
        }
        if (attempt >= 3 && items.length >= visibleCount && items.every(item => !item.app || item.name)) break;
      }
      entry.offer = best;
    } catch {
      entry.offer = best;
    } finally {
      frame.remove();
      entry.failed = !entry.offer;
      entry.incomplete = itemsRead < visibleCount;
      render(entry);
      updateSummary();
    }
    if (entry.incomplete || !entry.offer ||
        [...entry.offer.give, ...entry.offer.get].filter(item => item.name).length < visibleCount) {
      await readVisibleTiles(entry);
    }
  }

  async function drain() {
    if (reading) return;
    reading = true;
    try {
      for (const entry of pending) {
        pending.delete(entry);
        if (entry.card.isConnected) await readCard(entry);
      }
    } finally {
      reading = false;
    }
  }

  const observer = new IntersectionObserver(records => {
    for (const record of records) {
      if (!record.isIntersecting) continue;
      observer.unobserve(record.target);
      pending.add(cards.get(record.target));
    }
    drain();
  }, { rootMargin: '220px' });

  function attachCards() {
    for (const card of document.querySelectorAll(cardSelector)) {
      if (cards.has(card)) continue;
      const id = /^tradeofferid_(\d{1,20})$/.exec(card.id)?.[1];
      if (!id) continue;
      const marker = node('div', 'stc-inline stc-offer-list-totals');
      const header = card.querySelector('.tradeoffer_header');
      if (header) header.after(marker);
      else card.prepend(marker);
      const entry = { card, id, marker, sequence: sequence++, inactive: Boolean(card.querySelector('.tradeoffer_items_ctn.inactive')) };
      cards.set(card, entry);
      render(entry);
      observer.observe(card);
    }
    updateSummary();
  }

  new MutationObserver(records => {
    if (records.some(record => [...record.addedNodes].some(element =>
      element.nodeType === Node.ELEMENT_NODE && (element.matches(cardSelector) || element.querySelector(cardSelector))))) attachCards();
  }).observe(document.body, { childList: true, subtree: true });
  chrome.storage.local.get('fee').then(values => {
    if (Number.isFinite(values.fee) && values.fee >= 0 && values.fee <= 100) fee = values.fee;
    updateAll();
  }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.fee) {
      fee = changes.fee.newValue ?? 2;
      updateAll();
    }
  });
  watchPreferences(updateAll);
  setInterval(() => { if (!document.hidden) { refreshPrices(); refreshRates(); } }, 60_000);
  attachCards();
  refreshPrices();
}
