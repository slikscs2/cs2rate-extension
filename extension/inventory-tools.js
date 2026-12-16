const wearOrder = ['Factory New', 'Minimal Wear', 'Field-Tested', 'Well-Worn', 'Battle-Scarred'];
const rarityOrder = ['default', 'common', 'uncommon', 'rare', 'mythical', 'legendary', 'ancient', 'immortal'];
const collator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });

function rank(item, field) {
  if (field === 'price') return item.cents;
  if (field === 'float') return item.float;
  if (field === 'fade') return item.fade;
  if (field === 'phase') return item.phase;
  if (field === 'name') return item.label || item.name || undefined;
  if (field === 'wear') {
    const index = wearOrder.findIndex(wear => item.name.endsWith('(' + wear + ')'));
    return index >= 0 ? index : undefined;
  }
  const index = rarityOrder.indexOf(item.rarityCode?.replace(/_(weapon|character)$/, ''));
  return index >= 0 ? index : undefined;
}

export function orderInventory(items, field, direction) {
  return items.filter(item => item.key).map(item => ({ key: item.key, value: rank(item, field) }))
    .sort((a, b) => {
      if (a.value == null) return b.value == null ? 0 : 1;
      if (b.value == null) return -1;
      return (typeof a.value === 'number' ? a.value - b.value : collator.compare(a.value, b.value)) * direction;
    }).map(item => item.key);
}

export function findInventoryItems(items, query) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  return items.filter(item => {
    const desc = [item.name, item.label, item.phase, item.phase?.replace('Phase ', 'P'), item.wear, item.exterior, item.rarity]
      .filter(Boolean).join(' ').toLowerCase();
    return terms.every(term => desc.includes(term));
  });
}
