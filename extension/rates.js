const url = 'https://open.er-api.com/v6/latest/USD';
let pending;

export async function getRates() {
  const { exchangeRateCache } = await chrome.storage.local.get('exchangeRateCache');
  if (exchangeRateCache?.next > Date.now()) return exchangeRateCache;
  if (!pending) {
    pending = load().finally(() => { pending = undefined; });
  }
  return await pending.catch(() => exchangeRateCache);
}

async function load() {
  const response = await fetch(url, {
    credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('Currency rates unavailable');
  const data = await response.json();
  if (data.result !== 'success' || data.base_code !== 'USD' || data.rates?.USD !== 1) {
    throw new Error('Invalid currency rates');
  }
  const now = Date.now();
  const result = {
    updated: Number(data.time_last_update_unix) * 1000 || now,
    next: Math.max(now + 3_600_000, Number(data.time_next_update_unix) * 1000 || now),
    rates: Object.fromEntries(Object.entries(data.rates)
      .filter(([code, value]) => /^[A-Z]{3}$/.test(code) && Number.isFinite(value) && value > 0)),
  };
  await chrome.storage.local.set({ exchangeRateCache: result });
  return result;
}
