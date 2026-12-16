import { indexPrices, priceItem } from './pricing.js';
import { isDoppler } from './phase-icons.js';
import { csfloatLabel, csfloatSearch, marketDetail, referenceNote } from './quote-labels.js';
import { money, refreshRates, showRateNote, t, watchPreferences } from './preferences.js';

function listingVariants(slug) {
  const listing = globalThis.stcMarketListing;
  if (listing) {
    const { variants } = listing;
    const choices = [listing.selected, slug, listing.fallback];
    return { variants, selected: choices.find(name => variants.has(name)) ?? variants.keys().next().value };
  }
  if (!/^G\d+A\d+$/i.test(slug)) return { variants: new Map([[slug, slug]]), selected: slug };
}

export function setupMarketOverlay({ name, send, node }) {
  const selection = listingVariants(name);
  if (!selection) return;
  const panel = node('div', 'stc-inline stc-inventory stc-market-comparison');
  panel.id = 'stc-market-comparison';
  function mount() {
    if (panel.isConnected) return;
    const anchor = document.querySelector('.market_listing_nav_container, #market_listing_largeimage');
    const title = document.querySelector('#MainContent h2, main h2, h2');
    if (anchor) anchor.before(panel);
    else if (title) title.after(panel);
    else document.getElementById('mainContents')?.prepend(panel);
  }
  // Steam can replace its initial listing layout during hydration.
  let mountTimer;
  function scheduleMount() {
    if (panel.isConnected || mountTimer) return;
    mountTimer = setTimeout(() => {
      mountTimer = undefined;
      mount();
    }, 180);
  }
  new MutationObserver(scheduleMount).observe(document.documentElement, { childList: true, subtree: true });
  scheduleMount();
  const variant = node('select', 'stc-market-variant');
  for (const [value, label] of selection.variants) variant.add(new Option(label, value));
  variant.value = selection.selected;
  variant.addEventListener('change', render);
  panel.append(node('strong', '', 'CS2RATE'));
  if (selection.variants.size > 1) panel.append(variant);
  const details = node('div');
  panel.append(details);
  let quotes;
  let loading = true;
  let busy = false;

  function render() {
    const name = variant.value;
    const quote = quotes && priceItem({ name, app: 730, quantity: 1 }, quotes);
    const listing = node('a', '', csfloatLabel(quote ? [quote] : []));
    listing.href = csfloatSearch(name);
    listing.target = '_blank';
    listing.rel = 'noopener noreferrer';
    const status = loading ? t('loadingPrices') : quote?.cents != null ? money(quote.cents) :
      t(quote?.reason ?? 'priceMissing');
    const row = node('div', 'stc-market-quotes');
    row.append(listing, node('span', '', status));
    if (quote) for (const label of marketDetail(quote, money)) row.append(node('span', '', label));
    const button = node('button', '', t('statistics'));
    button.type = 'button';
    button.addEventListener('click', () => send('open-stats', { name }).catch(() => {}));
    const footer = node('div', 'stc-note stc-rate');
    showRateNote(footer);
    variant.setAttribute('aria-label', t('marketVariant'));
    details.replaceChildren(row, button, footer);
    const note = isDoppler(name) ? t('marketPhaseRequired') : quote && referenceNote([quote]);
    if (note) details.append(node('div', 'stc-note', note));
  }

  async function refresh() {
    if (busy) return;
    busy = true;
    try {
      quotes = indexPrices(await send('prices'));
    } catch { /* Leave the last quote visible during a network failure. */ }
    finally {
      busy = false;
      loading = false;
      render();
    }
  }

  render();
  watchPreferences(render);
  refresh();
  setInterval(() => {
    if (!document.hidden) { refresh(); refreshRates(); }
  }, 60_000);
}
