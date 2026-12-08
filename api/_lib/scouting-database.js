const crypto = require("crypto");
const countryHelpers = import("../../src/modules/scouting/scouting-player-country.mjs");
const { parseJsonBody, readConfig, sendJson, buildSupabaseKeyHeaders } = require("./supabase-admin.js");
const { appendAuditLog } = require("./audit-log.js");
const { fetchFootballScienceProfileForScoutingRecord } = require("./football-science-db.js");
const {
  createScoutingDatasetImportService,
  isScoutingDataAdmin,
} = require("./scouting-dataset-import.js");

const SCOUTING_DATABASE_SCHEMA = "footballscience-scouting-database-v1";
const SCOUTING_WRITE_ROLES = new Set(["admin", "club-admin", "team-admin", "coach", "scout", "analyst"]);
const SCOUTING_DATABASE_MODE_VALUES = new Set(["database", "db", "postgres", "supabase", "dual-write", "dualwrite", "shadow"]);
const SCOUTING_LEGACY_MODE_VALUES = new Set(["legacy", "storage", "app-state", "appstate", "local", "off", "false", "0"]);
const MAX_TEXT_LENGTH = 240;
const MAX_ID_LENGTH = 180;
const MAX_LIMIT = 1000;
const DEFAULT_LIMIT = 500;
const SCOUTING_METRICS_CACHE_MS = 5 * 60 * 1000;
const SCOUTING_DB_REQUEST_TIMEOUT_MS = 15000;
const SCOUTING_MAX_JSON_BODY_BYTES = 1536 * 1024;
const MAX_IMPORT_CHUNK_RECORDS = 80;
const SCOUTING_DEDUPE_PAGE_SIZE = 1000;
const SCOUTING_DEDUPE_MAX_GROUPS = 25;
const SCOUTING_PLAYER_IDENTITY_SELECT =
  "id,canonical_name,sort_name,player_identity_key,source_system,source_player_id,source_aliases,birth_country,passport_country,height_cm,weight_kg,date_of_birth,external_refs,status,metadata,updated_at";
const SCOUTING_RECORD_INDEX = Object.freeze({
  id: 0,
  player: 1,
  team: 2,
  teamWithinTimeframe: 3,
  league: 4,
  season: 5,
  position: 6,
  age: 7,
  matches: 8,
  minutes: 9,
  birthCountry: 10,
  passportCountry: 11,
  height: 12,
  weight: 13,
  metrics: 14,
  sourceSystem: 15,
  playerSourceId: 16,
  sourceRecordId: 17,
  imageUrl: 18,
  playerIdentityId: 19,
  sourceTrace: 20,
  metricQuality: 21,
  dateOfBirth: 22,
});

const SCOUTING_OPTIONS_CACHE_MS = 5 * 60 * 1000;
const SCOUTING_ACTIVE_DATASET_CACHE_MS = 60 * 1000;
const SCOUTING_IMPORT_HISTORY_LIMIT = 20;
let scoutingMetricsCache = { updatedAt: 0, versionId: "", metrics: null };
let scoutingFilterOptionsCache = { updatedAt: 0, versionId: "", options: null };
let scoutingActiveDatasetCache = { updatedAt: 0, version: undefined };
let scoutingDatasetImportService = null;

function normalizeString(value, maxLength = MAX_TEXT_LENGTH) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function normalizeScoutingLeague(value = "") {
  const normalized = normalizeString(value, 180);
  if (!normalized) {
    return "";
  }
  const fixedCountry = normalized.replace(/^scottland\b/i, "Scotland");
  if (/^Scotland\s+SWPL\b/i.test(fixedCountry)) {
    return "Scotland SWPL";
  }
  return fixedCountry;
}

function normalizeNumber(value, fallback = null) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function normalizeMetricKey(value, fallback = "metric") {
  return normalizeString(value || fallback, 120)
    .toLowerCase()
    .replace(/[^a-z0-9_:-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 120) || fallback;
}

function normalizeSortName(value) {
  return normalizeString(value, 180).toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

function normalizeIdentityPart(value, maxLength = 180) {
  return normalizeString(value, maxLength)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeDateValue(value = "") {
  const raw = normalizeString(value, 40);
  if (!raw) {
    return "";
  }
  const iso = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (iso) {
    return `${iso[1]}-${String(iso[2]).padStart(2, "0")}-${String(iso[3]).padStart(2, "0")}`;
  }
  const european = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (european) {
    return `${european[3]}-${String(european[2]).padStart(2, "0")}-${String(european[1]).padStart(2, "0")}`;
  }
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? raw : new Date(parsed).toISOString().slice(0, 10);
}

function normalizeMetricQuality(value = "") {
  const normalized = normalizeString(value, 20).toLowerCase();
  return normalized === "trusted" || normalized === "estimated" || normalized === "missing" ? normalized : "trusted";
}

function recordValue(record = [], key) {
  return Array.isArray(record) ? record[SCOUTING_RECORD_INDEX[key]] : record?.[key];
}

function getClientRecordId(record = {}) {
  return normalizeString(recordValue(record, "id"), MAX_ID_LENGTH);
}

function getClientRecordName(record = {}) {
  return normalizeString(recordValue(record, "player"), 180);
}

function getClientRecordPositionGroup(record = {}) {
  const position = normalizeString(recordValue(record, "position"), 120).toUpperCase();
  const tokens = position.split(/[^A-Z0-9]+/).filter(Boolean);
  if (tokens.some((token) => token.includes("GK"))) return "GK";
  if (tokens.some((token) => ["CB", "RCB", "LCB"].includes(token))) return "CB";
  if (tokens.some((token) => ["RB", "LB", "RWB", "LWB", "WB"].includes(token))) return "FB";
  if (tokens.some((token) => ["DMF", "CMF", "RCMF", "LCMF", "AMF", "MF"].includes(token))) return "MID";
  if (tokens.some((token) => ["RW", "LW", "RWF", "LWF", "WF", "W"].includes(token))) return "WING";
  if (tokens.some((token) => ["CF", "ST", "FW"].includes(token))) return "CF";
  return tokens[0] || "OTHER";
}

function getClientRecordPersonNameKey(record = {}) {
  return normalizeIdentityPart(getClientRecordName(record).replace(/\./g, " "), 180);
}

function getClientRecordNationalityKey(record = {}) {
  return [recordValue(record, "passportCountry"), recordValue(record, "birthCountry")]
    .map((value) => normalizeIdentityPart(value, 120))
    .filter(Boolean)
    .sort()
    .join("|");
}

function getClientRecordSeasonYear(record = {}) {
  const season = normalizeString(recordValue(record, "season"), 80);
  const years = season.match(/\b(?:19|20)\d{2}\b/g);
  if (!years?.length) return 0;
  return Math.max(...years.map((year) => Number(year)).filter(Number.isFinite));
}

function areClientRecordAgesSeasonCompatible(left = {}, right = {}) {
  const leftAge = normalizeNumber(recordValue(left, "age"), null);
  const rightAge = normalizeNumber(recordValue(right, "age"), null);
  if (!Number.isFinite(leftAge) || !Number.isFinite(rightAge)) {
    return true;
  }
  const ageSpread = Math.abs(leftAge - rightAge);
  const leftYear = getClientRecordSeasonYear(left);
  const rightYear = getClientRecordSeasonYear(right);
  if (leftYear && rightYear) {
    const seasonSpread = Math.abs(leftYear - rightYear);
    return ageSpread <= Math.max(3, seasonSpread + 2);
  }
  return ageSpread <= 4;
}

function areClientRecordClubSeasonSignalsCompatible(left = {}, right = {}) {
  const leftTeam = normalizeIdentityPart(recordValue(left, "team"), 180);
  const rightTeam = normalizeIdentityPart(recordValue(right, "team"), 180);
  if (!leftTeam || !rightTeam || leftTeam === rightTeam) {
    return true;
  }
  const leftSeason = normalizeIdentityPart(recordValue(left, "season"), 80);
  const rightSeason = normalizeIdentityPart(recordValue(right, "season"), 80);
  if (leftSeason && rightSeason && leftSeason === rightSeason) {
    const leftAge = normalizeNumber(recordValue(left, "age"), null);
    const rightAge = normalizeNumber(recordValue(right, "age"), null);
    if (Number.isFinite(leftAge) && Number.isFinite(rightAge) && Math.abs(leftAge - rightAge) > 1) {
      return false;
    }
  }
  return true;
}

function areClientRecordPositionsCompatibleForWeakIdentity(left = {}, right = {}) {
  const leftGroup = getClientRecordPositionGroup(left);
  const rightGroup = getClientRecordPositionGroup(right);
  if (!leftGroup || !rightGroup || leftGroup === rightGroup) {
    return true;
  }
  if (leftGroup === "GK" || rightGroup === "GK") {
    return false;
  }
  return true;
}

function areClientRecordsLikelySamePerson(left = {}, right = {}) {
  const leftIdentity = normalizeIdentityPart(recordValue(left, "playerIdentityId"), 180);
  const rightIdentity = normalizeIdentityPart(recordValue(right, "playerIdentityId"), 180);
  if (leftIdentity && rightIdentity && leftIdentity === rightIdentity) {
    return true;
  }
  if (getClientRecordPersonNameKey(left) !== getClientRecordPersonNameKey(right)) {
    return false;
  }
  const leftNationality = getClientRecordNationalityKey(left);
  const rightNationality = getClientRecordNationalityKey(right);
  if (leftNationality && rightNationality && leftNationality !== rightNationality) {
    return false;
  }
  const leftDob = normalizeDateValue(recordValue(left, "dateOfBirth"));
  const rightDob = normalizeDateValue(recordValue(right, "dateOfBirth"));
  if (leftDob && rightDob && leftDob !== rightDob) {
    return false;
  }
  return (
    areClientRecordAgesSeasonCompatible(left, right) &&
    areClientRecordClubSeasonSignalsCompatible(left, right) &&
    areClientRecordPositionsCompatibleForWeakIdentity(left, right)
  );
}

function getClientRecordMetricCount(record = {}) {
  const metrics = recordValue(record, "metrics");
  if (!metrics || typeof metrics !== "object") {
    return 0;
  }
  return Object.values(metrics).filter((value) => value !== null && value !== undefined && value !== "").length;
}

function getClientRepresentativeRecordScore(record = {}, query = {}) {
  const selectedSeason = normalizeString(query.season, 80);
  const seasonMatchBonus = selectedSeason && selectedSeason !== "all" && normalizeString(recordValue(record, "season"), 80) === selectedSeason ? 1000000000 : 0;
  const seasonScore = getClientRecordSeasonYear(record) * 100000;
  const metricsScore = getClientRecordMetricCount(record) * 1000;
  const minutesScore = Math.min(9999, normalizeNumber(recordValue(record, "minutes"), 0) || 0);
  return seasonMatchBonus + seasonScore + metricsScore + minutesScore;
}

function chooseClientRepresentativeRecord(records = [], query = {}) {
  return [...records].sort((left, right) => {
    const scoreDelta = getClientRepresentativeRecordScore(right, query) - getClientRepresentativeRecordScore(left, query);
    if (scoreDelta) return scoreDelta;
    return getClientRecordName(left).localeCompare(getClientRecordName(right));
  })[0] || null;
}

function groupClientRecordsByPerson(records = [], query = {}) {
  const clusters = [];
  for (const record of Array.isArray(records) ? records : []) {
    const identity = normalizeIdentityPart(recordValue(record, "playerIdentityId"), 180);
    let cluster = identity ? clusters.find((item) => item.identity && item.identity === identity) : null;
    if (!cluster) {
      cluster = clusters.find((item) => {
        if (identity && item.identity && item.identity !== identity) {
          return false;
        }
        return item.records.every((candidate) => areClientRecordsLikelySamePerson(record, candidate));
      });
    }
    if (cluster) {
      cluster.records.push(record);
      if (identity && !cluster.identity) {
        cluster.identity = identity;
      }
    } else {
      clusters.push({ identity, records: [record] });
    }
  }
  return clusters.map((cluster) => chooseClientRepresentativeRecord(cluster.records, query)).filter(Boolean);
}

function actorRole(actor = {}) {
  return normalizeString(actor.role || "unknown", 40).toLowerCase();
}

function canWriteScoutingDatabase(actor = {}) {
  return SCOUTING_WRITE_ROLES.has(actorRole(actor));
}

function canAdministerScoutingData(actor = {}) {
  return isScoutingDataAdmin(actor);
}

function isScoutingDatabaseEnabled() {
  const mode = normalizeString(
    process.env.SCOUTING_STORAGE_MODE || process.env.SCOUTING_DATABASE_MODE || process.env.SCOUTING_DUAL_WRITE_MODE,
    80
  ).toLowerCase();
  if (!mode) {
    return false;
  }
  if (SCOUTING_LEGACY_MODE_VALUES.has(mode)) {
    return false;
  }
  if (SCOUTING_DATABASE_MODE_VALUES.has(mode)) {
    return true;
  }
  return true;
}

function isLegacyDirectScoutingImportEnabled() {
  return normalizeString(process.env.SCOUTING_ALLOW_LEGACY_DIRECT_IMPORT, 20).toLowerCase() === "1";
}

function restBaseUrl() {
  const { url, serviceRoleKey } = readConfig();
  if (!url || !serviceRoleKey) {
    return null;
  }
  return {
    url: `${url}/rest/v1`,
    serviceRoleKey,
  };
}

function restHeaders(serviceRoleKey, extra = {}) {
  return {
    ...buildSupabaseKeyHeaders(serviceRoleKey, { contentType: "application/json" }),
    ...extra,
  };
}

async function parseResponse(response) {
  const text = await response.text();
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
}

function parseScoutingDbCount(responseHeaders) {
  if (!responseHeaders || typeof responseHeaders.get !== "function") {
    return null;
  }
  const contentRange = responseHeaders.get("content-range");
  if (!contentRange) {
    return null;
  }
  const match = String(contentRange).match(/\/(\*|[0-9]+)\s*$/);
  if (!match) {
    return null;
  }
  if (match[1] === "*") {
    return null;
  }
  const total = Number(match[1]);
  return Number.isFinite(total) ? total : null;
}

async function dbRequest(path, options = {}) {
  const base = restBaseUrl();
  if (!base) {
    return { ok: false, status: 500, reason: "Missing Supabase database configuration." };
  }
  const headers = restHeaders(base.serviceRoleKey, options.headers || {});
  if (options.includeCount) {
    const existingPrefer = String(headers.Prefer || headers.prefer || "").trim();
    headers.Prefer = existingPrefer ? `${existingPrefer},count=exact` : "count=exact";
  }
  const timeoutController = new AbortController();
  let timedOut = false;
  const timeoutMs = Math.max(1000, Math.min(60000, Number(options.timeoutMs) || SCOUTING_DB_REQUEST_TIMEOUT_MS));
  const timer = setTimeout(() => {
    timedOut = true;
    timeoutController.abort();
  }, timeoutMs);
  const signal = options.signal && typeof AbortSignal.any === "function"
    ? AbortSignal.any([options.signal, timeoutController.signal])
    : timeoutController.signal;
  try {
    const response = await fetch(`${base.url}${path}`, {
      method: options.method || "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal,
    });
    const payload = await parseResponse(response);
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        payload,
        reason: payload?.message || payload?.hint || payload?.details || `Database request failed (${response.status}).`,
      };
    }
    return {
      ok: true,
      status: response.status,
      payload,
      count: parseScoutingDbCount(response.headers),
    };
  } catch (error) {
    return {
      ok: false,
      status: timedOut ? 504 : options.signal?.aborted ? 499 : 503,
      payload: null,
      reason: timedOut
        ? "Scouting database request timed out."
        : options.signal?.aborted
          ? "Scouting database request was cancelled."
          : normalizeString(error?.message, 240) || "Scouting database request failed.",
    };
  } finally {
    clearTimeout(timer);
  }
}

function getScoutingDatasetImportService() {
  if (!scoutingDatasetImportService) {
    scoutingDatasetImportService = createScoutingDatasetImportService({
      appendAuditLog,
      clearCaches: () => {
        scoutingMetricsCache = { updatedAt: 0, versionId: "", metrics: null };
        scoutingFilterOptionsCache = { updatedAt: 0, versionId: "", options: null };
        scoutingActiveDatasetCache = { updatedAt: 0, version: undefined };
      },
      dbRequest,
      isDatabaseEnabled: isScoutingDatabaseEnabled,
      normalizeImportIntent,
      normalizeImportMetric,
      normalizeImportPlayer,
      normalizeImportSeasonRecord,
      resolveScoutingRecordIdentities: resolveScoutingDatasetRecordIdentities,
    });
  }
  return scoutingDatasetImportService;
}

function asLimit(value, fallback = DEFAULT_LIMIT) {
  const limit = Math.floor(Number(value));
  if (!Number.isFinite(limit) || limit <= 0) {
    return fallback;
  }
  return Math.min(limit, MAX_LIMIT);
}

function asOffset(value) {
  const offset = Math.floor(Number(value));
  return Number.isFinite(offset) && offset > 0 ? offset : 0;
}

function asHistoryLimit(value) {
  const limit = Math.floor(Number(value));
  if (!Number.isFinite(limit) || limit <= 0) {
    return SCOUTING_IMPORT_HISTORY_LIMIT;
  }
  return Math.min(limit, 100);
}

function safeIlike(value) {
  return normalizeString(value, 120).toLowerCase().replace(/[*,()]/g, " ").replace(/\s+/g, "%");
}

function metricToClient(row = {}) {
  return {
    id: normalizeString(row.metric_key, 120),
    label: normalizeString(row.label, 160),
    direction: normalizeString(row.direction, 20) === "lower" ? "lower" : "higher",
    unit: normalizeString(row.unit, 40),
    category: normalizeString(row.category, 80),
  };
}

function getScoutingReadTables(activeDatasetVersion = null) {
  return activeDatasetVersion
    ? {
        records: "scouting_active_dataset_records",
        metrics: "scouting_active_dataset_metrics",
        mode: "versioned",
        activeDatasetVersion,
      }
    : {
        records: "scouting_player_seasons",
        metrics: "scouting_metrics",
        mode: "legacy-server",
        activeDatasetVersion: null,
      };
}

async function resolveScoutingReadTables() {
  const now = Date.now();
  if (scoutingActiveDatasetCache.version !== undefined && now - scoutingActiveDatasetCache.updatedAt < SCOUTING_ACTIVE_DATASET_CACHE_MS) {
    return getScoutingReadTables(scoutingActiveDatasetCache.version);
  }
  const result = await dbRequest(
    "/scouting_dataset_versions?select=id,version_number,version_label,data_hash,staged_row_count,staged_metric_count,activated_at,status&status=eq.active&organization_id=is.null&team_id=is.null&order=activated_at.desc&limit=1"
  );
  const version = result.ok && Array.isArray(result.payload) ? result.payload[0] || null : null;
  scoutingActiveDatasetCache = { updatedAt: now, version };
  return getScoutingReadTables(version);
}

function getQueryMetricIds(query = {}) {
  return Array.from(
    new Set(
      String(Array.isArray(query.metricIds) ? query.metricIds.join(",") : query.metricIds || query.metricId || "")
        .split(",")
        .map((item) => normalizeMetricKey(item, ""))
        .filter((item) => item && item !== "all")
    )
  ).slice(0, 20);
}

function getSeasonRowMetricValue(row = {}, metricId = "") {
  const id = normalizeMetricKey(metricId, "");
  const metrics = row.metrics && typeof row.metrics === "object" && !Array.isArray(row.metrics) ? row.metrics : {};
  const rawEntry = metrics[id] ?? metrics[metricId];
  const rawValue = rawEntry && typeof rawEntry === "object" && !Array.isArray(rawEntry) ? rawEntry.value : rawEntry;
  const value = Number(rawValue);
  return Number.isFinite(value) ? value : NaN;
}

function getSeasonRowPositionGroup(row = {}) {
  const tokens = normalizeString(row.position_text, 120).toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  if (!tokens.length) {
    return "GEN";
  }
  if (tokens.some((token) => token === "GK" || token === "GOALKEEPER")) {
    return "GK";
  }
  if (tokens.some((token) => token === "CB" || token.endsWith("CB"))) {
    return "CB";
  }
  if (tokens.some((token) => ["RB", "LB", "RWB", "LWB"].includes(token))) {
    return "FB";
  }
  if (tokens.some((token) => ["DM", "DMF", "CM", "CMF", "RCMF", "LCMF", "AM", "AMF"].includes(token) || token.endsWith("MF"))) {
    return "MF";
  }
  if (tokens.some((token) => ["RW", "LW", "RWF", "LWF", "WF", "W"].includes(token))) {
    return "W";
  }
  if (tokens.some((token) => ["CF", "ST", "FW", "F"].includes(token))) {
    return "FW";
  }
  return tokens[0];
}

function getSeasonRowMetricPercentile(row = {}, metricId = "", values = [], direction = "higher") {
  const value = getSeasonRowMetricValue(row, metricId);
  if (!Number.isFinite(value)) {
    return NaN;
  }
  if (!Array.isArray(values) || values.length < 2) {
    return 50;
  }
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (values[middle] <= value) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  let percentile = Math.max(1, Math.min(99, Math.round((low / values.length) * 100)));
  if (normalizeString(direction, 20).toLowerCase() === "lower") {
    percentile = 101 - percentile;
  }
  return Math.max(1, Math.min(99, percentile));
}

function seasonRowToClientRecord(row = {}, benchmarks = null, averageBenchmarks = null) {
  const metadata = row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata) ? row.metadata : {};
  return [
    normalizeString(row.record_key || row.id, MAX_ID_LENGTH),
    normalizeString(row.player_name, 180),
    normalizeString(row.team_name, 180),
    normalizeString(row.team_within_timeframe || row.team_name, 180),
    normalizeScoutingLeague(row.league_name),
    normalizeString(row.season_label, 80),
    normalizeString(row.position_text, 120),
    normalizeNumber(row.age, ""),
    normalizeNumber(row.matches, ""),
    normalizeNumber(row.minutes, 0),
    normalizeString(row.birth_country, 120),
    normalizeString(row.passport_country, 120),
    normalizeString(row.height_cm, 40),
    normalizeString(row.weight_kg, 40),
    row.metrics && typeof row.metrics === "object" && !Array.isArray(row.metrics) ? row.metrics : {},
    normalizeString(row.source_system, 40) || null,
    normalizeString(row.source_player_id, 160) || null,
    normalizeString(row.source_record_id, 160) || null,
    normalizeString(metadata.imageUrl || metadata.image_url, 220) || null,
    normalizeString(row.player_identity_key || metadata.playerIdentityId || metadata.player_identity_key || row.source_player_id, 160) || null,
    benchmarks === null
      ? metadata.sourceTrace || metadata.source_trace || {}
      : { ...(metadata.sourceTrace || metadata.source_trace || {}), versionedBenchmarks: benchmarks,
        ...(averageBenchmarks ? { versionedAverageBenchmarks: averageBenchmarks } : {}) },
    metadata.metricQuality || metadata.metric_quality || {},
    normalizeDateValue(row.date_of_birth || metadata.dateOfBirth || metadata.date_of_birth),
  ];
}

