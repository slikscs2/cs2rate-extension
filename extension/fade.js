import { AcidFadeCalculator, AmberFadeCalculator, FadeCalculator } from './fade-vendor.js';

const calculators = new Map([
  ['Fade', FadeCalculator], ['Amber Fade', AmberFadeCalculator], ['Acid Fade', AcidFadeCalculator],
]);
const tables = new Map();

export function fadePercent(name, seed) {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 1000) return undefined;
  const match = /^(?:★\s*)?(?:StatTrak™\s+|Souvenir\s+)?(.+?) \| (Fade|Amber Fade|Acid Fade)(?: \(|$)/.exec(name);
  if (!match) return undefined;
  const [, weapon, finish] = match;
  const calculator = calculators.get(finish);
  if (!calculator.getSupportedWeapons().includes(weapon)) return undefined;
  const key = finish + '\n' + weapon;
  if (!tables.has(key)) tables.set(key, calculator.getFadePercentages(weapon));
  const percentage = tables.get(key)[seed]?.percentage;
  return Number.isFinite(percentage) ? percentage : undefined;
}
