// Steam renders public class descriptions as a JSON argument to BuildHover.
const classes = new Map();

export function readClassDescription(identity) {
  const ids = /^classinfo\/730\/(\d{1,20})(?:\/(\d{1,20}))?\/?$/.exec(identity ?? '');
  if (!ids) return Promise.resolve(null);
  const classKey = '730/' + ids[1] + '/' + (ids[2] ?? '0');
  if (classes.has(classKey)) return classes.get(classKey);
  const request = fetch('/economy/itemclasshover/' + classKey + '?content_only=1&l=english', {
    credentials: 'omit', signal: AbortSignal.timeout(6000),
  }).then(async response => {
    if (!response.ok) throw new Error('Steam item class ' + response.status);
    const body = await response.text();
    const match = /\bBuildHover\(\s*['"][\w-]+['"]\s*,\s*(\{[^\r\n]*\})\s*\);/.exec(body);
    if (!match) throw new Error('Steam item description missing');
    const item = JSON.parse(match[1]);
    if (item.appid != 730 || [item.appid, item.classid, item.instanceid ?? '0'].join('/') !== classKey) {
      throw new Error('Steam item class mismatch');
    }
    const tag = category => item.tags?.find(entry => entry.category === category)?.name;
    return {
      app: 730, classKey, quantity: 1, name: item.market_hash_name || '',
      label: item.market_name || item.name, exterior: tag('Exterior'),
      rarity: tag('Rarity'), icon: item.icon_url,
    };
  }).catch(() => {
    classes.delete(classKey);
    return null;
  });
  if (classes.size >= 300) classes.delete(classes.keys().next().value);
  classes.set(classKey, request);
  return request;
}