async function versionedRowsToClientRecords(rows, readTables, includeBenchmarks = true, includeAverage = false) {
  if (readTables.mode !== "versioned") {
    return rows.map((row) => seasonRowToClientRecord(row));
  }
  if (!includeBenchmarks || !rows.length) return rows.map((row) => seasonRowToClientRecord(row, {}));
  const result = await dbRequest("/rpc/get_scouting_record_benchmarks", {
    method: "POST",
    body: {
      p_version: readTables.activeDatasetVersion.id,
      p_record_ids: [...new Set((includeAverage ? rows.slice(1) : rows).map((row) => row.source_record_id))],
      p_include_average: includeAverage,
    },
  });
  if (!result.ok) throw Object.assign(new Error(result.reason), { status: result.status });
  const ranks = includeAverage ? result.payload?.records : result.payload;
  if (!rows.every((row) => Object.hasOwn(ranks || {}, row.source_record_id)) || (includeAverage && !result.payload?.average)) {
    throw Object.assign(new Error("Scouting benchmarks are not available for the selected dataset."), { status: 503 });
  }
  return rows.map((row, index) => seasonRowToClientRecord(row, ranks[row.source_record_id],
    includeAverage && index === 0 ? result.payload.average : null));
}

function stageSeasonRowToPlayer(row = {}) {
  const identity = normalizeString(row.player_identity_key || row.source_player_id, 160);
  const metadata = row.player_metadata && typeof row.player_metadata === "object" && !Array.isArray(row.player_metadata)
    ? row.player_metadata
    : {};
  return {
    id: identity,
    player_identity_key: identity,
    canonical_name: normalizeString(row.canonical_name || row.player_name, 180),
    sort_name: normalizeString(row.sort_name, 180) || normalizeSortName(row.canonical_name || row.player_name),
    source_system: normalizeString(row.source_system, 40),
    source_player_id: normalizeString(row.source_player_id, 160),
    source_aliases: Array.isArray(row.source_aliases) ? row.source_aliases : [],
    birth_country: normalizeString(row.birth_country, 120) || null,
    passport_country: normalizeString(row.passport_country, 120) || null,
    height_cm: normalizeNumber(row.height_cm, null),
    weight_kg: normalizeNumber(row.weight_kg, null),
    date_of_birth: normalizeDateValue(row.date_of_birth) || null,
    external_refs: row.external_refs && typeof row.external_refs === "object" ? row.external_refs : {},
    status: "active",
    metadata,
  };
}

function importBatchToClient(row = {}) {
  const metadata = row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata) ? row.metadata : {};
  return {
    id: normalizeString(row.id, 80),
    status: normalizeString(row.status, 40),
    sourceLabel: normalizeString(row.source_label, 120),
    sourceFileName: normalizeString(row.source_file_name, 240),
    sheetName: normalizeString(row.sheet_name, 160),
    seasonLabel: normalizeString(row.season_label, 80),
    rowCount: normalizeNumber(row.row_count, 0),
    metricCount: normalizeNumber(row.metric_count, 0),
    dataHash: normalizeString(row.data_hash, 120),
    createdAt: normalizeString(row.created_at, 80),
    updatedAt: normalizeString(row.updated_at, 80),
    publishedAt: normalizeString(row.published_at, 80),
    metadata,
  };
}

function importChangeToClient(row = {}) {
  return {
    id: normalizeString(row.id, 80),
    importBatchId: normalizeString(row.import_batch_id, 80),
    seasonRecordId: normalizeString(row.season_record_id, 80),
    changeType: normalizeString(row.change_type, 80),
    beforeValue: row.before_record && typeof row.before_record === "object" && !Array.isArray(row.before_record) ? row.before_record : {},
    afterValue: row.after_record && typeof row.after_record === "object" && !Array.isArray(row.after_record) ? row.after_record : {},
    createdAt: normalizeString(row.created_at, 80),
  };
}

function playerRowToClient(row = {}) {
  const metadata = row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata) ? row.metadata : {};
  return {
    id: normalizeString(row.id, 80),
    playerIdentityId: normalizeString(row.player_identity_key || row.source_player_id, 160),
    canonicalName: normalizeString(row.canonical_name, 180),
    sortName: normalizeString(row.sort_name, 180),
    sourceSystem: normalizeString(row.source_system, 40),
    sourcePlayerId: normalizeString(row.source_player_id, 160),
    birthCountry: normalizeString(row.birth_country, 120),
    passportCountry: normalizeString(row.passport_country, 120),
    dateOfBirth: normalizeDateValue(row.date_of_birth),
    height: normalizeNumber(row.height_cm, null),
    weight: normalizeNumber(row.weight_kg, null),
    status: normalizeString(row.status, 40),
    aliases: Array.isArray(metadata.aliases) ? metadata.aliases.map((value) => normalizeString(value, 180)).filter(Boolean) : [],
    metadata,
  };
}

function normalizeScoutingSourceSystem(record = {}) {
  return normalizeString(recordValue(record, "sourceSystem"), 40) || normalizeString(recordValue(record, "source_system"), 40) || "file-import";
}

function getScoutingSourceIdentityKeys() {
  return [
    "playerIdentityId",
    "playerIdentityKey",
    "player_identity_key",
    "sourcePlayerId",
    "source_player_id",
    "playerSourceId",
    "source_id",
    "sourceId",
    "federationId",
    "federation_id",
    "wyscoutId",
    "wyscout_id",
    "fbrefId",
    "fbref_id",
    "transfermarktId",
    "transfermarkt_id",
    "sofascoreId",
    "sofascore_id",
  ];
}

function getScoutingSourceIdentityAliases(record = {}) {
  const directAliases = getScoutingSourceIdentityKeys()
    .map((key) => normalizeString(recordValue(record, key), 160))
    .filter(Boolean);
  const trace = getRecordSourceTrace(record);
  const traceAliases = [];
  const identityCandidates = Array.isArray(trace?.identityCandidates) ? trace.identityCandidates : [];
  identityCandidates.forEach((candidate) => {
    const value = normalizeString(candidate?.value, 160);
    if (value) {
      traceAliases.push(value);
    }
  });
  if (trace?.playerIdentityId) {
    const traceIdentityId = normalizeString(trace.playerIdentityId, 160);
    if (traceIdentityId) {
      traceAliases.push(traceIdentityId);
    }
  }
  return [...directAliases, ...traceAliases]
    .filter(Boolean)
    .filter((value, index, values) => values.indexOf(value) === index);
}

function normalizeScoutingSourcePlayerId(record = {}) {
  const explicit = getScoutingSourceIdentityAliases(record)[0];
  if (explicit) {
    return explicit;
  }
  const player = getClientRecordName(record);
  const dateOfBirth = normalizeDateValue(recordValue(record, "dateOfBirth"));
  const birthCountry = normalizeString(recordValue(record, "birthCountry"), 120);
  const passportCountry = normalizeString(recordValue(record, "passportCountry"), 120);
  const fallbackSeed = [
    normalizeIdentityPart(player),
    normalizeIdentityPart(dateOfBirth),
    normalizeIdentityPart(passportCountry || birthCountry),
  ].filter(Boolean).join(" | ");
  if (fallbackSeed) {
    const hash = crypto.createHash("sha256").update(fallbackSeed.toLowerCase()).digest("hex").slice(0, 48);
    return normalizeString(`player-${hash}`, 160);
  }
  return "player-unknown";
}

