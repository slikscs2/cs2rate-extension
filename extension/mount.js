import { calculate, calculateTopUp, indexPrices, priceItem, summarizePrices } from './pricing.js';
import { describe, withDetails } from './details.js';
import { findInventoryItems, orderInventory } from './inventory-tools.js';
import { clearBadge, paintBadge } from './tile-badges.js';
import { setupOfferList } from './trade-list.js';
import { createStressTest } from './stress-test.js';
import { setupMarketOverlay } from './market-overlay.js';
import { csfloatLabel, csfloatSearch, marketDetail, marketTotals, referenceNote } from './quote-labels.js';
import { initializePreferences, locale, money, percentage, refreshRates, showRateNote, t, watchPreferences } from './preferences.js';

const isTrade = /^\/tradeoffer\/(?:\d+|new)\/?$/.test(location.pathname);
const isInventory = /^\/(?:(?:id|profiles)\/[^/]+|my)\/inventory\/?$/.test(location.pathname);
const isOfferList = /^\/(?:(?:id|profiles)\/[^/]+|my)\/tradeoffers(?:\/sent)?\/?$/.test(location.pathname);
const marketSlug = /^\/market\/listings\/730\/([^/]+)(?:\/[^/]+)?\/?$/.exec(location.pathname)?.[1];
const nameOf = item => item.label || item.name;
const isSkin = item => item.app === 730 && item.name;

