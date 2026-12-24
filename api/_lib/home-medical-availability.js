const { isAppStateDatabaseEnabled, listAppStateRecords } = require("./app-state-records-database.js");
const { isWellnessDay } = require("./wellness-body-report.cjs");

const schema = "availability-v1";
const queryNames = new Set(["keys", "homeMedical", "homeDate", "fresh", "forceFresh", "bypassSnapshot"]);

function validHomeMedicalQuery(params, medicalKey) {
  return [...params.keys()].every(name => queryNames.has(name) && params.getAll(name).length === 1) &&
    params.get("keys") === medicalKey && params.get("homeMedical") === schema && isWellnessDay(params.get("homeDate"));
}

// Legacy reads can create buckets and seed missing database rows. Home must never
// trigger repairs, or resurrect deleted medical records from a storage backup.
async function readSources({ medicalKey, profilesKey, hubKey, readStorageStateObject }) {
  const keys = [medicalKey, profilesKey, hubKey];
  const storageRead = key => readStorageStateObject(key, { fresh: true });
  let rows;
  if (isAppStateDatabaseEnabled()) {
    const result = await listAppStateRecords("global", keys);
    if (!result.ok) throw new Error("Availability sources unavailable.");
    rows = result.entries;
    // A legacy access policy must still apply if the hub has not migrated.
    if (!rows.some(row => row.key === hubKey)) rows.push(await storageRead(hubKey));
  } else {
    rows = await Promise.all(keys.map(storageRead));
  }
  return Object.fromEntries(rows.filter(row => row && keys.includes(row.key) && !row.removed)
    .map(row => [row.key, row.value]));
}

async function rosterFilter(medical, profiles) {
  // Match cloneMedicalState, including the default roster for unversioned legacy data.
  const seed = !Array.isArray(medical.players) || (!medical.rosterVersion && !medical.players.length);
  const players = seed ? (await import("../../src/modules/medical/medical-default-roster.mjs")).defaultMedicalPlayers : medical.players;
  const roster = new Set(players.filter(player => String(player?.name ?? "").trim()).map(player => player.id));
  const linked = new Map();
  for (const profile of Array.isArray(profiles?.players) ? profiles.players : []) {
    if (profile?.id) linked.set(profile.id, linked.has(profile.id) ? null : profile);
  }
  return id => {
    if (roster.has(id)) return true;
    const profile = linked.get(id);
    return Boolean(profile && !profile.archivedAt && !profile.deletedAt &&
      String(profile.name || profile.displayName || "").trim());
  };
}

async function readHomeMedicalAvailability(actor, date, contracts) {
  const { medicalKey, profilesKey, filterStateEntriesForActor, sanitizeMedicalRecordForCoach } = contracts;
  const sources = await readSources(contracts);
  const entries = await filterStateEntriesForActor(actor, sources);
  const response = homeMedical => ({ ok: true, entries: {}, metadata: {}, absentKeys: [], deniedKeys: [], homeMedical });
  const unavailable = () => response({ schema, unavailable: true });
  if (!entries[medicalKey]) return unavailable();
  // Coach projection normalizes a malformed source to an empty array. Do not
  // transform corrupt data into a successful zero count.
  let medical, profiles;
  try {
    medical = JSON.parse(entries[medicalKey]);
    if (!Array.isArray(medical?.records)) return unavailable();
    if (entries[medicalKey] !== sources[medicalKey] && !Array.isArray(JSON.parse(sources[medicalKey])?.records)) return unavailable();
    if (entries[profilesKey]) profiles = JSON.parse(entries[profilesKey]);
  } catch {
    return unavailable();
  }
  const { createArchivedPlayerVisibility } = await import("../../src/modules/squad/archived-player-visibility.mjs");
  const isArchived = createArchivedPlayerVisibility(profiles);
  const isRosterPlayer = await rosterFilter(medical, profiles);
  let logged = 0, limited = 0;
  // As on Home, apply Squad archive visibility to the role's own record list.
  // Coach-safe reads have already removed archived Medical items.
  for (const row of medical.records) {
    if (!row || row.date !== date) continue;
    const { playerId, status } = sanitizeMedicalRecordForCoach(row);
    if (!playerId || !isRosterPlayer(playerId) || isArchived(playerId)) continue;
    logged++;
    if (status !== "full" && status !== "monitor") limited++;
  }
  return response({ schema, date, logged, limited });
}

module.exports = { validHomeMedicalQuery, readHomeMedicalAvailability };