function normalizeScoutingSourceScopedId(value = "", sourceSystem = "file-import") {
  const normalized = normalizeString(value, MAX_ID_LENGTH);
  if (!normalized) {
    return "";
  }
  const scope = normalizeString(sourceSystem, 40) || "file-import";
  return normalized.includes("::") ? normalized : normalizeString(`${scope}::${normalized}`, MAX_ID_LENGTH);
}

function normalizeScoutingRecordSourceId(record = {}) {
  const sourceSystem = normalizeScoutingSourceSystem(record);
  const sourceRecordId =
    normalizeString(recordValue(record, "sourceRecordId"), 160) ||
    normalizeString(recordValue(record, "source_record_id"), 160) ||
    normalizeString(recordValue(record, "recordSourceId"), 160);
  const sourcePlayerId = normalizeScoutingSourcePlayerId(record);
  const mergeSeed = [
    sourcePlayerId,
    normalizeString(recordValue(record, "season"), 80),
    normalizeScoutingLeague(recordValue(record, "league")),
    normalizeString(recordValue(record, "team"), 180),
  ].filter(Boolean).join("::");
  return (
    normalizeScoutingSourceScopedId(sourceRecordId, sourceSystem) ||
    normalizeScoutingSourceScopedId(getClientRecordId(record), sourceSystem) ||
    normalizeScoutingSourceScopedId(crypto.createHash("sha1").update(mergeSeed || getClientRecordName(record)).digest("hex"), sourceSystem) ||
    normalizeScoutingSourceScopedId(`record-${Date.now()}`, sourceSystem)
  );
}

function normalizeScoutingPlayerSourceKey(record = {}) {
  const sourceSystem = normalizeScoutingSourceSystem(record);
  const sourcePlayerId = normalizeScoutingSourcePlayerId(record);
  return `${sourceSystem}::${sourcePlayerId}`;
}

function getRecordSourceTrace(record = {}) {
  const trace = recordValue(record, "sourceTrace");
  return trace && typeof trace === "object" && !Array.isArray(trace) ? trace : {};
}

function getRecordMetricQualityMap(record = {}) {
  const quality = recordValue(record, "metricQuality");
  return quality && typeof quality === "object" && !Array.isArray(quality) ? quality : {};
}

function isInitialOnlyScoutingName(name = "") {
  const parts = normalizeIdentityPart(name).split(" ").filter(Boolean);
  return parts.length >= 2 && parts[0].length === 1;
}

function getScoutingLastName(name = "") {
  const parts = normalizeIdentityPart(name).split(" ").filter(Boolean);
  return parts.length ? parts[parts.length - 1] : "";
}

function getScoutingCountryTokens(record = {}) {
  return [
    normalizeIdentityPart(recordValue(record, "passportCountry"), 120),
    normalizeIdentityPart(recordValue(record, "birthCountry"), 120),
  ].filter(Boolean);
}

function getStoredPlayerCountryTokens(row = {}) {
  return [
    normalizeIdentityPart(row.passport_country, 120),
    normalizeIdentityPart(row.birth_country, 120),
  ].filter(Boolean);
}

function getExactNameParts(name = "") {
  return normalizeSortName(name).split(" ").filter(Boolean);
}

function isMergeableExactScoutingName(name = "") {
  const parts = getExactNameParts(name);
  if (parts.length < 2) {
    return false;
  }
  const lastName = parts[parts.length - 1] || "";
  return lastName.length >= 3;
}

function hasScoutingDateOfBirthConflict(record = {}, row = {}) {
  const incomingDob = normalizeDateValue(recordValue(record, "dateOfBirth"));
  const storedDob = normalizeDateValue(row.date_of_birth);
  return Boolean(incomingDob && storedDob && incomingDob !== storedDob);
}

function hasScoutingCountryConflict(record = {}, row = {}) {
  const incomingCountries = new Set(getScoutingCountryTokens(record));
  const storedCountries = getStoredPlayerCountryTokens(row);
  if (!incomingCountries.size || !storedCountries.length) {
    return false;
  }
  return !storedCountries.some((country) => incomingCountries.has(country));
}

function isExactNameScoutingPlayerMatch(record = {}, row = {}) {
  const incomingName = getClientRecordName(record);
  const incomingSortName = normalizeSortName(incomingName);
  const storedSortName = normalizeSortName(row.canonical_name || row.sort_name);
  if (!incomingSortName || incomingSortName !== storedSortName || !isMergeableExactScoutingName(incomingName)) {
    return false;
  }
  if (hasScoutingDateOfBirthConflict(record, row) || hasScoutingCountryConflict(record, row)) {
    return false;
  }
  return true;
}

function areScoutingPlayerRowsMergeCompatible(left = {}, right = {}) {
  const leftSortName = normalizeSortName(left.canonical_name || left.sort_name);
  const rightSortName = normalizeSortName(right.canonical_name || right.sort_name);
  if (!leftSortName || leftSortName !== rightSortName || !isMergeableExactScoutingName(leftSortName)) {
    return false;
  }
  const leftDob = normalizeDateValue(left.date_of_birth);
  const rightDob = normalizeDateValue(right.date_of_birth);
  if (leftDob && rightDob && leftDob !== rightDob) {
    return false;
  }
  const leftCountries = getStoredPlayerCountryTokens(left);
  const rightCountries = getStoredPlayerCountryTokens(right);
  if (leftCountries.length && rightCountries.length && !leftCountries.some((country) => rightCountries.includes(country))) {
    return false;
  }
  return true;
}

function getScoutingStrongIdentitySignature(record = {}) {
  const name = normalizeIdentityPart(getClientRecordName(record));
  const dateOfBirth = normalizeDateValue(recordValue(record, "dateOfBirth"));
  const country = getScoutingCountryTokens(record)[0] || "";
  if (!name || !dateOfBirth || !country || isInitialOnlyScoutingName(getClientRecordName(record))) {
    return "";
  }
  const seed = `${name}|${dateOfBirth}|${country}`;
  return `strong:${crypto.createHash("sha256").update(seed).digest("hex").slice(0, 48)}`;
}

function getStoredPlayerIdentityAliases(row = {}) {
  const metadata = row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata) ? row.metadata : {};
  const externalRefs = row.external_refs && typeof row.external_refs === "object" && !Array.isArray(row.external_refs) ? row.external_refs : {};
  return [
    normalizeString(row.player_identity_key, 160),
    normalizeString(row.source_player_id, 160),
    ...(Array.isArray(row.source_aliases) ? row.source_aliases.map((value) => normalizeString(value, 160)) : []),
    ...(Array.isArray(metadata.sourceIdentityAliases) ? metadata.sourceIdentityAliases.map((value) => normalizeString(value, 160)) : []),
    ...(Array.isArray(metadata.aliases) ? metadata.aliases.map((value) => normalizeString(value, 180)) : []),
    ...Object.values(externalRefs).map((value) => normalizeString(value, 160)),
  ].filter(Boolean).filter((value, index, values) => values.indexOf(value) === index);
}

function getScoutingIdentityLookupKeys(record = {}) {
  return [
    ...getScoutingSourceIdentityAliases(record),
    getScoutingStrongIdentitySignature(record),
  ].filter(Boolean).filter((value, index, values) => values.indexOf(value) === index);
}

function hasSharedScoutingIdentityAlias(record = {}, row = {}) {
  const incoming = new Set(getScoutingIdentityLookupKeys(record));
  return getStoredPlayerIdentityAliases(row).some((alias) => incoming.has(alias));
}

function isStrongScoutingPlayerMatch(record = {}, row = {}) {
  if (hasSharedScoutingIdentityAlias(record, row)) {
    return true;
  }
  if (isExactNameScoutingPlayerMatch(record, row)) {
    return true;
  }
  const incomingName = getClientRecordName(record);
  const incomingSortName = normalizeSortName(incomingName);
  const storedSortName = normalizeSortName(row.canonical_name || row.sort_name);
  const incomingDob = normalizeDateValue(recordValue(record, "dateOfBirth"));
  const storedDob = normalizeDateValue(row.date_of_birth);
  if (!incomingDob || !storedDob || incomingDob !== storedDob) {
    return false;
  }
  const incomingCountries = new Set(getScoutingCountryTokens(record));
  const storedCountries = getStoredPlayerCountryTokens(row);
  const countryMatch = !incomingCountries.size || !storedCountries.length || storedCountries.some((country) => incomingCountries.has(country));
  if (!countryMatch) {
    return false;
  }
  if (incomingSortName && storedSortName && incomingSortName === storedSortName) {
    return true;
  }
  const incomingLastName = getScoutingLastName(incomingName);
  const storedLastName = getScoutingLastName(row.canonical_name || row.sort_name);
  return Boolean(incomingLastName && storedLastName && incomingLastName === storedLastName);
}

function preferScoutingCanonicalName(incomingName = "", existingName = "") {
  const incoming = normalizeString(incomingName, 180);
  const existing = normalizeString(existingName, 180);
  if (!incoming) {
    return existing;
  }
  if (!existing) {
    return incoming;
  }
  if (isInitialOnlyScoutingName(incoming) && !isInitialOnlyScoutingName(existing)) {
    return existing;
  }
  if (!isInitialOnlyScoutingName(incoming) && isInitialOnlyScoutingName(existing)) {
    return incoming;
  }
  return incoming.length >= existing.length ? incoming : existing;
}

function setScoutingRecordValue(record = {}, key = "", value = "") {
  if (Array.isArray(record)) {
    record[SCOUTING_RECORD_INDEX[key]] = value;
  } else {
    record[key] = value;
  }
}

function applyScoutingMasterIdentity(record = {}, playerRow = null) {
  const playerIdentityId = normalizeString(playerRow?.player_identity_key || playerRow?.source_player_id, 160);
  if (!playerIdentityId) {
    return record;
  }
  const next = Array.isArray(record) ? record.slice() : { ...record };
  const existingName = normalizeString(playerRow?.canonical_name, 180);
  const preferredName = preferScoutingCanonicalName(getClientRecordName(record), existingName);
  const originalSourcePlayerId = normalizeString(recordValue(record, "playerSourceId"), 160);
  const originalPlayerIdentityId = normalizeString(recordValue(record, "playerIdentityId"), 160) || normalizeScoutingSourcePlayerId(record);
  const sourceTrace = getRecordSourceTrace(record);
  setScoutingRecordValue(next, "player", preferredName);
  setScoutingRecordValue(next, "playerSourceId", playerIdentityId);
  setScoutingRecordValue(next, "playerIdentityId", playerIdentityId);
  setScoutingRecordValue(next, "sourceTrace", {
    ...sourceTrace,
    originalSourcePlayerId,
    originalPlayerIdentityId,
    resolvedPlayerIdentityId: playerIdentityId,
    resolvedCanonicalName: preferredName,
    resolvedSourceSystem: normalizeString(playerRow?.source_system, 40),
    identityResolution: "existing-scouting-player",
    identityAliases: getScoutingIdentityLookupKeys(record),
  });
  return next;
}

function normalizeMetricPayload(metrics = {}, qualityMap = {}) {
  if (!metrics || typeof metrics !== "object" || Array.isArray(metrics)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(metrics).map(([metricKey, entry]) => {
      const value = entry && typeof entry === "object" && !Array.isArray(entry) ? entry.value : entry;
      const quality = entry && typeof entry === "object" && !Array.isArray(entry)
        ? normalizeMetricQuality(entry.quality)
        : normalizeMetricQuality(qualityMap[metricKey]);
      if (value === null || value === undefined || value === "" || !Number.isFinite(Number(value))) {
        return [metricKey, { value: null, quality: "missing" }];
      }
      return [metricKey, { value: Number(value), quality }];
    })
  );
}

function getMetricQualitySummary(metrics = {}) {
  return Object.values(metrics || {}).reduce(
    (summary, entry) => {
      const quality = entry && typeof entry === "object" && !Array.isArray(entry)
        ? normalizeMetricQuality(entry.quality)
        : "trusted";
      summary[quality] = (summary[quality] || 0) + 1;
      return summary;
    },
    { trusted: 0, estimated: 0, missing: 0 }
  );
}

function scoutingDatabaseStatus(actor = {}) {
  return {
    ok: true,
    schema: SCOUTING_DATABASE_SCHEMA,
    mode: isScoutingDatabaseEnabled() ? "database" : "legacy",
    enabled: isScoutingDatabaseEnabled(),
    canWrite: canWriteScoutingDatabase(actor),
    canAdministerData: canAdministerScoutingData(actor),
    legacyDirectImportEnabled: isLegacyDirectScoutingImportEnabled(),
    tables: {
      imports: "scouting_import_batches",
      metrics: "scouting_metrics",
      players: "scouting_players",
      seasons: "scouting_player_seasons",
      percentiles: "scouting_metric_percentiles",
      roleScores: "scouting_role_profile_scores",
      lists: "scouting_lists",
      shadow: "scouting_shadow_entries",
      reports: "scouting_reports",
    },
  };
}

async function fetchMetrics(readTables = null) {
  const now = Date.now();
  const source = readTables || await resolveScoutingReadTables();
  const versionId = normalizeString(source.activeDatasetVersion?.id, 80) || "legacy-server";
  if (
    scoutingMetricsCache.metrics &&
    scoutingMetricsCache.versionId === versionId &&
    now - scoutingMetricsCache.updatedAt < SCOUTING_METRICS_CACHE_MS
  ) {
    return scoutingMetricsCache.metrics;
  }
  const params = new URLSearchParams({
    select: "metric_key,label,direction,unit,category,display_order,status",
    status: "eq.active",
    order: "display_order.asc,label.asc",
    limit: "1000",
  });
  const result = await dbRequest(`/${source.metrics}?${params.toString()}`);
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  const metrics = Array.isArray(result.payload)
    ? result.payload.map(metricToClient).filter((metric) => metric.id && metric.label)
    : [];
  scoutingMetricsCache = { updatedAt: now, versionId, metrics };
  return metrics;
}

function addSeasonFilters(params, query = {}) {
  params.set("status", "eq.active");
  params.set("deleted_at", "is.null");
  const league = normalizeScoutingLeague(query.league);
  const team = normalizeString(query.team, 180);
  const season = normalizeString(query.season, 80);
  const position = normalizeString(query.position, 80).toUpperCase();
  const minMinutes = normalizeNumber(query.minMinutes, null);
  const maxMinutes = normalizeNumber(query.maxMinutes, null);
  const minAge = normalizeNumber(query.minAge, null);
  const maxAge = normalizeNumber(query.maxAge, null);
  const textQuery = safeIlike(query.query);
  if (query.countryTokens?.length) {
    params.set("country_tokens", `ov.{${query.countryTokens.map((token) => JSON.stringify(token)).join(",")}}`);
  }
  if (league && league !== "all") {
    if (/^Scotland SWPL$/i.test(league)) {
      params.set("league_name", "ilike.*Scotland SWPL*");
    } else {
      params.set("league_name", `eq.${league}`);
    }
  }
  if (season && season !== "all") {
    params.set("season_label", `eq.${season}`);
  }
  if (team && team !== "all") {
    params.set("team_name", `eq.${team}`);
  }
  if (position && position !== "ALL") {
    params.set("position_text", `ilike.*${position}*`);
  }
  if (Number.isFinite(minMinutes) && minMinutes > 0) {
    params.set("minutes", `gte.${Math.round(minMinutes)}`);
  }
  if (Number.isFinite(maxMinutes) && maxMinutes > 0) {
    params.append("minutes", `lte.${Math.round(maxMinutes)}`);
  }
  if (Number.isFinite(minAge) && minAge > 0) {
    params.set("age", `gte.${minAge}`);
  }
  if (Number.isFinite(maxAge) && maxAge > 0) {
    params.append("age", `lte.${maxAge}`);
  }
  if (textQuery) {
    params.set("search_text", `ilike.*${textQuery}*`);
  }
}

