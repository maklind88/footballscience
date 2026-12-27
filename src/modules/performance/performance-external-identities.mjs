// External names belong to one source and one team. Never infer an identity from a shirt or GPS number.
const clean = value => value.normalize("NFC").trim().replace(/ +/gu, " ");
export const nameKey = value => clean(value).toLowerCase();

function checkedName(value) {
  if (typeof value !== "string" || value.length > 120 || !/\p{L}/u.test(value) ||
      /[\p{C}|<>]|[^\S ]/u.test(value))
    throw new Error("Use a name of up to 120 characters. Separate aliases with |.");
  return clean(value);
}

function rosterIndex(roster) {
  const index = new Map();
  for (const { id, name } of roster) {
    if (!name) continue;
    const key = nameKey(name);
    index.set(key, index.has(key) ? null : id);
  }
  return index;
}

export function externalIdentities(items, players, roster = []) {
  if (!Array.isArray(items) || items.length > 500) throw new Error("Choose up to 500 players.");
  const reserved = rosterIndex(roster);
  const used = new Set(), seen = new Set();
  return items.map(item => {
    const { playerId, name, aliases, retired } = item ?? {};
    if (!players.has(playerId) || seen.has(playerId)) throw new Error("Choose each current Squad player only once.");
    if (!Array.isArray(aliases) || aliases.length > 12 || typeof retired !== "boolean" ||
        Object.keys(item).some(k => !["playerId","name","aliases","retired"].includes(k)))
      throw new Error("Enter a Whistle name and up to 12 aliases.");
    seen.add(playerId);
    const names = [name, ...aliases].map(checkedName);
    for (const label of names) {
      const key = nameKey(label);
      if (used.has(key)) throw new Error("A name or alias appears twice. Each name must identify just one player.");
      if (reserved.has(key) && reserved.get(key) !== playerId)
        throw new Error("A name or alias belongs to another Squad profile. Check the player.");
      used.add(key);
    }
    return { playerId, name: names[0], aliases: names.slice(1), retired };
  }).sort((a,b) => a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0);
}

// Match only explicitly saved names. A historical link must be reviewed before using it for a current session.
export function reviewExternalNames(items, roster, names) {
  if (!Array.isArray(names) || !names.length || names.length > 500) throw new Error("Provide 1 to 500 names.");
  const reserved = rosterIndex(roster);
  const lookup = new Map(), counts = new Map();
  for (const row of items) {
    for (const label of [row.name, ...row.aliases]) {
      const key = nameKey(label);
      lookup.set(key, lookup.has(key) || (reserved.has(key) && reserved.get(key) !== row.playerId) ? null : row);
    }
  }
  const results = names.map((value,index) => {
    const key = nameKey(checkedName(value));
    const row = lookup.get(key);
    if (!row) return { index, reason: lookup.has(key) ? "conflict" : "unmatched" };
    if (row.retired) return { index, reason:"historical" };
    counts.set(row.playerId, (counts.get(row.playerId) || 0) + 1);
    return { index, playerId: row.playerId, via: key === nameKey(row.name) ? "name" : "alias" };
  });
  return results.map(row => counts.get(row.playerId)>1 ? { index: row.index, reason:"duplicate" } : row);
}
