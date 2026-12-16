import { fetchPrices, indexPrices, priceItem } from './pricing.js';
import { getRates } from './rates.js';
import { csfloatSearch } from './quote-labels.js';

const steamCurrencies = {
  1: 'USD', 2: 'GBP', 3: 'EUR', 4: 'CHF', 5: 'RUB', 6: 'PLN', 7: 'BRL', 8: 'JPY', 9: 'NOK',
  10: 'IDR', 11: 'MYR', 12: 'PHP', 13: 'SGD', 14: 'THB', 15: 'VND', 16: 'KRW', 17: 'TRY',
  18: 'UAH', 19: 'MXN', 20: 'CAD', 21: 'AUD', 22: 'NZD', 23: 'CNY', 24: 'INR', 25: 'CLP',
  26: 'PEN', 27: 'COP', 28: 'ZAR', 29: 'HKD', 30: 'TWD', 31: 'SAR', 32: 'AED', 33: 'SEK',
  34: 'ARS', 35: 'ILS', 36: 'BYN', 37: 'KZT', 38: 'KWD', 39: 'QAR', 40: 'CRC', 41: 'UYU',
};
const historyCache = new Map();
const DAY = 86_400_000;

export const steamListing = name => 'https://steamcommunity.com/market/listings/730/' + encodeURIComponent(name);
export const floatListing = csfloatSearch;

async function request(url, format) {
  const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(8500) });
  if (!response.ok) throw new Error('Market data unavailable: HTTP ' + response.status);
  return response[format]();
}

function daily(points) {
  const days = new Map();
  for (const point of points.sort((a, b) => a.time - b.time)) {
    if (!Number.isFinite(point.time) || !Number.isSafeInteger(point.cents) || point.cents <= 0) continue;
    const time = Math.floor(point.time / DAY) * DAY;
    days.set(time, { time, cents: point.cents });
  }
  return [...days.values()].slice(-370);
}

export function readSteamHistory(html, name) {
  const snapshot = /<script\b[^>]*\bid=["']valve-ssr-data["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
  if (!snapshot) return null;
  const page = JSON.parse(snapshot[1]);
  const state = page.renderContext?.queryData;
  const data = (typeof state === 'string' ? JSON.parse(state) : state)?.queries?.find(query =>
    query.queryKey?.[1] === 'pricehistory' && query.queryKey?.[2] === 730 && query.queryKey?.[3] === name)?.state?.data;
  if (!data || !Array.isArray(data.prices)) return null;
  const code = steamCurrencies[data.ecurrency];
  if (!code) return null;
  let lowest;
  for (const loader of page.loaderData ?? []) {
    let data;
    try { data = typeof loader === 'string' ? JSON.parse(loader) : loader; } catch { continue; }
    if (!Array.isArray(data?.buckets)) continue;
    const bucket = data.buckets.find(entry => entry.bucket_id === name);
    if (Number(bucket?.min_price) > 0) lowest = Number(bucket.min_price);
  }
  return { code, lowest, points: data.prices.map(row => ({ time: row.time * 1000, amount: row.price_median })) };
}

async function steamHistory(name) {
  const html = await request(steamListing(name) + '?l=english', 'text');
  const history = readSteamHistory(html, name);
  if (!history) return { points: [] };
  const rate = history.code === 'USD' ? 1 : (await getRates())?.rates?.[history.code];
  if (!rate) return { points: [], sourceCurrency: history.code };
  return {
    sourceCurrency: history.code,
    lowest: history.lowest ? Math.round(history.lowest / rate) : null,
    points: daily(history.points.map(({ time, amount }) => ({ time, cents: Math.round(amount / rate * 100) }))),
  };
}

async function steamQuote(name) {
  const params = new URLSearchParams({ appid: '730', currency: '1', market_hash_name: name });
  const body = await request('https://steamcommunity.com/market/priceoverview/?' + params, 'json');
  const price = /^\$\s*([\d,]+(?:\.\d{2})?)$/.exec(body?.lowest_price ?? '');
  return body.success && price ? Math.round(Number(price[1].replace(/,/g, '')) * 100) : null;
}

async function steamMarketData(name) {
  const history = await steamHistory(name).catch(() => ({ points: [] }));
  if (!history.lowest) history.lowest = await steamQuote(name).catch(() => null);
  return history;
}

async function floatHistory(name) {
  const data = await request('https://csfloat.com/api/v1/history/' + encodeURIComponent(name) + '/graph', 'json');
  const rows = Array.isArray(data) ? data : data?.data;
  return Array.isArray(rows) ? daily(rows.map(row => ({ time: Date.parse(row.day), cents: Math.round(row.avg_price) }))) : [];
}

export async function getMarketStats(name, paintIndex, phaseName) {
  const key = [name, paintIndex, phaseName].join('\n');
  const cached = historyCache.get(key);
  if (cached?.expires > Date.now()) return cached.result;
  const [steamGraph, floatGraph, priceFeed] = await Promise.allSettled([
    steamMarketData(name), floatHistory(name), fetchPrices(),
  ]);
  const value = (entry, fallback) => entry.status === 'fulfilled' ? entry.value : fallback;
  const prices = value(priceFeed, null);
  const quote = prices && priceItem({ name, app: 730, quantity: 1, paint: paintIndex, phase: phaseName }, indexPrices(prices));
  const result = {
    steam: value(steamGraph, { points: [] }),
    float: { points: value(floatGraph, []), lowest: quote?.cents ?? null, reference: quote?.reference },
    phase: quote?.phase ?? phaseName,
  };
  if (result.steam.points.length && result.float.points.length) {
    if (historyCache.size >= 24) historyCache.delete(historyCache.keys().next().value);
    historyCache.set(key, { result, expires: Date.now() + 300_000 });
  }
  return result;
}