function getSeasonOrder(query = {}) {
  const sortMetricId = normalizeString(query.sortMetricId || query.sort, 120);
  const tieBreak = "player_name.asc,source_record_id.asc";
  if (sortMetricId === "age") {
    return `age.asc.nullslast,minutes.desc,${tieBreak}`;
  }
  if (sortMetricId === "matches") {
    return `matches.desc.nullslast,minutes.desc,${tieBreak}`;
  }
  return `minutes.desc,${tieBreak}`;
}

async function fetchSeasonRows(query = {}, readTables = null) {
  const source = readTables || await resolveScoutingReadTables();
  const metricIds = getQueryMetricIds(query);
  const metricMin = normalizeNumber(query.metricMin, null);
  if (source.mode === "versioned" && query.countryTokens?.length) {
    const metricFilter = metricIds.length && Number.isFinite(metricMin) && metricMin > 0;
    return fetchVersionedMetricFilteredSeasonRows(query, metricFilter ? metricIds : [], metricFilter ? metricMin : null, source);
  }
  if (metricIds.length && Number.isFinite(metricMin) && metricMin > 0) {
    return fetchMetricFilteredSeasonRows(query, metricIds, Math.max(1, Math.min(99, Math.round(metricMin))), source);
  }
  const params = new URLSearchParams({
    select:
      "id,record_key,import_batch_id,player_id,player_name,team_name,team_within_timeframe,league_name,season_label,position_text,age,matches,minutes,birth_country,passport_country,height_cm,weight_kg,date_of_birth,metrics,source_system,source_player_id,source_record_id,player_identity_key,metadata,updated_at",
    order: getSeasonOrder(query),
    limit: String(asLimit(query.limit)),
    offset: String(asOffset(query.offset)),
  });
  addSeasonFilters(params, query);
  const result = await dbRequest(`/${source.records}?${params.toString()}`, {
    includeCount: normalizeString(query.includeTotal, 80) !== "0",
  });
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  return {
    rows: Array.isArray(result.payload) ? result.payload : [],
    total: result.count,
  };
}

async function fetchMetricFilteredSeasonRows(query = {}, metricIds = [], metricMin = 75, readTables = null) {
  const source = readTables || await resolveScoutingReadTables();
  if (source.mode === "versioned") {
    return fetchVersionedMetricFilteredSeasonRows(query, metricIds, metricMin, source);
  }
  const limit = asLimit(query.limit);
  const requestedOffset = asOffset(query.offset);
  const chunkLimit = MAX_LIMIT;
  const allRows = [];
  for (let offset = 0; offset < 50000; offset += chunkLimit) {
    const params = new URLSearchParams({
      select:
        "id,record_key,import_batch_id,player_id,player_name,team_name,team_within_timeframe,league_name,season_label,position_text,age,matches,minutes,birth_country,passport_country,height_cm,weight_kg,date_of_birth,metrics,source_system,source_player_id,source_record_id,player_identity_key,metadata,updated_at",
      order: getSeasonOrder(query),
      limit: String(chunkLimit),
      offset: String(offset),
    });
    addSeasonFilters(params, { ...query, offset: 0, limit: chunkLimit });
    const result = await dbRequest(`/${source.records}?${params.toString()}`, {
      includeCount: false,
    });
    if (!result.ok) {
      throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
    }
    const rows = Array.isArray(result.payload) ? result.payload : [];
    allRows.push(...rows);
    if (rows.length < chunkLimit) {
      break;
    }
  }
  const metrics = await fetchMetrics(source);
  const directionsByMetric = new Map(metrics.map((metric) => [normalizeMetricKey(metric.id, ""), metric.direction || "higher"]));
  const valuesByGroupMetric = new Map();
  allRows.forEach((row) => {
    const group = getSeasonRowPositionGroup(row);
    metricIds.forEach((metricId) => {
      const value = getSeasonRowMetricValue(row, metricId);
      if (!Number.isFinite(value) || normalizeNumber(row.minutes, 0) < 450) {
        return;
      }
      const key = `${group}:${metricId}`;
      const values = valuesByGroupMetric.get(key) || [];
      values.push(value);
      valuesByGroupMetric.set(key, values);
    });
  });
  valuesByGroupMetric.forEach((values) => values.sort((a, b) => a - b));
  const filteredRows = allRows.filter((row) => {
    const group = getSeasonRowPositionGroup(row);
    return metricIds.some((metricId) => {
      const percentile = getSeasonRowMetricPercentile(
        row,
        metricId,
        valuesByGroupMetric.get(`${group}:${metricId}`) || [],
        directionsByMetric.get(metricId) || "higher"
      );
      return Number.isFinite(percentile) && percentile >= metricMin;
    });
  });
  return {
    rows: filteredRows.slice(requestedOffset, requestedOffset + limit),
    total: filteredRows.length,
  };
}

