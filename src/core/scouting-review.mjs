// Review one owned Scouting generation. Never normalise the input through the
// workspace renderer: it fills defaults and may drop older or unknown fields.
const key = "football-scouting-v1";
const labels = new Map(Object.entries({
  lists: "Lists", reports: "Reports", targets: "Targets", roleModels: "Role models",
  contactLog: "Contact log", savedViews: "Saved views", favoriteRecordIds: "Favourites",
  compareRecordIds: "Compared players", comparisonLab: "Comparison settings",
  playerSnapshots: "Player snapshots", marketIntel: "Market intelligence",
  myTeam: "My Team", shadowXi: "Shadow XI", databaseFilters: "Database filters",
  activeTab: "Open tab", selectedRecordId: "Selected player", profileTab: "Profile tab",
  profileRoleProfileId: "Role selection", databaseExpandedRecordId: "Expanded player",
  profileSpiderSeasonMode: "Chart mode", profileSpiderSeasonValue: "Chart season",
}));
const isObject = value => value && typeof value === "object" && !Array.isArray(value);
function parse(value) {
  const state = JSON.parse(value);
  if (!isObject(state) || !Object.keys(state).length) throw new Error("Invalid Scouting copy");
  return state;
}
const fields = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])];
const get = (data, name) => Object.hasOwn(data, name) ? data[name] : undefined;
function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, i) => same(item, b[i]));
  return !!(isObject(a) && isObject(b)) && Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every(k => Object.hasOwn(b, k) && same(a[k], b[k]));
}
function describe(name, a, b) {
  const label = labels.get(name) || "Other stored field";
  if (a === undefined) return label + " (second copy only)";
  if (b === undefined) return label + " (first copy only)";
  if (Array.isArray(a) && Array.isArray(b)) return label + " (" + a.length + " vs " + b.length + " entries)";
  if (!isObject(a) || !isObject(b)) return label;
  const different = fields(a, b).filter(k => !same(get(a,k), get(b,k)));
  if (name === "playerSnapshots") {
    const onlyFirst = different.filter(k => !Object.hasOwn(b,k)).length;
    const onlySecond = different.filter(k => !Object.hasOwn(a,k)).length;
    return label + " (" + onlyFirst + " first only, " + onlySecond + " second only, " +
      (different.length - onlyFirst - onlySecond) + " changed)";
  }
  const known = ["activeBoardId", "boards", "selectedSlotId", "formation", "positions", "slots", "meta",
    "search", "season", "position", "country", "sort", "updatedAt", "recordIds"];
  return label + " (" + different.map(k => known.includes(k) ? k : "other property").join(", ") + ")";
}
export function compareFields(a, b) {
  return fields(a,b).filter(k => !same(get(a,k), get(b,k))).map(k => describe(k, get(a,k), get(b,k)));
}

export async function compareScoutingCopies({ options, scope, scouting, current, review }) {
  const doc = review.ownerDocument;
  const { storage, storageKey, snapshotPolicy: { hashString } } = options;
  const readEntry = () => JSON.parse(storage.getItem(storageKey))?.entries?.[key];
  const entry = readEntry();
  const { base, latest } = scouting;
  if (!current() || entry?.principalScope !== scope || entry.pendingCentralSync !== true ||
      entry.localWritePrepared || entry.deletedAt || (entry.pendingBaseRevision ?? entry.serverRevision) !== base ||
      entry.serverRevision > latest || !Number.isSafeInteger(base) || !Number.isSafeInteger(latest) || latest <= base) {
    throw new Error("Review unavailable");
  }
  const raw = storage.getItem(key);
  const stamp = JSON.stringify(entry);
  const unchanged = () => {
    if (!current()) return false;
    try {
      const info = options.getScoutingConflict();
      return info?.base === base && info.latest === latest && JSON.stringify(readEntry()) === stamp && storage.getItem(key) === raw;
    } catch { return false; }
  };
  const response = await options.readScoutingForReview();
  if (!unchanged() || response?.revision !== latest) throw new Error("Copies changed");
  const local = parse(raw), team = parse(response.value);
  const verified = raw.length === entry.size && hashString(raw) === entry.hash;
  const element = (tag, text) => {
    const el = doc.createElement(tag);
    el.textContent = text;
    review.append(el);
    return el;
  };
  const describePair = (title, a, b) => {
    const diff = compareFields(a,b);
    element("p", title + (diff.length ? " differ in " + diff.join(", ") + "." : " have identical content."));
  };
  review.replaceChildren();
  element("p", "Draft based on version " + base + " · Team version " + latest + ". " +
    (verified ? "Draft matches its saved marker." : "Draft marker could not be verified. Keep both copies."));
  describePair("Draft and team", local, team);
  const search = element("button", "Find saved base version");
  search.type = "button";
  const status = element("p", "The draft may differ from its original version. Both copies remain unchanged.");
  const active = () => search.isConnected && unchanged();
  search.onclick = async () => {
    if (search.disabled) return;
    search.disabled = true;
    try {
      if (!active()) throw new Error("Review changed");
      const { findScoutingBase } = await import("./scouting-review-history.mjs");
      const history = await findScoutingBase({
        indexedDB: options.indexedDB, databaseName: options.databaseName, storeName: options.snapshotStoreName,
        scope, base, hashString, isCurrent: () => search.isConnected && current(), onProgress: (count, total) => {
          if (count % 10 === 0) status.textContent = "Checking browser history… " + count + " of " + total;
        }
      });
      if (!active()) throw new Error("Review changed");
      if (history.status === "found") {
        const original = parse(history.value);
        status.textContent = "Found a matching saved copy for version " + base + ".";
        describePair("Original and draft", original, local);
        describePair("Original and team", original, team);
      } else {
        status.textContent = "No unique confirmed browser copy for version " + base + " (" + history.status + "). " +
          (history.unverified || 0) + " unverified candidates.";
      }
    } catch {
      status.textContent = "Could not complete the comparison. Reopen Storage health.";
    }
  };
}