function node(tag, className = '', text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function block(id, className) {
  const element = node('div', 'stc-inline ' + className);
  element.id = 'stc-' + id;
  return element;
}

async function send(type, fields) {
  const response = await chrome.runtime.sendMessage({ type, ...fields });
  if (!response?.ok) throw new Error('CS2RATE: request failed');
  return response.result;
}

function priceText(summary) {
  if (!summary.count) return money(0);
  if (summary.missing === summary.count) return '—';
  return money(summary.cents) + (summary.missing ? ' · ' + t('partial') : '');
}

function setup() {
  let feed;
  let feedRequest;
  let quotes;
  let snapshot;
  let lastSnapshot;
  let pricedInventory = [];
  let fee = 2;
  let busy = false;
  let queued = false;
  let readTimer;
  let searchTimer;
  let highlighted;
  let currentMatches = [];
  let searchOpen = false;
  let tiles = new Set();
  const appliedSort = new Map();
  let sortBusy = false;
  const inventory = block('inventory', 'stc-inventory');
  const give = block('give', 'stc-trade-summary');
  const receive = block('get', 'stc-trade-summary');
  const get = node('div');
  const stressTest = createStressTest(node, addLine);
  receive.append(get, stressTest.element);
  const footer = block('foot', 'stc-inventory-foot');
  const selected = block('selected', 'stc-selected');
  const tools = block('tools', 'stc-tools');
  const controls = node('div', 'stc-controls');
  const search = node('input');
  search.type = 'search';
  search.autocomplete = 'off';
  search.setAttribute('aria-controls', 'stc-search-results');
  const sort = node('select');
  for (const [value, label] of [
    ['', 'steamOrder'], ['price', 'csPrice'], ['wear', 'wear'],
    ['float', 'Float'], ['fade', 'Fade'], ['rarity', 'rarity'], ['phase', 'phase'], ['name', 'name'],
  ]) {
    const option = node('option', '', t(label));
    option.value = value;
    option.dataset.label = label;
    sort.append(option);
  }
  const direction = node('button');
  direction.type = 'button';
  direction.disabled = true;
  const results = block('search-results', 'stc-results');
  const searchStatus = node('div', 'stc-note');
  searchStatus.setAttribute('role', 'status');
  searchStatus.hidden = true;
  controls.append(search, sort, direction);
  tools.append(controls, results, searchStatus);
  results.hidden = true;
  let descending = false;

  function updateDirection() {
    direction.textContent = descending ? '↓' : '↑';
    direction.setAttribute('aria-label', t(descending ? 'descending' : 'ascending'));
  }
  function localizeControls() {
    search.placeholder = t('searchSkin');
    search.setAttribute('aria-label', t('searchSkin'));
    sort.setAttribute('aria-label', t('sorting'));
    for (const option of sort.options) option.textContent = t(option.dataset.label);
    updateDirection();
  }
  localizeControls();
  const priced = item => {
    const details = withDetails(item);
    return quotes ? priceItem(details, quotes) : { ...details, cents: null };
  };
  const marketText = () => {
    if (!feed) return t('loadingPrices');
    if (!feed.updated) return t('fetchError');
    const time = new Date(feed.updated).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
    return t(feed.stale ? 'cachedDate' : 'snapshotDate', { date: time });
  };

  function mountTrade(block, slotsId) {
    const slots = document.getElementById(slotsId);
    // Steam's avatar header can have a fixed height. Use the normal flow before the grid.
    const grid = slots?.closest('.trade_item_box') ?? slots;
    if (grid?.parentNode && block.nextElementSibling !== grid) grid.before(block);
  }

  function addLine(parent, label, value, kind = '') {
    const line = node('div', 'stc-line ' + kind);
    line.append(node('span', '', label), node('strong', '', value));
    parent.append(line);
  }

  function addComparisons(parent, items) {
    const markets = marketTotals(items, priceText);
    if (markets.length) parent.append(node('div', 'stc-note stc-alternatives', markets.join(' · ')));
  }

  function renderTrade(offer) {
    const rows = { give: offer.give.map(priced), get: offer.get.map(priced) };
    mountTrade(give, 'your_slots');
    mountTrade(receive, 'their_slots');
    give.replaceChildren();
    get.replaceChildren();
    addLine(give, csfloatLabel(rows.give) + ' · ' + t('give'), priceText(summarizePrices(rows.give)));
    addComparisons(give, rows.give);
    addLine(get, csfloatLabel(rows.get) + ' · ' + t('get'), priceText(summarizePrices(rows.get)));
    addComparisons(get, rows.get);
    const sourceNote = referenceNote([...rows.give, ...rows.get]);
    if (sourceNote) get.append(node('div', 'stc-note', sourceNote));
    const totals = calculate(rows.give, rows.get, fee);
    stressTest.update(rows, totals, fee);
    const feeLabel = node('label', 'stc-fee', t('fee') + ' %');
    const feeInput = node('input');
    feeInput.type = 'number';
    feeInput.min = '0';
    feeInput.max = '100';
    feeInput.step = '0.1';
    feeInput.value = fee;
    feeInput.addEventListener('change', () => {
      if (!feeInput.validity.valid || feeInput.value === '') {
        feeInput.value = fee;
        return;
      }
      fee = feeInput.valueAsNumber;
      chrome.storage.local.set({ fee }).catch(() => {});
      render();
    });
    feeLabel.append(feeInput);
    give.append(feeLabel);
    const rates = node('div', 'stc-note stc-rate');
    showRateNote(rates);
    give.append(rates);
    if (!rows.give.length && !rows.get.length) {
      get.append(node('div', 'stc-note', t('emptyTrade')));
      return rows;
    }
    if (!totals.complete) {
      get.append(node('div', 'stc-note', feed?.updated ? t('waitPrices') : marketText()));
      return rows;
    }

    const style = totals.profit > 0 ? 'stc-profit' : totals.profit < 0 ? 'stc-loss' : '';
    addLine(get, t('net'), money(totals.profit, true) +
      (totals.margin === null ? '' : ' · ' + percentage(totals.margin)), style);
    const plan = calculateTopUp(rows.give, rows.get, totals, fee);
    if (!plan) return rows;
    get.append(node('div', 'stc-target', t('topup')));
    if (plan.impossible || plan.reached) {
      get.append(node('div', 'stc-note', t(plan.impossible ? 'unreachable' : 'reached')));
      return rows;
    }
    const bound = plan.below ? 'min' : 'max';
    if (plan.add) addLine(get, t(plan.below ? 'partnerAdds' : 'youAdd'), money(plan.add, false, bound));
    if (plan.remove) addLine(get, t(plan.below ? 'youRemove' : 'partnerRemoves'), money(plan.remove, false, bound));
    if (plan.candidate) {
      const { item, quantity, margin } = plan.candidate;
      get.append(node('div', 'stc-note', t('suggestion', { count: quantity, item: nameOf(item), margin: percentage(margin) })));
    }
    return rows;
  }

  function renderTiles(inventoryItems, tradeRows) {
    const next = new Set();
    function decorate(element, item, showDetails = false) {
      if (!element || !isSkin(item)) return;
      next.add(element);
      paintBadge(element, item, money, showDetails);
    }
    for (const item of inventoryItems) {
      const element = document.getElementById(item.element);
      if (element && !element.closest('.trade_slot')) decorate(element, item, true);
    }
    for (const item of tradeRows) {
      const element = document.getElementById(item.slot)?.querySelector('.slot_inner')?.firstElementChild;
      if (element?.id === item.element) decorate(element, item, true);
    }
    for (const element of tiles) {
      if (!next.has(element)) clearBadge(element);
    }
    tiles = next;
  }

  function renderSelected(item) {
    if (!isInventory || !item || !isSkin(item)) {
      selected.remove();
      return;
    }
    const panels = [...document.querySelectorAll('#iteminfo0, #iteminfo1')];
    const panel = panels.find(p => p.style.position === 'static' && p.getClientRects().length) ??
      panels.find(p => p.getClientRects().length);
    if (!panel) return;
    const game = panel.querySelector('.item_desc_game_info, a[href*="/app/730/"]');
    const anchor = game?.matches('a') ? game.parentElement : game;
    if (anchor && selected.previousElementSibling !== anchor) anchor.after(selected);
    else if (!anchor && selected.parentElement !== panel) panel.append(selected);
    const market = node('a', '', item.cents == null ? t('listings') : money(item.cents) + ' · ' + csfloatLabel([item]));
    market.href = csfloatSearch(item.name, item.phase);
    market.target = '_blank';
    market.rel = 'noopener noreferrer';
    const stats = node('button', 'stc-item-stats', t('statistics'));
    stats.type = 'button';
    stats.addEventListener('click', () => send('open-stats', { name: item.name, paint: item.paint, phase: item.phase }).catch(() => {}));
    const info = [...marketDetail(item, money), ...describe(item)].join(' · ');
    selected.replaceChildren(market, node('div', 'stc-note', info || t(item.reason ?? '')), stats);
    if (item.reference) selected.append(node('div', 'stc-note', referenceNote([item])));
  }

  function renderInventory(source) {
    pricedInventory = source.items.map(priced);
    const grid = document.getElementById('inventories');
    const logo = document.getElementById('inventory_logos');
    const selector = document.getElementById('appselect');
    const summary = summarizePrices(pricedInventory);
    if (logo && isInventory && inventory.parentElement !== logo) logo.append(inventory);
    else if (isTrade && selector && inventory.previousElementSibling !== selector) selector.after(inventory);
    else if (!selector && !logo && grid && inventory.nextElementSibling !== grid) grid.before(inventory);
    if (grid && tools.nextElementSibling !== grid) grid.before(tools);
    const pagination = document.getElementById('inventory_pagecontrols');
    if (pagination && footer.previousElementSibling !== pagination) pagination.after(footer);
    inventory.replaceChildren();
    addLine(inventory, t('inventoryTotal') + ' · ' + csfloatLabel(pricedInventory), priceText(summary));
    addComparisons(inventory, pricedInventory);
    if (!source.complete) inventory.append(node('div', 'stc-note', t('inventoryLoading')));
    const rate = node('div', 'stc-note stc-rate');
    showRateNote(rate);
    footer.replaceChildren(marketText() + ' · ' + (summary.missing
      ? t('unpriced', { n: summary.missing, total: summary.count })
      : t('itemCount', { n: summary.count })), rate);
    const sourceNote = referenceNote(pricedInventory);
    if (sourceNote) footer.append(node('div', 'stc-note', sourceNote));
    renderSelected(source.selected && priced(source.selected));
    renderSearch();
    updateSort();
  }

  function render() {
    if (!snapshot) return;
    const rows = snapshot.offer && renderTrade(snapshot.offer);
    if (snapshot.inventory) {
      renderInventory(snapshot.inventory);
    } else {
      pricedInventory = [];
      [inventory, tools, footer, selected].forEach(element => element.remove());
    }
    renderTiles(pricedInventory, rows ? [...rows.give, ...rows.get] : []);
  }

  function clearSearchStatus() {
    searchStatus.textContent = '';
    searchStatus.hidden = true;
  }

  function renderSearch() {
    const query = searchOpen ? search.value.trim() : '';
    currentMatches = query ? findInventoryItems(pricedInventory, query) : [];
    results.hidden = !query;
    results.replaceChildren();
    if (query && !currentMatches.length) {
      results.append(node('div', 'stc-note', t(snapshot?.inventory?.complete ? 'noResults' : 'inventoryLoading')));
    }
    for (const item of currentMatches.slice(0, 7)) {
      const button = node('button', 'stc-search-hit', nameOf(item));
      button.type = 'button';
      const meta = [item.phase, item.float?.toFixed(6), item.cents == null ? '' : money(item.cents)].filter(Boolean);
      if (meta.length) button.append(node('span', 'stc-note', meta.join(' · ')));
      button.addEventListener('click', () => jump(item));
      results.append(button);
    }
  }

  async function jump(item) {
    clearTimeout(searchTimer);
    const source = snapshot?.inventory;
    if (!source || !item?.key) return;
    searchStatus.hidden = true;
    try {
      const found = await send('jump', { identity: source.identity, key: item.key });
      if (!found?.element) throw new Error(t(found?.reason || 'itemUnavailable'));
      search.value = nameOf(item);
      searchOpen = false;
      results.hidden = true;
      requestAnimationFrame(() => {
        const element = document.getElementById(found.element);
        if (!element) return;
        if (highlighted) delete highlighted.dataset.stcFound;
        highlighted = element;
        element.dataset.stcFound = 'true';
        element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
    } catch (error) {
      searchStatus.textContent = error.message;
      searchStatus.hidden = false;
    }
  }

  search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    clearSearchStatus();
    searchOpen = true;
    renderSearch();
    if (snapshot?.inventory?.complete && currentMatches.length === 1) {
      const [item] = currentMatches;
      searchTimer = setTimeout(() => jump(item), 350);
    }
  });
  search.addEventListener('keydown', event => {
    if (event.key === 'Enter' && currentMatches.length) {
      event.preventDefault();
      jump(currentMatches[0]);
    } else if (event.key === 'Escape') {
      clearTimeout(searchTimer);
      searchOpen = false;
      results.hidden = true;
    }
  });

  async function updateSort() {
    const source = snapshot?.inventory;
    direction.disabled = !sort.value || sortBusy;
    if (sortBusy || !source?.complete || (sort.value === 'price' && !quotes)) return;
    const keys = sort.value ? orderInventory(pricedInventory, sort.value, descending ? -1 : 1) : null;
    const signature = JSON.stringify(keys);
    if (signature === appliedSort.get(source.identity) || keys === null && !appliedSort.has(source.identity)) return;
    sortBusy = true;
    sort.disabled = true;
    direction.disabled = true;
    try {
      if (await send('sort', { identity: source.identity, keys })) {
        if (keys === null) appliedSort.delete(source.identity);
        else appliedSort.set(source.identity, signature);
        scheduleRead();
      }
    } catch {
      searchStatus.textContent = t('sortError');
      searchStatus.hidden = false;
    } finally {
      sortBusy = false;
      sort.disabled = false;
      direction.disabled = !sort.value;
    }
  }

  sort.addEventListener('change', () => {
    descending = ['price', 'rarity'].includes(sort.value);
    updateDirection();
    updateSort();
  });
  direction.addEventListener('click', () => {
    descending = !descending;
    updateDirection();
    updateSort();
  });

  async function refreshPrices() {
    if (feedRequest || !snapshot || (!snapshot.inventory && !snapshot.offer)) return;
    feedRequest = true;
    try {
      const data = await send('prices');
      if (data.updated !== feed?.updated || data.directStale !== feed?.directStale ||
          data.referenceStale !== feed?.referenceStale) {
        feed = data;
        quotes = indexPrices(data);
        render();
      }
    } catch {
      if (!feed) {
        feed = {};
        render();
      }
    } finally {
      feedRequest = false;
    }
  }

  async function read() {
    if (busy) {
      queued = true;
      return;
    }
    busy = true;
    try {
      const result = await send('read');
      const json = JSON.stringify(result);
      const expected = new Set((result.inventory?.items ?? []).map(item => item.element));
      const visibleGridChanged = [...document.querySelectorAll('#inventories .item[id]')].some(element =>
        expected.has(element.id) && !tiles.has(element));
      const detailLost = isInventory && selected.parentNode && !selected.isConnected;
      if (json !== lastSnapshot || visibleGridChanged || detailLost) {
        const previousInventory = snapshot?.inventory?.identity;
        snapshot = result;
        lastSnapshot = json;
        if (previousInventory && previousInventory !== result.inventory?.identity) {
          clearTimeout(searchTimer);
          search.value = '';
          searchOpen = false;
          clearSearchStatus();
          if (sort.value && result.inventory) appliedSort.delete(result.inventory.identity);
        }
        render();
        if (!feed) refreshPrices();
      }
    } catch (error) {
      if (!/context invalidated/i.test(error.message)) console.debug('CS2RATE', error);
    } finally {
      busy = false;
      if (queued) {
        queued = false;
        scheduleRead();
      }
    }
  }

  function scheduleRead() {
    clearTimeout(readTimer);
    readTimer = setTimeout(read, 100);
  }

  new MutationObserver(records => {
    if (records.some(({ target, addedNodes, removedNodes, type }) => {
      const element = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
      if (!element || element.closest('.stc-inline')) return false;
      if (type !== 'childList') return true;
      return [...addedNodes, ...removedNodes].some(child => child.nodeType !== Node.ELEMENT_NODE || !child.matches('.stc-inline'));
    })) scheduleRead();
  }).observe(document.body, { childList: true, subtree: true, characterData: true });

  chrome.storage.local.get('fee').then(values => {
    if (Number.isFinite(values.fee) && values.fee >= 0 && values.fee <= 100) fee = values.fee;
    render();
  }).catch(() => {});
  watchPreferences(() => {
    clearSearchStatus();
    localizeControls();
    render();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.fee && changes.fee.newValue !== fee) {
      fee = changes.fee.newValue ?? 2;
      render();
    }
  });
  window.addEventListener('hashchange', scheduleRead);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      scheduleRead();
      refreshPrices();
    }
  });
  setInterval(() => { if (!document.hidden) read(); }, 1800);
  setInterval(() => { if (!document.hidden) { refreshPrices(); refreshRates(); } }, 60_000);
  read();
}

if (isTrade || isInventory || isOfferList || marketSlug) {
  initializePreferences().then(() => {
    if (isTrade || isInventory) setup();
    if (isOfferList) setupOfferList({ send, money, priceText, node });
    if (marketSlug) {
      try { setupMarketOverlay({ name: decodeURIComponent(marketSlug), send, node }); }
      catch (error) { console.debug('CS2RATE', error); }
    }
  });
}