async function fetchVersionedMetricFilteredSeasonRows(query = {}, metricIds = [], metricMin = 75, readTables = null) {
  const source = readTables || await resolveScoutingReadTables();
  const limit = asLimit(query.limit);
  const offset = asOffset(query.offset);
  const minMinutes = normalizeNumber(query.minMinutes, null);
  const maxMinutes = normalizeNumber(query.maxMinutes, null);
  const minAge = normalizeNumber(query.minAge, null);
  const maxAge = normalizeNumber(query.maxAge, null);
  const rpc = query.countryTokens?.length ? "/rpc/search_active_scouting_country_players" : "/rpc/search_active_scouting_metric_records";
  const result = await dbRequest(rpc, {
    method: "POST",
    body: {
      ...(query.countryTokens?.length ? { p_country_tokens: query.countryTokens } : {}),
      p_metric_keys: metricIds,
      p_min_percentile: metricMin,
      p_league: normalizeString(query.league, 180).toLowerCase() === "all" ? null : normalizeScoutingLeague(query.league) || null,
      p_team: normalizeString(query.team, 180).toLowerCase() === "all" ? null : normalizeString(query.team, 180) || null,
      p_season: normalizeString(query.season, 80).toLowerCase() === "all" ? null : normalizeString(query.season, 80) || null,
      p_position: normalizeString(query.position, 80).toUpperCase() === "ALL" ? null : normalizeString(query.position, 80).toUpperCase() || null,
      p_min_minutes: Number.isFinite(minMinutes) && minMinutes > 0 ? Math.round(minMinutes) : null,
      p_max_minutes: Number.isFinite(maxMinutes) && maxMinutes > 0 ? Math.round(maxMinutes) : null,
      p_min_age: Number.isFinite(minAge) && minAge > 0 ? minAge : null,
      p_max_age: Number.isFinite(maxAge) && maxAge > 0 ? maxAge : null,
      p_query: safeIlike(query.query) || null,
      p_sort: normalizeString(query.sortMetricId || query.sort, 120) || null,
      p_limit: limit,
      p_offset: offset,
    },
  });
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  const payload = result.payload && typeof result.payload === "object" ? result.payload : {};
  const recordIds = uniqueNormalized(Array.isArray(payload.recordIds) ? payload.recordIds : [], 160);
  const returnedRows = Array.isArray(payload.records) ? payload.records : [];
  if (returnedRows.length || !recordIds.length) {
    return {
      rows: returnedRows,
      total: Math.max(0, normalizeNumber(payload.total, returnedRows.length)),
    };
  }
  const params = new URLSearchParams({
    select:
      "id,record_key,import_batch_id,player_id,player_name,team_name,team_within_timeframe,league_name,season_label,position_text,age,matches,minutes,birth_country,passport_country,height_cm,weight_kg,date_of_birth,metrics,source_system,source_player_id,source_record_id,player_identity_key,metadata,updated_at",
    source_record_id: `in.(${recordIds.map((value) => `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join(",")})`,
    limit: String(recordIds.length),
  });
  const rowsResult = await dbRequest(`/${source.records}?${params.toString()}`);
  if (!rowsResult.ok) {
    throw Object.assign(new Error(rowsResult.reason), { status: rowsResult.status, payload: rowsResult.payload });
  }
  const orderById = new Map(recordIds.map((recordId, index) => [recordId, index]));
  const rows = (Array.isArray(rowsResult.payload) ? rowsResult.payload : [])
    .sort((left, right) => (orderById.get(left.source_record_id) ?? Number.MAX_SAFE_INTEGER) - (orderById.get(right.source_record_id) ?? Number.MAX_SAFE_INTEGER));
  return {
    rows,
    total: Math.max(0, normalizeNumber(payload.total, rows.length)),
  };
}

function buildOptionsFromRows(rows = []) {
  const leagues = new Set();
  const teams = new Set();
  const seasons = new Set();
  const positions = new Set();
  rows.forEach((row) => {
    const league = normalizeScoutingLeague(row.league_name);
    const team = normalizeString(row.team_name, 180);
    const season = normalizeString(row.season_label, 80);
    const position = normalizeString(row.position_text, 120).toUpperCase();
    if (league) leagues.add(league);
    if (team) teams.add(team);
    if (season) seasons.add(season);
    position.split(/[^A-Z0-9]+/).filter(Boolean).forEach((token) => positions.add(token));
  });
  return {
    leagues: [...leagues].sort((a, b) => a.localeCompare(b)),
    teams: [...teams].sort((a, b) => a.localeCompare(b)),
    seasons: [...seasons].sort((a, b) => String(b).localeCompare(String(a))),
    positions: [...positions].sort((a, b) => a.localeCompare(b)),
  };
}

async function fetchDatabaseFilterOptions(readTables = null) {
  const now = Date.now();
  const source = readTables || await resolveScoutingReadTables();
  const versionId = normalizeString(source.activeDatasetVersion?.id, 80) || "legacy-server";
  if (
    scoutingFilterOptionsCache.options &&
    scoutingFilterOptionsCache.versionId === versionId &&
    now - scoutingFilterOptionsCache.updatedAt < SCOUTING_OPTIONS_CACHE_MS
  ) {
    return scoutingFilterOptionsCache.options;
  }
  const result = await dbRequest("/rpc/get_scouting_filter_options", { method: "POST", body: {} });
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  const payload = result.payload && typeof result.payload === "object" ? result.payload : {};
  const options = {
    countryTokens: uniqueNormalized(payload.countryTokens || [], 120),
    leagues: uniqueNormalized(payload.leagues || []).map(normalizeScoutingLeague).filter(Boolean).sort((a, b) => a.localeCompare(b)),
    teams: uniqueNormalized(payload.teams || []).sort((a, b) => a.localeCompare(b)),
    seasons: uniqueNormalized(payload.seasons || [], 80).sort((a, b) => String(b).localeCompare(String(a))),
    positions: uniqueNormalized(payload.positions || [], 80).map((value) => value.toUpperCase()).sort((a, b) => a.localeCompare(b)),
  };
  scoutingFilterOptionsCache = { updatedAt: now, versionId, options };
  return options;
}

async function fetchImportHistory(query = {}) {
  const params = new URLSearchParams({
    select: "id,source_label,source_file_name,sheet_name,season_label,status,row_count,metric_count,data_hash,metadata,created_at,updated_at,published_at",
    order: "created_at.desc",
    limit: String(asHistoryLimit(query.limit)),
  });
  const result = await dbRequest(`/scouting_import_batches?${params.toString()}`);
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  const batches = Array.isArray(result.payload) ? result.payload : [];
  const batchIds = batches.map((row) => normalizeString(row.id, 80)).filter(Boolean);
  const versionResult = batchIds.length
    ? await dbRequest(`/scouting_dataset_versions?select=id,import_batch_id,version_number,version_label,status,validation_summary,activated_at&import_batch_id=in.(${batchIds.join(",")})`)
    : { ok: true, payload: [] };
  const versionByBatch = new Map(
    (versionResult.ok && Array.isArray(versionResult.payload) ? versionResult.payload : [])
      .map((version) => [normalizeString(version.import_batch_id, 80), version])
  );
  return {
    ok: true,
    schema: SCOUTING_DATABASE_SCHEMA,
    mode: "database",
    enabled: true,
    imports: batches.map((row) => {
      const item = importBatchToClient(row);
      const version = versionByBatch.get(item.id);
      return {
        ...item,
        datasetVersionId: normalizeString(version?.id, 80),
        datasetVersionStatus: normalizeString(version?.status, 40),
        versionNumber: normalizeNumber(version?.version_number, null),
        versionLabel: normalizeString(version?.version_label, 160),
        validationSummary: version?.validation_summary && typeof version.validation_summary === "object" ? version.validation_summary : {},
        activatedAt: normalizeString(version?.activated_at, 80),
      };
    }),
  };
}

async function fetchImportChanges(query = {}) {
  const importBatchId = normalizeString(query.importBatchId || query.import_batch_id || query.id, 80);
  if (!importBatchId) {
    return { ok: false, status: 400, reason: "Missing scouting import batch id." };
  }
  const params = new URLSearchParams({
    select: "id,import_batch_id,season_record_id,change_type,before_record,after_record,created_at",
    import_batch_id: `eq.${importBatchId}`,
    order: "created_at.desc",
    limit: String(asHistoryLimit(query.limit)),
  });
  const result = await dbRequest(`/scouting_import_changes?${params.toString()}`);
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  return {
    ok: true,
    schema: SCOUTING_DATABASE_SCHEMA,
    mode: "database",
    enabled: true,
    importBatchId,
    changes: (Array.isArray(result.payload) ? result.payload : []).map(importChangeToClient),
  };
}

async function fetchDatabaseSnapshot(query = {}) {
  const includeMetrics = ["1", "true", "yes"].includes(normalizeString(query.includeMetrics, 20).toLowerCase());
  const includeOptions = ["1", "true", "yes"].includes(normalizeString(query.includeOptions, 20).toLowerCase());
  const readTables = await resolveScoutingReadTables();
  const { getScoutingCountryMatchingTokens, normalizeScoutingCountryFilters } = await countryHelpers;
  const countries = normalizeScoutingCountryFilters(query.countries ?? query.country);
  if (countries.length) {
    const countryOptions = await fetchDatabaseFilterOptions(readTables);
    query = { ...query, countryTokens: getScoutingCountryMatchingTokens(countryOptions.countryTokens, countries) };
    if (!query.countryTokens.length) {
      // A saved filter may refer to a country absent from the new active version.
      query.countryTokens = ["__no_matching_country__"];
    }
  } else {
    query = { ...query, countryTokens: [] };
  }
  if (readTables.mode === "versioned") query = { ...query, limit: Math.min(50, asLimit(query.limit)) };
  const [metrics, rowsPayload, options] = await Promise.all([
    includeMetrics ? fetchMetrics(readTables) : Promise.resolve(null),
    fetchSeasonRows(query, readTables),
    includeOptions ? fetchDatabaseFilterOptions(readTables) : Promise.resolve(null),
  ]);
  const limit = asLimit(query.limit);
  const offset = asOffset(query.offset);
  const rows = rowsPayload.rows || [];
  const clientRecords = await versionedRowsToClientRecords(rows, readTables, query.includeBenchmarks !== "0");
  const groupedRecords = readTables.mode === "versioned" && countries.length ? clientRecords : groupClientRecordsByPerson(clientRecords, query);
  return {
    ok: true,
    schema: SCOUTING_DATABASE_SCHEMA,
    mode: "database",
    enabled: true,
    source: "api",
    importedAt: new Date().toISOString(),
    metrics: Array.isArray(metrics) ? metrics : null,
    records: groupedRecords,
    options,
    page: buildScoutingDatabasePage({ limit, offset, rowCount: rows.length, returned: groupedRecords.length, total: rowsPayload.total }),
  };
}

function buildScoutingDatabasePage({ limit, offset, rowCount, returned, total }) {
  const rawTotal = Number.isFinite(total) ? Math.max(0, total) : null;
  const hasMore = rowCount === limit && (rawTotal === null || offset + rowCount < rawTotal);
  return {
    limit,
    offset,
    returned,
    total: offset === 0 && rawTotal === rowCount ? returned : rawTotal,
    nextOffset: hasMore ? offset + rowCount : null,
    hasMore,
  };
}

async function fetchPlayerRowByIdentity(playerIdentityKey = "") {
  const identityKey = normalizeString(playerIdentityKey, 160);
  if (!identityKey) {
    return null;
  }
  const params = new URLSearchParams({
    select: SCOUTING_PLAYER_IDENTITY_SELECT,
    player_identity_key: `eq.${identityKey}`,
    limit: "1",
  });
  const result = await dbRequest(`/scouting_players?${params.toString()}`);
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  return Array.isArray(result.payload) ? result.payload[0] || null : null;
}

async function fetchPlayerRowsByIdentityKeys(playerIdentityKeys = []) {
  const identityKeys = uniqueBy(
    (Array.isArray(playerIdentityKeys) ? playerIdentityKeys : [])
      .map((value) => normalizeString(value, 160))
      .filter(Boolean),
    (value) => value
  );
  if (!identityKeys.length) {
    return [];
  }
  const chunks = [];
  for (let index = 0; index < identityKeys.length; index += 80) {
    chunks.push(identityKeys.slice(index, index + 80));
  }
  const rows = [];
  for (const chunk of chunks) {
    const params = new URLSearchParams({
      select: SCOUTING_PLAYER_IDENTITY_SELECT,
      player_identity_key: `in.(${chunk.map((value) => `"${value.replace(/"/g, '\\"')}"`).join(",")})`,
      status: "eq.active",
      limit: String(chunk.length),
    });
    const result = await dbRequest(`/scouting_players?${params.toString()}`);
    if (!result.ok) {
      throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
    }
    rows.push(...(Array.isArray(result.payload) ? result.payload : []));
  }
  return rows;
}

async function fetchPlayerRowsByIdentityField(field = "", value = "") {
  const normalizedField = field === "source_player_id" ? "source_player_id" : "player_identity_key";
  const normalizedValue = normalizeString(value, 160);
  if (!normalizedValue) {
    return [];
  }
  const params = new URLSearchParams({
    select: SCOUTING_PLAYER_IDENTITY_SELECT,
    [normalizedField]: `eq.${normalizedValue}`,
    status: "eq.active",
    limit: "5",
  });
  const result = await dbRequest(`/scouting_players?${params.toString()}`);
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  return Array.isArray(result.payload) ? result.payload : [];
}

async function fetchPlayerRowsByDateOfBirth(dateOfBirth = "") {
  const normalizedDate = normalizeDateValue(dateOfBirth);
  if (!normalizedDate) {
    return [];
  }
  const params = new URLSearchParams({
    select: SCOUTING_PLAYER_IDENTITY_SELECT,
    date_of_birth: `eq.${normalizedDate}`,
    status: "eq.active",
    limit: "30",
  });
  const result = await dbRequest(`/scouting_players?${params.toString()}`);
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  return Array.isArray(result.payload) ? result.payload : [];
}

async function fetchPlayerRowsByExactSortName(name = "") {
  const sortName = normalizeSortName(name);
  if (!sortName || !isMergeableExactScoutingName(sortName)) {
    return [];
  }
  const params = new URLSearchParams({
    select: SCOUTING_PLAYER_IDENTITY_SELECT,
    sort_name: `eq.${sortName}`,
    status: "eq.active",
    order: "updated_at.desc",
    limit: "20",
  });
  const result = await dbRequest(`/scouting_players?${params.toString()}`);
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  return Array.isArray(result.payload) ? result.payload : [];
}

async function fetchExistingScoutingPlayerForRecord(record = {}) {
  const lookupKeys = getScoutingIdentityLookupKeys(record);
  for (const key of lookupKeys) {
    const directRows = [
      ...(await fetchPlayerRowsByIdentityField("player_identity_key", key)),
      ...(await fetchPlayerRowsByIdentityField("source_player_id", key)),
    ];
    const directMatch = directRows.find((row) => isStrongScoutingPlayerMatch(record, row));
    if (directMatch) {
      return directMatch;
    }
  }
  const exactNameRows = await fetchPlayerRowsByExactSortName(getClientRecordName(record));
  const exactNameMatch = exactNameRows.find((row) => isExactNameScoutingPlayerMatch(record, row));
  if (exactNameMatch) {
    return exactNameMatch;
  }
  const birthDateRows = await fetchPlayerRowsByDateOfBirth(recordValue(record, "dateOfBirth"));
  return birthDateRows.find((row) => isStrongScoutingPlayerMatch(record, row)) || null;
}

async function resolveScoutingRecordIdentities(records = []) {
  return Promise.all(
    records.map(async (record) => {
      const existingPlayer = await fetchExistingScoutingPlayerForRecord(record);
      return existingPlayer ? applyScoutingMasterIdentity(record, existingPlayer) : record;
    })
  );
}

async function resolveScoutingDatasetRecordIdentities(records = []) {
  const rows = Array.isArray(records) ? records.filter(Boolean) : [];
  if (!rows.length) return [];
  const identityKeys = uniqueBy(
    rows.flatMap((record) => getScoutingIdentityLookupKeys(record)),
    (value) => normalizeString(value, 180)
  ).map((value) => normalizeString(value, 180)).filter(Boolean);
  if (!identityKeys.length) return rows;
  const result = await dbRequest("/rpc/resolve_scouting_player_identity_keys", {
    method: "POST",
    body: { p_identity_keys: identityKeys },
  });
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  const playersByIdentity = new Map();
  (Array.isArray(result.payload) ? result.payload : []).forEach((player) => {
    getStoredPlayerIdentityAliases(player).forEach((identityKey) => {
      const matches = playersByIdentity.get(identityKey) || [];
      matches.push(player);
      playersByIdentity.set(identityKey, matches);
    });
  });
  return rows.map((record) => {
    const candidates = uniqueBy(
      getScoutingIdentityLookupKeys(record).flatMap((identityKey) => playersByIdentity.get(identityKey) || []),
      (player) => player.id
    );
    const existingPlayer = candidates.find((player) => isStrongScoutingPlayerMatch(record, player));
    return existingPlayer ? applyScoutingMasterIdentity(record, existingPlayer) : record;
  });
}

function uniqueNormalized(values = [], maxLength = 180) {
  return values
    .map((value) => normalizeString(value, maxLength))
    .filter(Boolean)
    .filter((value, index, list) => list.indexOf(value) === index);
}

function groupExactNameDuplicatePlayers(players = []) {
  const bySortName = new Map();
  players.forEach((row) => {
    if (normalizeString(row.status, 40) && normalizeString(row.status, 40) !== "active") {
      return;
    }
    const sortName = normalizeSortName(row.sort_name || row.canonical_name);
    if (!sortName || !isMergeableExactScoutingName(sortName)) {
      return;
    }
    const entries = bySortName.get(sortName) || [];
    entries.push(row);
    bySortName.set(sortName, entries);
  });

  const groups = [];
  for (const rows of bySortName.values()) {
    if (rows.length < 2) {
      continue;
    }
    const compatibleGroups = [];
    for (const row of rows) {
      const group = compatibleGroups.find((candidateGroup) =>
        candidateGroup.every((candidate) => areScoutingPlayerRowsMergeCompatible(candidate, row))
      );
      if (group) {
        group.push(row);
      } else {
        compatibleGroups.push([row]);
      }
    }
    compatibleGroups.filter((group) => group.length > 1).forEach((group) => groups.push(group));
  }
  return groups;
}

function chooseScoutingPrimaryPlayer(rows = [], seasonRows = []) {
  const seasonCounts = seasonRows.reduce((map, row) => {
    const playerId = normalizeString(row.player_id, 80);
    if (playerId) {
      map.set(playerId, (map.get(playerId) || 0) + 1);
    }
    return map;
  }, new Map());
  return [...rows].sort((left, right) => {
    const leftScore =
      (seasonCounts.get(normalizeString(left.id, 80)) || 0) * 100 +
      (isInitialOnlyScoutingName(left.canonical_name) ? 0 : 20) +
      (normalizeDateValue(left.date_of_birth) ? 10 : 0) +
      getStoredPlayerCountryTokens(left).length * 4 +
      getStoredPlayerIdentityAliases(left).length;
    const rightScore =
      (seasonCounts.get(normalizeString(right.id, 80)) || 0) * 100 +
      (isInitialOnlyScoutingName(right.canonical_name) ? 0 : 20) +
      (normalizeDateValue(right.date_of_birth) ? 10 : 0) +
      getStoredPlayerCountryTokens(right).length * 4 +
      getStoredPlayerIdentityAliases(right).length;
    if (rightScore !== leftScore) {
      return rightScore - leftScore;
    }
    return String(right.updated_at || "").localeCompare(String(left.updated_at || ""));
  })[0] || null;
}

function mergeScoutingExternalRefs(rows = []) {
  const merged = {};
  rows.forEach((row, rowIndex) => {
    const refs = row.external_refs && typeof row.external_refs === "object" && !Array.isArray(row.external_refs) ? row.external_refs : {};
    Object.entries(refs).forEach(([key, value]) => {
      const normalizedKey = normalizeMetricKey(key, `ref_${rowIndex + 1}`);
      const normalizedValue = normalizeString(value, 180);
      if (normalizedKey && normalizedValue && !merged[normalizedKey]) {
        merged[normalizedKey] = normalizedValue;
      }
    });
    const identityKey = normalizeString(row.player_identity_key, 160);
    if (identityKey && !Object.values(merged).includes(identityKey)) {
      merged[`merged_identity_${rowIndex + 1}`] = identityKey;
    }
  });
  return merged;
}

function buildScoutingPlayerMergePlan(rows = [], seasonRows = [], options = {}) {
  const primary = chooseScoutingPrimaryPlayer(rows, seasonRows);
  if (!primary) {
    return null;
  }
  const now = normalizeString(options.now, 80) || new Date().toISOString();
  const duplicates = rows.filter((row) => normalizeString(row.id, 80) !== normalizeString(primary.id, 80));
  const primaryIdentityKey = normalizeString(primary.player_identity_key || primary.source_player_id, 160);
  const primaryName = preferScoutingCanonicalName(
    primary.canonical_name,
    duplicates.map((row) => normalizeString(row.canonical_name, 180)).sort((left, right) => right.length - left.length)[0] || ""
  );
  const duplicateIds = duplicates.map((row) => normalizeString(row.id, 80)).filter(Boolean);
  const duplicateIdentityKeys = duplicates.map((row) => normalizeString(row.player_identity_key || row.source_player_id, 160)).filter(Boolean);
  const primaryMetadata = primary.metadata && typeof primary.metadata === "object" && !Array.isArray(primary.metadata) ? primary.metadata : {};
  const primaryPatch = {
    canonical_name: primaryName,
    sort_name: normalizeSortName(primaryName),
    source_aliases: uniqueNormalized(
      [
        ...getStoredPlayerIdentityAliases(primary),
        ...duplicates.flatMap((row) => getStoredPlayerIdentityAliases(row)),
        ...duplicateIdentityKeys,
      ],
      180
    ).slice(0, 60),
    birth_country: normalizeString(primary.birth_country, 120) || duplicates.map((row) => normalizeString(row.birth_country, 120)).find(Boolean) || null,
    passport_country:
      normalizeString(primary.passport_country, 120) ||
      duplicates.map((row) => normalizeString(row.passport_country, 120)).find(Boolean) ||
      null,
    date_of_birth: normalizeDateValue(primary.date_of_birth) || duplicates.map((row) => normalizeDateValue(row.date_of_birth)).find(Boolean) || null,
    external_refs: mergeScoutingExternalRefs([primary, ...duplicates]),
    metadata: {
      ...primaryMetadata,
      exactNameDedupe: {
        method: "exact-name",
        mergedAt: now,
        duplicatePlayerIds: duplicateIds,
        duplicateIdentityKeys,
      },
    },
  };
  const seasonMoves = seasonRows
    .filter((row) => duplicateIds.includes(normalizeString(row.player_id, 80)))
    .map((row) => normalizeString(row.id, 80))
    .filter(Boolean);
  return {
    primary,
    duplicates,
    primaryPatch,
    duplicatePatches: duplicates.map((row) => ({
      id: normalizeString(row.id, 80),
      patch: {
        status: "archived",
        metadata: {
          ...(row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata) ? row.metadata : {}),
          duplicateOfPlayerId: normalizeString(primary.id, 80),
          duplicateOfPlayerIdentityKey: primaryIdentityKey,
          duplicateMergeReason: "exact-name",
          duplicateMergedAt: now,
        },
      },
    })),
    seasonPatch: {
      player_id: normalizeString(primary.id, 80),
      player_identity_key: primaryIdentityKey,
      source_player_id: primaryIdentityKey,
      player_name: primaryName,
    },
    seasonMoves,
  };
}

async function fetchActiveScoutingPlayersPage(offset = 0, limit = SCOUTING_DEDUPE_PAGE_SIZE) {
  const params = new URLSearchParams({
    select: `${SCOUTING_PLAYER_IDENTITY_SELECT},created_at`,
    status: "eq.active",
    order: "sort_name.asc,updated_at.desc",
    limit: String(Math.min(Math.max(1, Math.round(Number(limit) || SCOUTING_DEDUPE_PAGE_SIZE)), SCOUTING_DEDUPE_PAGE_SIZE)),
    offset: String(Math.max(0, Math.round(Number(offset) || 0))),
  });
  const result = await dbRequest(`/scouting_players?${params.toString()}`);
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  return Array.isArray(result.payload) ? result.payload : [];
}

async function fetchScoutingSeasonRowsByPlayerIds(playerIds = []) {
  const ids = uniqueNormalized(playerIds, 80).filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  if (!ids.length) {
    return [];
  }
  const params = new URLSearchParams({
    select: "id,player_id,player_identity_key,player_name,season_label,team_name,league_name,status,deleted_at,updated_at",
    player_id: `in.(${ids.join(",")})`,
    status: "eq.active",
    deleted_at: "is.null",
    order: "season_label.desc,updated_at.desc",
    limit: "1000",
  });
  const result = await dbRequest(`/scouting_player_seasons?${params.toString()}`);
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  return Array.isArray(result.payload) ? result.payload : [];
}

async function fetchExactNameDuplicatePlayerGroups(options = {}) {
  const maxPlayers = Math.min(Math.max(1000, Math.round(Number(options.maxPlayers) || 50000)), 100000);
  const players = [];
  for (let offset = 0; offset < maxPlayers; offset += SCOUTING_DEDUPE_PAGE_SIZE) {
    const page = await fetchActiveScoutingPlayersPage(offset);
    players.push(...page);
    if (page.length < SCOUTING_DEDUPE_PAGE_SIZE) {
      break;
    }
  }
  return groupExactNameDuplicatePlayers(players);
}

function summarizeScoutingMergePlan(plan = null) {
  if (!plan) {
    return null;
  }
  return {
    primaryPlayerId: normalizeString(plan.primary?.id, 80),
    primaryIdentityKey: normalizeString(plan.primary?.player_identity_key || plan.primary?.source_player_id, 160),
    primaryName: normalizeString(plan.primaryPatch?.canonical_name || plan.primary?.canonical_name, 180),
    duplicatePlayerIds: plan.duplicates.map((row) => normalizeString(row.id, 80)).filter(Boolean),
    duplicateIdentityKeys: plan.duplicates.map((row) => normalizeString(row.player_identity_key || row.source_player_id, 160)).filter(Boolean),
    seasonMoveCount: plan.seasonMoves.length,
  };
}

async function repairScoutingPlayerDuplicates(body = {}, actor = {}) {
  if (!canWriteScoutingDatabase(actor)) {
    return { ok: false, status: 403, reason: "Scouting duplicate repair requires scouting write access." };
  }
  if (!isScoutingDatabaseEnabled()) {
    return { ok: true, schema: SCOUTING_DATABASE_SCHEMA, mode: "legacy", enabled: false, repaired: false };
  }
  const dryRun = body.dryRun !== false && body.dry_run !== false;
  const maxGroups = Math.min(Math.max(1, Math.round(normalizeNumber(body.maxGroups || body.max_groups, 10))), SCOUTING_DEDUPE_MAX_GROUPS);
  const groups = (await fetchExactNameDuplicatePlayerGroups(body)).slice(0, maxGroups);
  const plans = [];
  for (const group of groups) {
    const seasonRows = await fetchScoutingSeasonRowsByPlayerIds(group.map((row) => row.id));
    const plan = buildScoutingPlayerMergePlan(group, seasonRows);
    if (plan) {
      plans.push(plan);
    }
  }
  if (dryRun) {
    return {
      ok: true,
      schema: SCOUTING_DATABASE_SCHEMA,
      mode: "database",
      enabled: true,
      dryRun: true,
      groupCount: plans.length,
      plans: plans.map(summarizeScoutingMergePlan),
    };
  }

  for (const plan of plans) {
    const primaryId = normalizeString(plan.primary?.id, 80);
    const duplicateIds = plan.duplicates.map((row) => normalizeString(row.id, 80)).filter(Boolean);
    if (!primaryId || !duplicateIds.length) {
      continue;
    }
    const primaryResult = await dbRequest(`/scouting_players?id=eq.${encodeURIComponent(primaryId)}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: plan.primaryPatch,
    });
    if (!primaryResult.ok) {
      throw Object.assign(new Error(primaryResult.reason), { status: primaryResult.status, payload: primaryResult.payload });
    }
    if (plan.seasonMoves.length) {
      const seasonResult = await dbRequest(`/scouting_player_seasons?player_id=in.(${duplicateIds.join(",")})&status=eq.active&deleted_at=is.null`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: plan.seasonPatch,
      });
      if (!seasonResult.ok) {
        throw Object.assign(new Error(seasonResult.reason), { status: seasonResult.status, payload: seasonResult.payload });
      }
    }
    for (const duplicate of plan.duplicatePatches) {
      const duplicateResult = await dbRequest(`/scouting_players?id=eq.${encodeURIComponent(duplicate.id)}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: duplicate.patch,
      });
      if (!duplicateResult.ok) {
        throw Object.assign(new Error(duplicateResult.reason), { status: duplicateResult.status, payload: duplicateResult.payload });
      }
    }
  }
  scoutingFilterOptionsCache = { updatedAt: 0, versionId: "", options: null };
  return {
    ok: true,
    schema: SCOUTING_DATABASE_SCHEMA,
    mode: "database",
    enabled: true,
    dryRun: false,
    repaired: true,
    groupCount: plans.length,
    seasonMoveCount: plans.reduce((sum, plan) => sum + plan.seasonMoves.length, 0),
    plans: plans.map(summarizeScoutingMergePlan),
  };
}

async function fetchPlayerSeasonHistory(row = {}, readTables = null) {
  const source = readTables || await resolveScoutingReadTables();
  const playerId = normalizeString(row.player_id, 80);
  const playerIdentityKey = normalizeString(row.player_identity_key, 160);
  const params = new URLSearchParams({
    select:
      "id,record_key,import_batch_id,player_id,player_name,team_name,team_within_timeframe,league_name,season_label,position_text,age,matches,minutes,birth_country,passport_country,height_cm,weight_kg,date_of_birth,metrics,source_system,source_player_id,source_record_id,player_identity_key,metadata,updated_at",
    status: "eq.active",
    deleted_at: "is.null",
    order: "season_label.desc,minutes.desc,updated_at.desc",
    limit: "40",
  });
  if (playerId) {
    params.set("player_id", `eq.${playerId}`);
  } else if (playerIdentityKey) {
    params.set("player_identity_key", `eq.${playerIdentityKey}`);
  } else {
    return [];
  }
  const result = await dbRequest(`/${source.records}?${params.toString()}`);
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  return Array.isArray(result.payload) ? result.payload : [];
}

function buildPlayerProfileSummary(row = {}, seasonRows = []) {
  const clientRows = seasonRows.map((season) => seasonRowToClientRecord(season));
  const clubs = uniqueBy(
    seasonRows
      .map((seasonRow) => ({
        team: normalizeString(seasonRow.team_name, 180),
        league: normalizeScoutingLeague(seasonRow.league_name),
        season: normalizeString(seasonRow.season_label, 80),
      }))
      .filter((entry) => entry.team || entry.league || entry.season),
    (entry) => `${entry.team}|${entry.league}|${entry.season}`
  );
  const importBatchIds = uniqueBy(
    seasonRows
      .map((seasonRow) => normalizeString(seasonRow.import_batch_id || seasonRow.metadata?.sourceTrace?.importBatchId, 80))
      .filter(Boolean),
    (value) => value
  );
  return {
    playerIdentityId: normalizeString(row.player_identity_key, 160),
    seasonCount: clientRows.length,
    totalMinutes: seasonRows.reduce((sum, seasonRow) => sum + Math.max(0, Math.round(normalizeNumber(seasonRow.minutes, 0))), 0),
    clubs,
    importBatchIds,
    quality: getMetricQualitySummary(
      seasonRows.reduce((metrics, seasonRow) => {
        const payload = seasonRow.metrics && typeof seasonRow.metrics === "object" && !Array.isArray(seasonRow.metrics) ? seasonRow.metrics : {};
        Object.assign(metrics, payload);
        return metrics;
      }, {})
    ),
  };
}

async function fetchPlayerProfile(query = {}) {
  const recordKey = normalizeString(query.recordId || query.recordKey || query.id, MAX_ID_LENGTH);
  if (!recordKey) {
    return { ok: false, status: 400, reason: "Missing scouting record id." };
  }
  const readTables = await resolveScoutingReadTables();
  const params = new URLSearchParams({
    select: readTables.mode === "versioned"
      ? "id,record_key,import_batch_id,player_id,player_name,canonical_name,sort_name,source_aliases,external_refs,player_metadata,team_name,team_within_timeframe,league_name,season_label,position_text,age,matches,minutes,birth_country,passport_country,height_cm,weight_kg,date_of_birth,metrics,source_system,source_player_id,source_record_id,player_identity_key,metadata,updated_at"
      : "id,record_key,import_batch_id,player_id,player_name,team_name,team_within_timeframe,league_name,season_label,position_text,age,matches,minutes,birth_country,passport_country,height_cm,weight_kg,date_of_birth,metrics,source_system,source_player_id,source_record_id,player_identity_key,metadata,updated_at",
    or: `(record_key.eq.${recordKey},source_record_id.eq.${recordKey})`,
    limit: "1",
  });
  const result = await dbRequest(`/${readTables.records}?${params.toString()}`);
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  const row = Array.isArray(result.payload) ? result.payload[0] : null;
  if (!row) {
    return { ok: false, status: 404, reason: "Scouting player was not found." };
  }
  const [playerRow, seasonRows, footballScienceDb] = await Promise.all([
    fetchPlayerRowByIdentity(row.player_identity_key || row.source_player_id),
    fetchPlayerSeasonHistory(row, readTables),
    fetchFootballScienceProfileForScoutingRecord(row).catch((error) => ({
      ok: false,
      linkStatus: "unavailable",
      reason: error?.message || "Football Science DB link is unavailable.",
    })),
  ]);
  const versioned = readTables.mode === "versioned";
  const history = versioned && !seasonRows.some((season) => season.source_record_id === row.source_record_id)
    ? [...seasonRows, row]
    : seasonRows;
  const [record, ...seasons] = await versionedRowsToClientRecords([row, ...history], readTables, true, versioned);
  return {
    ok: true,
    schema: SCOUTING_DATABASE_SCHEMA,
    mode: "database",
    record,
    player: playerRowToClient(playerRow || stageSeasonRowToPlayer(row)),
    seasons,
    profileSummary: buildPlayerProfileSummary(row, seasonRows),
    footballScienceDb,
    row,
  };
}

function normalizeImportIntent(body = {}, actor = {}) {
  const rowCount = Math.max(0, Math.round(normalizeNumber(body.rowCount || body.row_count, 0)));
  const metricCount = Math.max(0, Math.round(normalizeNumber(body.metricCount || body.metric_count, 0)));
  const hashSource = JSON.stringify({
    sourceFileName: body.sourceFileName || body.source_file_name || "",
    sheetName: body.sheetName || body.sheet_name || "",
    seasonLabel: body.seasonLabel || body.season_label || "",
    rowCount,
    metricCount,
    actorId: actor.id || "",
  });
  return {
    source_label: "scouting player database",
    source_file_name: normalizeString(body.sourceFileName || body.source_file_name, 240) || null,
    sheet_name: normalizeString(body.sheetName || body.sheet_name, 160) || null,
    season_label: normalizeString(body.seasonLabel || body.season_label, 80) || null,
    status: "staged",
    row_count: rowCount,
    metric_count: metricCount,
    data_hash: crypto.createHash("sha256").update(hashSource).digest("hex"),
    imported_by: /^[0-9a-f-]{36}$/i.test(String(actor.id || "")) ? actor.id : null,
    metadata: body.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata) ? body.metadata : {},
  };
}

function normalizeImportMetric(metric = {}, index = 0) {
  const metricKey = normalizeMetricKey(metric.id || metric.metricKey || metric.metric_key || metric.label, `metric_${index + 1}`);
  const direction = normalizeString(metric.direction, 20).toLowerCase() === "lower" ? "lower" : "higher";
  return {
    metric_key: metricKey,
    label: normalizeString(metric.label || metricKey, 160) || metricKey,
    direction,
    category: normalizeString(metric.category, 80) || "performance",
    unit: normalizeString(metric.unit, 40) || null,
    source_column: normalizeString(metric.sourceColumn || metric.source_column || metric.label, 240) || null,
    display_order: Number.isFinite(Number(metric.displayOrder)) ? Number(metric.displayOrder) : 1000 + index,
    status: "active",
    metadata: metric.metadata && typeof metric.metadata === "object" && !Array.isArray(metric.metadata) ? metric.metadata : {},
  };
}

function normalizeImportPlayer(record = {}) {
  const name = getClientRecordName(record);
  const sortName = normalizeSortName(name);
  if (!name || !sortName) {
    return null;
  }
  const sourceSystem = normalizeScoutingSourceSystem(record);
  const sourcePlayerId = normalizeScoutingSourcePlayerId(record);
  const aliasIdentityKeys = getScoutingSourceIdentityAliases(record);
  const dateOfBirth = normalizeDateValue(recordValue(record, "dateOfBirth"));
  const sourceTrace = getRecordSourceTrace(record);
  const playerSourceSystem = normalizeString(sourceTrace.resolvedSourceSystem, 40) || sourceSystem;
  return {
    canonical_name: name,
    sort_name: sortName,
    player_identity_key: sourcePlayerId,
    source_system: playerSourceSystem,
    source_player_id: sourcePlayerId,
    source_aliases: getScoutingIdentityLookupKeys(record),
    birth_country: normalizeString(recordValue(record, "birthCountry"), 120) || null,
    passport_country: normalizeString(recordValue(record, "passportCountry"), 120) || null,
    height_cm: normalizeNumber(recordValue(record, "height"), null),
    weight_kg: normalizeNumber(recordValue(record, "weight"), null),
    date_of_birth: dateOfBirth || null,
    external_refs: {
      ...Object.fromEntries(
        aliasIdentityKeys
          .filter((value) => value && value !== sourcePlayerId)
          .slice(0, 12)
          .map((value, index) => [`alias_${index + 1}`, value])
      ),
    },
    status: "active",
    metadata: {
      playerIdentityId: sourcePlayerId,
      sourceIdentityAliases: aliasIdentityKeys,
      aliases: [
        normalizeString(recordValue(record, "player"), 180),
        normalizeString(sourceTrace.sourcePlayerAlias, 160),
        ...aliasIdentityKeys,
      ].filter(Boolean).filter((value, index, values) => values.indexOf(value) === index),
      latestSourceSystem: sourceSystem,
      masterSourceSystem: playerSourceSystem,
    },
  };
}

function normalizeImportSeasonRecord(record = {}, playerId = null, importBatchId = null) {
  const recordKey = normalizeScoutingRecordSourceId(record);
  const playerName = getClientRecordName(record);
  if (!recordKey || !playerId || !playerName) {
    return null;
  }
  const metrics = recordValue(record, "metrics");
  const sourceSystem = normalizeScoutingSourceSystem(record);
  const sourcePlayerId = normalizeScoutingSourcePlayerId(record);
  const sourceRecordId = normalizeScoutingRecordSourceId(record);
  const sourceTrace = getRecordSourceTrace(record);
  const importedMetricQuality = getRecordMetricQualityMap(record);
  const metricPayload = normalizeMetricPayload(metrics, importedMetricQuality);
  const dateOfBirth = normalizeDateValue(recordValue(record, "dateOfBirth"));
  const aliasIdentityKeys = getScoutingSourceIdentityAliases(record);
  const mergeKey = [
    sourceSystem,
    sourcePlayerId,
    normalizeString(recordValue(record, "season"), 80),
    normalizeScoutingLeague(recordValue(record, "league")),
    normalizeString(recordValue(record, "team"), 180),
  ].filter(Boolean).join("|");
  return {
    import_batch_id: importBatchId || null,
    player_id: playerId,
    record_key: recordKey,
    player_identity_key: sourcePlayerId,
    source_system: sourceSystem,
    source_player_id: sourcePlayerId,
    source_record_id: sourceRecordId,
    player_name: playerName,
    team_name: normalizeString(recordValue(record, "team"), 180) || null,
    team_within_timeframe: normalizeString(recordValue(record, "teamWithinTimeframe"), 180) || normalizeString(recordValue(record, "team"), 180) || null,
    league_name: normalizeScoutingLeague(recordValue(record, "league")) || null,
    season_label: normalizeString(recordValue(record, "season"), 80) || null,
    position_text: normalizeString(recordValue(record, "position"), 120) || null,
    position_group: getClientRecordPositionGroup(record),
    age: normalizeNumber(recordValue(record, "age"), null),
    matches: normalizeNumber(recordValue(record, "matches"), null),
    minutes: Math.max(0, Math.round(normalizeNumber(recordValue(record, "minutes"), 0))),
    birth_country: normalizeString(recordValue(record, "birthCountry"), 120) || null,
    passport_country: normalizeString(recordValue(record, "passportCountry"), 120) || null,
    height_cm: normalizeNumber(recordValue(record, "height"), null),
    weight_kg: normalizeNumber(recordValue(record, "weight"), null),
    date_of_birth: dateOfBirth || null,
    metrics: metricPayload,
    status: "active",
    metadata: {
      playerIdentityId: sourcePlayerId,
      mergeKey,
      sourceTrace: {
        ...sourceTrace,
        sourceSystem,
        importBatchId: importBatchId || sourceTrace.importBatchId || "",
        sourceFileName: normalizeString(sourceTrace.sourceFileName, 240),
        sheetName: normalizeString(sourceTrace.sheetName, 160),
        sourceRowNumber: normalizeNumber(sourceTrace.sourceRowNumber, null),
        uploadedAt: normalizeString(sourceTrace.uploadedAt, 80) || null,
        deletedAt: null,
      },
      metricQuality: {
        ...Object.fromEntries(Object.entries(importedMetricQuality).map(([key, quality]) => [key, normalizeMetricQuality(quality)])),
        ...Object.fromEntries(Object.entries(metricPayload).map(([key, entry]) => [key, normalizeMetricQuality(entry.quality)])),
      },
      metricQualitySummary: getMetricQualitySummary(metricPayload),
      imageUrl: normalizeString(recordValue(record, "imageUrl"), 220) || null,
      dateOfBirth,
      sourceIdentityAliases: aliasIdentityKeys,
      sourceIdentitySignature: mergeKey,
      identitySourceKey: sourcePlayerId,
    },
  };
}

function uniqueBy(items = [], keyFn = (item) => item) {
  const seen = new Set();
  return items.filter((item) => {
    const key = keyFn(item);
    if (!key || seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

async function fetchExistingSeasonBySource(sourceSystem = "", sourceRecordId = "") {
  const normalizedSourceSystem = normalizeString(sourceSystem, 40);
  const normalizedSourceRecordId = normalizeString(sourceRecordId, 160);
  if (!normalizedSourceSystem || !normalizedSourceRecordId) {
    return null;
  }
  const params = new URLSearchParams({
    select: "id,record_key,source_system,source_record_id,player_identity_key,season_label,league_name,team_name,status,deleted_at,updated_at",
    source_system: `eq.${normalizedSourceSystem}`,
    source_record_id: `eq.${normalizedSourceRecordId}`,
    limit: "1",
  });
  const result = await dbRequest(`/scouting_player_seasons?${params.toString()}`);
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  return Array.isArray(result.payload) ? result.payload[0] || null : null;
}

async function fetchExistingSeasonByMergeKey(sourceSystem = "", playerIdentityKey = "", season = "", league = "", team = "") {
  const normalizedSourceSystem = normalizeString(sourceSystem, 40);
  const normalizedPlayerIdentityKey = normalizeString(playerIdentityKey, 160);
  const normalizedSeason = normalizeString(season, 80);
  const normalizedLeague = normalizeScoutingLeague(league);
  const normalizedTeam = normalizeString(team, 180);
  if (!normalizedSourceSystem || !normalizedPlayerIdentityKey || !normalizedSeason || !normalizedLeague || !normalizedTeam) {
    return null;
  }
  const params = new URLSearchParams({
    select: "id,record_key,source_system,source_record_id,player_identity_key,season_label,league_name,team_name,status,deleted_at,updated_at",
    source_system: `eq.${normalizedSourceSystem}`,
    player_identity_key: `eq.${normalizedPlayerIdentityKey}`,
    season_label: `eq.${normalizedSeason}`,
    league_name: `eq.${normalizedLeague}`,
    team_name: `eq.${normalizedTeam}`,
    status: "eq.active",
    deleted_at: "is.null",
    limit: "1",
  });
  const result = await dbRequest(`/scouting_player_seasons?${params.toString()}`);
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  return Array.isArray(result.payload) ? result.payload[0] || null : null;
}

async function fetchExistingSeasonByPlayerSeasonKey(playerIdentityKey = "", season = "", league = "", team = "") {
  const normalizedPlayerIdentityKey = normalizeString(playerIdentityKey, 160);
  const normalizedSeason = normalizeString(season, 80);
  const normalizedLeague = normalizeScoutingLeague(league);
  const normalizedTeam = normalizeString(team, 180);
  if (!normalizedPlayerIdentityKey || !normalizedSeason || !normalizedLeague || !normalizedTeam) {
    return null;
  }
  const params = new URLSearchParams({
    select: "id,record_key,source_system,source_record_id,player_identity_key,season_label,league_name,team_name,status,deleted_at,updated_at",
    player_identity_key: `eq.${normalizedPlayerIdentityKey}`,
    season_label: `eq.${normalizedSeason}`,
    league_name: `eq.${normalizedLeague}`,
    team_name: `eq.${normalizedTeam}`,
    status: "eq.active",
    deleted_at: "is.null",
    limit: "1",
  });
  const result = await dbRequest(`/scouting_player_seasons?${params.toString()}`);
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  return Array.isArray(result.payload) ? result.payload[0] || null : null;
}

async function previewScoutingImportRows(records = [], options = {}) {
  const rowsToPreview = options.resolveIdentities === false ? records : await resolveScoutingRecordIdentities(records);
  const rows = uniqueBy(rowsToPreview.slice(0, MAX_IMPORT_CHUNK_RECORDS).filter(Boolean), (record) =>
    `${normalizeScoutingSourceSystem(record)}|${normalizeScoutingRecordSourceId(record)}`
  );
  const existingRows = await Promise.all(
    rows.map(async (record) => {
      const sourceSystem = normalizeScoutingSourceSystem(record);
      const sourceRecordId = normalizeScoutingRecordSourceId(record);
      const directMatch = await fetchExistingSeasonBySource(sourceSystem, sourceRecordId);
      if (directMatch) {
        return directMatch;
      }
      const playerIdentityId = normalizeScoutingSourcePlayerId(record);
      const season = normalizeString(recordValue(record, "season"), 80);
      const league = normalizeScoutingLeague(recordValue(record, "league"));
      const team = normalizeString(recordValue(record, "team"), 180);
      return (
        (await fetchExistingSeasonByPlayerSeasonKey(playerIdentityId, season, league, team)) ||
        (await fetchExistingSeasonByMergeKey(sourceSystem, playerIdentityId, season, league, team))
      );
    })
  );
  const changes = rows.map((record, index) => {
    const existing = existingRows[index];
    const sourceSystem = normalizeScoutingSourceSystem(record);
    const sourceRecordId = normalizeScoutingRecordSourceId(record);
    const playerIdentityId = normalizeScoutingSourcePlayerId(record);
    const mergeKey = [
      sourceSystem,
      playerIdentityId,
      normalizeString(recordValue(record, "season"), 80),
      normalizeScoutingLeague(recordValue(record, "league")),
      normalizeString(recordValue(record, "team"), 180),
    ].filter(Boolean).join("|");
    return {
      sourceSystem,
      sourceRecordId,
      playerIdentityId,
      playerName: getClientRecordName(record),
      season: normalizeString(recordValue(record, "season"), 80),
      league: normalizeScoutingLeague(recordValue(record, "league")),
      team: normalizeString(recordValue(record, "team"), 180),
      mergeKey,
      status: existing ? "replace" : "new",
      existingRecordKey: normalizeString(existing?.record_key, MAX_ID_LENGTH),
      existingStatus: normalizeString(existing?.status, 40),
      existingDeletedAt: normalizeString(existing?.deleted_at, 80),
    };
  });
  return {
    rowCount: rows.length,
    newRows: changes.filter((change) => change.status === "new").length,
    replacementRows: changes.filter((change) => change.status === "replace").length,
    changes,
  };
}

async function upsertScoutingMetrics(metrics = []) {
  const rows = uniqueBy(metrics.map(normalizeImportMetric).filter(Boolean), (row) => row.metric_key);
  if (!rows.length) {
    return [];
  }
  const result = await dbRequest("/scouting_metrics?on_conflict=metric_key", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: rows,
  });
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  return Array.isArray(result.payload) ? result.payload : [];
}

async function upsertScoutingPlayers(records = [], options = {}) {
  const recordsToUpsert = options.resolveIdentities === false ? records : await resolveScoutingRecordIdentities(records);
  const rows = uniqueBy(recordsToUpsert.map(normalizeImportPlayer).filter(Boolean), (row) => row.player_identity_key || `${row.source_system || "file-import"}::${row.source_player_id || "unknown"}`);
  if (!rows.length) {
    return new Map();
  }
  const sourceKeysByIdentity = recordsToUpsert.reduce((map, record) => {
    const identityKey = normalizeScoutingSourcePlayerId(record);
    const sourceKey = normalizeScoutingPlayerSourceKey(record);
    if (!identityKey || !sourceKey) {
      return map;
    }
    const existing = map.get(identityKey) || [];
    existing.push(sourceKey);
    map.set(identityKey, existing);
    return map;
  }, new Map());
  const existingRows = await fetchPlayerRowsByIdentityKeys(rows.map((row) => row.player_identity_key));
  const existingIdentityKeys = new Set(existingRows.map((row) => normalizeString(row.player_identity_key || row.source_player_id, 160)).filter(Boolean));
  const insertRows = rows.filter((row) => !existingIdentityKeys.has(normalizeString(row.player_identity_key, 160)));
  let insertedRows = [];
  if (insertRows.length) {
    const result = await dbRequest("/scouting_players?on_conflict=player_identity_key", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
      body: insertRows,
    });
    if (!result.ok) {
      throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
    }
    insertedRows = Array.isArray(result.payload) ? result.payload : [];
  }
  let playerRows = [...existingRows, ...insertedRows];
  const resolvedIdentityKeys = new Set(playerRows.map((row) => normalizeString(row.player_identity_key || row.source_player_id, 160)).filter(Boolean));
  const missingIdentityKeys = rows
    .map((row) => normalizeString(row.player_identity_key, 160))
    .filter((identityKey) => identityKey && !resolvedIdentityKeys.has(identityKey));
  if (missingIdentityKeys.length) {
    playerRows = [...playerRows, ...(await fetchPlayerRowsByIdentityKeys(missingIdentityKeys))];
  }
  return new Map(
    playerRows
      .flatMap((row) => {
        const identityKey = normalizeString(row.player_identity_key || row.source_player_id, 160);
        return (sourceKeysByIdentity.get(identityKey) || []).map((sourceKey) => [sourceKey, row.id]);
      })
      .filter(Boolean)
  );
}

async function upsertScoutingSeasonRecords(records = [], playersBySourceId = new Map(), importBatchId = null) {
  const rows = (
    await Promise.all(
      records.map(async (record) => {
        const normalizedRecord = normalizeImportSeasonRecord(
          record,
          playersBySourceId.get(normalizeScoutingPlayerSourceKey(record)),
          importBatchId
        );
        if (!normalizedRecord || normalizedRecord.source_record_id === "record-unknown") {
          return null;
        }
        const matchedByMergeKey = (await fetchExistingSeasonByPlayerSeasonKey(
          normalizedRecord.player_identity_key,
          normalizedRecord.season_label,
          normalizedRecord.league_name,
          normalizedRecord.team_name
        )) || (await fetchExistingSeasonByMergeKey(
          normalizedRecord.source_system,
          normalizedRecord.player_identity_key,
          normalizedRecord.season_label,
          normalizedRecord.league_name,
          normalizedRecord.team_name
        ));
        if (matchedByMergeKey?.source_record_id) {
          const incomingSourceSystem = normalizedRecord.source_system;
          const incomingSourceRecordId = normalizedRecord.source_record_id;
          normalizedRecord.source_system = matchedByMergeKey.source_system || normalizedRecord.source_system;
          normalizedRecord.source_record_id = matchedByMergeKey.source_record_id;
          normalizedRecord.record_key = matchedByMergeKey.record_key || normalizedRecord.record_key;
          normalizedRecord.metadata = {
            ...normalizedRecord.metadata,
            sourceTrace: {
              ...normalizedRecord.metadata?.sourceTrace,
              sourceRecordMatch: matchedByMergeKey.source_system === incomingSourceSystem ? "merge-key" : "player-season-key",
              incomingSourceSystem,
              incomingSourceRecordId,
            },
          };
        }
        return normalizedRecord;
      })
    )
  ).filter(Boolean);
  if (!rows.length) {
    return [];
  }
  const result = await dbRequest("/scouting_player_seasons?on_conflict=source_system,source_record_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: rows,
  });
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  return Array.isArray(result.payload) ? result.payload : [];
}

async function appendImportChanges(importBatchId = "", preview = {}, seasonRows = []) {
  const batchId = normalizeString(importBatchId, 80);
  if (!batchId || !Array.isArray(preview.changes) || !preview.changes.length) {
    return [];
  }
  const seasonBySourceRecordId = new Map(
    (Array.isArray(seasonRows) ? seasonRows : [])
      .map((row) => [normalizeString(row.source_record_id, 160), row])
      .filter(([sourceRecordId]) => Boolean(sourceRecordId))
  );
  const seasonByRecordKey = new Map(
    (Array.isArray(seasonRows) ? seasonRows : [])
      .map((row) => [normalizeString(row.record_key, MAX_ID_LENGTH), row])
      .filter(([recordKey]) => Boolean(recordKey))
  );
  const rows = preview.changes.map((change) => {
    const seasonRow =
      seasonBySourceRecordId.get(normalizeString(change.sourceRecordId, 160)) ||
      seasonByRecordKey.get(normalizeString(change.existingRecordKey, MAX_ID_LENGTH));
    return {
      import_batch_id: batchId,
      season_record_id: seasonRow?.id || null,
      change_type: change.status === "replace" ? "updated-player" : "new-season-row",
      before_record: change.status === "replace" ? { recordKey: change.existingRecordKey, status: change.existingStatus } : {},
      after_record: {
        recordKey: seasonRow?.record_key || "",
        sourceSystem: change.sourceSystem,
        sourceRecordId: change.sourceRecordId,
        playerIdentityId: change.playerIdentityId,
        playerName: change.playerName,
        season: change.season,
        league: change.league,
        team: change.team,
        mergeKey: change.mergeKey,
      },
    };
  });
  const result = await dbRequest("/scouting_import_changes", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: rows,
  });
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  return Array.isArray(result.payload) ? result.payload : [];
}

async function startExcelImport(body = {}, actor = {}) {
  if (!canAdministerScoutingData(actor)) {
    return { ok: false, status: 403, reason: "Scouting database imports require Platform Admin access." };
  }
  if (!isLegacyDirectScoutingImportEnabled()) {
    return { ok: false, status: 409, reason: "Direct scouting imports are disabled. Use the versioned dataset import flow." };
  }
  if (!isScoutingDatabaseEnabled()) {
    return {
      ok: true,
      schema: SCOUTING_DATABASE_SCHEMA,
      mode: "legacy",
      enabled: false,
      stored: false,
      reason: "Scouting database mode is not enabled.",
    };
  }
  const row = normalizeImportIntent(body, actor);
  const result = await dbRequest("/scouting_import_batches", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: [row],
  });
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  const inserted = Array.isArray(result.payload) ? result.payload[0] : null;
  return {
    ok: true,
    schema: SCOUTING_DATABASE_SCHEMA,
    mode: "database",
    enabled: true,
    importBatchId: inserted?.id || "",
    dataHash: row.data_hash,
    status: "staged",
  };
}

async function importExcelChunk(body = {}, actor = {}) {
  if (!canAdministerScoutingData(actor)) {
    return { ok: false, status: 403, reason: "Scouting database imports require Platform Admin access." };
  }
  if (!isLegacyDirectScoutingImportEnabled()) {
    return { ok: false, status: 409, reason: "Direct scouting imports are disabled. Use the versioned dataset import flow." };
  }
  if (!isScoutingDatabaseEnabled()) {
    return { ok: true, schema: SCOUTING_DATABASE_SCHEMA, mode: "legacy", enabled: false, stored: false };
  }
  const importBatchId = normalizeString(body.importBatchId || body.import_batch_id, 80);
  const records = Array.isArray(body.records) ? body.records.slice(0, MAX_IMPORT_CHUNK_RECORDS) : [];
  const metrics = Array.isArray(body.metrics) ? body.metrics : [];
  if (!records.length) {
    return { ok: false, status: 400, reason: "Import chunk does not contain any player rows." };
  }
  const resolvedRecords = await resolveScoutingRecordIdentities(records);
  const preview = await previewScoutingImportRows(resolvedRecords, { resolveIdentities: false });
  await upsertScoutingMetrics(metrics);
  const playersBySortName = await upsertScoutingPlayers(resolvedRecords, { resolveIdentities: false });
  const seasonRows = await upsertScoutingSeasonRecords(resolvedRecords, playersBySortName, importBatchId || null);
  const importChanges = await appendImportChanges(importBatchId, preview, seasonRows);
  scoutingFilterOptionsCache = { updatedAt: 0, versionId: "", options: null };
  return {
    ok: true,
    schema: SCOUTING_DATABASE_SCHEMA,
    mode: "database",
    enabled: true,
    stored: true,
    importBatchId,
    chunkIndex: Math.max(0, Math.round(normalizeNumber(body.chunkIndex, 0))),
    chunkCount: Math.max(1, Math.round(normalizeNumber(body.chunkCount, 1))),
    metricCount: metrics.length,
    recordCount: records.length,
    storedRecordCount: seasonRows.length,
    preview,
    importChangeCount: importChanges.length,
  };
}

async function previewExcelImport(body = {}, actor = {}) {
  if (!canAdministerScoutingData(actor)) {
    return { ok: false, status: 403, reason: "Scouting database imports require Platform Admin access." };
  }
  if (!isScoutingDatabaseEnabled()) {
    return { ok: true, schema: SCOUTING_DATABASE_SCHEMA, mode: "legacy", enabled: false, stored: false };
  }
  const records = Array.isArray(body.records) ? body.records.slice(0, MAX_IMPORT_CHUNK_RECORDS) : [];
  if (!records.length) {
    return { ok: false, status: 400, reason: "Import preview does not contain any player rows." };
  }
  return {
    ok: true,
    schema: SCOUTING_DATABASE_SCHEMA,
    mode: "database",
    enabled: true,
    preview: await previewScoutingImportRows(records),
  };
}

async function finishExcelImport(body = {}, actor = {}) {
  const importBatchId = normalizeString(body.importBatchId || body.import_batch_id, 80);
  if (!importBatchId) {
    return { ok: false, status: 400, reason: "Missing scouting import batch id." };
  }
  if (!canAdministerScoutingData(actor)) {
    return { ok: false, status: 403, reason: "Scouting database imports require Platform Admin access." };
  }
  if (!isLegacyDirectScoutingImportEnabled()) {
    return { ok: false, status: 409, reason: "Direct scouting imports are disabled. Use the versioned dataset import flow." };
  }
  if (!isScoutingDatabaseEnabled()) {
    return { ok: true, schema: SCOUTING_DATABASE_SCHEMA, mode: "legacy", enabled: false, stored: false };
  }
  const result = await dbRequest(`/scouting_import_batches?id=eq.${encodeURIComponent(importBatchId)}`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: {
      status: "published",
      published_at: new Date().toISOString(),
      published_by: /^[0-9a-f-]{36}$/i.test(String(actor.id || "")) ? actor.id : null,
      row_count: Math.max(0, Math.round(normalizeNumber(body.rowCount || body.row_count, 0))),
      metric_count: Math.max(0, Math.round(normalizeNumber(body.metricCount || body.metric_count, 0))),
    },
  });
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  await appendAuditLog(actor, {
    action: "scouting.database.import_published",
    summary: "Published scouting player database import",
    details: {
      importBatchId,
      rowCount: body.rowCount || body.row_count || 0,
      metricCount: body.metricCount || body.metric_count || 0,
    },
  });
  return {
    ok: true,
    schema: SCOUTING_DATABASE_SCHEMA,
    mode: "database",
    enabled: true,
    stored: true,
    importBatchId,
    status: "published",
    updatedAt: new Date().toISOString(),
  };
}

async function rollbackScoutingImport(body = {}, actor = {}) {
  const importBatchId = normalizeString(body.importBatchId || body.import_batch_id || body.id, 80);
  if (!importBatchId) {
    return { ok: false, status: 400, reason: "Missing scouting import batch id." };
  }
  if (!canAdministerScoutingData(actor)) {
    return { ok: false, status: 403, reason: "Scouting database rollback requires Platform Admin access." };
  }
  if (!isLegacyDirectScoutingImportEnabled()) {
    return { ok: false, status: 409, reason: "Direct scouting rollback is disabled. Use dataset version rollback." };
  }
  if (!isScoutingDatabaseEnabled()) {
    return { ok: true, schema: SCOUTING_DATABASE_SCHEMA, mode: "legacy", enabled: false, stored: false };
  }
  const now = new Date().toISOString();
  const seasonResult = await dbRequest(`/scouting_player_seasons?import_batch_id=eq.${encodeURIComponent(importBatchId)}&deleted_at=is.null`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: {
      status: "inactive",
      deleted_at: now,
    },
  });
  if (!seasonResult.ok) {
    throw Object.assign(new Error(seasonResult.reason), { status: seasonResult.status, payload: seasonResult.payload });
  }
  const batchResult = await dbRequest(`/scouting_import_batches?id=eq.${encodeURIComponent(importBatchId)}`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: {
      status: "archived",
    },
  });
  if (!batchResult.ok) {
    throw Object.assign(new Error(batchResult.reason), { status: batchResult.status, payload: batchResult.payload });
  }
  scoutingFilterOptionsCache = { updatedAt: 0, versionId: "", options: null };
  await appendAuditLog(actor, {
    action: "scouting.database.import_rolled_back",
    summary: "Rolled back scouting player database import",
    details: {
      importBatchId,
      affectedSeasonRows: Array.isArray(seasonResult.payload) ? seasonResult.payload.length : 0,
    },
  });
  return {
    ok: true,
    schema: SCOUTING_DATABASE_SCHEMA,
    mode: "database",
    enabled: true,
    importBatchId,
    status: "rolled-back",
    affectedSeasonRows: Array.isArray(seasonResult.payload) ? seasonResult.payload.length : 0,
    updatedAt: now,
  };
}

async function recordImportIntent(body = {}, actor = {}) {
  if (!canAdministerScoutingData(actor)) {
    return { ok: false, status: 403, reason: "Scouting database imports require Platform Admin access." };
  }
  if (!isScoutingDatabaseEnabled()) {
    return {
      ok: true,
      schema: SCOUTING_DATABASE_SCHEMA,
      mode: "legacy",
      enabled: false,
      stored: false,
      reason: "Scouting database mode is not enabled.",
    };
  }
  const row = normalizeImportIntent(body, actor);
  const result = await dbRequest("/scouting_import_batches", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: [row],
  });
  if (!result.ok) {
    throw Object.assign(new Error(result.reason), { status: result.status, payload: result.payload });
  }
  const inserted = Array.isArray(result.payload) ? result.payload[0] : null;
  await appendAuditLog(actor, {
    action: "scouting.database.import_intent",
    summary: "Created scouting database import batch",
    details: {
      importBatchId: inserted?.id || "",
      rowCount: row.row_count,
      metricCount: row.metric_count,
      sourceFileName: row.source_file_name || "",
    },
  });
  return {
    ok: true,
    schema: SCOUTING_DATABASE_SCHEMA,
    mode: "database",
    enabled: true,
    stored: Boolean(inserted?.id),
    importBatchId: inserted?.id || "",
    dataHash: row.data_hash,
    updatedAt: new Date().toISOString(),
  };
}

async function handleScoutingGet(req, res, actor) {
  const url = new URL(req.url || "/api/scouting", "https://footballscience.local");
  const action = normalizeString(url.searchParams.get("action") || "status", 40);
  const status = scoutingDatabaseStatus(actor);
  if (action === "status") {
    const dataset = await getScoutingDatasetImportService().getCapability(actor);
    return sendJson(res, 200, { ...status, dataset });
  }
  if (!status.enabled) {
    return sendJson(res, 200, {
      ...status,
      records: [],
      metrics: [],
      reason: "Scouting database mode is not enabled.",
    });
  }
  const query = Object.fromEntries(url.searchParams.entries());
  if (["snapshot", "search", "database"].includes(action)) {
    return sendJson(res, 200, await fetchDatabaseSnapshot(query));
  }
  if (action === "options") {
    return sendJson(res, 200, {
      ok: true,
      schema: SCOUTING_DATABASE_SCHEMA,
      mode: "database",
      enabled: true,
      options: await fetchDatabaseFilterOptions(),
    });
  }
  if (action === "imports" || action === "importHistory") {
    return sendJson(res, 200, await fetchImportHistory(query));
  }
  if (action === "importChanges") {
    const result = await fetchImportChanges(query);
    return sendJson(res, result.ok ? 200 : result.status || 400, result);
  }
  if (action === "profile") {
    const result = await fetchPlayerProfile(query);
    return sendJson(res, result.ok ? 200 : result.status || 404, result);
  }
  return sendJson(res, 400, { ok: false, reason: "Unsupported scouting database action." });
}

async function handleScoutingPost(req, res, actor) {
  const body = await parseJsonBody(req, { maxBytes: SCOUTING_MAX_JSON_BODY_BYTES });
  const action = normalizeString(body.action || "recordImportIntent", 80);
  const datasetImports = getScoutingDatasetImportService();
  if (action === "createSourceArtifact") {
    const result = await datasetImports.createSourceArtifact(body, actor);
    return sendJson(res, result.ok ? 200 : result.status || 400, result);
  }
  if (action === "verifySourceArtifact") {
    const result = await datasetImports.verifySourceArtifact(body, actor);
    return sendJson(res, result.ok ? 200 : result.status || 400, result);
  }
  if (action === "startDatasetImport") {
    const result = await datasetImports.startDatasetImport(body, actor);
    return sendJson(res, result.ok ? 200 : result.status || 400, result);
  }
  if (action === "stageDatasetChunk") {
    const result = await datasetImports.stageDatasetChunk(body, actor);
    return sendJson(res, result.ok ? 200 : result.status || 400, result);
  }
  if (action === "validateDatasetImport") {
    const result = await datasetImports.validateDatasetImport(body, actor);
    return sendJson(res, result.ok ? 200 : result.status || 400, result);
  }
  if (action === "prepareDatasetBenchmark") {
    const result = await datasetImports.prepareDatasetBenchmark(body, actor);
    return sendJson(res, result.ok ? 200 : result.status || 400, result);
  }
  if (action === "publishDatasetImport") {
    const result = await datasetImports.publishDatasetImport(body, actor);
    return sendJson(res, result.ok ? 200 : result.status || 400, result);
  }
  if (action === "rollbackDatasetVersion") {
    const result = await datasetImports.rollbackDatasetImport(body, actor);
    return sendJson(res, result.ok ? 200 : result.status || 400, result);
  }
  if (action === "startExcelImport") {
    const result = await startExcelImport(body, actor);
    return sendJson(res, result.ok ? 200 : result.status || 400, result);
  }
  if (action === "importExcelChunk") {
    const result = await importExcelChunk(body, actor);
    return sendJson(res, result.ok ? 200 : result.status || 400, result);
  }
  if (action === "previewExcelImport") {
    const result = await previewExcelImport(body, actor);
    return sendJson(res, result.ok ? 200 : result.status || 400, result);
  }
  if (action === "finishExcelImport") {
    const result = await finishExcelImport(body, actor);
    return sendJson(res, result.ok ? 200 : result.status || 400, result);
  }
  if (action === "rollbackImport") {
    const result = isLegacyDirectScoutingImportEnabled()
      ? await rollbackScoutingImport(body, actor)
      : await datasetImports.rollbackDatasetImport(body, actor);
    return sendJson(res, result.ok ? 200 : result.status || 400, result);
  }
  if (action === "previewDuplicateScoutingPlayers" || action === "repairScoutingPlayerDuplicates") {
    const result = await repairScoutingPlayerDuplicates(
      action === "previewDuplicateScoutingPlayers" ? { ...body, dryRun: true } : body,
      actor
    );
    return sendJson(res, result.ok ? 200 : result.status || 400, result);
  }
  if (action === "recordImportIntent") {
    const result = await recordImportIntent(body, actor);
    return sendJson(res, result.ok ? 200 : result.status || 400, result);
  }
  return sendJson(res, 400, { ok: false, reason: "Unsupported scouting database action." });
}

async function handleScoutingDatabaseRequest(req, res, actor) {
  if (req.method === "GET") {
    return handleScoutingGet(req, res, actor);
  }
  if (req.method === "POST") {
    return handleScoutingPost(req, res, actor);
  }
  return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
}

module.exports = {
  SCOUTING_DATABASE_SCHEMA,
  canAdministerScoutingData,
  canWriteScoutingDatabase,
  handleScoutingDatabaseRequest,
  isScoutingDatabaseEnabled,
  _private: {
    addSeasonFilters,
    applyScoutingMasterIdentity,
    buildOptionsFromRows,
    buildScoutingDatabasePage,
    buildScoutingPlayerMergePlan,
    fetchDatabaseFilterOptions,
    fetchImportHistory,
    fetchPlayerProfile,
    fetchVersionedMetricFilteredSeasonRows,
    getScoutingReadTables,
    getScoutingDatasetImportService,
    groupExactNameDuplicatePlayers,
    getClientRecordPositionGroup,
    importExcelChunk,
    isExactNameScoutingPlayerMatch,
    metricToClient,
    normalizeImportIntent,
    normalizeImportMetric,
    normalizeImportPlayer,
    normalizeImportSeasonRecord,
    preferScoutingCanonicalName,
    previewExcelImport,
    rollbackScoutingImport,
    seasonRowToClientRecord,
    stageSeasonRowToPlayer,
    startExcelImport,
  },
};
