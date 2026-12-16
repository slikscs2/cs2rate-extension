// This function is serialized into Steam's main JavaScript world.
export function readOffer(includeInventory = false, offerId, cardId) {
  const frame = offerId ? document.getElementById('stc-offer-reader') : null;
  const page = offerId ? frame?.contentDocument : document;
  if (!page || (offerId && page.location?.pathname !== '/tradeoffer/' + offerId + '/')) return null;

  function readItem(item, amount, defaults = {}) {
    const asset = item?.parent_item ?? item;
    const description = asset?.description ?? item?.description ?? defaults.legacy?.description ?? defaults.legacy ?? asset;
    const tags = Array.isArray(description?.tags) ? description.tags : [];
    const tag = category => {
      const match = tags.find(entry => entry.category === category);
      return match?.localized_tag_name || match?.name;
    };
    const assetId = String(asset?.assetid ?? asset?.id ?? defaults.id ?? '');
    const contextId = String(asset?.contextid ?? defaults.context ?? '2');
    const app = Number(asset?.appid ?? description?.appid ?? defaults.app);
    const properties = [];
    function collect(value, depth = 0) {
      if (!value || typeof value !== 'object' || depth > 3) return;
      if (value.propertyid != null || value.def_index != null) {
        const id = Number(value.propertyid ?? value.def_index);
        const raw = id === 1 ? value.int_value : id === 2 ? value.float_value : value.string_value;
        const candidate = raw ?? value.value;
        if ([1, 2, 6].includes(id) && (typeof candidate === 'number' ||
            (typeof candidate === 'string' && candidate.length <= 16384))) properties.push([id, candidate]);
        return;
      }
      if (value.asset_properties) collect(value.asset_properties, depth + 1);
      else for (const entry of Object.values(value)) collect(entry, depth + 1);
    }
    if (app === 730) {
      collect(asset?.asset_properties);
      if (item !== asset) collect(item?.asset_properties);
      collect(defaults.properties);
      if (defaults.legacy !== asset) collect(defaults.legacy?.asset_properties);
      if (description !== asset) collect(description?.asset_properties);
    }
    const actions = [description?.actions, description?.market_actions, description?.owner_actions]
      .flatMap(value => Array.isArray(value) ? value : []);
    const inline = actions.find(action => /csgo_econ_action_preview(?:%20|\s)[a-f\d]{10,8192}$/i.test(action?.link))?.link;
    const quantity = Number(amount ?? asset?.amount);
    return {
      key: assetId ? contextId + ':' + assetId : '',
      classKey: description?.classid ?? asset?.classid
        ? [app, asset?.classid ?? description.classid, asset?.instanceid ?? description?.instanceid ?? '0'].join('/')
        : '',
      app,
      element: asset?.element?.id || (assetId && app ? 'item' + app + '_' + contextId + '_' + assetId : ''),
      name: description?.market_hash_name || '',
      label: description?.market_name || description?.name || '',
      quantity: Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 1,
      exterior: tag('Exterior'),
      rarity: tag('Rarity'),
      rarityCode: tags.find(entry => entry.category === 'Rarity')?.internal_name,
      icon: description?.icon_url || description?.icon_url_large || '',
      inspect: inline || '',
      properties: properties.filter(([id, value], index) =>
        properties.findIndex(([otherId, otherValue]) => id === otherId && value === otherValue) === index),
    };
  }

  if (cardId) {
    const card = page.getElementById('tradeofferid_' + cardId);
    return [...(card?.querySelectorAll('.trade_item') ?? [])].map(tile => {
      const item = tile.rgItem ?? tile.querySelector('.item')?.rgItem;
      return item ? readItem(item, item.amount) : null;
    });
  }

  function readSide(container, user) {
    const items = [];
    for (const slot of container.querySelectorAll('.trade_slot')) {
      const element = slot.querySelector('.slot_inner')?.firstElementChild;
      if (!element && !slot.hasItem) continue;
      const stack = element?.rgItem ?? slot.rgItem;
      const asset = stack?.parent_item ?? stack;
      const id = String(asset?.assetid ?? asset?.id ?? '');
      const context = asset?.contextid ?? '2';
      const app = Number(asset?.appid ?? stack?.appid);
      const inventory = id && app === 730 ? user?.getInventory?.(app, Number(context)) : undefined;
      items.push({
        ...readItem(stack, stack?.amount, { id, context, app,
          properties: inventory?.m_rgAssetProperties?.[id] ?? inventory?.m_rgAssets?.[id]?.asset_properties,
          legacy: inventory?.rgInventory?.[id],
        }),
        slot: slot.id,
        element: element?.id,
      });
    }
    const currency = page.getElementById(container.id + '_currency');
    for (const slot of currency?.children ?? []) {
      if (slot.querySelector('.slot_inner')?.firstElementChild) items.push({ app: 0, quantity: 1 });
    }
    return items;
  }

  function readInventory() {
    const active = window.g_ActiveInventory;
    if (Number(active?.appid) !== 730) return null;
    const modern = 'm_bFullyLoaded' in active;
    if (modern && !active.m_bFullyLoaded && !active.m_promiseLoadCompleteInventory && !active.m_tsLastError &&
        typeof active.LoadCompleteInventory === 'function') {
      active.LoadCompleteInventory();
    }
    const children = active.m_rgChildInventories ?? active.rgChildInventories;
    const sources = children ? Object.values(children).filter(Boolean) : [active];
    const items = new Map();
    for (const source of sources) {
      for (const [id, asset] of Object.entries(source.m_rgAssets ?? source.rgInventory ?? {})) {
        if (!asset) continue;
        const item = readItem(asset, asset.original_amount ?? asset.amount, {
          id, app: 730, context: source.contextid, properties: source.m_rgAssetProperties?.[id],
          legacy: source.rgInventory?.[id],
        });
        if (item.key) items.set(item.key, item);
      }
    }
    const selected = active.selectedItem ? readItem(active.selectedItem) : null;
    const complete = modern ? active.m_bFullyLoaded : !active.BIsPendingInventory?.();
    const identity = String(active.m_steamid ?? active.owner?.GetSteamId?.() ?? '') + ':' + active.contextid;
    return { items: [...items.values()], complete, identity, selected: items.get(selected?.key) ?? selected };
  }

  const containers = ['your_slots', 'their_slots'].map(id => page.getElementById(id));
  const view = page.defaultView;
  const offer = containers.every(Boolean) ? {
    give: readSide(containers[0], view?.UserYou),
    get: readSide(containers[1], view?.UserThem),
  } : null;
  return includeInventory ? { offer, inventory: readInventory() } : offer;
}

