import { locale, t } from './preferences.js';

const origin = 'https://cs2rate.pro';
const games = [['cs2', 'CS2'], ['dota-2', 'Dota 2'], ['rust', 'Rust']];
const categories = { markets: ['market', 'sell'], freebies: ['cases', 'giveaway', 'free-offer'] };
const maxAge = 5 * 60_000;

function httpsLink(value, internal = false) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value, origin);
    if (url.protocol === 'https:' && !url.username && !url.password &&
        (!internal || url.origin === origin)) return url;
  } catch { /* Invalid links are omitted. */ }
  return null;
}

async function getSiteRankings() {
  const { siteRankings } = await chrome.storage.local.get('siteRankings').catch(() => ({}));
  const cached = Array.isArray(siteRankings?.rows) ? siteRankings : null;
  if (cached && Date.now() - cached.at < maxAge) return cached;
  try {
    const response = await fetch(origin + '/api/site', {
      credentials: 'omit', signal: AbortSignal.timeout(9000),
    });
    if (!response.ok) throw new Error('CS2RATE HTTP ' + response.status);
    const payload = await response.json();
    if (!Array.isArray(payload?.rankings)) throw new Error('Invalid CS2RATE rankings');
    const fields = ['game', 'category', 'title', 'titleEn', 'body', 'bodyEn', 'rank', 'fees',
      'feesEn', 'withdraw', 'withdrawEn', 'bonus', 'bonusEn', 'promoCode', 'reviewPath', 'url'];
    const rows = payload.rankings.filter(row => row?.title && games.some(([id]) => id === row.game))
      .map(row => Object.fromEntries(fields.filter(key => ['string', 'number'].includes(typeof row[key]))
        .map(key => [key, typeof row[key] === 'string' ? row[key].slice(0, 4000) : row[key]])));
    const fresh = { rows, at: Date.now() };
    await chrome.storage.local.set({ siteRankings: fresh }).catch(() => {});
    return fresh;
  } catch (error) {
    if (cached) return { ...cached, stale: true };
    throw error;
  }
}

export function setupSiteContent(root) {
  const panels = Object.fromEntries(Object.keys(categories).map(kind => [kind, root.getElementById('panel-' + kind)]));
  let game = 'cs2';
  let data;
  let busy = false;
  let failed = false;
  const make = (tag, text, className) => {
    const element = root.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  };
  const localized = (row, field) => locale() === 'ru' ? row[field] : row[field + 'En'] || row[field];

  function link(label, url, className) {
    const element = make('a', label, className);
    element.href = url.href;
    element.target = '_blank';
    element.rel = 'noopener noreferrer';
    return element;
  }

  function renderRow(entry, kind) {
    const row = make('li', '', 'site-row');
    const header = make('div', '', 'site-row-heading');
    header.append(make('strong', localized(entry, 'title')));
    const description = localized(entry, 'body');
    if (description && description !== localized(entry, 'bonus')) header.append(make('p', description, 'muted'));
    if (kind === 'markets' && entry.rank !== undefined && entry.rank !== '') {
      header.append(make('span', t('siteRank', { rank: entry.rank }), 'site-rank'));
    }
    row.append(header);
    const fields = kind === 'markets' ? [['fees', 'fee'], ['withdraw', 'siteWithdraw']] :
      [['bonus', 'siteBonus'], ['promoCode', 'sitePromo']];
    const extra = make('dl', '', 'site-row-details');
    for (const [field, label] of fields) {
      const value = localized(entry, field);
      if (value) extra.append(make('dt', t(label)), make('dd', value));
    }
    if (extra.children.length) row.append(extra);
    const actions = make('div', '', 'site-actions');
    const review = httpsLink(entry.reviewPath, true);
    const visit = httpsLink(entry.url);
    if (review) {
      if (locale() !== 'ru' && entry.titleEn && entry.bodyEn) review.searchParams.set('lang', 'en');
      actions.append(link(t('siteReview'), review, 'secondary'));
    }
    if (visit) actions.append(link(t('ratingOpen'), visit, 'secondary'));
    if (actions.children.length) row.append(actions);
    return row;
  }

  function render() {
    for (const [kind, panel] of Object.entries(panels)) {
      const rows = data?.rows.filter(row => row.game === game && categories[kind].includes(row.category)) ?? [];
      const status = busy && !data ? 'siteLoading' : failed ? 'siteError' :
        data?.stale ? 'siteCached' : data && !rows.length ? 'siteEmpty' : null;
      panel.querySelector('.site-status').textContent = status ? t(status) : '';
      panel.querySelector('.site-retry').hidden = !failed && !data?.stale;
      panel.querySelector('select').value = game;
      panel.querySelector('ul').replaceChildren(...rows.map(row => renderRow(row, kind)));
    }
  }

  async function load() {
    if (busy || (data && !data.stale && Date.now() - data.at < maxAge)) return;
    busy = true;
    failed = false;
    render();
    try { data = await getSiteRankings(); }
    catch { failed = true; }
    finally { busy = false; render(); }
  }

  for (const panel of Object.values(panels)) {
    const select = panel.querySelector('select');
    for (const [id, label] of games) select.add(new Option(label, id));
    select.addEventListener('change', () => { game = select.value; render(); load(); });
    panel.querySelector('.site-retry').addEventListener('click', load);
  }
  return { render, load };
}
