import { summarizePrices } from './pricing.js';
import { t } from './preferences.js';

const markets = [['Steam', 'steamCents'], ['BUFF · Bid', 'buffCents']];

export function marketTotals(items, formatTotal) {
  if (!items.length) return [];
  return markets.flatMap(([label, field]) => {
    const total = summarizePrices(items, field);
    return total.missing < total.count ? [label + ' ' + formatTotal(total)] : [];
  });
}

export function marketDetail(item, money) {
  return markets.flatMap(([label, field]) => item[field] == null ? [] : [label + ' ' + money(item[field])]);
}

export function csfloatLabel(items) {
  return items.some(item => item.reference) ? 'CSFloat*' : 'CSFloat';
}

export function referenceNote(items) {
  return items.some(item => item.reference) ? t('boardReference') : '';
}

export function csfloatSearch(name, phase) {
  const url = new URL('https://csfloat.com/search');
  url.searchParams.set('market_hash_name', phase ? name + ' [' + phase + ']' : name);
  url.searchParams.set('sort_by', 'lowest_price');
  return url.href;
}
