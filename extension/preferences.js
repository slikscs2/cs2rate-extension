import { languages, translate } from './languages.js';

export const currencies = ['USD', 'RUB', 'CNY', 'EUR', 'KZT', 'UAH', 'GBP', 'TRY', 'PLN', 'BRL', 'JPY', 'KRW', 'CAD', 'AUD', 'CHF', 'SEK', 'AED', 'INR'];
export const ratesSource = 'https://www.exchangerate-api.com';
const listeners = new Set();
const formats = new Map();
let language = 'en';
let choice = 'auto';
let currency = 'USD';
let cache;
let ratesRequest;
let loading = false;

function chooseLanguage(value) {
  const browser = chrome.i18n.getUILanguage();
  const requested = value && value !== 'auto' ? value : browser;
  const base = requested.split('-')[0];
  return Object.keys(languages).find(code => code.toLowerCase() === requested.toLowerCase()) ||
    Object.keys(languages).find(code => code.split('-')[0] === base) || 'en';
}

function notify() {
  for (const listener of listeners) listener();
}

export const t = (key, values) => translate(language, key, values);
export const locale = () => language;
export const preferences = () => ({ language, choice, currency });

export function watchPreferences(listener) {
  listeners.add(listener);
}

export async function initializePreferences() {
  const stored = await chrome.storage.local.get(['language', 'currency', 'exchangeRateCache']).catch(() => ({}));
  choice = stored.language || 'auto';
  language = chooseLanguage(choice);
  currency = currencies.includes(stored.currency) ? stored.currency : 'USD';
  cache = stored.exchangeRateCache;

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.language) {
      choice = changes.language.newValue || 'auto';
      language = chooseLanguage(choice);
    }
    if (changes.currency) {
      currency = currencies.includes(changes.currency.newValue) ? changes.currency.newValue : 'USD';
    }
    if (changes.exchangeRateCache) cache = changes.exchangeRateCache.newValue;
    if (changes.language || changes.currency || changes.exchangeRateCache) {
      notify();
      if (changes.currency) refreshRates();
    }
  });
  refreshRates();
}

export async function refreshRates() {
  if (currency === 'USD' || ratesRequest || (cache?.next > Date.now() && rateFor(currency))) return;
  loading = true;
  notify();
  ratesRequest = Promise.resolve().then(() => chrome.runtime.sendMessage({ type: 'currency-rates' }));
  try {
    const response = await ratesRequest;
    if (response?.ok && response.result) cache = response.result;
  } catch {
    // Amounts stay in USD until a rate is available.
  } finally {
    ratesRequest = undefined;
    loading = false;
    notify();
  }
}

function rateFor(code) {
  const rate = cache?.rates?.[code];
  return Number.isFinite(rate) && rate > 0 ? rate : undefined;
}

export function displayCurrency() {
  return currency === 'USD' || rateFor(currency) ? currency : 'USD';
}

export function rateStatus() {
  if (currency === 'USD') return '';
  if (!rateFor(currency)) return t(loading ? 'rateLoading' : 'rateUnavailable', { code: currency });
  return t('rateFrom', { date: new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(cache.updated) });
}

function numberFormat(style, signDisplay, code) {
  const key = [language, style, signDisplay, code].join(':');
  if (!formats.has(key)) {
    formats.set(key, new Intl.NumberFormat(language, style === 'currency'
      ? { style, currency: code, signDisplay }
      : { style, maximumFractionDigits: 2, signDisplay }));
  }
  return formats.get(key);
}

export function money(cents, signed = false, bound) {
  const code = displayCurrency();
  const amount = cents / 100 * (code === 'USD' ? 1 : rateFor(code));
  const formatter = numberFormat('currency', signed ? 'exceptZero' : 'auto', code);
  if (!bound || code === 'USD') return formatter.format(amount);
  const factor = 10 ** formatter.resolvedOptions().maximumFractionDigits;
  // Keep the displayed minimum/maximum on the safe side of the exact bound.
  const adjusted = bound === 'min' ? Math.ceil(amount * factor - 1e-8) : Math.floor(amount * factor + 1e-8);
  return formatter.format(adjusted / factor);
}

export const percentage = amount => numberFormat('percent', 'exceptZero').format(amount);

export function localize(root) {
  for (const element of root.querySelectorAll('[data-i18n]')) element.textContent = t(element.dataset.i18n);
  for (const element of root.querySelectorAll('[data-i18n-aria]')) element.setAttribute('aria-label', t(element.dataset.i18nAria));
  for (const element of root.querySelectorAll('[data-i18n-title]')) element.title = t(element.dataset.i18nTitle);
  if (root.documentElement) root.documentElement.lang = language;
}

export function showRateNote(container) {
  const status = rateStatus();
  container.hidden = !status;
  if (!status) {
    container.replaceChildren();
    return;
  }
  const source = document.createElement('a');
  source.href = ratesSource;
  source.target = '_blank';
  source.rel = 'noopener noreferrer';
  source.textContent = 'Rates By Exchange Rate API';
  container.replaceChildren(status, ' · ', source);
}
