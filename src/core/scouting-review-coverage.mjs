// A read-only, directional comparison. The Scouting renderer normalises older
// snapshots and can silently drop fields, so never use it on the copies here.
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const text = value => typeof value === "string";
const id = value => text(value) && value.trim().length > 0;
const arrayOf = (value, valid) => Array.isArray(value) && value.every(valid);
const timestamp = value => text(value) && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));

function sameItems(a, b, compare) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => compare(v, b[i]));
}

function same(a, b) {
  if (typeof a === "number" && !Number.isFinite(a)) return false;
  if (a === b) return true;
  if (Array.isArray(a)) return sameItems(a, b, same);
  return record(a) && record(b) && Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every(key => Object.hasOwn(b, key) && same(a[key], b[key]));
}

// Exceptions apply only to direct children of the specified object. Missing
// JSON properties are distinct from null, empty objects and empty strings.
function fields(local, team, rules) {
  if (!record(local) || !record(team)) return false;
  for (const key of new Set([...Object.keys(local), ...Object.keys(team)])) {
    const a = Object.hasOwn(local, key) ? local[key] : undefined;
    const b = Object.hasOwn(team, key) ? team[key] : undefined;
    const check = Object.hasOwn(rules, key) ? rules[key] : same;
    if (!check(a, b)) return false;
  }
  return true;
}

const optionalPair = valid => (a, b) => (a === undefined || valid(a)) && (b === undefined || valid(b));
const viewText = optionalPair(text);
const viewIds = optionalPair(value => arrayOf(value, text));
const filterRules = { query: viewText, season: viewText, countries: viewIds, metricId: viewText, metricIds: viewIds };
const boardRules = { updatedAt: (a, b) => timestamp(a) && timestamp(b) };
const shadowRules = { boards: (a, b) => sameItems(a, b, (first, second) => fields(first, second, boardRules)) };
const comparisonRules = {
  playerIds: (a, b) => sameItems(a, b, (before, after) => before === after || (before === "" && id(after))),
};

const playerAdditions = new Set([
  "nationalityCode", "nationalityLabel", "height", "weight", "dateOfBirth", "bestRole", "summary", "facts", "metrics",
]);
function snapshotsCovered(local, team) {
  const keys = Object.keys(local);
  if (keys.length !== Object.keys(team).length) return false;
  return keys.every(key => {
    if (!Object.hasOwn(team, key)) return false;
    const before = local[key], after = team[key];
    if (!Object.keys(before).every(k => Object.hasOwn(after, k) && same(before[k], after[k]))) return false;
    return Object.keys(after).every(k => Object.hasOwn(before, k) || (playerAdditions.has(k) &&
      (k === "facts" || k === "metrics" ? arrayOf(after[k], record) : text(after[k]))));
  });
}

const reviewRules = {
  activeTab: viewText, profileTab: viewText, profileRoleProfileId: viewText,
  databaseFilters: (a, b) => fields(a, b, filterRules),
  shadowXi: (a, b) => fields(a, b, shadowRules),
  comparisonLab: (a, b) => fields(a, b, comparisonRules),
  playerSnapshots: snapshotsCovered,
  marketIntel: (a, b) => record(b) && (a === undefined ? !Object.keys(b).length : same(a, b)),
};

function isScouting(value) {
  return record(value) && id(value.activeTab) && record(value.databaseFilters) &&
    ["targets", "roleModels", "lists", "reports", "savedViews", "contactLog"].every(k => arrayOf(value[k], record)) &&
    arrayOf(value.favoriteRecordIds, id) && arrayOf(value.compareRecordIds, id) &&
    record(value.myTeam) && record(value.myTeam.slots) && record(value.shadowXi) && record(value.shadowXi.slots) &&
    arrayOf(value.shadowXi.boards, board => record(board) && id(board.id) && record(board.slots)) &&
    record(value.comparisonLab) && arrayOf(value.comparisonLab.playerIds, item => item === "" || id(item)) &&
    record(value.playerSnapshots) && Object.entries(value.playerSnapshots).every(([key, snapshot]) =>
      id(key) && record(snapshot) && snapshot.recordId === key);
}

export function teamCoversScoutingDraft(copy, hashString) {
  try {
    const { raw, team, pendingValue, entry } = copy;
    const registered = pendingValue ?? raw;
    if (!text(raw) || !text(team) || !text(registered) || !record(entry) ||
        entry.size !== registered.length || !id(entry.hash) || hashString(registered) !== entry.hash) return false;
    const published = JSON.parse(team);
    if (!isScouting(published)) return false;
    const covered = source => {
      const local = JSON.parse(source);
      return isScouting(local) && fields(local, published, reviewRules);
    };
    // Neither a candidate base nor a confirmed base can stand in for a draft.
    return covered(raw) && (registered === raw || covered(registered));
  } catch {
    return false;
  }
}
