import { decodeHex } from './inspect-vendor.js';
import { t } from './preferences.js';
import { iconPhase, isDoppler } from './phase-icons.js';
import { fadePercent } from './fade.js';

// Paint kits from CSFloat's Doppler table. The price feed can add newer variants.
const phases = new Map([
  ...[415, 416, 417, 568, 617, 619, 1119].map((id, i) =>
    [id, ['Ruby', 'Sapphire', 'Black Pearl', 'Emerald', 'Black Pearl', 'Sapphire', 'Emerald'][i]]),
  ...[418, 569, 852, 1120].flatMap(first =>
    [0, 1, 2, 3].map(offset => [first + offset, 'Phase ' + (offset + 1)])),
  [618, 'Phase 2'],
]);

const wearCodes = new Map([
  ['Factory New', 'FN'], ['Minimal Wear', 'MW'], ['Field-Tested', 'FT'],
  ['Well-Worn', 'WW'], ['Battle-Scarred', 'BS'],
]);

export function withDetails(item) {
  const properties = item.properties ?? [];
  let decoded;
  const certificates = [...properties.filter(([id]) => id === 6).map(([, value]) => value), item.inspect];
  for (const certificate of certificates) {
    if (typeof certificate !== 'string') continue;
    const inspect = certificate.trim().replace(/%20/gi, ' ');
    const hex = /^(?:[\da-f]{10,8192})$/i.test(inspect)
      ? inspect : /csgo_econ_action_preview\s+([\da-f]{10,8192})$/i.exec(inspect)?.[1];
    if (!hex) continue;
    try { decoded = decodeHex(hex); break; } catch { /* Another Steam field can contain a valid certificate. */ }
  }
  const name = item.name || '';
  const wear = [...wearCodes.keys()].find(value => name.endsWith('(' + value + ')'));
  const wearCode = wearCodes.get(wear);
  const edition = /StatTrak™/.test(name) ? 'StatTrak™' : /\bSouvenir\b/.test(name) ? t('souvenir') : '';
  const direct = (id, valid) => properties
    .filter(([property, value]) => property === id && (typeof value === 'number' || value.trim() !== ''))
    .map(([, value]) => Number(value)).find(valid);
  const validFloat = value => Number.isFinite(value) && value >= 0 && value <= 1;
  const value = direct(2, validFloat) ?? decoded?.paintwear;
  const seed = direct(1, n => Number.isSafeInteger(n) && n >= 0 && n <= 1000) ?? decoded?.paintseed;
  return {
    ...item, wear: wearCode ? t(wearCode) : item.exterior, wearCode, edition,
    isSkin: Boolean(wear || item.exterior),
    paint: decoded?.paintindex,
    phase: isDoppler(name) ? phases.get(decoded?.paintindex) ?? iconPhase(item.icon) : undefined,
    float: validFloat(value) ? value : undefined,
    seed,
    fade: fadePercent(name, seed),
    stickers: decoded?.stickers?.length,
    charms: decoded?.keychains?.length,
  };
}

export function describe(item) {
  return [
    item.phase,
    item.wear,
    item.rarity,
    item.edition,
    item.float !== undefined ? 'Float ' + item.float.toFixed(8) : item.isSkin ? t('floatMissing') : '',
    item.fade !== undefined ? 'Fade ' + item.fade.toFixed(2) + '%' : '',
    item.seed !== undefined ? t('pattern', { n: item.seed }) : '',
    item.stickers ? t('stickers', { n: item.stickers }) : '',
    item.charms ? t('charms', { n: item.charms }) : '',
  ].filter(Boolean);
}
