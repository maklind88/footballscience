// Only explicitly selected identifiers may cross the vendor / FS boundary.
// A known FS ID must never be reassigned. Match by exact value, never by name.
function token(v) {
  const id = typeof v === "string" || Number.isSafeInteger(v) ? String(v).trim() : "";
  return id.length <= 193 && !/[\u0000-\u001f\u007f]/.test(id) ? id : "";
}

export function linkChoices(kind, rows, mapping, scope) {
  const choices = [];
  const keyFor = (field) => Object.keys(mapping).find((k) => mapping[k] === field) ?? field;
  for (const key of kind === "test" ? ["playerId"] : ["playerId", "activityId"]) {
    const known = key === "playerId" ? scope.players : scope.activities;
    const seen = new Set();
    for (const row of rows) {
      const external = token(row[keyFor(key)]);
      if (!external || known.has(external) || seen.has(external)) continue;
      seen.add(external);
      const date = token(row[keyFor("date")]);
      const candidates =
        key === "playerId"
          ? [...scope.players]
          : [...scope.activities.values()]
              .filter((a) => a.date === date && (kind !== "drill" || a.type !== "match"))
              .map((a) => a.id);
      if (candidates.length) choices.push({ key, external, candidates });
    }
  }
  return choices;
}

export function verifiedLinks(kind, rows, mapping, scope, links) {
  if (!Array.isArray(links) || links.length > 1000) throw new Error("Check source links");
  const result = { playerId: new Map(), activityId: new Map() };
  if (!links.length) return result;
  const pending = linkChoices(kind, rows, mapping, scope);
  for (const { key, external, id } of links) {
    const choice = pending.find((item) => item.key === key && item.external === external);
    if (!choice?.candidates.includes(id) || result[key].has(external)) throw new Error("Invalid or duplicate source link");
    result[key].set(external, id);
  }
  return result;
}

export function applyLinks(row, lookup) {
  for (const key of ["playerId", "activityId"]) {
    const value = token(row[key]);
    if (lookup[key].has(value)) row[key] = lookup[key].get(value);
  }
  return row;
}
