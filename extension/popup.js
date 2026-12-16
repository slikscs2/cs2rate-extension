import { calculate, calculateTopUp, fetchPrices, indexPrices, priceItem } from './pricing.js';
import { readOffer } from './steam.js';
import { describe, withDetails } from './details.js';
import { languages } from './languages.js';
import { currencies, locale, localize, money, percentage, preferences, showRateNote, t, watchPreferences } from './preferences.js';
import { setupMarketPanels } from './market-panels.js';
import { setupSiteContent } from './site-content.js';

const honestTrade = /^https:\/\/steamcommunity\.com\/tradeoffer\/(?:\d+|new)\/?(?:[?#]|$)/;
const sides = ['give', 'get'];

export function setupPanel(root) {
  const $ = id => root.getElementById(id);
  let current;
  let quotes;
  let busy = false;
  let status = { key: 'reading' };
  let priceDate;
  let manualError = false;
  let feeStatus;
  const tabs = [...root.querySelectorAll('[role="tab"]')];
  const markets = setupMarketPanels(root);
  const site = setupSiteContent(root);

  function showStatus(key, values, error = false) {
    status = { key, values, error };
    renderStatus();
  }

  function renderStatus() {
    $('status').textContent = t(status.key, status.values);
    $('status').className = status.error ? 'negative' : 'muted';
    $('updated').textContent = priceDate ? t(priceDate.stale ? 'cachedDate' : 'snapshotDate', {
      date: new Intl.DateTimeFormat(locale(), { dateStyle: 'short', timeStyle: 'short' }).format(priceDate.updated),
    }) : '';
    $('manual-status').textContent = manualError ? t('manualError') : '';
    $('fee-status').textContent = feeStatus ? t(feeStatus) : '';
    showRateNote($('trade-rate'));
    showRateNote($('settings-rate'));
  }

  function renderPreferences() {
    localize(root);
    const saved = preferences();
    $('language').replaceChildren(new Option(t('auto'), 'auto'),
      ...Object.entries(languages).map(([code, label]) => new Option(label, code)));
    $('language').value = saved.choice;
    const names = new Intl.DisplayNames(locale(), { type: 'currency' });
    $('currency').replaceChildren(...currencies.map(code => new Option(code + ' · ' + names.of(code), code)));
    $('currency').value = saved.currency;
    renderStatus();
    render();
    markets.render();
    site.render();
  }

  for (const key of ['language', 'currency']) {
    $(key).addEventListener('change', async () => {
      try {
        await chrome.storage.local.set({ [key]: $(key).value });
      } catch {
        feeStatus = 'saveError';
        renderPreferences();
      }
    });
  }
  watchPreferences(renderPreferences);

  function showTab(tab, focus = false) {
    for (const candidate of tabs) {
      const active = candidate === tab;
      candidate.setAttribute('aria-selected', String(active));
      candidate.tabIndex = active ? 0 : -1;
      $(candidate.getAttribute('aria-controls')).hidden = !active;
    }
    if (focus) tab.focus();
    if (tab.id === 'tab-markets' || tab.id === 'tab-freebies') site.load();
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => showTab(tab));
    tab.addEventListener('keydown', event => {
      const key = event.key;
      const next = key === 'Home' ? 0 : key === 'End' ? tabs.length - 1
        : key === 'ArrowDown' ? (index + 1) % tabs.length
          : key === 'ArrowUp' ? (index + tabs.length - 1) % tabs.length : null;
      if (next === null) return;
      event.preventDefault();
      showTab(tabs[next], true);
    });
  });

  function renderSide(side, items) {
    const rows = items.map(item => {
      const row = document.createElement('li');
      const itemBlock = document.createElement('div');
      itemBlock.className = 'item';
      const name = document.createElement('div');
      name.textContent = item.label || item.name || t('unknown');
      itemBlock.append(name);
      const badges = describe(item);
      if (badges.length) {
        const meta = document.createElement('div');
        meta.className = 'meta';
        meta.textContent = badges.join(' · ');
        itemBlock.append(meta);
      }

      const price = document.createElement('div');
      price.className = 'price';
      price.textContent = Number.isSafeInteger(item.cents) ? money(item.cents * item.quantity) : '—';
      const note = document.createElement('small');
      if (!Number.isSafeInteger(item.cents)) note.textContent = t(item.reason || 'priceMissing');
      else if (item.quantity > 1) note.textContent = item.quantity + ' × ' + money(item.cents);
      if (note.textContent) price.append(note);
      row.append(itemBlock, price);
      return row;
    });
    $(side + '-section').hidden = !items.length;
    $(side + '-count').textContent = items.reduce((total, item) => total + item.quantity, 0);
    $(side).replaceChildren(...rows);
  }

  function renderTopUp(give, get, totals, complete) {
    const options = $('top-up-options');
    const candidate = $('top-up-item');
    options.replaceChildren();
    candidate.hidden = true;
    const plan = complete ? calculateTopUp(give, get, totals, $('fee').valueAsNumber) : null;
    const status = $('top-up-status');
    if (!plan) {
      status.textContent = t(complete ? 'needGive' : 'waitPrices');
      return;
    }
    if (plan.impossible || plan.reached) {
      status.textContent = t(plan.impossible ? 'unreachable' : 'reached');
      return;
    }
    status.textContent = t(plan.below ? 'below' : 'above');
    function option(label, cents) {
      if (!cents) return;
      const row = document.createElement('li');
      const caption = document.createElement('span');
      const value = document.createElement('strong');
      caption.textContent = t(label);
      value.textContent = money(cents, false, plan.below ? 'min' : 'max');
      row.append(caption, value);
      options.append(row);
    }
    option(plan.below ? 'partnerAdds' : 'youAdd', plan.add);
    option(plan.below ? 'youRemove' : 'partnerRemoves', plan.remove);
    if (plan.candidate) {
      const { item, margin, quantity } = plan.candidate;
      const title = (item.label || item.name) + (item.phase ? ' · ' + item.phase : '');
      candidate.textContent = t('suggestion', { count: quantity, item: title, margin: percentage(margin) });
      candidate.hidden = false;
    }
  }

  function render() {
    const results = current ? Object.fromEntries(sides.map(side => [
      side, current[side].map(withDetails).map(item => quotes ? priceItem(item, quotes) : { ...item, cents: null }),
    ])) : { give: [], get: [] };
    for (const side of sides) renderSide(side, results[side]);
    const totals = calculate(results.give, results.get, $('fee').valueAsNumber);
    const amount = (items, sum) => {
      if (!current || !quotes) return '—';
      const count = items.filter(item => item.cents === null).length;
      if (count === 0) return money(sum);
      if (count === items.length) return '—';
      return money(sum) + ' · ' + t('partial');
    };
    $('outgoing').textContent = amount(results.give, totals.outgoing);
    $('incoming').textContent = amount(results.get, totals.incoming);
    const complete = totals.complete && $('fee').validity.valid && $('fee').value !== '';
    $('net').textContent = complete ? money(totals.net) : '—';
    $('profit').textContent = complete ? money(totals.profit, true) : '—';
    $('margin').textContent = complete && totals.margin !== null ? percentage(totals.margin) : '— %';
    const sign = complete && totals.profit !== 0 ? totals.profit > 0 ? 'positive' : 'negative' : '';
    $('profit').className = sign;
    $('margin').className = ['margin', sign].filter(Boolean).join(' ');
    renderTopUp(results.give, results.get, totals, complete);
    return results;
  }

  function setBusy(next) {
    busy = next;
    $('read').disabled = next;
    $('refresh-price').disabled = next || !current;
    $('manual-form').querySelector('button').disabled = next;
  }

  async function priceCurrent(force = false) {
    priceDate = undefined;
    showStatus('loadingPrices');
    try {
      const data = await fetchPrices(force);
      quotes = indexPrices(data);
      const results = render();
      const missing = [...results.give, ...results.get].filter(item => item.cents === null).length;
      priceDate = data;
      showStatus(missing ? 'missingCount' : 'minimum', { n: missing });
    } catch {
      quotes = undefined;
      render();
      showStatus('fetchError', undefined, true);
    }
  }

  function adopt(offer) {
    current = offer;
    quotes = undefined;
    priceDate = undefined;
    render();
  }

  async function readSteam() {
    if (busy) return;
    setBusy(true);
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const inTrade = Boolean(tab?.id && honestTrade.test(tab.url || ''));
      $('read').hidden = !inTrade;
      $('open-trades').hidden = inTrade;
      if (!inTrade) {
        showStatus('selectTrade');
        return;
      }
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id }, world: 'MAIN', func: readOffer,
      });
      if (!result) {
        adopt({ give: [], get: [] });
        showStatus('noTrade');
        return;
      }
      if (!result.give.length && !result.get.length) {
        adopt({ give: [], get: [] });
        showStatus('emptyTrade');
        return;
      }
      adopt(result);
      await priceCurrent();
    } catch {
      showStatus('readError', undefined, true);
    } finally {
      if (current && !current.give.length && !current.get.length) current = undefined;
      setBusy(false);
    }
  }

  function manualItems(value) {
    return value.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
      const [name, inspect = ''] = line.split(/[;\t]/, 2).map(part => part.trim());
      return { name, inspect, app: 730, quantity: 1 };
    });
  }

  $('read').addEventListener('click', readSteam);
  $('refresh-price').addEventListener('click', async () => {
    if (busy || !current) return;
    setBusy(true);
    try { await priceCurrent(true); } finally { setBusy(false); }
  });
  $('manual-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    const give = manualItems($('manual-give').value);
    const get = manualItems($('manual-get').value);
    if (![...give, ...get].length || [...give, ...get].some(item => !item.name)) {
      manualError = true;
      renderStatus();
      $('manual-status').hidden = false;
      return;
    }
    manualError = false;
    $('manual-status').hidden = true;
    showTab($('tab-trade'), true);
    setBusy(true);
    try { adopt({ give, get }); await priceCurrent(); } finally { setBusy(false); }
  });
  $('fee').addEventListener('input', () => {
    render();
    feeStatus = undefined;
    renderStatus();
  });
  $('fee').addEventListener('change', async () => {
    const status = $('fee-status');
    if (!$('fee').validity.valid || $('fee').value === '') {
      feeStatus = 'invalidFee';
      status.className = 'negative';
      renderStatus();
      return;
    }
    try {
      await chrome.storage.local.set({ fee: $('fee').valueAsNumber });
      feeStatus = 'savedFee';
      status.className = 'muted';
    } catch {
      feeStatus = 'saveError';
      status.className = 'negative';
    }
    renderStatus();
  });

  renderPreferences();
  if (new URLSearchParams(location.search).get('panel') === 'stats') {
    showTab($('tab-stats'));
    markets.openFromQuery();
  }
  chrome.storage.local.get('fee').then(({ fee }) => {
    if (Number.isFinite(fee) && fee >= 0 && fee <= 100) $('fee').value = fee;
    render();
  }).catch(() => {});
  readSteam();
}
