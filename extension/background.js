import { jumpToSteamItem, readOffer, sortSteamInventory } from './steam.js';
import { fetchPrices } from './pricing.js';
import { getRates } from './rates.js';
import { getMarketStats } from './market-data.js';

const pagePath = /^https:\/\/steamcommunity\.com\/(?:tradeoffer\/(?:\d+|new)|(?:(?:id|profiles)\/[^/?#]+|my)\/(?:inventory|tradeoffers(?:\/sent)?))\/?(?:[?#]|$)/;
const marketPath = /^https:\/\/steamcommunity\.com\/market\/listings\/730\/[^/?#]+(?:\/[^/?#]+)?\/?(?:[?#]|$)/;
const phaseName = value => typeof value === 'string' &&
  /^(?:Phase [1-4]|Ruby|Sapphire|Black Pearl|Emerald)$/.test(value) ? value : undefined;

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const steamPage = sender.frameId === 0 && sender.tab?.id && pagePath.test(sender.url || '');
  const marketPage = sender.frameId === 0 && sender.tab?.id && marketPath.test(sender.url || '');
  const popupUrl = chrome.runtime.getURL('popup.html');
  const popup = sender.url === popupUrl || sender.url?.startsWith(popupUrl + '?');
  if (message.type === 'currency-rates' && (steamPage || marketPage || popup)) {
    getRates().then(result => reply({ ok: true, result }), () => reply({ ok: false }));
    return true;
  }
  if (message.type === 'market-stats' && popup && typeof message.name === 'string' &&
      message.name.length > 0 && message.name.length <= 220) {
    const paint = Number.isSafeInteger(message.paint) && message.paint >= 0 ? message.paint : undefined;
    getMarketStats(message.name, paint, phaseName(message.phase))
      .then(result => reply({ ok: true, result }), () => reply({ ok: false }));
    return true;
  }
  if (message.type === 'open-stats' && (steamPage || marketPage) &&
      typeof message.name === 'string' && message.name.length > 0 && message.name.length <= 220) {
    const params = new URLSearchParams({ panel: 'stats', item: message.name });
    if (Number.isSafeInteger(message.paint) && message.paint >= 0) params.set('paint', String(message.paint));
    const phase = phaseName(message.phase);
    if (phase) params.set('phase', phase);
    chrome.tabs.create({ url: popupUrl + '?' + params }).then(() => reply({ ok: true }), () => reply({ ok: false }));
    return true;
  }
  if (message.type === 'prices' && (steamPage || marketPage)) {
    fetchPrices(message.force === true).then(result => reply({ ok: true, result }), () => reply({ ok: false }));
    return true;
  }
  if (!steamPage) return;
  let func;
  let args;
  if (message.type === 'read') {
    func = readOffer;
    args = [true];
  } else if (message.type === 'read-list-entry' && /^\d{1,20}$/.test(message.id)) {
    func = readOffer;
    args = [false, message.id];
  } else if (message.type === 'read-list-tiles' && /^\d{1,20}$/.test(message.id)) {
    func = readOffer;
    args = [false, null, message.id];
  } else if (message.type === 'sort') {
    func = sortSteamInventory;
    args = [message.identity, message.keys];
  } else if (message.type === 'jump') {
    func = jumpToSteamItem;
    args = [message.identity, message.key];
  } else {
    return;
  }
  chrome.scripting.executeScript({
    target: { tabId: sender.tab.id }, world: 'MAIN', func, args,
  }).then(([{ result }]) => reply({ ok: true, result }), () => reply({ ok: false }));
  return true;
});
