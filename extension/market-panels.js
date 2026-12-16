import { fetchPrices } from './pricing.js';
import { floatListing, steamListing } from './market-data.js';
import { locale, money, ratesSource, showRateNote, t } from './preferences.js';

const DAY = 86_400_000;
function node(tag, label, className) {
  const element = document.createElement(tag);
  if (label !== undefined) element.textContent = label;
  if (className) element.className = className;
  return element;
}

function external(label, url, className) {
  const link = node('a', label, className);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

export function setupMarketPanels(root) {
  const $ = id => root.getElementById(id);
  const field = $('stats-item');
  const chart = $('stats-chart');
  const hint = $('stats-hint');
  const date = value => new Intl.DateTimeFormat(locale(), {
    month: 'short', day: 'numeric', timeZone: 'UTC',
  }).format(value);
  let names;
  let loadingNames;
  let item;
  let days = 30;
  let busy = false;
  let stats;
  let cursor;

  function draw(series, from, until) {
    const ctx = chart.getContext('2d');
    const width = chart.width;
    const height = chart.height;
    const values = series.flatMap(source => source.points.map(point => point.cents));
    ctx.clearRect(0, 0, width, height);
    if (!values.length) return;
    let min = Math.min(...values);
    let max = Math.max(...values);
    if (min === max) { min *= 0.9; max *= 1.1; }
    ctx.font = '12px system-ui';
    const left = Math.max(70, ctx.measureText(money(max)).width + 12);
    const right = width - 14;
    const top = 14;
    const bottom = height - 23;
    const x = time => left + (time - from) / (until - from) * (right - left);
    const y = cents => bottom - (cents - min) / (max - min) * (bottom - top);
    ctx.textBaseline = 'middle';
    for (let tick = 0; tick <= 3; tick += 1) {
      const cents = min + tick * (max - min) / 3;
      ctx.strokeStyle = '#41463b';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left, y(cents));
      ctx.lineTo(right, y(cents));
      ctx.stroke();
      ctx.fillStyle = '#b7baac';
      ctx.textAlign = 'right';
      ctx.fillText(money(cents), left - 6, y(cents));
    }
    ctx.textAlign = 'left';
    ctx.fillText(date(from), left, height - 8);
    ctx.textAlign = 'right';
    ctx.fillText(date(until), right, height - 8);

    for (const source of series) {
      ctx.strokeStyle = source.color;
      ctx.fillStyle = source.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      source.points.forEach((point, index) => {
        if (index && point.time - source.points[index - 1].time <= 2 * DAY) ctx.lineTo(x(point.time), y(point.cents));
        else ctx.moveTo(x(point.time), y(point.cents));
      });
      ctx.stroke();
      for (const point of source.points) {
        ctx.beginPath();
        ctx.arc(x(point.time), y(point.cents), source.points.length > 35 ? 1.6 : 2.4, 0, 2 * Math.PI);
        ctx.fill();
      }
    }

    const hover = cursor === undefined ? [] : series.flatMap(source => {
      const target = from + (cursor - left) / (right - left) * (until - from);
      const point = source.points.reduce((best, entry) =>
        !best || Math.abs(entry.time - target) < Math.abs(best.time - target) ? entry : best, null);
      if (!point) return [];
      ctx.fillStyle = source.color;
      ctx.beginPath();
      ctx.arc(x(point.time), y(point.cents), 4, 0, 2 * Math.PI);
      ctx.fill();
      return source.label + ' · ' + date(point.time) + ' · ' + money(point.cents);
    });
    hint.hidden = !hover.length;
    hint.textContent = hover.join(' / ');
  }

  function sources() {
    const today = Math.floor(Date.now() / DAY) * DAY;
    const from = today - (days - 1) * DAY;
    const until = today + 1;
    const series = [
      { ...stats.steam, label: t('statsSteam'), color: '#c4c6cf', url: steamListing(item.name) },
      { ...stats.float, label: t('statsFloat'), color: '#e5c28a', url: floatListing(item.name, stats.phase) },
    ].map(source => ({ ...source, points: source.points.filter(point => point.time >= from && point.time <= until) }));
    return { series, from, until };
  }

  function renderStats() {
    $('stats-status').textContent = busy ? t('statsLoading') : '';
    $('stats-result').hidden = !stats;
    if (!stats) return;
    const { series, from, until } = sources();
    $('stats-sources').replaceChildren(...series.map(source => {
      const card = node('div', undefined, 'stats-source');
      const link = external(source.label, source.url);
      link.style.color = source.color;
      const low = source.lowest == null ? '—' : money(source.lowest) + (source.reference ? '*' : '');
      const last = source.points.at(-1);
      card.append(link, node('div', t('statsLow') + ' · ' + low),
        node('div', last ? t('statsLatest') + ' · ' + money(last.cents) + ' · ' + date(last.time) : t('statsNoHistory'), 'muted'));
      return card;
    }));
    const hasPoints = series.some(source => source.points.length);
    chart.hidden = !hasPoints;
    chart.setAttribute('aria-label', t('statistics'));
    if (hasPoints) draw(series, from, until);
    else hint.hidden = true;
    const notes = [];
    const steamConverted = stats.steam.sourceCurrency && stats.steam.sourceCurrency !== 'USD' && stats.steam.points.length;
    if (stats.phase) notes.push(t('statsPhase'));
    if (stats.float.reference) notes.push(t('boardReference'));
    if (steamConverted) notes.push(t('statsRates'));
    $('stats-note').textContent = notes.join(' ');
    showRateNote($('stats-rate'));
    if (steamConverted && $('stats-rate').hidden) {
      $('stats-note').append(' ', external('Rates By Exchange Rate API', ratesSource));
    }
  }

  async function load(name, paint, phase) {
    if (busy) return;
    busy = true;
    $('stats-form').querySelector('button').disabled = true;
    item = { name, paint, phase };
    stats = undefined;
    cursor = undefined;
    renderStats();
    try {
      const response = await chrome.runtime.sendMessage({ type: 'market-stats', name, paint, phase });
      if (!response?.ok || !response.result) throw new Error('market-stats');
      stats = response.result;
    } catch {
      stats = { steam: { points: [] }, float: { points: [] } };
    } finally {
      busy = false;
      $('stats-form').querySelector('button').disabled = false;
      renderStats();
    }
  }

  $('stats-form').addEventListener('submit', event => {
    event.preventDefault();
    const name = field.value.trim();
    if (name) load(name, name === item?.name ? item.paint : undefined, name === item?.name ? item.phase : undefined);
  });
  $('stats-period').addEventListener('change', event => {
    days = Number(event.target.value);
    cursor = undefined;
    renderStats();
  });
  chart.addEventListener('pointermove', event => {
    if (!stats) return;
    cursor = event.offsetX * chart.width / chart.clientWidth;
    const { series, from, until } = sources();
    draw(series, from, until);
  });
  chart.addEventListener('pointerleave', () => {
    cursor = undefined;
    renderStats();
  });

  function suggestions() {
    const query = field.value.trim().toLowerCase();
    const matches = query.length >= 2 ? (names ?? []).filter(name => name.toLowerCase().includes(query)).slice(0, 16) : [];
    $('stats-names').replaceChildren(...matches.map(name => new Option(name)));
  }

  function prepareSearch() {
    if (names || loadingNames) return;
    loadingNames = true;
    fetchPrices().then(data => {
      names = data.regular.map(row => row.market_hash_name);
      suggestions();
    }).catch(() => {}).finally(() => { loadingNames = false; });
  }
  field.addEventListener('focus', prepareSearch);
  field.addEventListener('input', suggestions);

  function render() {
    for (const option of $('stats-period').options) option.textContent = t('statsDays', { n: option.value });
    renderStats();
  }

  function openFromQuery() {
    const params = new URLSearchParams(location.search);
    const name = params.get('item')?.trim();
    const raw = params.get('paint');
    const paint = raw && /^\d+$/.test(raw) ? Number(raw) : undefined;
    if (name && name.length <= 220) {
      field.value = name;
      load(name, paint, params.get('phase') || undefined);
    }
  }

  return { render, openFromQuery };
}
