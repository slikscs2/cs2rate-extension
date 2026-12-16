import { describe } from './details.js';
import { csfloatLabel, marketDetail, referenceNote } from './quote-labels.js';

const originalTitles = new WeakMap();
const phaseCodes = { 'Black Pearl': 'BP', Ruby: 'Ruby', Sapphire: 'Sapph.', Emerald: 'Emer.' };

export function paintBadge(element, item, formatMoney, showDetails = false) {
  const phase = phaseCodes[item.phase] ?? item.phase?.replace('Phase ', 'P');
  element.dataset.stcPrice = item.cents == null ? '—' : formatMoney(item.cents * item.quantity) + (item.reference ? '*' : '');
  setBadge(element, 'stcPhase', phase);
  const edition = item.edition === 'StatTrak™' ? 'ST' : item.edition ? 'SV' : '';
  const variant = phase ?? (item.fade !== undefined ? item.fade.toFixed(1) + '%' : '');
  setBadge(element, 'stcUpper', [variant, showDetails && item.wearCode, showDetails && edition].filter(Boolean).join(' '));
  setBadge(element, 'stcFloat', showDetails && item.float !== undefined ? item.float.toFixed(5) : '');
  if (showDetails) {
    if (!originalTitles.has(element)) originalTitles.set(element, element.getAttribute('title'));
    const info = [originalTitles.get(element), item.label || item.name, csfloatLabel([item]) + ' ' +
      element.dataset.stcPrice.replace(/\*$/, ''), ...marketDetail(item, formatMoney), ...describe(item), referenceNote([item])];
    element.title = [...new Set(info.filter(Boolean))].join(' · ');
  } else {
    restoreTitle(element);
  }
}

function setBadge(element, key, value) {
  if (value) element.dataset[key] = value;
  else delete element.dataset[key];
}

function restoreTitle(element) {
  if (!originalTitles.has(element)) return;
  const title = originalTitles.get(element);
  if (title === null) element.removeAttribute('title');
  else element.title = title;
  originalTitles.delete(element);
}

export function clearBadge(element) {
  for (const key of ['stcPrice', 'stcUpper', 'stcPhase', 'stcFloat']) delete element.dataset[key];
  restoreTitle(element);
}