// Keep Steam's native item holders, drag handlers and pagination.
export function sortSteamInventory(identity, keys) {
  const active = window.g_ActiveInventory;
  if (Number(active?.appid) !== 730 || active?.bInPagingTransition ||
      typeof active.LayoutPages !== 'function') return false;
  const id = String(active.m_steamid ?? active.owner?.GetSteamId?.() ?? '') + ':' + active.contextid;
  if (id !== identity) return false;
  const children = active.m_rgChildInventories ?? active.rgChildInventories;
  const baselineKey = Symbol.for('steam-trade-check.inventory-original-order');
  const baseline = window[baselineKey] ?? (window[baselineKey] = new WeakMap());
  const rank = new Map((keys ?? []).map((key, index) => [key, index]));
  let changed = false;
  for (const inventory of children ? Object.values(children).filter(Boolean) : [active]) {
    const holders = inventory.m_rgItemElements ?? inventory.rgItemElements;
    if (!Array.isArray(holders) || !holders.length) continue;
    if (!baseline.has(inventory)) {
      if (!keys) continue;
      baseline.set(inventory, new Map(holders.map((holder, index) => [holder, index])));
    }
    const original = baseline.get(inventory);
    for (const holder of holders) if (!original.has(holder)) original.set(holder, original.size);
    const getRank = holder => {
      const asset = (holder?.[0] ?? holder)?.rgItem;
      return rank.get(String(asset?.contextid ?? inventory.contextid) + ':' + (asset?.assetid ?? asset?.id)) ?? Infinity;
    };
    const next = [...holders].sort((a, b) => (keys ? getRank(a) - getRank(b) : 0) || original.get(a) - original.get(b));
    next.forEach((holder, i) => {
      if (holders[i] !== holder) {
        holders[i] = holder;
        changed = true;
      }
    });
    if (!keys) baseline.delete(inventory);
  }
  if (!changed) return true;
  active.LayoutPages();
  if (active.bFilterApplied) window.Filter?.ReApplyFilter?.();
  active.SetActivePage?.(0);
  return true;
}

export function jumpToSteamItem(identity, wanted) {
  const active = window.g_ActiveInventory;
  if (Number(active?.appid) !== 730) return null;
  const id = String(active.m_steamid ?? active.owner?.GetSteamId?.() ?? '') + ':' + active.contextid;
  if (id !== identity) return null;
  const separator = wanted.indexOf(':');
  const context = wanted.slice(0, separator);
  const assetId = wanted.slice(separator + 1);
  const child = active.m_rgChildInventories?.[context] ?? active.rgChildInventories?.[context] ?? active;
  const asset = (child.m_rgAssets ?? child.rgInventory)?.[assetId];
  const item = asset?.element ?? document.getElementById('item730_' + context + '_' + assetId);
  const holder = asset?.homeElement ?? item?.parentElement;
  if (!item || !holder) return { reason: 'itemUnavailable' };
  if (item.closest('.trade_slot')) return { element: item.id };
  if (holder.filtered || holder.style.display === 'none') return { reason: 'itemFiltered' };
  const pages = active.m_rgPages;
  if (pages?.length > 1 && !window.g_bEnableDynamicSizing) {
    const containing = pages.findIndex(page => page.m_$Page?.[0] === holder.parentElement);
    const page = containing >= 0 ? containing : pages.findIndex((entry, index) =>
      active.GetPageItems(index).some(candidate => (candidate?.[0] ?? candidate) === holder));
    if (page >= 0) active.SetActivePage(page);
  } else {
    active.EnsurePageActiveForItem?.(item);
  }
  if (asset && !window.g_bIsTrading) {
    const argument = pages && window.$J ? window.$J(item) : item;
    active.SelectItem?.(null, argument, asset, false);
  }
  return { element: item.id };
}
