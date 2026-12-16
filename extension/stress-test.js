import { makeStressTest } from './pricing.js';
import { money, percentage, t } from './preferences.js';

export function createStressTest(node, addLine) {
  const element = node('details', 'stc-stress');
  element.id = 'stc-stress-test';
  const summary = node('summary');
  const note = node('p', 'stc-note');
  const content = node('div', 'stc-stress-body');
  const itemLabel = node('label');
  const select = node('select');
  select.id = 'stc-stress-item';
  itemLabel.htmlFor = select.id;
  const controls = node('div', 'stc-stress-controls');
  const priceLabel = node('label');
  const price = node('output');
  const reset = node('button');
  reset.type = 'button';
  const slider = node('input');
  slider.type = 'range';
  slider.id = 'stc-stress-price';
  slider.min = '0';
  slider.step = '1';
  priceLabel.htmlFor = slider.id;
  price.htmlFor = slider.id;
  controls.append(priceLabel, price, reset);
  const thresholds = node('div', 'stc-stress-thresholds');
  const result = node('div', 'stc-stress-result');
  const announcement = node('span', 'stc-visually-hidden');
  announcement.setAttribute('role', 'status');
  content.append(itemLabel, select, controls, slider, thresholds, result, announcement);
  element.append(summary, note, content);

  let choices = [];
  let active;
  let scenario;
  let totals;
  let commission;
  let reference;

  function optionText({ item, side }) {
    const phase = item.phase ? ' · ' + item.phase : '';
    const count = item.quantity > 1 ? ' × ' + item.quantity : '';
    return t(side) + ' · ' + (item.label || item.name) + phase + count;
  }

  function formatThreshold(threshold) {
    if (threshold.state) return t('stress_' + threshold.state);
    return t(threshold.bound === 'min' ? 'stress_from' : 'stress_to', {
      price: money(threshold.cents, false, threshold.bound),
    });
  }

  function outcome(value) {
    const calculated = scenario.evaluate(value);
    if (calculated.profit < 0) return { calculated, key: 'stress_loss', band: 'loss' };
    if (calculated.outgoing && calculated.net >= Math.ceil(calculated.outgoing * 105 / 100)) {
      return { calculated, key: 'stress_goal', band: 'goal' };
    }
    const key = calculated.profit === 0 ? 'stress_even' : calculated.margin === null ? 'stress_noMargin' : 'stress_below';
    return { calculated, key, band: 'neutral' };
  }

  function renderValue(announce = false) {
    const amount = slider.valueAsNumber;
    const { calculated, key, band } = outcome(amount);
    price.value = money(amount);
    slider.setAttribute('aria-valuetext', price.value);
    reset.disabled = amount === active.item.cents;
    const caption = [money(calculated.profit, true), calculated.margin === null ? '' : percentage(calculated.margin)]
      .filter(Boolean).join(' · ');
    result.replaceChildren();
    addLine(result, t('stress_result'), caption, band === 'goal' ? 'stc-profit' : band === 'loss' ? 'stc-loss' : '');
    result.append(node('p', 'stc-note', t(key)));
    if (announce) announcement.textContent = t('stress_result') + ' ' + caption + '. ' + t(key);
  }

  function configure(selected, keepPrice = false) {
    const previous = slider.valueAsNumber;
    const keep = keepPrice && active?.id === selected.id && Number.isFinite(previous) && previous !== reference;
    active = selected;
    reference = active.item.cents;
    scenario = makeStressTest(totals, active.side, active.item, commission);
    const maximum = Math.max(reference + 50, Math.ceil(reference * 1.6), keep ? previous : 0,
      ...[scenario.goal, scenario.noLoss].map(mark => Math.ceil((mark.cents ?? 0) * 1.12)));
    slider.max = String(maximum);
    slider.value = String(keep ? previous : reference);
    const boundaries = [scenario.goal, scenario.noLoss].filter(mark => mark.cents !== undefined)
      .map(mark => mark.cents + (mark.bound === 'max' ? 1 : 0));
    if (!scenario.evaluate(0).outgoing && scenario.evaluate(1).outgoing) boundaries.push(1);
    const edges = [...new Set([0, ...boundaries.filter(edge => edge > 0 && edge < maximum), maximum])]
      .sort((a, b) => a - b);
    const stops = edges.slice(0, -1).map((edge, index) => {
      const { band } = outcome(edge);
      return 'var(--stc-stress-' + band + ') ' + (edge / maximum * 100) + '% ' + (edges[index + 1] / maximum * 100) + '%';
    });
    slider.style.setProperty('--stc-stress-track', stops.length > 1
      ? 'linear-gradient(to right, ' + stops.join(', ') + ')'
      : 'var(--stc-stress-' + outcome(0).band + ')');
    thresholds.replaceChildren();
    addLine(thresholds, t('stress_target'), formatThreshold(scenario.goal));
    addLine(thresholds, t('stress_noLoss'), formatThreshold(scenario.noLoss));
    renderValue();
  }

  slider.addEventListener('input', () => renderValue());
  slider.addEventListener('change', () => renderValue(true));
  reset.addEventListener('click', () => {
    slider.value = String(reference);
    renderValue(true);
    slider.focus();
  });
  select.addEventListener('change', () => configure(choices.find(choice => choice.id === select.value)));

  function update(rows, currentTotals, fee) {
    totals = currentTotals;
    commission = fee;
    summary.textContent = t('stress_title');
    itemLabel.textContent = t('stress_item');
    priceLabel.textContent = t('stress_price');
    reset.textContent = t('stress_reset');
    const hasItems = rows.give.length + rows.get.length > 0;
    element.hidden = !hasItems;
    content.hidden = !totals.complete;
    note.hidden = totals.complete;
    note.textContent = t('waitPrices');
    if (!totals.complete) return;

    choices = ['get', 'give'].flatMap(side => rows[side].filter(item => item.cents > 0)
      .map((item, index) => ({ id: side + ':' + (item.key || item.element || item.slot || index), side, item })));
    const selected = choices.find(choice => choice.id === active?.id)
      ?? choices.reduce((most, choice) => choice.item.cents > (most?.item.cents ?? 0) ? choice : most, null);
    content.hidden = !selected;
    if (!selected) return;
    select.replaceChildren(...choices.map(choice => {
      const option = node('option', '', optionText(choice));
      option.value = choice.id;
      return option;
    }));
    select.value = selected.id;
    configure(selected, true);
  }

  return { element, update };
}
