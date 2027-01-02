const {
  DEFAULT_ROLES,
  getCurrentActor,
  readConfig,
  buildSupabaseKeyHeaders,
  sendCorsHeaders,
  sendJson,
  parseJsonBody,
} = require("./_lib/supabase-admin.js");
const { appendAuditLog, normalizeAuditEntry } = require("./_lib/audit-log.js");
const periodHistory = require("./_lib/periodization-history.js");
const { sessionInsights } = require("./_lib/periodization-insights.js");
const { reuseValue } = require("./_lib/periodization-reuse.js");
const weekTemplates = require("./_lib/periodization-templates.js");
const { focusOperation } = require("./_lib/periodization-focus.js");
const { deliveryWeek } = require("./_lib/periodization-delivery.js");
const { appendSessionPlannerHistory, createSessionHistoryEntry } = require("./_lib/session-history.js");
const { createAppStateWriteTiming } = require("./_lib/app-state-write-timing.js");
const { decodeSessionStateValue, encodeSessionStateValue } = require("./_lib/session-state-transport.js");
const { operationIdentity, findSessionReceipt, commitSessionReceipt, sessionEventId } = require("./_lib/session-save-receipts.js");
const { guardApiRequest, readStaffAuth } = require("./_lib/platform-security.js");
const { homeTasksStorageKey, homeTaskPolicyUnavailable, protectHomeTaskWrite, projectHomeTaskEntry } = require("./_lib/home-task-authorization.js");
const presentation = require("./_lib/presentation-access.js");
const { servePresentationMedia } = require("./_lib/presentation-media.js");
const { protectGameplanStateWrite } = require("./_lib/gameplan-state-authorization.js");
const { protectSetPiecesStateWrite } = require("./_lib/set-pieces-state-authorization.js");
const { hasSquadArchiveHistory, reconcileSquadArchive } = require("./_lib/squad-roster-archive.js");
const academySchedule = require("./_lib/academy-schedule.js");
const academyAccess = require("./_lib/academy-access.js");
const workspacePeople = require("./_lib/workspace-people.js");
const warmUpAccess = require("./_lib/session-warm-up-access.js");
const {
  isAppStateDatabaseEnabled,
  listAppStateRecords,
  readAppStateRecord,
  writeAppStateRecord,
} = require("./_lib/app-state-records-database.js");
const { dataSafetyRegistry } = require("../src/core/data-safety-contracts.cjs");
const { hasModulePermission } = require("../src/core/permission-matrix.cjs");
const {
  PLATFORM_APPEARANCE_STORAGE_KEY,
  normalizePlatformAppearanceValue,
  summarizePlatformAppearanceChange,
} = require("../src/core/appearance-governance.cjs");
const { checkMedicalRecoveryRetry } = require("./_lib/medical-recovery-retry.js");
const { readHomeMedicalAvailability, validHomeMedicalQuery } = require("./_lib/home-medical-availability.js");
const crypto = require("crypto");

const STATE_BUCKET = "footballscience-app-state";
const STATE_PREFIX = "global";
const MAX_APP_STATE_JSON_BODY_BYTES = 4 * 1024 * 1024;
const MAX_STATE_VALUE_BYTES = 12 * 1024 * 1024;
const STATE_BUCKET_CHECK_TTL_MS = 10 * 60 * 1000;
const STATE_LIST_CACHE_TTL_MS = 5000;
const STATE_READ_SNAPSHOT_SCHEMA = "footballscience-app-state-read-snapshot-v1";
const STATE_READ_SNAPSHOT_PATH = `${STATE_PREFIX}/__app-state-read-snapshot-v1.json`;
const STATE_READ_SNAPSHOT_MAX_AGE_MS = 30 * 1000;
const TEAM_LOGO_MAX_URL_BYTES = 900000;
const PERIODIZATION_KEY = "football-periodization-v2";
const SESSION_PLANNER_KEY = "football-session-planner-v3";
const SESSION_EXERCISE_LIBRARY_KEY = "football-session-exercise-library-v1";
const SESSION_EXERCISE_LIBRARY_FOLDERS_KEY = "football-session-exercise-library-folders-v1";
const MEDICAL_TEAM_KEY = "football-medical-team-v1";
const PLAYER_PROFILES_KEY = "football-player-profiles-v1";
const SCOUTING_KEY = "football-scouting-v1";
const GAMEPLAN_KEY = "football-gameplan-v1";
const TRANSFER_ROOM_KEY = "football-transfer-room-v1";
const SET_PIECES_ROOM_KEY = "football-set-pieces-room-v1";
const SESSION_PLANNER_REDUCTION_GUARD_KEY = "blockReductionGuard";
const SESSION_PLANNER_BLOCK_DELETION_TOMBSTONE_KEY = "blockDeletionTombstones";
const SESSION_PLANNER_REDUCTION_WINDOW_MS = 30 * 60 * 1000;
const SESSION_PLANNER_BLOCK_FIELD_META_KEY = "fieldUpdatedAt";
const SESSION_PLANNER_BLOCK_MERGE_FIELDS = [
  "label",
  "title",
  "focus",
  "phase",
  "subPhase",
  "minutes",
  "time",
  "intensity",
  "pitchSize",
  "material",
  "objective",
  "why",
  "organization",
  "principles",
  "diagram",
  "tacticalPitchMode",
  "playerBoardLayoutMode",
  "visualImage",
  "playerBoardPositions",
  "playerBoardColors",
  "tacticalElements",
  "tacticalFrames",
  "tacticalActiveFrameId",
];
const SESSION_PLANNER_BLOCK_MERGE_FIELD_SET = new Set(SESSION_PLANNER_BLOCK_MERGE_FIELDS);
const PERIODIZATION_FIELD_META_KEY = "fieldUpdatedAt";
const PERIODIZATION_SCALAR_FIELDS = [
  "seasonPhase",
  "daySchedule",
  "matchDay",
  "sessionType",
  "nutritionPlan",
  "physicalLoad",
  "pitchSize",
  "preTrainingVideo",
  "preTrainingNotes",
  "psychologicalFocus",
  "psychologicalNotes",
  "mainFocus",
  "gkFocus",
  "warmUp",
  "block1",
  "block2",
  "block3",
  "block4",
  "sessionNotes",
  "sessionPlanLink",
  "sessionVideoLink",
  "sessionGpsReportLink",
];
const PERIODIZATION_MULTI_FIELDS = ["matchPhases", "subPhases", "teamPrinciples", "miniGamePrinciples"];
const PERIODIZATION_FIELD_SET = new Set([...PERIODIZATION_SCALAR_FIELDS, ...PERIODIZATION_MULTI_FIELDS]);
const CENTRAL_STATE_KEYS = new Set(dataSafetyRegistry.keys());
const HOME_STATE_KEYS = new Set([...CENTRAL_STATE_KEYS].filter(key => dataSafetyRegistry.requireByKey(key).moduleId === "home"));
const WORKSPACE_HUB_KEY = "football-workspace-hub-v3";
const PLATFORM_STRUCTURE_KEY = "football-platform-structure-v1";
const PLATFORM_APPEARANCE_KEY = PLATFORM_APPEARANCE_STORAGE_KEY;
const DEFAULT_WORKSPACE_ACCESS = {
  chat: ["admin", "club-admin", "team-admin", "coach", "scout", "analyst", "performance", "medical"],
  schedule: ["admin", "club-admin", "team-admin", "coach", "scout", "analyst", "performance", "medical", "guest"],
  gameplan: ["admin", "club-admin", "team-admin", "coach", "scout", "analyst", "performance", "medical"],
  "player-brief": ["admin", "club-admin", "team-admin", "coach", "scout", "analyst", "performance", "medical", "guest"],
  periodization: ["admin", "club-admin", "team-admin", "coach", "scout", "analyst", "performance", "medical"],
  "session-planner": ["admin", "club-admin", "team-admin", "coach", "scout", "analyst", "performance", "medical"],
  "player-profiles": ["admin", "club-admin", "team-admin", "coach", "scout", "performance", "medical"],
  academy: ["coach", "scout"],
  scouting: ["admin", "club-admin", "team-admin", "coach", "scout", "analyst"],
  "transfer-room": ["admin", "team-admin"],
  "analysis-room": ["admin", "club-admin", "team-admin", "coach", "scout", "analyst"],
  "medical-team": ["admin", "club-admin", "team-admin", "coach", "performance", "medical"],
  staff: ["admin", "club-admin", "team-admin"],
  admin: ["admin", "club-admin", "team-admin"],
  "set-pieces-room": ["admin", "club-admin", "team-admin", "coach", "analyst"],
  "game-simulator": ["admin", "club-admin", "team-admin", "coach", "scout", "analyst", "performance"],
};
const DEFAULT_WORKSPACE_EDIT_ACCESS = {
  chat: ["admin", "club-admin", "team-admin", "coach", "scout", "analyst", "performance", "medical"],
  schedule: ["admin", "club-admin", "team-admin", "coach"],
  gameplan: ["admin", "club-admin", "team-admin", "coach", "scout", "analyst"],
  "player-brief": ["admin"],
  periodization: ["admin", "club-admin", "team-admin", "coach", "performance"],
  "session-planner": ["admin", "club-admin", "team-admin", "coach"],
  "player-profiles": ["admin", "club-admin", "team-admin", "coach", "scout"],
  academy: ["coach", "scout"],
  scouting: ["admin", "club-admin", "team-admin", "coach", "scout", "analyst"],
  "transfer-room": ["admin", "team-admin"],
  "analysis-room": ["admin", "club-admin", "team-admin", "coach", "analyst"],
  "medical-team": ["admin", "club-admin", "team-admin", "medical", "performance"],
  staff: ["admin", "club-admin", "team-admin"],
  admin: ["admin", "club-admin", "team-admin"],
  "set-pieces-room": ["admin", "club-admin", "team-admin", "coach", "analyst"],
  "game-simulator": ["admin", "club-admin", "team-admin", "coach", "scout", "analyst"],
};
const REQUIRED_WORKSPACE_ACCESS = {
  "session-planner": {
    view: ["admin", "club-admin", "team-admin", "coach", "scout", "analyst", "performance", "medical"],
    edit: ["admin", "club-admin", "team-admin", "coach"],
  },
  "player-profiles": {
    view: ["admin", "club-admin", "team-admin", "coach", "scout", "performance", "medical"],
    edit: ["admin", "club-admin", "team-admin", "coach", "scout"],
  },
  "medical-team": {
    view: ["admin", "club-admin", "team-admin", "coach", "performance", "medical"],
    edit: ["admin", "club-admin", "team-admin", "medical", "performance"],
  },
  scouting: {
    view: ["admin", "club-admin", "team-admin", "coach", "scout", "analyst"],
    edit: ["admin", "club-admin", "team-admin", "coach", "scout", "analyst"],
  },
  "transfer-room": {
    view: ["admin", "team-admin"],
    edit: ["admin", "team-admin"],
  },
  "set-pieces-room": {
    view: ["admin", "club-admin", "team-admin", "coach", "analyst"],
    edit: ["admin", "club-admin", "team-admin", "coach", "analyst"],
  },
};
const STATE_KEY_WORKSPACE_EDIT_MAP = {
  [PLATFORM_STRUCTURE_KEY]: "admin",
  "football-dashboard-chat-v1": "chat",
  "football-schedule-v1": "schedule",
  [PERIODIZATION_KEY]: "periodization",
  [SESSION_PLANNER_KEY]: "session-planner",
  [SESSION_EXERCISE_LIBRARY_KEY]: "session-planner",
  "football-session-exercise-library-backup-v1": "session-planner",
  [SESSION_EXERCISE_LIBRARY_FOLDERS_KEY]: "session-planner",
  "football-session-exercise-library-folders-backup-v1": "session-planner",
  [MEDICAL_TEAM_KEY]: "medical-team",
  [PLAYER_PROFILES_KEY]: "player-profiles",
  [SCOUTING_KEY]: "scouting",
  [GAMEPLAN_KEY]: "gameplan",
  [SET_PIECES_ROOM_KEY]: "set-pieces-room",
  [TRANSFER_ROOM_KEY]: "transfer-room",
  "football-simulator-sequence-v1": "game-simulator",
  "football-simulator-sequence-library-v2": "game-simulator",
};
const ADMIN_ONLY_STATE_KEYS = new Set(["mak-coaching-platform-users-v1", PLATFORM_APPEARANCE_KEY]);
const MEDICAL_PRIVATE_ROLES = new Set(["admin", "club-admin", "team-admin", "medical", "performance"]);
const TRANSFER_ROOM_ACCESS_ADMIN_ROLES = new Set(["admin", "team-admin"]);
const MEDICAL_PARTICIPATION_OPTIONS = new Set([0, 10, 25, 50, 75, 100]);
const MEDICAL_STATUS_KEYS = new Set(["full", "modified", "controlled", "rehab", "unavailable", "monitor"]);
const MEDICAL_RTP_PHASE_KEYS = new Set([
  "medical-restriction",
  "rehab",
  "modified-team",
  "full-training",
  "match-available",
]);
const BLOCKED_CONTENT_PATTERNS = [
  { pattern: /<\s*script\b/i, label: "script tags" },
  { pattern: /<\s*iframe\b/i, label: "iframe tags" },
  { pattern: /<\s*object\b/i, label: "object tags" },
  { pattern: /<\s*embed\b/i, label: "embed tags" },
  { pattern: /\bon[a-z]+\s*=/i, label: "inline event handlers" },
  { pattern: /javascript\s*:/i, label: "javascript URLs" },
];
const BLOCKED_JSON_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_CONTENT_DEPTH = 80;
let stateBucketReadyCache = { checkedAt: 0, result: null, pending: null };
let stateListObjectsCache = { updatedAt: 0, result: null };
let stateReadSnapshotCache = { updatedAt: 0, result: null, pending: null };

function cloneStateListResult(result = {}) {
  return {
    absentKeys: [...(result.absentKeys || [])],
    entries: { ...(result.entries || {}) },
    metadata: Object.fromEntries(
      Object.entries(result.metadata || {}).map(([key, value]) => [key, { ...(value || {}) }])
    ),
  };
}

function isTruthyQueryValue(value) {
  return ["1", "true", "yes", "fresh"].includes(String(value || "").trim().toLowerCase());
}

function shouldBypassStateReadSnapshot(req = {}) {
  const url = new URL(req.url || "/", "http://localhost");
  if (
    isTruthyQueryValue(url.searchParams.get("fresh")) ||
    isTruthyQueryValue(url.searchParams.get("forceFresh")) ||
    isTruthyQueryValue(url.searchParams.get("bypassSnapshot"))
  ) {
    return true;
  }

  const headers = req.headers || {};
  const cacheControl = String(headers["cache-control"] || headers["Cache-Control"] || "").toLowerCase();
  const pragma = String(headers.pragma || headers.Pragma || "").toLowerCase();
  return (
    cacheControl.includes("no-cache") ||
    cacheControl.includes("no-store") ||
    pragma.includes("no-cache") ||
    isTruthyQueryValue(headers["x-footballscience-fresh-state"] || headers["X-Footballscience-Fresh-State"])
  );
}

function getRequestedStateKeys(req = {}) {
  const url = new URL(req.url || "/", "http://localhost");
  if (!url.searchParams.has("keys")) {
    return null;
  }

  return Array.from(new Set(
    url.searchParams
      .getAll("keys")
      .flatMap((value) => String(value || "").split(","))
      .map(sanitizeStateKey)
      .filter(Boolean)
  ));
}

function selectStateListResultKeys(result = {}, keys = []) {
  const keySet = new Set(keys);
  return {
    absentKeys: (result.absentKeys || []).filter((key) => keySet.has(key)),
    entries: Object.fromEntries(
      Object.entries(result.entries || {}).filter(([key]) => keySet.has(key))
    ),
    metadata: Object.fromEntries(
      Object.entries(result.metadata || {}).filter(([key]) => keySet.has(key))
    ),
  };
}

function clearStateListObjectsCache() {
  stateListObjectsCache = { updatedAt: 0, result: null };
  stateReadSnapshotCache = { updatedAt: 0, result: null, pending: null };
}

function storageHeaders(contentType = "application/json") {
  const { serviceRoleKey } = readConfig();
  return buildSupabaseKeyHeaders(serviceRoleKey, { contentType });
}

async function parseResponseJson(response) {
  const text = await response.text();
  if (!text) {
    return {};
  }

  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
}

function getStorageBaseUrl() {
  const { url, serviceRoleKey } = readConfig();
  if (!url || !serviceRoleKey) {
    throw new Error("Missing Supabase server configuration.");
  }

  return `${url}/storage/v1`;
}

async function storageRequest(path, options = {}) {
  const baseUrl = getStorageBaseUrl();
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      ...storageHeaders(options.contentType),
      ...(options.headers || {}),
    },
  });

  const payload = options.raw ? await response.text() : await parseResponseJson(response);
  if (!response.ok) {
    const reason = payload?.error || payload?.message || payload?.msg || `Storage request failed (${response.status}).`;
    return { ok: false, status: response.status, payload, reason };
  }

  return { ok: true, status: response.status, payload };
}

async function ensureStateBucket() {
  const now = Date.now();
  if (stateBucketReadyCache.result?.ok && now - stateBucketReadyCache.checkedAt < STATE_BUCKET_CHECK_TTL_MS) {
    return { ok: true };
  }
  if (stateBucketReadyCache.pending) {
    return stateBucketReadyCache.pending;
  }

  stateBucketReadyCache.pending = (async () => {
    const existing = await storageRequest(`/bucket/${encodeURIComponent(STATE_BUCKET)}`, { method: "GET" });
    if (existing.ok) {
      return { ok: true };
    }

    const created = await storageRequest("/bucket", {
      method: "POST",
      body: JSON.stringify({
        id: STATE_BUCKET,
        name: STATE_BUCKET,
        public: false,
      }),
    });

    if (created.ok || created.status === 409 || String(created.reason || "").toLowerCase().includes("already")) {
      return { ok: true };
    }

    return created;
  })();

  try {
    const result = await stateBucketReadyCache.pending;
    stateBucketReadyCache = {
      checkedAt: Date.now(),
      result,
      pending: null,
    };
    return result;
  } catch (error) {
    const result = { ok: false, reason: error?.message || "Central state bucket is not available." };
    stateBucketReadyCache = {
      checkedAt: Date.now(),
      result,
      pending: null,
    };
    return result;
  }
}

function sanitizeStateKey(key) {
  const normalizedKey = String(key || "").trim();
  if (!normalizedKey || normalizedKey.length > 180) {
    return "";
  }

  if (!CENTRAL_STATE_KEYS.has(normalizedKey)) {
    return "";
  }

  return normalizedKey;
}

function safeParseJson(value, fallback = null) {
  try {
    return JSON.parse(String(value || ""));
  } catch {
    return fallback;
  }
}

function cloneMergeValue(value) {
  if (!value || typeof value !== "object") {
    return value;
  }

  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return Array.isArray(value) ? [...value] : { ...value };
  }
}

function normalizeRoleList(roles = [], fallback = []) {
  const knownRoles = new Set(DEFAULT_ROLES);
  const sourceRoles = Array.isArray(roles) ? roles : fallback;
  return Array.from(new Set(["admin", ...sourceRoles.filter((role) => knownRoles.has(role))]));
}

function normalizeWorkspaceAccessEntry(workspaceId, entry) {
  if (entry && ((Object.hasOwn(entry, "rules") && !workspacePeople.validRules(workspaceId, entry.rules)) ||
      (Object.hasOwn(entry, "departments") && !workspacePeople.validDepartments(workspaceId, entry.departments)))) {
    throw new Error("Invalid stored workspace permissions.");
  }
  if (workspaceId === "academy") return academyAccess.normalizeAcademyAccess(entry);
  const defaultView = DEFAULT_WORKSPACE_ACCESS[workspaceId] || DEFAULT_ROLES;
  const defaultEdit = DEFAULT_WORKSPACE_EDIT_ACCESS[workspaceId] || ["admin"];
  const requiredView = REQUIRED_WORKSPACE_ACCESS[workspaceId]?.view || [];
  const requiredEdit = REQUIRED_WORKSPACE_ACCESS[workspaceId]?.edit || [];
  const withRequiredAccess = (permission) => {
    const view = normalizeRoleList([...(permission.view || []), ...requiredView], defaultView);
    const edit = normalizeRoleList([...(permission.edit || []), ...requiredEdit], defaultEdit).filter((role) =>
      view.includes(role)
    );
    return {
      view,
      edit: normalizeRoleList(edit, ["admin"]),
      ...(workspacePeople.validPeople(workspaceId, entry?.people) ? { people: entry.people } : {}),
      ...(entry?.rules ? { rules: entry.rules } : {}),
      ...(entry?.departments ? { departments: entry.departments } : {}),
    };
  };

  if (Array.isArray(entry)) {
    return withRequiredAccess({
      view: normalizeRoleList(entry, defaultView),
      edit: normalizeRoleList(defaultEdit, ["admin"]),
    });
  }

  if (entry && typeof entry === "object") {
    const view = normalizeRoleList(entry.view, defaultView);
    const edit = normalizeRoleList(entry.edit, defaultEdit).filter((role) => view.includes(role));
    return withRequiredAccess({
      view,
      edit: normalizeRoleList(edit, ["admin"]),
    });
  }

  return withRequiredAccess({
    view: normalizeRoleList(defaultView, DEFAULT_ROLES),
    edit: normalizeRoleList(defaultEdit, ["admin"]),
  });
}

function normalizeWorkspaceAccessConfig(config = {}) {
  const workspaceIds = new Set([
    ...Object.keys(DEFAULT_WORKSPACE_ACCESS),
    ...Object.keys(DEFAULT_WORKSPACE_EDIT_ACCESS),
    ...Object.keys(config || {}),
  ]);

  if (!config?.lift?.rules && !config?.lift?.departments) workspaceIds.delete("lift");
  return Object.fromEntries(Array.from(workspaceIds, workspaceId =>
    [workspaceId, normalizeWorkspaceAccessEntry(workspaceId, config?.[workspaceId])]));
}

function objectPathForKey(key) {
  return `${STATE_PREFIX}/${encodeURIComponent(key)}.json`;
}

function hashStateValue(value = "") {
  return crypto.createHash("sha256").update(String(value ?? ""), "utf8").digest("hex");
}

function getStateEntryRevision(entry = {}) {
  const revision = Number(entry?.revision);
  return Number.isInteger(revision) && revision >= 0 ? revision : 0;
}

function getActorOrganizationId(actor = {}, contract = {}) {
  const candidates = [
    actor.organizationId,
    actor.organization_id,
    actor.app_metadata?.organizationId,
    actor.app_metadata?.organization_id,
    contract.defaultOrganizationId,
    "global",
  ];
  return String(candidates.find((value) => String(value || "").trim()) || "global").trim();
}

function getStateEntryMetadata(entry = {}) {
  const value = String(entry?.value ?? "");
  return {
    updatedAt: entry?.updatedAt || "",
    updatedBy: entry?.updatedBy || "",
    revision: getStateEntryRevision(entry),
    organizationId: String(entry?.organizationId || "global"),
    moduleId: String(entry?.moduleId || dataSafetyRegistry.getByKey(entry?.key)?.moduleId || ""),
    mergePolicy: String(entry?.mergePolicy || dataSafetyRegistry.getByKey(entry?.key)?.mergePolicy || ""),
    hash: entry?.hash || hashStateValue(value),
    size: Buffer.byteLength(value, "utf8"),
  };
}

function normalizeDatabaseStateEntry(entry = {}) {
  if (!entry?.key) {
    return null;
  }
  const contract = dataSafetyRegistry.getByKey(entry.key) || {};
  const value = String(entry.value ?? "");
  return {
    schema: "footballscience-app-state-v1",
    ...entry,
    key: String(entry.key),
    moduleId: String(entry.moduleId || contract.moduleId || ""),
    organizationId: String(entry.organizationId || contract.defaultOrganizationId || "global"),
    savePipeline: entry.savePipeline || contract.savePipeline,
    sourceOfTruth: entry.sourceOfTruth || contract.sourceOfTruth,
    localPersistence: entry.localPersistence || contract.localPersistence,
    mergePolicy: String(entry.mergePolicy || contract.mergePolicy || ""),
    revision: getStateEntryRevision(entry),
    value,
    removed: Boolean(entry.removed),
    updatedAt: String(entry.updatedAt || ""),
    updatedBy: String(entry.updatedBy || ""),
    hash: /^[a-f0-9]{64}$/.test(String(entry.hash || "")) ? String(entry.hash) : hashStateValue(value),
  };
}

function validateStateContentValue(value, pathLabel = "value", depth = 0) {
  if (depth > MAX_CONTENT_DEPTH) {
    return `${pathLabel} is too deeply nested.`;
  }

  if (typeof value === "string") {
    const blockedPattern = BLOCKED_CONTENT_PATTERNS.find((entry) => entry.pattern.test(value));
    return blockedPattern ? `${pathLabel} contains blocked executable content (${blockedPattern.label}).` : "";
  }

  if (!value || typeof value !== "object") {
    return "";
  }

  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const issue = validateStateContentValue(value[index], `${pathLabel}[${index}]`, depth + 1);
      if (issue) {
        return issue;
      }
    }
    return "";
  }

  for (const [key, nestedValue] of Object.entries(value)) {
    if (BLOCKED_JSON_KEYS.has(key)) {
      return `${pathLabel}.${key} is not allowed in central state.`;
    }
    const issue = validateStateContentValue(nestedValue, `${pathLabel}.${key}`, depth + 1);
    if (issue) {
      return issue;
    }
  }

  return "";
}

function validateCentralStateContent(key, value, contract = {}) {
  if (contract?.contentSafety?.inputPolicy !== "server-validated-json") {
    return { ok: true };
  }

  const parsed = safeParseJson(value, undefined);
  if (parsed === undefined || parsed === null || typeof parsed !== "object") {
    return {
      ok: false,
      status: 400,
      reason: `${contract?.moduleId || key} data must be valid JSON object or array content before central sync.`,
    };
  }

  const issue = validateStateContentValue(parsed);
  if (issue) {
    return {
      ok: false,
      status: 400,
      reason: `${contract?.moduleId || key} data was not saved because ${issue}`,
    };
  }

  return { ok: true };
}

function normalizeStateEntry(key, value, actor, removed = false, previousEntry = null, restoredFrom = null, reuse = null, week = null) {
  const normalizedKey = sanitizeStateKey(key);
  if (!normalizedKey) {
    return null;
  }

  const contract = dataSafetyRegistry.requireByKey(normalizedKey);
  const normalizedValue = String(value ?? "");
  if (!removed && Buffer.byteLength(normalizedValue, "utf8") > MAX_STATE_VALUE_BYTES) {
    throw new Error(`${normalizedKey} is too large to sync centrally.`);
  }

  const entry = {
    schema: "footballscience-app-state-v1",
    key: normalizedKey,
    moduleId: contract.moduleId,
    organizationId: previousEntry?.organizationId || getActorOrganizationId(actor, contract),
    savePipeline: contract.savePipeline,
    sourceOfTruth: contract.sourceOfTruth,
    localPersistence: contract.localPersistence,
    mergePolicy: contract.mergePolicy,
    revision: getStateEntryRevision(previousEntry) + 1,
    value: normalizedValue,
    removed: Boolean(removed),
    updatedAt: new Date().toISOString(),
    updatedBy: actor?.id || "",
    hash: hashStateValue(normalizedValue),
  };
  if (normalizedKey === PERIODIZATION_KEY && !removed && isAppStateDatabaseEnabled()) {
    entry.metadata = periodHistory.recordChanges({ entry, previous: previousEntry, actor,
      normalize: normalizePeriodizationDay, fields: PERIODIZATION_FIELD_SET, restoredFrom, reuse, week });
  }
  return entry;
}

function parseClientRevision(value) {
  const revision = Number(value);
  return Number.isInteger(revision) && revision >= 0 ? revision : null;
}

function getClientBaseRevision(metadata = {}, key = "") {
  if (!metadata || typeof metadata !== "object") {
    return null;
  }

  const direct = parseClientRevision(metadata.baseRevision ?? metadata.revision);
  if (direct !== null) {
    return direct;
  }

  const entryMetadata = metadata[key];
  if (entryMetadata && typeof entryMetadata === "object") {
    return parseClientRevision(entryMetadata.baseRevision ?? entryMetadata.revision);
  }

  return null;
}

function getStaleWriteRejection(contract, previousEntry, authorization, clientBaseRevision) {
  const currentRevision = getStateEntryRevision(previousEntry);
  if (!currentRevision) {
    return null;
  }

  if (clientBaseRevision === null) {
    return {
      ok: false,
      status: 409,
      reason: `Versioned ${contract?.moduleId || "module"} data was not saved because the client did not include the current central revision.`,
      currentRevision,
      missingBaseRevision: true,
    };
  }

  if (currentRevision <= clientBaseRevision) {
    return null;
  }

  if (contract?.staleWriteStrategy === "merge" && authorization?.merged) {
    return null;
  }

  return {
    ok: false,
    status: 409,
    reason: `Stale ${contract?.moduleId || "module"} data was not saved because the central state is already newer.`,
    currentRevision,
  };
}

async function readStorageStateObject(key, options = {}) {
  const path = objectPathForKey(key);
  const cacheNonce = options.fresh
    ? String(options.cacheNonce || crypto.randomUUID())
    : "";
  const requestPath = `/object/${encodeURIComponent(STATE_BUCKET)}/${path}${
    cacheNonce ? `?cacheNonce=${encodeURIComponent(cacheNonce)}` : ""
  }`;
  const result = await storageRequest(requestPath, {
    method: "GET",
    raw: true,
    contentType: "",
    headers: cacheNonce
      ? {
          "Cache-Control": "no-cache, no-store",
          Pragma: "no-cache",
        }
      : undefined,
  });

  if (!result.ok) {
    const error = typeof result.payload === "string" ? safeParseJson(result.payload, {}) : result.payload;
    const code = String(error?.code || error?.error || "");
    if (result.status === 404 && (!code || ["NoSuchKey", "not_found", "Not Found"].includes(code))) return null;
    // Storage can wrap a precise missing-object error in HTTP 400 for compatibility.
    const wrappedMissingObject = result.status === 400 && String(error?.statusCode) === "404" && (
      code === "NoSuchKey" || (!error?.code && error?.error === "not_found" && error?.message === "Object not found")
    );
    if (wrappedMissingObject) return null;
    throw new Error(`Central app-state storage read failed for ${key} (${result.status}).`);
  }

  const parsed = safeParseJson(result.payload, null);
  if (!parsed || parsed.key !== key || (typeof parsed.value !== "string" && parsed.removed !== true)) {
    throw new Error(`Invalid central app-state storage record for ${key}.`);
  }
  return parsed;
}

async function readStateObject(key, options = {}) {
  if (!isAppStateDatabaseEnabled()) {
    return readStorageStateObject(key, options);
  }

  const databaseResult = await readAppStateRecord(key);
  if (databaseResult.ok && databaseResult.entry) {
    return normalizeDatabaseStateEntry(databaseResult.entry);
  }
  if (!databaseResult.ok) {
    throw new Error(databaseResult.reason || `Central app-state database read failed for ${key}.`);
  }

  const backupEntry = await readStorageStateObject(key, { ...options, fresh: true });
  if (!backupEntry) {
    return null;
  }
  const normalizedBackupEntry = normalizeDatabaseStateEntry(backupEntry);
  const seeded = await writeAppStateRecord(normalizedBackupEntry, 0);
  if (seeded.ok && seeded.entry) {
    return normalizeDatabaseStateEntry(seeded.entry);
  }
  if (seeded.conflict) {
    const current = await readAppStateRecord(key);
    if (current.ok && current.entry) {
      return normalizeDatabaseStateEntry(current.entry);
    }
  }
  throw new Error(seeded.reason || `Central app-state database bootstrap failed for ${key}.`);
}

function parsePeriodizationStateValue(rawValue) {
  const parsed = safeParseJson(rawValue, null);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
}

function getPeriodizationDays(state) {
  return state?.days && typeof state.days === "object" && !Array.isArray(state.days)
    ? state.days
    : {};
}

function normalizePeriodizationMultiValue(value) {
  const rawValues = Array.isArray(value) ? value : String(value ?? "").split("|");
  return Array.from(new Set(rawValues.map((item) => String(item).trim()).filter(Boolean)));
}

function parseMergeTimestamp(value) {
  const timestamp = typeof value === "number" ? value : new Date(value || 0).getTime();
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function normalizePeriodizationDay(day = {}) {
  const normalized = {};
  PERIODIZATION_SCALAR_FIELDS.forEach((field) => {
    const value = String(day?.[field] ?? "").trim();
    normalized[field] = field === "matchDay" && value.toUpperCase() === "N/A" ? "" : value;
  });
  PERIODIZATION_MULTI_FIELDS.forEach((field) => {
    normalized[field] = normalizePeriodizationMultiValue(day?.[field]);
  });

  const fieldUpdatedAt = {};
  if (day?.[PERIODIZATION_FIELD_META_KEY] && typeof day[PERIODIZATION_FIELD_META_KEY] === "object") {
    Object.entries(day[PERIODIZATION_FIELD_META_KEY]).forEach(([field, timestampValue]) => {
      if (!PERIODIZATION_FIELD_SET.has(field)) {
        return;
      }
      const timestamp = parseMergeTimestamp(timestampValue);
      if (timestamp) {
        fieldUpdatedAt[field] = new Date(timestamp).toISOString();
      }
    });
  }
  if (Object.keys(fieldUpdatedAt).length) {
    normalized[PERIODIZATION_FIELD_META_KEY] = fieldUpdatedAt;
  }
  return normalized;
}

function isEmptyPeriodizationValue(value) {
  if (Array.isArray(value)) {
    return value.length === 0;
  }
  return String(value ?? "").trim() === "";
}

function getPeriodizationFieldUpdatedAtMs(day = {}, field = "") {
  return parseMergeTimestamp(day?.[PERIODIZATION_FIELD_META_KEY]?.[field]);
}

function mergePeriodizationDays(existingDay = {}, incomingDay = {}) {
  const existing = normalizePeriodizationDay(existingDay);
  const incoming = normalizePeriodizationDay(incomingDay);
  const merged = { ...existing };
  const mergedMeta = {
    ...(existing[PERIODIZATION_FIELD_META_KEY] || {}),
    ...(incoming[PERIODIZATION_FIELD_META_KEY] || {}),
  };

  PERIODIZATION_FIELD_SET.forEach((field) => {
    const existingTimestamp = getPeriodizationFieldUpdatedAtMs(existing, field);
    const incomingTimestamp = getPeriodizationFieldUpdatedAtMs(incoming, field);
    const existingValue = existing[field];
    const incomingValue = incoming[field];

    if (incomingTimestamp && (!existingTimestamp || incomingTimestamp >= existingTimestamp)) {
      merged[field] = cloneMergeValue(incomingValue);
      mergedMeta[field] = new Date(incomingTimestamp).toISOString();
      return;
    }

    if (existingTimestamp && (!incomingTimestamp || existingTimestamp > incomingTimestamp)) {
      merged[field] = cloneMergeValue(existingValue);
      mergedMeta[field] = new Date(existingTimestamp).toISOString();
      return;
    }

    if (isEmptyPeriodizationValue(existingValue) && !isEmptyPeriodizationValue(incomingValue)) {
      merged[field] = cloneMergeValue(incomingValue);
      return;
    }

    merged[field] = cloneMergeValue(existingValue);
  });

  if (Object.keys(mergedMeta).length) {
    merged[PERIODIZATION_FIELD_META_KEY] = mergedMeta;
  } else {
    delete merged[PERIODIZATION_FIELD_META_KEY];
  }

  return normalizePeriodizationDay(merged);
}

async function protectPeriodizationStateValue(rawValue, context = {}) {
  const incomingState = parsePeriodizationStateValue(rawValue);
  if (!incomingState) {
    return { ok: false, reason: "Periodization data is invalid and was not saved." };
  }

  delete incomingState[weekTemplates.key];
  delete incomingState[weekTemplates.deliveryKey];
  const incomingDays = getPeriodizationDays(incomingState);
  const existingEntry = context.previousEntry || await readStateObject(PERIODIZATION_KEY, { fresh: true });
  const existingState = parsePeriodizationStateValue(existingEntry?.value);
  if (!existingState) {
    const normalizedState = {
      ...incomingState,
      days: Object.fromEntries(
        Object.entries(incomingDays).map(([dateValue, day]) => [dateValue, normalizePeriodizationDay(day)])
      ),
    };
    return { ok: true, value: JSON.stringify(normalizedState), merged: false };
  }

  const existingDays = getPeriodizationDays(existingState);
  const mergedState = {
    ...existingState,
    ...incomingState,
    days: {},
  };
  const dateValues = new Set([
    ...Object.keys(existingDays),
    ...Object.keys(incomingDays),
  ]);

  dateValues.forEach((dateValue) => {
    const existingDay = existingDays[dateValue];
    const incomingDay = incomingDays[dateValue];
    if (existingDay && incomingDay) {
      mergedState.days[dateValue] = mergePeriodizationDays(existingDay, incomingDay);
      return;
    }
    if (incomingDay) {
      mergedState.days[dateValue] = normalizePeriodizationDay(incomingDay);
      return;
    }
    if (existingDay) {
      mergedState.days[dateValue] = normalizePeriodizationDay(existingDay);
    }
  });

  const mergedValue = JSON.stringify(mergedState);
  return { ok: true, value: mergedValue, merged: weekTemplates.sharedPlan(mergedValue) !== rawValue };
}

function parseSessionPlannerStateValue(rawValue) {
  const parsed = safeParseJson(rawValue, null);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
}

function getSessionPlannerSessions(state) {
  return state?.sessions && typeof state.sessions === "object" && !Array.isArray(state.sessions)
    ? state.sessions
    : {};
}

function parseSessionPlannerGuardTimestamp(value) {
  const timestamp = typeof value === "number" ? value : new Date(value || 0).getTime();
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function getFreshSessionPlannerReductionGuards(state) {
  const guard = state?.[SESSION_PLANNER_REDUCTION_GUARD_KEY];
  if (!guard || typeof guard !== "object" || Array.isArray(guard)) {
    return {};
  }

  const now = Date.now();
  return Object.entries(guard).reduce((freshGuards, [dateValue, timestampValue]) => {
    const timestamp = parseSessionPlannerGuardTimestamp(timestampValue);
    if (timestamp && now - timestamp <= SESSION_PLANNER_REDUCTION_WINDOW_MS) {
      freshGuards[dateValue] = timestamp;
    }
    return freshGuards;
  }, {});
}

function canReduceSessionPlannerBlocks(state, dateValue) {
  return Boolean(getFreshSessionPlannerReductionGuards(state)[dateValue]);
}

function normalizeSessionPlannerBlockDeletionTombstones(state) {
  const tombstones = state?.[SESSION_PLANNER_BLOCK_DELETION_TOMBSTONE_KEY];
  if (!tombstones || typeof tombstones !== "object" || Array.isArray(tombstones)) {
    return {};
  }

  return Object.entries(tombstones).reduce((normalized, [dateValue, blockMap]) => {
    if (!blockMap || typeof blockMap !== "object" || Array.isArray(blockMap)) {
      return normalized;
    }

    const normalizedBlocks = Object.entries(blockMap).reduce((blocks, [blockId, timestampValue]) => {
      const cleanBlockId = String(blockId || "").trim();
      const timestamp = parseSessionPlannerGuardTimestamp(timestampValue);
      if (cleanBlockId && timestamp) {
        blocks[cleanBlockId] = new Date(timestamp).toISOString();
      }
      return blocks;
    }, {});

    const cleanDate = String(dateValue || "").trim();
    if (cleanDate && Object.keys(normalizedBlocks).length) {
      normalized[cleanDate] = normalizedBlocks;
    }
    return normalized;
  }, {});
}

function mergeSessionPlannerBlockDeletionTombstones(...states) {
  return states.reduce((merged, state) => {
    const tombstones = normalizeSessionPlannerBlockDeletionTombstones(state);
    Object.entries(tombstones).forEach(([dateValue, blockMap]) => {
      merged[dateValue] = {
        ...(merged[dateValue] || {}),
        ...blockMap,
      };
    });
    return merged;
  }, {});
}

function getSessionPlannerDeletedBlockIds(tombstones, dateValue) {
  return new Set(Object.keys(tombstones?.[dateValue] || {}));
}

function normalizeSessionPlannerBlockFieldMeta(source = {}) {
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    return {};
  }

  return Object.entries(source).reduce((normalizedMeta, [field, timestampValue]) => {
    if (!SESSION_PLANNER_BLOCK_MERGE_FIELD_SET.has(field)) {
      return normalizedMeta;
    }

    const timestamp = parseSessionPlannerGuardTimestamp(timestampValue);
    if (timestamp) {
      normalizedMeta[field] = new Date(timestamp).toISOString();
    }
    return normalizedMeta;
  }, {});
}

function getSessionPlannerBlockFieldUpdatedAtMs(block = {}, field) {
  return parseSessionPlannerGuardTimestamp(block?.[SESSION_PLANNER_BLOCK_FIELD_META_KEY]?.[field]);
}

function cloneSessionPlannerMergeValue(value) {
  if (!value || typeof value !== "object") {
    return value;
  }

  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return Array.isArray(value) ? [...value] : { ...value };
  }
}

function isSessionPlannerEmptyMergeValue(value) {
  if (value === null || value === undefined) {
    return true;
  }
  if (typeof value === "string") {
    return value.trim() === "";
  }
  if (Array.isArray(value)) {
    return value.length === 0;
  }
  if (typeof value === "object") {
    return Object.keys(value).length === 0;
  }
  return false;
}

function getSessionPlannerBlockId(block = {}) {
  return typeof block?.id === "string" && block.id.trim() ? block.id.trim() : "";
}

function mergeSessionPlannerBlocks(existingBlock = {}, incomingBlock = {}) {
  const merged = {
    ...existingBlock,
    ...incomingBlock,
    id: getSessionPlannerBlockId(incomingBlock) || getSessionPlannerBlockId(existingBlock),
  };
  const mergedMeta = {
    ...normalizeSessionPlannerBlockFieldMeta(existingBlock[SESSION_PLANNER_BLOCK_FIELD_META_KEY]),
    ...normalizeSessionPlannerBlockFieldMeta(incomingBlock[SESSION_PLANNER_BLOCK_FIELD_META_KEY]),
  };

  SESSION_PLANNER_BLOCK_MERGE_FIELDS.forEach((field) => {
    const existingTimestamp = getSessionPlannerBlockFieldUpdatedAtMs(existingBlock, field);
    const incomingTimestamp = getSessionPlannerBlockFieldUpdatedAtMs(incomingBlock, field);
    const existingValue = existingBlock[field];
    const incomingValue = incomingBlock[field];

    if (existingTimestamp && (!incomingTimestamp || existingTimestamp > incomingTimestamp)) {
      merged[field] = cloneSessionPlannerMergeValue(existingValue);
      mergedMeta[field] = new Date(existingTimestamp).toISOString();
      return;
    }

    if (!existingTimestamp && !incomingTimestamp && isSessionPlannerEmptyMergeValue(incomingValue) && !isSessionPlannerEmptyMergeValue(existingValue)) {
      merged[field] = cloneSessionPlannerMergeValue(existingValue);
      return;
    }

    merged[field] = cloneSessionPlannerMergeValue(incomingValue);
    if (incomingTimestamp) {
      mergedMeta[field] = new Date(incomingTimestamp).toISOString();
    }
  });

  const newestFieldTimestamp = Object.values(mergedMeta).reduce(
    (latest, timestampValue) => Math.max(latest, parseSessionPlannerGuardTimestamp(timestampValue)),
    0
  );
  const newestBlockTimestamp = Math.max(
    parseSessionPlannerGuardTimestamp(existingBlock.updatedAt),
    parseSessionPlannerGuardTimestamp(incomingBlock.updatedAt),
    newestFieldTimestamp
  );
  merged[SESSION_PLANNER_BLOCK_FIELD_META_KEY] = mergedMeta;
  if (newestBlockTimestamp) {
    merged.updatedAt = new Date(newestBlockTimestamp).toISOString();
  }
  return merged;
}

function mergeSessionPlannerSessions(existingSession = {}, incomingSession = {}, dateValue, canReduceBlocks = false, deletedBlockIds = new Set()) {
  const existingBlocks = Array.isArray(existingSession.blocks) ? existingSession.blocks : [];
  const incomingBlocks = Array.isArray(incomingSession.blocks) ? incomingSession.blocks : [];
  const existingById = new Map(existingBlocks.map((block) => [getSessionPlannerBlockId(block), block]).filter(([id]) => id));
  const incomingIds = new Set();
  const blocks = incomingBlocks.flatMap((incomingBlock) => {
    const blockId = getSessionPlannerBlockId(incomingBlock);
    if (blockId) {
      incomingIds.add(blockId);
    }
    if (blockId && deletedBlockIds.has(blockId)) {
      return [];
    }
    const existingBlock = existingById.get(blockId);
    return [existingBlock ? mergeSessionPlannerBlocks(existingBlock, incomingBlock) : cloneSessionPlannerMergeValue(incomingBlock)];
  });

  if (!canReduceBlocks) {
    existingBlocks.forEach((existingBlock) => {
      const blockId = getSessionPlannerBlockId(existingBlock);
      if ((!blockId || !incomingIds.has(blockId)) && !deletedBlockIds.has(blockId)) {
        blocks.push(cloneSessionPlannerMergeValue(existingBlock));
      }
    });
  }

  const hasIncomingSelection = blocks.some((block) => getSessionPlannerBlockId(block) === incomingSession.selectedBlockId);
  const hasExistingSelection = blocks.some((block) => getSessionPlannerBlockId(block) === existingSession.selectedBlockId);
  return {
    ...existingSession,
    ...incomingSession,
    date: incomingSession.date || existingSession.date || dateValue,
    title: isSessionPlannerEmptyMergeValue(incomingSession.title) && !isSessionPlannerEmptyMergeValue(existingSession.title)
      ? existingSession.title
      : incomingSession.title,
    theme: isSessionPlannerEmptyMergeValue(incomingSession.theme) && !isSessionPlannerEmptyMergeValue(existingSession.theme)
      ? existingSession.theme
      : incomingSession.theme,
    selectedBlockId: hasIncomingSelection
      ? incomingSession.selectedBlockId
      : hasExistingSelection
        ? existingSession.selectedBlockId
        : getSessionPlannerBlockId(blocks[0]) || "",
    blocks,
  };
}

function filterSessionPlannerDeletedBlocks(session = {}, dateValue, deletedBlockIds = new Set()) {
  const filteredSession = cloneSessionPlannerMergeValue(session) || {};
  filteredSession.date = filteredSession.date || dateValue;
  if (!deletedBlockIds.size) {
    return filteredSession;
  }

  const blocks = Array.isArray(filteredSession.blocks) ? filteredSession.blocks : [];
  filteredSession.blocks = blocks.filter((block) => !deletedBlockIds.has(getSessionPlannerBlockId(block)));
  if (!filteredSession.blocks.some((block) => getSessionPlannerBlockId(block) === filteredSession.selectedBlockId)) {
    filteredSession.selectedBlockId = getSessionPlannerBlockId(filteredSession.blocks[0]) || "";
  }
  return filteredSession;
}

function normalizeSessionPlannerReductionGuards(state) {
  const freshGuards = getFreshSessionPlannerReductionGuards(state);
  if (Object.keys(freshGuards).length) {
    state[SESSION_PLANNER_REDUCTION_GUARD_KEY] = freshGuards;
    return;
  }

  delete state[SESSION_PLANNER_REDUCTION_GUARD_KEY];
}

function normalizeSessionPlannerBlockDeletionTombstonesInState(state) {
  const tombstones = normalizeSessionPlannerBlockDeletionTombstones(state);
  if (Object.keys(tombstones).length) {
    state[SESSION_PLANNER_BLOCK_DELETION_TOMBSTONE_KEY] = tombstones;
    return;
  }

  delete state[SESSION_PLANNER_BLOCK_DELETION_TOMBSTONE_KEY];
}

async function protectSessionPlannerStateValue(rawValue, context = {}) {
  const incomingState = parseSessionPlannerStateValue(rawValue);
  if (!incomingState) {
    return { ok: false, reason: "Session planner data is invalid and was not saved." };
  }

  const existingEntry = context.previousEntry || await readStateObject(SESSION_PLANNER_KEY, { fresh: true });
  const existingState = parseSessionPlannerStateValue(existingEntry?.value);
  if (!existingState) {
    normalizeSessionPlannerReductionGuards(incomingState);
    normalizeSessionPlannerBlockDeletionTombstonesInState(incomingState);
    return { ok: true, value: JSON.stringify(incomingState), merged: false };
  }

  const { preserveOmittedGoalkeeperObjectives } = await import("../src/modules/session-planner/session-goalkeeper-plan.mjs");
  const incomingSessions = getSessionPlannerSessions(incomingState);
  const existingSessions = getSessionPlannerSessions(existingState);
  const blockDeletionTombstones = mergeSessionPlannerBlockDeletionTombstones(existingState, incomingState);
  const mergedState = {
    ...incomingState,
    sessions: {},
    [SESSION_PLANNER_BLOCK_DELETION_TOMBSTONE_KEY]: blockDeletionTombstones,
  };

  const sessionDates = new Set([
    ...Object.keys(existingSessions),
    ...Object.keys(incomingSessions),
  ]);

  sessionDates.forEach((dateValue) => {
    const existingSession = existingSessions[dateValue];
    const incomingSession = incomingSessions[dateValue];
    if (existingSession && incomingSession) {
      const mergedSession = mergeSessionPlannerSessions(
        existingSession,
        incomingSession,
        dateValue,
        canReduceSessionPlannerBlocks(incomingState, dateValue),
        getSessionPlannerDeletedBlockIds(blockDeletionTombstones, dateValue)
      );
      if (mergedSession.goalkeeperPlan) {
        mergedSession.goalkeeperPlan = preserveOmittedGoalkeeperObjectives(mergedSession.goalkeeperPlan, existingSession.goalkeeperPlan);
      }
      mergedState.sessions[dateValue] = mergedSession;
      return;
    }

    const deletedBlockIds = getSessionPlannerDeletedBlockIds(blockDeletionTombstones, dateValue);
    if (existingSession) {
      mergedState.sessions[dateValue] = filterSessionPlannerDeletedBlocks(existingSession, dateValue, deletedBlockIds);
      return;
    }

    if (incomingSession) {
      mergedState.sessions[dateValue] = filterSessionPlannerDeletedBlocks(incomingSession, dateValue, deletedBlockIds);
    }
  });

  normalizeSessionPlannerReductionGuards(mergedState);
  normalizeSessionPlannerBlockDeletionTombstonesInState(mergedState);
  const mergedValue = JSON.stringify(mergedState);
  return { ok: true, value: mergedValue, merged: mergedValue !== rawValue };
}

function parseSessionPlannerExerciseLibraryValue(rawValue) {
  const parsed = safeParseJson(rawValue, null);
  if (Array.isArray(parsed)) {
    return parsed.filter((item) => item && typeof item === "object" && !Array.isArray(item));
  }

  if (
    parsed?.schema === "football-session-exercise-library-backup-v1" &&
    Array.isArray(parsed.exercises)
  ) {
    return parsed.exercises.filter((item) => item && typeof item === "object" && !Array.isArray(item));
  }

  return null;
}

function normalizeSessionPlannerExerciseTitle(title = "") {
  return String(title || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function getSessionPlannerExerciseMergeKey(exercise = {}) {
  const id = String(exercise?.id || "").trim();
  if (id) {
    return `id:${id}`;
  }

  const title = normalizeSessionPlannerExerciseTitle(exercise?.title);
  return title ? `title:${title}` : "";
}

function getSessionPlannerExerciseTimestamp(exercise = {}) {
  return Math.max(
    parseSessionPlannerGuardTimestamp(exercise.updatedAt),
    parseSessionPlannerGuardTimestamp(exercise.archivedAt),
    parseSessionPlannerGuardTimestamp(exercise.createdAt)
  );
}

function chooseNewestSessionPlannerExercise(existingExercise, incomingExercise) {
  const existingTimestamp = getSessionPlannerExerciseTimestamp(existingExercise);
  const incomingTimestamp = getSessionPlannerExerciseTimestamp(incomingExercise);
  return existingTimestamp > incomingTimestamp ? existingExercise : incomingExercise;
}

async function protectSessionPlannerExerciseLibraryValue(rawValue, context = {}) {
  const incomingLibrary = parseSessionPlannerExerciseLibraryValue(rawValue);
  if (!incomingLibrary) {
    return { ok: false, reason: "Exercise library data is invalid and was not saved." };
  }

  const existingEntry = context.previousEntry || await readStateObject(SESSION_EXERCISE_LIBRARY_KEY, { fresh: true });
  const existingLibrary = parseSessionPlannerExerciseLibraryValue(existingEntry?.value);
  const { isDeletedLibraryExercise } = await import("../src/modules/exercise-library/library-save-protocol.mjs");
  // Whole-library writes from older tabs cannot delete a record or revive a removed one.
  if (!context.libraryChange && incomingLibrary.some(isDeletedLibraryExercise)) {
    const deleted = new Set((existingLibrary || []).filter(isDeletedLibraryExercise).map(row => row.id));
    if (incomingLibrary.some(row => isDeletedLibraryExercise(row) && !deleted.has(row.id))) {
      return { ok: false, reason: "Delete archived exercises using a library record change." };
    }
  }
  if (!existingLibrary) {
    return { ok: true, value: JSON.stringify(incomingLibrary), merged: false };
  }

  const existingByKey = new Map();
  existingLibrary.forEach((exercise) => {
    const key = getSessionPlannerExerciseMergeKey(exercise);
    if (key) {
      existingByKey.set(key, exercise);
    }
  });

  const usedKeys = new Set();
  const mergedLibrary = incomingLibrary.map((incomingExercise) => {
    const key = getSessionPlannerExerciseMergeKey(incomingExercise);
    if (!key) {
      return incomingExercise;
    }

    usedKeys.add(key);
    const existingExercise = existingByKey.get(key);
    if (isDeletedLibraryExercise(existingExercise)) return existingExercise;
    return existingExercise
      ? chooseNewestSessionPlannerExercise(existingExercise, incomingExercise)
      : incomingExercise;
  });

  existingLibrary.forEach((existingExercise) => {
    const key = getSessionPlannerExerciseMergeKey(existingExercise);
    if (!key || usedKeys.has(key)) {
      return;
    }

    mergedLibrary.push(existingExercise);
  });

  const mergedValue = JSON.stringify(mergedLibrary);
  return { ok: true, value: mergedValue, merged: mergedValue !== rawValue };
}

function parsePlayerProfilesStateValue(rawValue) {
  const parsed = safeParseJson(rawValue, null);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
}

function normalizePlayerProfileRemovedIds(value = []) {
  const source = Array.isArray(value) ? value : [];
  return Array.from(new Set(source.map((id) => String(id || "").trim()).filter(Boolean))).slice(0, 1000);
}

function getPlayerProfileId(player = {}) {
  return String(player?.id || "").trim();
}

function getPlayerProfilesStateTimestamp(state = {}) {
  return parseSessionPlannerGuardTimestamp(state?.updatedAt);
}

function getPlayerProfileTimestamp(player = {}) {
  return Math.max(
    parseSessionPlannerGuardTimestamp(player?.updatedAt),
    parseSessionPlannerGuardTimestamp(player?.createdAt)
  );
}

function getPlayerProfileMergeKey(player = {}) {
  const id = String(player?.id || "").trim();
  if (id) {
    return `id:${id}`;
  }

  const name = String(player?.name || "").trim().toLowerCase();
  return name ? `name:${name}` : "";
}

function chooseNewestPlayerProfile(existingPlayer = {}, incomingPlayer = {}) {
  const existingTimestamp = getPlayerProfileTimestamp(existingPlayer);
  const incomingTimestamp = getPlayerProfileTimestamp(incomingPlayer);
  const selectedPlayer = existingTimestamp > incomingTimestamp ? existingPlayer : incomingPlayer;
  const fallbackPlayer = selectedPlayer === existingPlayer ? incomingPlayer : existingPlayer;
  return preservePlayerProfileMediaFields(selectedPlayer, fallbackPlayer);
}

const PLAYER_PROFILE_MEDIA_FIELDS = Object.freeze([
  "photoUrl",
  "sourceUrl",
  "profileImageUrl",
  "avatarUrl",
  "imageUrl",
  "portraitUrl",
]);
const PLAYER_PROFILE_CHANGE_FIELD_PATHS = {
  Name: "name",
  Number: "number",
  Position: "position",
  "Availability status": "status",
  "Squad status": "squadStatus",
  "Career phase": "careerPhase",
  "Roster type": "rosterType",
  "Temporary group": "temporaryGroup",
  "Temporary from": "temporaryFrom",
  "Temporary to": "temporaryTo",
  "Birth date": "birthDate",
  "Primary role": "primaryRole",
  "Secondary roles": "secondaryRoles",
  "Preferred side": "preferredSide",
  "Role group": "roleGroup",
  "IDP status": "idp.status",
  "IDP focus": "idp.primaryFocus",
  "IDP next action": "idp.nextAction",
  "IDP review date": "idp.reviewDate",
  "Coach notes": "coachNotes",
  "Performance notes": "futureData.performanceNotes",
  "Scouting notes": "futureData.scoutingNotes",
  "Analysis notes": "futureData.analysisNotes",
  "Technical rating": "attributeRatings.technical",
  "Tactical rating": "attributeRatings.tactical",
  "Physical rating": "attributeRatings.physical",
  "Mental rating": "attributeRatings.mental",
};
const PLAYER_PROFILE_NON_DESTRUCTIVE_FIELDS = new Set([
  "name",
  "number",
  "position",
  "photoUrl",
  "sourceUrl",
  "profileImageUrl",
  "avatarUrl",
  "imageUrl",
  "portraitUrl",
  "primaryRole",
  "roleGroup",
  "rosterType",
  "countsInSquad",
  "temporaryGroup",
  "temporaryFrom",
  "temporaryTo",
]);
const PLAYER_PROFILE_EXPLICIT_CHANGE_FIELDS = new Set([
  "number",
  "position",
  "birthDate",
  "status",
  "squadStatus",
  "careerPhase",
  "primaryRole",
  "secondaryRoles",
  "preferredSide",
  "roleGroup",
  "rosterType",
  "countsInSquad",
  "temporaryGroup",
  "temporaryFrom",
  "temporaryTo",
  "idp.status",
  "idp.primaryFocus",
  "idp.nextAction",
  "idp.reviewDate",
]);
const PLAYER_PROFILE_ROSTER_CLASSIFICATION_FIELDS = new Set([
  "rosterType",
  "countsInSquad",
  "temporaryGroup",
  "temporaryFrom",
  "temporaryTo",
]);
const PLAYER_PROFILE_REMOVAL_TYPES = new Set([
  "player-removed",
  "player-deleted",
  "player-archived",
]);
const PLAYER_PROFILE_RESTORE_TYPES = new Set([
  "player-added",
  "player-restored",
]);
const PLAYER_PROFILE_CHANGE_VALUE_ALIASES = Object.freeze({
  status: {
    available: "available",
    "managed load": "managed",
    managed: "managed",
    injured: "injured",
    rehab: "rehab",
    unavailable: "unavailable",
    "international duty": "national-team",
    "national team": "national-team",
    "national-team": "national-team",
    vacation: "vacation",
    "personal leave": "personal",
    personal: "personal",
    suspended: "suspended",
    "loan / external": "loan",
    loan: "loan",
  },
  squadStatus: {
    important: "important",
    rotation: "rotation",
    "squad depth": "depth",
    depth: "depth",
    development: "development",
    "loan watch": "loan",
    loan: "loan",
  },
  careerPhase: {
    developing: "developing",
    emerging: "emerging",
    peak: "peak",
    experienced: "experienced",
  },
  roleGroup: {
    goalkeeper: "goalkeeper",
    defender: "defender",
    midfielder: "midfielder",
    forward: "forward",
  },
  rosterType: {
    "squad player": "squad",
    squad: "squad",
    "academy training": "academy",
    academy: "academy",
    trialist: "trialist",
    trial: "trialist",
    "guest player": "guest",
    guest: "guest",
    "loan / external": "loan",
    loan: "loan",
  },
  "idp.status": {
    "active idp": "active",
    active: "active",
    "review due": "review",
    review: "review",
    monitor: "monitor",
    "no idp": "none",
    none: "none",
  },
});

function getNestedPlayerProfileValue(source = {}, path = "") {
  return path.split(".").reduce((value, key) => (value && typeof value === "object" ? value[key] : undefined), source);
}

function setNestedPlayerProfileValue(source = {}, path = "", value) {
  const keys = path.split(".").filter(Boolean);
  if (!keys.length) {
    return source;
  }

  let target = source;
  keys.slice(0, -1).forEach((key) => {
    if (!target[key] || typeof target[key] !== "object" || Array.isArray(target[key])) {
      target[key] = {};
    }
    target = target[key];
  });
  target[keys[keys.length - 1]] = value;
  return source;
}

function hasPlayerProfileValue(value) {
  if (Array.isArray(value)) {
    return value.length > 0;
  }
  if (value && typeof value === "object") {
    return Object.keys(value).length > 0;
  }
  return String(value ?? "").trim() !== "";
}

function normalizePlayerProfileChangeValueForPath(path = "", value) {
  if (path === "secondaryRoles") {
    return Array.isArray(value)
      ? value.map((entry) => String(entry || "").trim()).filter(Boolean)
      : String(value ?? "").split(/[\/,]/).map((entry) => entry.trim()).filter(Boolean);
  }
  if (path === "countsInSquad") {
    const cleanValue = String(value ?? "").trim().toLowerCase();
    if (["true", "yes", "1", "squad", "squad player"].includes(cleanValue)) {
      return true;
    }
    if (["false", "no", "0", "temporary", "academy", "trialist", "guest", "loan"].includes(cleanValue)) {
      return false;
    }
    return undefined;
  }

  const cleanValue = String(value ?? "").trim();
  if (!cleanValue || cleanValue === "-") {
    return "";
  }

  const aliases = PLAYER_PROFILE_CHANGE_VALUE_ALIASES[path];
  if (!aliases) {
    return cleanValue;
  }

  const aliasKey = cleanValue.toLowerCase();
  return Object.prototype.hasOwnProperty.call(aliases, aliasKey) ? aliases[aliasKey] : undefined;
}

function hasNestedPlayerProfilePath(source = {}, path = "") {
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    return false;
  }

  let current = source;
  return path.split(".").filter(Boolean).every((key) => {
    if (!current || typeof current !== "object" || Array.isArray(current) || !Object.prototype.hasOwnProperty.call(current, key)) {
      return false;
    }
    current = current[key];
    return true;
  });
}

function preserveNonDestructivePlayerProfileFields(existingPlayer = {}, incomingPlayer = {}) {
  const mergedPlayer = { ...incomingPlayer };
  PLAYER_PROFILE_NON_DESTRUCTIVE_FIELDS.forEach((path) => {
    const existingValue = getNestedPlayerProfileValue(existingPlayer, path);
    const incomingValue = getNestedPlayerProfileValue(incomingPlayer, path);
    if (hasPlayerProfileValue(existingValue) && !hasPlayerProfileValue(incomingValue)) {
      setNestedPlayerProfileValue(mergedPlayer, path, existingValue);
    }
  });
  return mergedPlayer;
}

function preserveExplicitPlayerProfileFields(existingState = {}, incomingState = {}, existingPlayer = {}, incomingPlayer = {}, mergedPlayer = {}) {
  const existingFieldChangeIndex = createPlayerProfileFieldChangeIndex(existingState.changeLog);
  const incomingFieldChangeIndex = createPlayerProfileFieldChangeIndex(incomingState.changeLog);
  const protectedPlayer = { ...mergedPlayer };

  PLAYER_PROFILE_EXPLICIT_CHANGE_FIELDS.forEach((path) => {
    const incomingChangeTime = getPlayerProfileFieldChangeTime(incomingFieldChangeIndex, incomingPlayer, path);
    const existingChangeTime = getPlayerProfileFieldChangeTime(existingFieldChangeIndex, existingPlayer, path);
    if (incomingChangeTime && (!existingChangeTime || incomingChangeTime > existingChangeTime)) {
      return;
    }
    if (existingChangeTime && (!incomingChangeTime || incomingChangeTime <= existingChangeTime)) {
      setNestedPlayerProfileValue(protectedPlayer, path, getNestedPlayerProfileValue(existingPlayer, path));
      return;
    }

    const incomingValue = getNestedPlayerProfileValue(incomingPlayer, path);
    if (PLAYER_PROFILE_ROSTER_CLASSIFICATION_FIELDS.has(path) && hasNestedPlayerProfilePath(existingPlayer, path)) {
      setNestedPlayerProfileValue(protectedPlayer, path, getNestedPlayerProfileValue(existingPlayer, path));
      return;
    }
    if (hasNestedPlayerProfilePath(existingPlayer, path) && !hasPlayerProfileValue(incomingValue)) {
      setNestedPlayerProfileValue(protectedPlayer, path, getNestedPlayerProfileValue(existingPlayer, path));
    }
  });

  return protectedPlayer;
}

function preservePlayerProfileMediaFields(player = {}, fallbackPlayer = {}) {
  if (!player || typeof player !== "object" || Array.isArray(player)) {
    return player;
  }

  return PLAYER_PROFILE_MEDIA_FIELDS.reduce((mergedPlayer, field) => {
    const currentValue = String(mergedPlayer?.[field] || "").trim();
    const fallbackValue = String(fallbackPlayer?.[field] || "").trim();
    if (!currentValue && fallbackValue) {
      return { ...mergedPlayer, [field]: fallbackValue };
    }
    return mergedPlayer;
  }, player);
}

function getPlayerProfileChangeLogTimestamp(entry = {}) {
  return parseSessionPlannerGuardTimestamp(entry?.createdAt);
}

function getPlayerProfileChangeLogKey(entry = {}) {
  const id = String(entry?.id || "").trim();
  if (id) {
    return `id:${id}`;
  }

  const createdAt = String(entry?.createdAt || "").trim();
  const playerId = String(entry?.playerId || "").trim();
  const summary = String(entry?.summary || "").trim();
  return createdAt || playerId || summary ? `fallback:${createdAt}:${playerId}:${summary}` : "";
}

function normalizePlayerProfileIdentityName(value = "") {
  return String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function getPlayerProfileIdentityKeys(source = {}) {
  if (typeof source === "string") {
    const id = String(source || "").trim();
    return id ? [`id:${id}`] : [];
  }

  const keys = [];
  const id = String(source?.id || source?.playerId || "").trim();
  if (id) {
    keys.push(`id:${id}`);
  }

  const name = normalizePlayerProfileIdentityName(source?.name || source?.playerName);
  if (name) {
    keys.push(`name:${name}`);
  }

  return keys;
}

function getPlayerProfileChangeLogIdentityKeys(entry = {}) {
  return getPlayerProfileIdentityKeys({
    id: entry?.playerId,
    playerName: entry?.playerName,
  });
}

function normalizePlayerProfileChangeLog(entries = []) {
  return (Array.isArray(entries) ? entries : [])
    .filter((entry) => entry && typeof entry === "object" && !Array.isArray(entry))
    .sort((first, second) => getPlayerProfileChangeLogTimestamp(second) - getPlayerProfileChangeLogTimestamp(first))
    .slice(0, 250);
}

function mergePlayerProfileChangeLog(existingEntries = [], incomingEntries = [], archive = {}) {
  const entriesByKey = new Map();
  [...normalizePlayerProfileChangeLog(existingEntries), ...normalizePlayerProfileChangeLog(incomingEntries)].forEach((entry) => {
    const key = getPlayerProfileChangeLogKey(entry);
    if (!key) {
      return;
    }

    const existingEntry = entriesByKey.get(key);
    if (!existingEntry || getPlayerProfileChangeLogTimestamp(entry) >= getPlayerProfileChangeLogTimestamp(existingEntry)) {
      entriesByKey.set(key, entry);
    }
  });

  const recent = normalizePlayerProfileChangeLog(Array.from(entriesByKey.values()));
  if (!archive.protectedIds?.size) return recent;
  // Older clients send only the most recent 250 changes. Keep the server's
  // original history for players who have moved through the archive.
  const retained = new Map();
  for (const entry of Array.isArray(existingEntries) ? existingEntries : []) {
    if (archive.protectedIds.has(entry?.playerId)) retained.set(getPlayerProfileChangeLogKey(entry), entry);
  }
  for (const entry of archive.events) retained.set(getPlayerProfileChangeLogKey(entry), entry);
  for (const entry of recent) {
    const key = getPlayerProfileChangeLogKey(entry);
    if (!retained.has(key)) retained.set(key, entry);
  }
  return [...retained.values()].sort((a, b) => getPlayerProfileChangeLogTimestamp(b) - getPlayerProfileChangeLogTimestamp(a));
}

function getPlayerProfileLifecycleChangeTimeForKeys(entries = [], identityKeys = [], types = []) {
  const keySet = new Set(identityKeys);
  const typeSet = types instanceof Set ? types : new Set(types);
  if (!keySet.size || !typeSet.size) {
    return 0;
  }

  return normalizePlayerProfileChangeLog(entries).reduce((latestTime, entry) => {
    if (!typeSet.has(String(entry?.type || "").trim())) {
      return latestTime;
    }
    if (!getPlayerProfileChangeLogIdentityKeys(entry).some((key) => keySet.has(key))) {
      return latestTime;
    }
    return Math.max(latestTime, getPlayerProfileChangeLogTimestamp(entry));
  }, 0);
}

function incomingStateExplicitlyRestoresRemovedPlayer(existingState = {}, incomingState = {}, player = "") {
  const identityKeys = getPlayerProfileIdentityKeys(player);
  const existingRemovalTime = getPlayerProfileLifecycleChangeTimeForKeys(
    existingState.changeLog,
    identityKeys,
    PLAYER_PROFILE_REMOVAL_TYPES
  );
  const incomingRestoreTime = getPlayerProfileLifecycleChangeTimeForKeys(
    incomingState.changeLog,
    identityKeys,
    PLAYER_PROFILE_RESTORE_TYPES
  );
  return Boolean(existingRemovalTime && incomingRestoreTime && incomingRestoreTime > existingRemovalTime);
}

function getPlayerProfileRemovalIdentityKeys(state = {}) {
  const removalKeys = new Set(
    normalizePlayerProfileRemovedIds(state?.removedPlayerIds).map((id) => `id:${id}`)
  );
  const entries = normalizePlayerProfileChangeLog(state?.changeLog);

  entries.forEach((entry) => {
    if (!PLAYER_PROFILE_REMOVAL_TYPES.has(String(entry?.type || "").trim())) {
      return;
    }

    const identityKeys = getPlayerProfileChangeLogIdentityKeys(entry);
    if (!identityKeys.length) {
      return;
    }

    const removalTime = getPlayerProfileLifecycleChangeTimeForKeys(entries, identityKeys, PLAYER_PROFILE_REMOVAL_TYPES);
    const restoreTime = getPlayerProfileLifecycleChangeTimeForKeys(entries, identityKeys, PLAYER_PROFILE_RESTORE_TYPES);
    if (removalTime && removalTime >= restoreTime) {
      identityKeys.forEach((key) => removalKeys.add(key));
    }
  });

  return removalKeys;
}

function playerProfileMatchesIdentityKeys(player = {}, identityKeys = new Set()) {
  return getPlayerProfileIdentityKeys(player).some((key) => identityKeys.has(key));
}

function getPlayerProfileChangeFieldPath(change = {}) {
  return PLAYER_PROFILE_CHANGE_FIELD_PATHS[String(change?.field || "").trim()] || "";
}

function createPlayerProfileFieldChangeIndex(changeLog = []) {
  const index = new Map();
  normalizePlayerProfileChangeLog(changeLog).forEach((entry) => {
    const playerKey = entry.playerId
      ? `id:${entry.playerId}`
      : entry.playerName
        ? `name:${String(entry.playerName).trim().toLowerCase()}`
        : "";
    if (!playerKey) {
      return;
    }

    const entryTimestamp = getPlayerProfileChangeLogTimestamp(entry);
    (Array.isArray(entry.changes) ? entry.changes : []).forEach((change) => {
      const path = getPlayerProfileChangeFieldPath(change);
      if (!path) {
        return;
      }

      const fieldKey = `${playerKey}:${path}`;
      if ((index.get(fieldKey) || 0) < entryTimestamp) {
        index.set(fieldKey, entryTimestamp);
      }
    });
  });
  return index;
}

function createPlayerProfileFieldChangeValueIndex(changeLog = []) {
  const index = new Map();
  normalizePlayerProfileChangeLog(changeLog).forEach((entry) => {
    const playerKey = entry.playerId
      ? `id:${entry.playerId}`
      : entry.playerName
        ? `name:${String(entry.playerName).trim().toLowerCase()}`
        : "";
    if (!playerKey) {
      return;
    }

    const entryTimestamp = getPlayerProfileChangeLogTimestamp(entry);
    (Array.isArray(entry.changes) ? entry.changes : []).forEach((change) => {
      const path = getPlayerProfileChangeFieldPath(change);
      if (!path || !PLAYER_PROFILE_EXPLICIT_CHANGE_FIELDS.has(path)) {
        return;
      }

      const value = normalizePlayerProfileChangeValueForPath(path, change?.to);
      if (typeof value === "undefined") {
        return;
      }

      const fieldKey = `${playerKey}:${path}`;
      const currentEntry = index.get(fieldKey);
      if (!currentEntry || entryTimestamp >= currentEntry.timestamp) {
        index.set(fieldKey, { timestamp: entryTimestamp, value });
      }
    });
  });
  return index;
}

function getPlayerProfileFieldChangeTime(index, player = {}, path = "") {
  const mergeKey = getPlayerProfileMergeKey(player);
  return mergeKey ? index.get(`${mergeKey}:${path}`) || 0 : 0;
}

function restorePlayerProfileExplicitFieldsFromChangeLog(state = {}, player = {}) {
  const changeValueIndex = createPlayerProfileFieldChangeValueIndex(state.changeLog);
  const mergeKey = getPlayerProfileMergeKey(player);
  if (!mergeKey) {
    return player;
  }

  const restoredPlayer = { ...player };
  PLAYER_PROFILE_EXPLICIT_CHANGE_FIELDS.forEach((path) => {
    const entry = changeValueIndex.get(`${mergeKey}:${path}`);
    if (!entry) {
      return;
    }
    setNestedPlayerProfileValue(restoredPlayer, path, entry.value);
  });
  return restoredPlayer;
}

function restorePlayerProfilesStateExplicitFieldsFromChangeLog(state = {}) {
  if (!state || typeof state !== "object" || !Array.isArray(state.players)) {
    return state;
  }

  return {
    ...state,
    players: state.players.map((player) => restorePlayerProfileExplicitFieldsFromChangeLog(state, player)),
  };
}

function getIncomingPlayerProfileChangedPaths(existingState = {}, incomingState = {}, incomingPlayer = {}) {
  const existingKeys = new Set(
    normalizePlayerProfileChangeLog(existingState.changeLog).map(getPlayerProfileChangeLogKey).filter(Boolean)
  );
  const mergeKey = getPlayerProfileMergeKey(incomingPlayer);
  const changedPaths = new Set();

  normalizePlayerProfileChangeLog(incomingState.changeLog).forEach((entry) => {
    const entryKey = getPlayerProfileChangeLogKey(entry);
    if (entryKey && existingKeys.has(entryKey)) {
      return;
    }

    const entryMergeKey = entry.playerId
      ? `id:${entry.playerId}`
      : entry.playerName
        ? `name:${String(entry.playerName).trim().toLowerCase()}`
        : "";
    if (!mergeKey || entryMergeKey !== mergeKey) {
      return;
    }

    (Array.isArray(entry.changes) ? entry.changes : []).forEach((change) => {
      const path = getPlayerProfileChangeFieldPath(change);
      if (path) {
        changedPaths.add(path);
      }
    });
  });

  return changedPaths;
}

function mergeStalePlayerProfile(existingState = {}, incomingState = {}, existingPlayer = {}, incomingPlayer = {}) {
  const changedPaths = getIncomingPlayerProfileChangedPaths(existingState, incomingState, incomingPlayer);
  if (!changedPaths.size) {
    return preservePlayerProfileMediaFields(existingPlayer, incomingPlayer);
  }

  const existingFieldChangeIndex = createPlayerProfileFieldChangeIndex(existingState.changeLog);
  const incomingFieldChangeIndex = createPlayerProfileFieldChangeIndex(incomingState.changeLog);
  const mergedPlayer = { ...existingPlayer };

  changedPaths.forEach((path) => {
    const incomingChangeTime = getPlayerProfileFieldChangeTime(incomingFieldChangeIndex, incomingPlayer, path);
    const existingChangeTime = getPlayerProfileFieldChangeTime(existingFieldChangeIndex, existingPlayer, path);
    if (existingChangeTime && incomingChangeTime && existingChangeTime > incomingChangeTime) {
      return;
    }

    const incomingValue = getNestedPlayerProfileValue(incomingPlayer, path);
    const existingValue = getNestedPlayerProfileValue(existingPlayer, path);
    if (hasPlayerProfileValue(existingValue) && !hasPlayerProfileValue(incomingValue)) {
      return;
    }

    setNestedPlayerProfileValue(mergedPlayer, path, incomingValue);
  });
  if (changedPaths.has("rosterType") && Object.prototype.hasOwnProperty.call(incomingPlayer, "countsInSquad")) {
    mergedPlayer.countsInSquad = incomingPlayer.countsInSquad;
  }

  mergedPlayer.updatedAt = new Date(
    Math.max(getPlayerProfileTimestamp(existingPlayer), getPlayerProfileTimestamp(incomingPlayer), Date.now())
  ).toISOString();
  return preservePlayerProfileMediaFields(mergedPlayer, existingPlayer);
}

async function protectPlayerProfilesStateValue(rawValue, context = {}) {
  const parsedIncomingState = parsePlayerProfilesStateValue(rawValue);
  const incomingState = restorePlayerProfilesStateExplicitFieldsFromChangeLog(parsedIncomingState);
  if (!incomingState || !Array.isArray(incomingState.players)) {
    return { ok: false, reason: "Squad player data is invalid and was not saved." };
  }

  const existingEntry = context.previousEntry || await readStateObject(PLAYER_PROFILES_KEY, { fresh: true });
  const existingState = restorePlayerProfilesStateExplicitFieldsFromChangeLog(parsePlayerProfilesStateValue(existingEntry?.value));
  const previousRevision = getStateEntryRevision(existingEntry);
  const incomingBaseRevision = parseClientRevision(context.clientBaseRevision);
  const incomingStateTimestamp = getPlayerProfilesStateTimestamp(incomingState);
  const existingStateTimestamp = getPlayerProfilesStateTimestamp(existingState);
  const incomingIsStale =
    incomingBaseRevision !== null &&
    previousRevision > 0 &&
    incomingBaseRevision < previousRevision;
  const incomingLooksOlderThanExisting =
    existingStateTimestamp > 0 &&
    (!incomingStateTimestamp || incomingStateTimestamp < existingStateTimestamp);
  const denial = await academySchedule.authorize({
    existing: existingState, incoming: incomingState, actor: context.actor,
    stale: previousRevision > 0 && previousRevision !== incomingBaseRevision,
    config: () => context.accessConfig || readWorkspaceAccessConfig(),
  });
  if (denial) return denial;
  const archive = reconcileSquadArchive(existingState, incomingState, {
    actor: context.actor,
    removedIds: new Set([
      ...normalizePlayerProfileRemovedIds(existingState?.removedPlayerIds),
      ...normalizePlayerProfileRemovedIds(incomingState.removedPlayerIds),
    ]),
    stale: incomingIsStale || incomingLooksOlderThanExisting,
  });
  if (!archive.ok) return archive;

  const incomingChangeLog = archive.filterChangeLog(incomingState.changeLog);
  const incomingRemovedPlayerIds = normalizePlayerProfileRemovedIds(incomingState.removedPlayerIds)
    .filter((id) => !archive.protectedIds.has(id));
  const incomingRemovedPlayerIdSet = new Set(incomingRemovedPlayerIds);
  const incomingRemovedPlayerIdentityKeys = getPlayerProfileRemovalIdentityKeys({
    removedPlayerIds: incomingRemovedPlayerIds,
    changeLog: incomingChangeLog,
  });
  if (!existingState || !Array.isArray(existingState.players)) {
    const normalizedValue = JSON.stringify({
      ...incomingState,
      players: archive.players.filter((player) =>
        !incomingRemovedPlayerIdSet.has(getPlayerProfileId(player)) &&
        !playerProfileMatchesIdentityKeys(player, incomingRemovedPlayerIdentityKeys)
      ),
      ...(Object.hasOwn(incomingState, "archivedPlayers") && { archivedPlayers: [] }),
      removedPlayerIds: incomingRemovedPlayerIds,
      ...(Array.isArray(incomingState.changeLog) && { changeLog: incomingChangeLog }),
    });
    return { ok: true, value: normalizedValue, merged: normalizedValue !== rawValue };
  }

  const incomingActivePlayerIds = new Set(
    archive.players.map(getPlayerProfileId).filter(Boolean)
  );
  const removedPlayerIds = new Set(incomingRemovedPlayerIds);
  const removedPlayerIdentityKeys = new Set(incomingRemovedPlayerIdentityKeys);
  getPlayerProfileRemovalIdentityKeys(existingState).forEach((key) => removedPlayerIdentityKeys.add(key));
  normalizePlayerProfileRemovedIds(existingState.removedPlayerIds).forEach((removedPlayerId) => {
    if (archive.protectedIds.has(removedPlayerId)) return;
    const incomingPlayer = archive.players.find((player) => getPlayerProfileId(player) === removedPlayerId);
    const incomingRestoresRemovedPlayer =
      !incomingIsStale &&
      !incomingLooksOlderThanExisting &&
      incomingPlayer &&
      incomingActivePlayerIds.has(removedPlayerId) &&
      incomingStateExplicitlyRestoresRemovedPlayer(existingState, incomingState, incomingPlayer);
    if (!incomingRestoresRemovedPlayer) {
      removedPlayerIds.add(removedPlayerId);
    }
  });
  const removedPlayerIdSet = new Set(removedPlayerIds);
  const shouldKeepPlayerRemoved = (player) => {
    const id = getPlayerProfileId(player);
    if (archive.protectedIds.has(id)) return false;
    if (removedPlayerIdSet.has(id)) {
      return true;
    }
    if (!playerProfileMatchesIdentityKeys(player, removedPlayerIdentityKeys)) {
      return false;
    }
    if (incomingIsStale || incomingLooksOlderThanExisting) {
      return true;
    }
    return !incomingStateExplicitlyRestoresRemovedPlayer(existingState, incomingState, player);
  };
  const existingByKey = new Map();
  existingState.players.forEach((player) => {
    if (shouldKeepPlayerRemoved(player)) {
      return;
    }
    const key = getPlayerProfileMergeKey(player);
    if (key) {
      existingByKey.set(key, player);
    }
  });

  const usedKeys = new Set();
  const mergedPlayers = archive.players
    .filter((player) => player && typeof player === "object" && !Array.isArray(player))
    .filter((player) => !shouldKeepPlayerRemoved(player))
    .map((incomingPlayer) => {
      const key = getPlayerProfileMergeKey(incomingPlayer);
      if (!key) {
        return incomingPlayer;
      }

      usedKeys.add(key);
      const existingPlayer = existingByKey.get(key);
      if (!existingPlayer) {
        return incomingPlayer;
      }
      if (incomingIsStale) {
        return mergeStalePlayerProfile(existingState, incomingState, existingPlayer, incomingPlayer);
      }

      const newestPlayer = preserveNonDestructivePlayerProfileFields(
        existingPlayer,
        chooseNewestPlayerProfile(existingPlayer, incomingPlayer)
      );
      return preserveExplicitPlayerProfileFields(existingState, incomingState, existingPlayer, incomingPlayer, newestPlayer);
    });

  existingState.players.forEach((existingPlayer) => {
    const id = getPlayerProfileId(existingPlayer);
    if (archive.archived.has(id) || shouldKeepPlayerRemoved(existingPlayer)) {
      return;
    }
    const key = getPlayerProfileMergeKey(existingPlayer);
    if (!key || usedKeys.has(key)) {
      return;
    }

    if (archive.events.length || archive.keepExistingActive.has(id) || getPlayerProfileTimestamp(existingPlayer) > incomingStateTimestamp ||
        existingState.academy?.members?.some(member => member.playerId === id)) {
      mergedPlayers.push(existingPlayer);
    }
  });
  mergedPlayers.push(...archive.active.values());

  mergedPlayers.sort((first, second) => {
    const firstOrder = Number(first?.rosterOrder);
    const secondOrder = Number(second?.rosterOrder);
    const normalizedFirstOrder = Number.isFinite(firstOrder) ? firstOrder : Number.MAX_SAFE_INTEGER;
    const normalizedSecondOrder = Number.isFinite(secondOrder) ? secondOrder : Number.MAX_SAFE_INTEGER;
    if (normalizedFirstOrder !== normalizedSecondOrder) {
      return normalizedFirstOrder - normalizedSecondOrder;
    }

    return String(first?.name || "").localeCompare(String(second?.name || ""));
  });

  const selectedPlayerId = mergedPlayers.some((player) => player?.id === incomingState.selectedPlayerId)
    ? incomingState.selectedPlayerId
    : mergedPlayers.some((player) => player?.id === existingState.selectedPlayerId)
      ? existingState.selectedPlayerId
      : mergedPlayers[0]?.id || "";
  const mergedState = {
    ...existingState,
    ...incomingState,
    selectedPlayerId,
    players: mergedPlayers,
    ...((archive.archived.size || Object.hasOwn(existingState, "archivedPlayers") || Object.hasOwn(incomingState, "archivedPlayers")) && {
      archivedPlayers: [...archive.archived.values()],
    }),
    removedPlayerIds: Array.from(removedPlayerIds),
    changeLog: mergePlayerProfileChangeLog(existingState.changeLog, incomingChangeLog, archive),
    updatedAt: new Date(
      Math.max(
        getPlayerProfilesStateTimestamp(existingState),
        getPlayerProfilesStateTimestamp(incomingState),
        Date.now()
      )
    ).toISOString(),
  };
  const mergedValue = JSON.stringify(mergedState);
  return { ok: true, value: mergedValue, merged: mergedValue !== rawValue };
}

async function readWorkspaceHubStateValue() {
  const entry = await readStateObject(WORKSPACE_HUB_KEY, { fresh: true });
  return entry?.value || "";
}

async function readWorkspaceAccessConfig() {
  return getWorkspaceAccessConfigFromHubValue(await readWorkspaceHubStateValue());
}

function getWorkspaceAccessConfigFromHubValue(rawValue) {
  const hubState = rawValue ? JSON.parse(rawValue) : {};
  if (!hubState || typeof hubState !== "object" || Array.isArray(hubState) ||
      (Object.hasOwn(hubState, "workspaceAccess") && (!hubState.workspaceAccess ||
        typeof hubState.workspaceAccess !== "object" || Array.isArray(hubState.workspaceAccess)))) {
    throw new Error("Invalid workspace hub.");
  }
  return normalizeWorkspaceAccessConfig(hubState?.workspaceAccess || {});
}

function summarizeWorkspaceAccessChanges(previousRawValue, nextRawValue) {
  const previousAccess = getWorkspaceAccessConfigFromHubValue(previousRawValue);
  const nextAccess = getWorkspaceAccessConfigFromHubValue(nextRawValue);
  const workspaceIds = new Set([...Object.keys(previousAccess), ...Object.keys(nextAccess)]);

  return Array.from(workspaceIds).reduce((changes, workspaceId) => {
    const previousPermission = normalizeWorkspaceAccessEntry(workspaceId, previousAccess[workspaceId]);
    const nextPermission = normalizeWorkspaceAccessEntry(workspaceId, nextAccess[workspaceId]);
    const previousView = previousPermission.view.join(",");
    const previousEdit = previousPermission.edit.join(",");
    const nextView = nextPermission.view.join(",");
    const nextEdit = nextPermission.edit.join(",");

    const changedUsers = workspaceId === "academy" &&
      JSON.stringify(previousPermission.users) !== JSON.stringify(nextPermission.users);
    const peopleChanged = workspacePeople.changedPeople(previousPermission.people, nextPermission.people) +
      workspacePeople.changedPeople(previousPermission.rules?.people, nextPermission.rules?.people);
    const departmentsChanged = workspacePeople.changedDepartments(previousPermission.departments, nextPermission.departments);
    const oldRoles = previousPermission.rules?.roles || {};
    const newRoles = nextPermission.rules?.roles || {};
    const changedRoles = DEFAULT_ROLES.filter(role => oldRoles[role] !== newRoles[role]);
    if (previousView !== nextView || previousEdit !== nextEdit || changedUsers || peopleChanged || departmentsChanged || changedRoles.length) {
      changes.push({
        workspaceId,
        from: { view: previousPermission.view, edit: previousPermission.edit },
        to: { view: nextPermission.view, edit: nextPermission.edit },
        ...(peopleChanged ? { peopleChanged } : {}),
        ...(departmentsChanged ? { departmentsChanged } : {}),
        // Audit fields deeper than three levels are redacted. Keep role
        // changes readable without recording individual account IDs.
        ...(changedRoles.length ? { changedRoles: changedRoles.map(role =>
          [role, oldRoles[role] ?? "inherit", "→", newRoles[role] ?? "inherit"].join(" ")).join(", ") } : {}),
      });
    }

    return changes;
  }, []);
}

function canActorViewWorkspace(actor, workspaceId, accessConfig = {}) {
  if (workspacePeople.accessAdmin(actor)) {
    return true;
  }

  const permission = normalizeWorkspaceAccessEntry(workspaceId, accessConfig[workspaceId]);
  return workspacePeople.accessAllowed(actor, workspaceId, permission);
}

function canActorEditWorkspace(actor, workspaceId, accessConfig = {}) {
  if (workspacePeople.accessAdmin(actor)) {
    return true;
  }

  const permission = normalizeWorkspaceAccessEntry(workspaceId, accessConfig[workspaceId]);
  return workspacePeople.accessAllowed(actor, workspaceId, permission, true);
}

function stableJsonValue(value) {
  if (Array.isArray(value)) {
    return value.map(stableJsonValue);
  }
  if (!value || typeof value !== "object") {
    return value;
  }
  return Object.keys(value)
    .sort()
    .reduce((normalized, key) => {
      normalized[key] = stableJsonValue(value[key]);
      return normalized;
    }, {});
}

function isSameJsonValue(firstValue, secondValue) {
  return JSON.stringify(stableJsonValue(firstValue)) === JSON.stringify(stableJsonValue(secondValue));
}

function normalizeLogoPermissionText(value = "") {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
}

function getActorTeamIdentity(actor = {}) {
  const ids = new Set(
    [
      actor.teamId,
      actor.team_id,
      actor.app_metadata?.teamId,
      actor.app_metadata?.team_id,
      actor.user_metadata?.teamId,
      actor.user_metadata?.team_id,
    ]
      .map((value) => String(value || "").trim())
      .filter(Boolean)
  );
  const names = new Set(
    [
      actor.teamName,
      actor.team_name,
      actor.team,
      actor.app_metadata?.teamName,
      actor.app_metadata?.team_name,
      actor.app_metadata?.team,
      actor.user_metadata?.teamName,
      actor.user_metadata?.team_name,
      actor.user_metadata?.team,
    ]
      .map(normalizeLogoPermissionText)
      .filter(Boolean)
  );
  return { ids, names };
}

function getTeamLogoUrlCandidate(team = {}) {
  return String(team?.logoUrl || team?.logo_url || team?.logo || team?.badgeUrl || team?.crestUrl || "").trim();
}

function omitTeamLogoFields(team = {}) {
  const { logoUrl, logo_url, logo, badgeUrl, crestUrl, ...rest } = team || {};
  return rest;
}

function assertSafeSvgTeamLogoDataUrl(rawValue = "") {
  const commaIndex = rawValue.indexOf(",");
  if (commaIndex < 0) {
    return false;
  }
  const metadata = rawValue.slice(5, commaIndex).toLowerCase();
  if (!metadata.startsWith("image/svg+xml")) {
    return false;
  }
  let svgText = "";
  try {
    const payload = rawValue.slice(commaIndex + 1);
    svgText = metadata.includes(";base64")
      ? Buffer.from(payload, "base64").toString("utf8")
      : decodeURIComponent(payload);
  } catch {
    return false;
  }
  const source = String(svgText || "").trim();
  if (!source || !/<svg[\s>]/i.test(source)) {
    return false;
  }
  const unsafePattern =
    /<\s*(script|foreignObject|iframe|object|embed)\b|\son[a-z]+\s*=|javascript:|data:text\/html|url\(\s*['"]?(?:https?:|javascript:|data:text\/html)|(?:href|xlink:href)\s*=\s*["']\s*(?!#|data:image\/(?:png|jpe?g|gif|webp);base64,)/i;
  return !unsafePattern.test(source);
}

function isSafeDelegatedTeamLogoUrl(value = "") {
  const rawValue = String(value || "").trim();
  if (!rawValue || Buffer.byteLength(rawValue, "utf8") > TEAM_LOGO_MAX_URL_BYTES) {
    return false;
  }
  if (/^data:image\/svg\+xml(?:;[^,]+)?,/i.test(rawValue)) {
    return assertSafeSvgTeamLogoDataUrl(rawValue);
  }
  if (/^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(rawValue)) {
    return true;
  }
  return false;
}

function canActorUpdateTeamLogo(actor = {}, previousTeam = {}, incomingTeam = {}) {
  const identity = getActorTeamIdentity(actor);
  const teamIds = [previousTeam.id, previousTeam.teamId, previousTeam.team_id, incomingTeam.id, incomingTeam.teamId, incomingTeam.team_id]
    .map((value) => String(value || "").trim())
    .filter(Boolean);
  if (teamIds.some((teamId) => identity.ids.has(teamId))) {
    return true;
  }
  const teamNames = [
    previousTeam.name,
    previousTeam.teamName,
    previousTeam.team,
    incomingTeam.name,
    incomingTeam.teamName,
    incomingTeam.team,
  ]
    .map(normalizeLogoPermissionText)
    .filter(Boolean);
  return teamNames.some((teamName) => identity.names.has(teamName));
}

function createDelegatedTeamLogoStructureWrite(actor, rawValue, previousRawValue = "") {
  const previousState = safeParseJson(previousRawValue, null);
  const incomingState = safeParseJson(rawValue, null);
  if (!previousState || !incomingState || typeof previousState !== "object" || typeof incomingState !== "object") {
    return { ok: false, status: 400, reason: "Club/team structure logo update must be valid JSON." };
  }
  if (!Array.isArray(previousState.teams) || !Array.isArray(incomingState.teams)) {
    return { ok: false, status: 400, reason: "Club/team structure logo update is missing teams." };
  }

  const previousTopLevel = { ...previousState, teams: [] };
  const incomingTopLevel = { ...incomingState, teams: [] };
  if (!isSameJsonValue(previousTopLevel, incomingTopLevel) || previousState.teams.length !== incomingState.teams.length) {
    return { ok: false, status: 403, reason: "Only the active team logo can be changed from Team." };
  }

  const changedTeams = [];
  for (let index = 0; index < previousState.teams.length; index += 1) {
    const previousTeam = previousState.teams[index] || {};
    const incomingTeam = incomingState.teams[index] || {};
    if (!isSameJsonValue(omitTeamLogoFields(previousTeam), omitTeamLogoFields(incomingTeam))) {
      return { ok: false, status: 403, reason: "Only the active team logo can be changed from Team." };
    }
    const previousLogoUrl = getTeamLogoUrlCandidate(previousTeam);
    const incomingLogoUrl = getTeamLogoUrlCandidate(incomingTeam);
    if (previousLogoUrl !== incomingLogoUrl) {
      changedTeams.push({ index, previousTeam, incomingTeam, incomingLogoUrl });
    }
  }

  if (changedTeams.length !== 1) {
    return { ok: false, status: 403, reason: "Exactly one team logo must change from Team." };
  }

  const [change] = changedTeams;
  if (!canActorUpdateTeamLogo(actor, change.previousTeam, change.incomingTeam)) {
    return { ok: false, status: 403, reason: "You can only update your own team logo." };
  }
  if (!isSafeDelegatedTeamLogoUrl(change.incomingLogoUrl)) {
    return { ok: false, status: 400, reason: "Team logo must be a safe image upload." };
  }

  const mergedState = {
    ...previousState,
    teams: previousState.teams.map((team, index) =>
      index === change.index ? { ...team, logoUrl: change.incomingLogoUrl } : team
    ),
  };
  return { ok: true, value: JSON.stringify(mergedState), merged: true };
}

function sanitizeWorkspaceHubRead(actor, rawValue, accessConfig = {}) {
  const hubState = safeParseJson(rawValue, {});
  if (!hubState || typeof hubState !== "object") {
    return rawValue;
  }
  const { activeWorkspaceId, ...sharedState } = hubState;

  return JSON.stringify({
    ...sharedState,
    workspaceAccess: workspacePeople.projectPeople(actor, accessConfig),
  });
}

async function authorizeWorkspaceHubWrite(actor, rawValue, removed, { previousEntry, clientBaseRevision, batchSeed }) {
  const admin = workspacePeople.accessAdmin(actor);
  if (removed && !admin) return { ok: false, reason: "Only admins can remove workspace settings." };
  const revision = getStateEntryRevision(previousEntry);
  if ((clientBaseRevision ?? 0) !== revision) {
    return { ok: false, status: 409, currentRevision: revision, missingBaseRevision: clientBaseRevision == null,
      reason: "Refresh workspace permissions and review the latest settings before saving." };
  }
  if (removed) return { ok: true, value: rawValue };
  const next = safeParseJson(rawValue);
  const previous = previousEntry && !previousEntry.removed ? safeParseJson(previousEntry.value) : {};
  if ([previous, next].some(value => !value || typeof value !== "object" || Array.isArray(value))) {
    return { ok: false, status: 400, reason: "Invalid workspace settings." };
  }
  // Use the same snapshot as the revision guard. Unprivileged clients may
  // round-trip an actor-specific projection but cannot change access rules.
  const merged = workspacePeople.mergeAccess(previous.workspaceAccess, admin ? next.workspaceAccess : {});
  if (!merged) return { ok: false, status: 400, reason: "Invalid workspace permissions." };
  const { activeWorkspaceId, ...shared } = { ...previous, ...next };
  if (!admin) shared.workspaces = previous.workspaces || next.workspaces;
  shared.workspaceAccess = normalizeWorkspaceAccessConfig(merged);
  if (admin && !workspacePeople.validRoleChanges(normalizeWorkspaceAccessConfig(previous.workspaceAccess), shared.workspaceAccess, DEFAULT_WORKSPACE_ACCESS)) {
    return { ok: false, status: 400, reason: "This role cannot receive the selected workspace access." };
  }
  const academy = await academyAccess.protect(actor, previous.workspaceAccess?.academy,
    batchSeed ? null : next.workspaceAccess?.academy, shared.workspaceAccess);
  if (academy.ok === false) return academy;
  shared.workspaceAccess.academy = academy.value;
  return { ok: true, value: JSON.stringify(shared) };
}

function canActorViewPrivateMedical(actor) {
  return MEDICAL_PRIVATE_ROLES.has(String(actor?.role || "").trim().toLowerCase());
}

function normalizeMedicalText(value, maxLength = 240) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function normalizeMedicalDateValue(value) {
  const cleanValue = normalizeMedicalText(value, 24);
  return /^\d{4}-\d{2}-\d{2}$/.test(cleanValue) ? cleanValue : "";
}

function normalizeMedicalTimestampValue(value) {
  const cleanValue = normalizeMedicalText(value, 40);
  return Number.isFinite(Date.parse(cleanValue)) ? cleanValue : "";
}

function isArchivedMedicalItem(item = {}) {
  return Boolean(normalizeMedicalTimestampValue(item?.archivedAt || item?.deletedAt));
}

function normalizeMedicalParticipationValue(value, fallback = 100) {
  const numericValue = Number(value);
  return MEDICAL_PARTICIPATION_OPTIONS.has(numericValue) ? numericValue : fallback;
}

function normalizeMedicalStatusValue(value, participation = 100) {
  const cleanValue = normalizeMedicalText(value, 40);
  if (MEDICAL_STATUS_KEYS.has(cleanValue)) {
    return cleanValue;
  }
  if (participation === 0) {
    return "unavailable";
  }
  if (participation <= 25) {
    return "rehab";
  }
  if (participation <= 50) {
    return "controlled";
  }
  if (participation < 100) {
    return "modified";
  }
  return "full";
}

function normalizeMedicalRtpPhaseValue(value, status = "full", participation = 100) {
  const cleanValue = normalizeMedicalText(value, 60);
  if (MEDICAL_RTP_PHASE_KEYS.has(cleanValue)) {
    return cleanValue;
  }
  if (status === "unavailable" || participation === 0) {
    return "medical-restriction";
  }
  if (status === "rehab" || participation <= 25) {
    return "rehab";
  }
  if (status === "modified" || status === "controlled" || participation < 100) {
    return "modified-team";
  }
  if (status === "monitor") {
    return "match-available";
  }
  return "full-training";
}

function getCoachApprovedMedicalNote(item = {}) {
  return item?.shareWithCoach ? normalizeMedicalText(item.coachNote, 480) : "";
}

function sanitizeMedicalPlayerForCoach(player = {}) {
  return {
    id: normalizeMedicalText(player.id, 180),
    name: normalizeMedicalText(player.name, 180),
    number: normalizeMedicalText(player.number, 24),
    position: normalizeMedicalText(player.position, 80),
    photoUrl: normalizeMedicalText(player.photoUrl, 1800),
    sourceUrl: normalizeMedicalText(player.sourceUrl, 1800),
    rosterOrder: Number.isFinite(Number(player.rosterOrder)) ? Number(player.rosterOrder) : null,
    createdAt: normalizeMedicalText(player.createdAt, 40),
    updatedAt: normalizeMedicalText(player.updatedAt, 40),
  };
}

function sanitizeMedicalRecordForCoach(record = {}) {
  const participation = normalizeMedicalParticipationValue(record.participation, 100);
  const status = normalizeMedicalStatusValue(record.status, participation);
  return {
    id: normalizeMedicalText(record.id, 180),
    playerId: normalizeMedicalText(record.playerId, 180),
    date: normalizeMedicalDateValue(record.date),
    status,
    participation,
    actualParticipation: "not-logged",
    comment: "",
    coachNote: getCoachApprovedMedicalNote(record),
    shareWithCoach: Boolean(record.shareWithCoach),
    rtpPhase: normalizeMedicalRtpPhaseValue(record.rtpPhase, status, participation),
    clearance: {},
    gates: {},
    source: normalizeMedicalText(record.source, 80),
    injuryPlanId: normalizeMedicalText(record.injuryPlanId, 180),
    createdAt: normalizeMedicalText(record.createdAt, 40),
    createdBy: "",
  };
}

function sanitizeMedicalInjuryPlanForCoach(plan = {}) {
  const participation = normalizeMedicalParticipationValue(plan.participation, 0);
  const status = normalizeMedicalStatusValue(plan.status, participation);
  return {
    id: normalizeMedicalText(plan.id, 180),
    playerId: normalizeMedicalText(plan.playerId, 180),
    injuryType: "Availability plan",
    bodyArea: "",
    startDate: normalizeMedicalDateValue(plan.startDate),
    endDate: normalizeMedicalDateValue(plan.endDate),
    duration: Math.max(1, Number(plan.duration) || 1),
    durationUnit: ["days", "weeks", "months"].includes(plan.durationUnit) ? plan.durationUnit : "weeks",
    status,
    participation,
    reviewDate: "",
    rtpPhase: normalizeMedicalRtpPhaseValue(plan.rtpPhase, status, participation),
    phase: "Coach-safe availability plan",
    clearance: {},
    gates: {},
    coachNote: getCoachApprovedMedicalNote(plan),
    shareWithCoach: Boolean(plan.shareWithCoach),
    comment: "",
    createdAt: normalizeMedicalText(plan.createdAt, 40),
    updatedAt: normalizeMedicalText(plan.updatedAt, 40),
    createdBy: "",
  };
}

function sanitizeMedicalTeamStateForCoach(rawValue) {
  const state = safeParseJson(rawValue, {});
  if (!state || typeof state !== "object") {
    return JSON.stringify({
      selectedDate: "",
      selectedPlayerId: "",
      players: [],
      records: [],
      injuryPlans: [],
      rosterVersion: "",
      securityView: "coach-safe",
    });
  }

  return JSON.stringify({
    selectedDate: normalizeMedicalDateValue(state.selectedDate),
    selectedPlayerId: normalizeMedicalText(state.selectedPlayerId, 180),
    players: Array.isArray(state.players)
      ? state.players.filter((player) => !isArchivedMedicalItem(player)).map(sanitizeMedicalPlayerForCoach)
      : [],
    records: Array.isArray(state.records)
      ? state.records.filter((record) => !isArchivedMedicalItem(record)).map(sanitizeMedicalRecordForCoach)
      : [],
    injuryPlans: Array.isArray(state.injuryPlans)
      ? state.injuryPlans.filter((plan) => !isArchivedMedicalItem(plan)).map(sanitizeMedicalInjuryPlanForCoach)
      : [],
    rosterVersion: normalizeMedicalText(state.rosterVersion, 120),
    securityView: "coach-safe",
  });
}

function summarizeMedicalStateForAudit(rawValue) {
  const state = safeParseJson(rawValue, {});
  const records = Array.isArray(state?.records) ? state.records : [];
  const injuryPlans = Array.isArray(state?.injuryPlans) ? state.injuryPlans : [];
  const players = Array.isArray(state?.players) ? state.players : [];
  const policy = state?.policy && typeof state.policy === "object" ? state.policy : {};
  return {
    playerCount: players.length,
    archivedPlayerCount: players.filter(isArchivedMedicalItem).length,
    recordCount: records.length,
    planCount: injuryPlans.length,
    archivedRecordCount: records.filter(isArchivedMedicalItem).length,
    archivedPlanCount: injuryPlans.filter(isArchivedMedicalItem).length,
    coachSharedRecordCount: records.filter((record) => record?.shareWithCoach).length,
    coachSharedPlanCount: injuryPlans.filter((plan) => plan?.shareWithCoach).length,
    selectedDate: normalizeMedicalDateValue(state?.selectedDate),
    retentionMonths: Math.max(0, Math.min(120, Number(policy.retentionMonths) || 0)),
    consentRequired: policy.consentRequired === true || policy.consentRequired === "true",
    policyReviewDate: normalizeMedicalDateValue(policy.lastReviewed),
  };
}

function parseMedicalTeamStateValue(rawValue) {
  const state = safeParseJson(rawValue, null);
  return state && typeof state === "object" && !Array.isArray(state) ? state : null;
}

function getMedicalEntityMergeKey(item = {}, fallbackFields = []) {
  const id = normalizeMedicalText(item.id, 180);
  if (id) {
    return `id:${id}`;
  }

  const values = fallbackFields.map((field) => normalizeMedicalText(item?.[field], 180));
  return values.every(Boolean) ? `fields:${values.join("|")}` : "";
}

function getMedicalEntityTimestamp(item = {}) {
  // Activity dates and sync bookkeeping do not describe a clinical edit.
  const timestamps = ["archivedAt", "deletedAt", "updatedAt", "createdAt", "lastClinicalChangeAt"]
    .map((field) => Date.parse(String(item?.[field] || "")))
    .filter((timestamp) => Number.isFinite(timestamp));
  return timestamps.length ? Math.max(...timestamps) : 0;
}

function mergeMedicalEntity(existingItem = {}, incomingItem = {}) {
  // A stale document cannot restore a centrally archived record. Restoration
  // must use a current revision through the explicit Medical workflow.
  if (isArchivedMedicalItem(existingItem) && !isArchivedMedicalItem(incomingItem)) {
    return { ...incomingItem, ...existingItem };
  }
  const existingTimestamp = getMedicalEntityTimestamp(existingItem);
  const incomingTimestamp = getMedicalEntityTimestamp(incomingItem);
  return incomingTimestamp > existingTimestamp
    ? { ...existingItem, ...incomingItem }
    : { ...incomingItem, ...existingItem };
}

function mergeMedicalEntityList(existingItems = [], incomingItems = [], fallbackFields = []) {
  const merged = new Map();
  const order = [];
  const append = (item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return;
    }
    const key = getMedicalEntityMergeKey(item, fallbackFields) || `unkeyed:${order.length}`;
    if (!merged.has(key)) {
      order.push(key);
      merged.set(key, item);
      return;
    }
    merged.set(key, mergeMedicalEntity(merged.get(key), item));
  };

  existingItems.forEach(append);
  incomingItems.forEach(append);
  return order.map((key) => merged.get(key)).filter(Boolean);
}

function mergeMedicalPolicy(existingPolicy = {}, incomingPolicy = {}) {
  const existing = existingPolicy && typeof existingPolicy === "object" && !Array.isArray(existingPolicy) ? existingPolicy : {};
  const incoming = incomingPolicy && typeof incomingPolicy === "object" && !Array.isArray(incomingPolicy) ? incomingPolicy : {};
  if (!Object.keys(existing).length) {
    return incoming;
  }
  if (!Object.keys(incoming).length) {
    return existing;
  }
  return getMedicalEntityTimestamp(incoming) > getMedicalEntityTimestamp(existing)
    ? { ...existing, ...incoming }
    : { ...incoming, ...existing };
}

function mergeMedicalStatesPreservingClinical(existingState = {}, incomingState = {}) {
  const players = mergeMedicalEntityList(
    Array.isArray(existingState.players) ? existingState.players : [],
    Array.isArray(incomingState.players) ? incomingState.players : [],
    ["name"]
  ).sort((first, second) => String(first?.name || "").localeCompare(String(second?.name || "")));
  const playerIds = new Set(players.map((player) => normalizeMedicalText(player?.id, 180)).filter(Boolean));
  const selectedPlayerId = playerIds.has(normalizeMedicalText(incomingState.selectedPlayerId, 180))
    ? incomingState.selectedPlayerId
    : playerIds.has(normalizeMedicalText(existingState.selectedPlayerId, 180))
      ? existingState.selectedPlayerId
      : players[0]?.id || "";
  const records = mergeMedicalEntityList(
    Array.isArray(existingState.records) ? existingState.records : [],
    Array.isArray(incomingState.records) ? incomingState.records : [],
    ["playerId", "date", "createdAt"]
  ).sort((first, second) => getMedicalEntityTimestamp(second) - getMedicalEntityTimestamp(first));
  const injuryPlans = mergeMedicalEntityList(
    Array.isArray(existingState.injuryPlans) ? existingState.injuryPlans : [],
    Array.isArray(incomingState.injuryPlans) ? incomingState.injuryPlans : [],
    ["playerId", "startDate", "endDate", "injuryType"]
  ).sort((first, second) => {
    const startComparison = String(second?.startDate || "").localeCompare(String(first?.startDate || ""));
    return startComparison || getMedicalEntityTimestamp(second) - getMedicalEntityTimestamp(first);
  });

  return {
    ...existingState,
    ...incomingState,
    selectedPlayerId,
    players,
    records,
    injuryPlans,
    policy: mergeMedicalPolicy(existingState.policy, incomingState.policy),
    dataSafety: mergeMedicalPolicy(existingState.dataSafety, incomingState.dataSafety),
  };
}

function isStaleMedicalStateWrite(context = {}) {
  const previousRevision = getStateEntryRevision(context.previousEntry);
  const incomingBaseRevision = parseClientRevision(context.clientBaseRevision);
  return incomingBaseRevision !== null && previousRevision > 0 && incomingBaseRevision < previousRevision;
}

function protectMedicalStateValue(rawValue, context = {}) {
  const incomingState = parseMedicalTeamStateValue(rawValue);
  if (!incomingState || typeof incomingState !== "object" || Array.isArray(incomingState)) {
    return { ok: false, status: 400, reason: "Medical Team data is invalid and was not saved." };
  }

  let protectedValue = rawValue;
  let merged = false;
  const existingState = parseMedicalTeamStateValue(context.previousEntry?.value || "");
  if (existingState && isStaleMedicalStateWrite(context)) {
    protectedValue = JSON.stringify(mergeMedicalStatesPreservingClinical(existingState, incomingState));
    merged = true;
  }

  const previousSummary = summarizeMedicalStateForAudit(context.previousEntry?.value || "");
  const incomingSummary = summarizeMedicalStateForAudit(protectedValue);
  const previousClinicalCount = previousSummary.recordCount + previousSummary.planCount;
  const incomingClinicalCount = incomingSummary.recordCount + incomingSummary.planCount;

  if (!merged && previousClinicalCount > 0 && incomingClinicalCount === 0) {
    return {
      ok: false,
      status: 409,
      clinicalReductionBlocked: true,
      reason:
        "Medical Team data was not saved because it would remove all clinical records and injury plans. Use an explicit Medical reset or restore flow.",
    };
  }

  return { ok: true, value: protectedValue, merged };
}

async function appendMedicalStateAudit(actor, rawValue) {
  await appendAuditLog(actor, {
    action: "medical.updated",
    summary: "Updated Medical Team state",
    details: summarizeMedicalStateForAudit(rawValue),
  });
}

function protectPlatformAppearanceStateValue(rawValue, context = {}) {
  try {
    const normalizedValue = normalizePlatformAppearanceValue(rawValue, {
      updatedAt: new Date().toISOString(),
      updatedBy: context.actor?.id || "",
    });
    return { ok: true, value: normalizedValue };
  } catch (error) {
    return {
      ok: false,
      status: 400,
      reason: error?.message || "Platform Appearance settings are invalid and were not saved.",
    };
  }
}

async function appendPlatformAppearanceAudit(actor, previousEntry, nextValue) {
  await appendAuditLog(actor, {
    action: "appearance.updated",
    summary: "Published Platform Appearance settings",
    details: summarizePlatformAppearanceChange(previousEntry?.value || "", nextValue),
  });
}

function normalizeActorRole(actor) {
  const role = String(actor?.role || "guest").trim().toLowerCase();
  return DEFAULT_ROLES.includes(role) ? role : "guest";
}

function normalizeTransferRoomText(value, maxLength = 240) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function normalizeTransferRoomComparable(value = "") {
  return normalizeTransferRoomText(value, 240).toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
}

function parseTransferRoomStateValue(rawValue) {
  const state = safeParseJson(rawValue, null);
  return state && typeof state === "object" && !Array.isArray(state) ? state : null;
}

function getActorTransferRoomTeamAliases(actor = {}) {
  const aliases = [
    actor?.teamId,
    actor?.team_id,
    actor?.teamName,
    actor?.team,
    actor?.clubName,
    actor?.club,
    "team-north-carolina-courage",
    "team-ncc-first",
    "north carolina courage",
  ];
  return Array.from(new Set(aliases.map(normalizeTransferRoomComparable).filter(Boolean)));
}

function getTransferRoomTeamRecords(state = {}) {
  if (Array.isArray(state?.teams) && state.teams.length) {
    return state.teams.filter((team) => team && typeof team === "object");
  }

  const byId = state?.teamsById && typeof state.teamsById === "object" && !Array.isArray(state.teamsById)
    ? Object.entries(state.teamsById).map(([id, team]) => ({ id, ...(team && typeof team === "object" ? team : {}) }))
    : [];
  if (byId.length) {
    return byId;
  }

  const teamId = normalizeTransferRoomText(state?.teamId || state?.activeTeamId || "", 180);
  const teamName = normalizeTransferRoomText(state?.teamName || "", 180);
  return teamId || teamName ? [{ id: teamId, name: teamName }] : [];
}

function isTransferRoomTeamVisibleToActor(team = {}, actor = {}) {
  const aliases = getActorTransferRoomTeamAliases(actor);
  if (!aliases.length) {
    return false;
  }

  const teamValues = [
    team?.id,
    team?.teamId,
    team?.name,
    team?.teamName,
    team?.shortName,
    team?.clubName,
  ].map(normalizeTransferRoomComparable).filter(Boolean);
  return !teamValues.length || teamValues.some((value) => aliases.includes(value));
}

function getTransferRoomAccessBuckets(state = {}) {
  const candidates = [
    state?.accessByTeam,
    state?.access,
    state?.selectedAccessByTeam,
  ];
  return candidates.filter((candidate) => candidate && typeof candidate === "object" && !Array.isArray(candidate));
}

function getTransferRoomSelectedUserIdsForActorTeam(state = {}, actor = {}) {
  const aliases = getActorTransferRoomTeamAliases(actor);
  const buckets = getTransferRoomAccessBuckets(state);
  const selectedUserIds = new Set();

  buckets.forEach((bucket) => {
    Object.entries(bucket).forEach(([teamId, access]) => {
      if (!aliases.includes(normalizeTransferRoomComparable(teamId))) {
        return;
      }
      const userIds = Array.isArray(access?.userIds) ? access.userIds : Array.isArray(access) ? access : [];
      userIds.forEach((userId) => {
        const normalizedUserId = normalizeTransferRoomText(userId, 180);
        if (normalizedUserId) {
          selectedUserIds.add(normalizedUserId);
        }
      });
    });
  });

  return selectedUserIds;
}

function canActorViewTransferRoom(actor, rawValue) {
  const role = normalizeActorRole(actor);
  if (role === "admin") {
    return true;
  }

  const state = parseTransferRoomStateValue(rawValue) || {};
  if (role === "team-admin") {
    const teams = getTransferRoomTeamRecords(state);
    return !teams.length || teams.some((team) => isTransferRoomTeamVisibleToActor(team, actor));
  }

  const actorId = normalizeTransferRoomText(actor?.id, 180);
  return Boolean(actorId && getTransferRoomSelectedUserIdsForActorTeam(state, actor).has(actorId));
}

function canActorManageTransferRoomAccess(actor, rawValue = "") {
  const role = normalizeActorRole(actor);
  if (!TRANSFER_ROOM_ACCESS_ADMIN_ROLES.has(role)) {
    return false;
  }
  return canActorViewTransferRoom(actor, rawValue);
}

// A hint for retrying a local operation, never authority for a write. Only
// consider the current actor's filtered read, including an authorized absence.
function transferRoomRetryLevel(actor, entries, absentKeys, accessConfig) {
  if ((!Object.hasOwn(entries, TRANSFER_ROOM_KEY) && !absentKeys.includes(TRANSFER_ROOM_KEY)) ||
      deniedWorkspace(actor, TRANSFER_ROOM_KEY, accessConfig, true)) return "none";
  return canActorManageTransferRoomAccess(actor, entries[TRANSFER_ROOM_KEY] || "{}") &&
    hasModulePermission(actor, "transfer-room", "delete") ? "manage" : "edit";
}

function protectTransferRoomStateValue(rawValue, context = {}) {
  const incomingState = parseTransferRoomStateValue(rawValue);
  if (!incomingState) {
    return { ok: false, status: 400, reason: "Transfer Room data is invalid and was not saved." };
  }

  const actor = context.actor || {};
  const existingState = parseTransferRoomStateValue(context.previousEntry?.value || "") || {};
  const nextState = {
    ...incomingState,
    updatedAt: new Date().toISOString(),
  };

  if (!canActorManageTransferRoomAccess(actor, context.previousEntry?.value || rawValue)) {
    nextState.accessByTeam = existingState.accessByTeam && typeof existingState.accessByTeam === "object"
      ? existingState.accessByTeam
      : incomingState.accessByTeam || {};
  }

  return { ok: true, value: JSON.stringify(nextState) };
}

function summarizeTransferRoomStateForAudit(rawValue) {
  const state = parseTransferRoomStateValue(rawValue) || {};
  const teams = getTransferRoomTeamRecords(state);
  const squadPlans = state?.squadPlans && typeof state.squadPlans === "object" && !Array.isArray(state.squadPlans)
    ? state.squadPlans
    : {};
  const targetPlans = state?.targetPlans && typeof state.targetPlans === "object" && !Array.isArray(state.targetPlans)
    ? state.targetPlans
    : {};
  const accessByTeam = state?.accessByTeam && typeof state.accessByTeam === "object" && !Array.isArray(state.accessByTeam)
    ? state.accessByTeam
    : {};
  return {
    teamCount: teams.length,
    squadPlanCount: Object.keys(squadPlans).length,
    targetPlanCount: Object.keys(targetPlans).length,
    accessGrantCount: Object.values(accessByTeam).reduce((count, access) => {
      const userIds = Array.isArray(access?.userIds) ? access.userIds : Array.isArray(access) ? access : [];
      return count + userIds.length;
    }, 0),
    activeTeamId: normalizeTransferRoomText(state?.activeTeamId || state?.teamId || "", 180),
    activeLeagueProfileId: normalizeTransferRoomText(state?.settings?.leagueProfileId || state?.leagueProfileId || "", 120),
    activeWindowId: normalizeTransferRoomText(state?.activeWindowId || "", 120),
  };
}

async function appendTransferRoomStateAudit(actor, rawValue) {
  await appendAuditLog(actor, {
    action: "transfer-room.updated",
    summary: "Updated Transfer Room state",
    details: summarizeTransferRoomStateForAudit(rawValue),
  });
}

function dataSafetyWriteEvent(previousEntry, nextEntry, merged = false) {
  return {
    action: "data-safety.saved",
    summary: `Saved ${nextEntry.moduleId || nextEntry.key} through the central data pipeline`,
    details: {
      key: nextEntry.key,
      moduleId: nextEntry.moduleId,
      organizationId: nextEntry.organizationId,
      mergePolicy: nextEntry.mergePolicy,
      merged: Boolean(merged),
      before: previousEntry ? getStateEntryMetadata(previousEntry) : null,
      after: getStateEntryMetadata(nextEntry),
    },
  };
}

async function appendDataSafetyWriteAudit(actor, previousEntry, nextEntry, merged = false) {
  if (!nextEntry?.key) return;
  return appendAuditLog(actor, dataSafetyWriteEvent(previousEntry, nextEntry, merged));
}

async function authorizeStateWrite(actor, key, rawValue, removed = false, context = {}) {
  if (key === WORKSPACE_HUB_KEY) return authorizeWorkspaceHubWrite(actor, rawValue, removed, context);
  const workspaceId = STATE_KEY_WORKSPACE_EDIT_MAP[key];
  const home = HOME_STATE_KEYS.has(key);
  const admin = workspacePeople.accessAdmin(actor);
  const accessConfig = !admin && (home || (workspaceId && key !== PLATFORM_STRUCTURE_KEY))
    ? await readWorkspaceAccessConfig() : {};
  const denied = deniedWorkspace(actor, key, accessConfig, true);
  if (denied) return { ok: false, status: 403, reason: `You do not have edit access for ${denied}.` };
  if (removed) {
    // A new edit exception must not confer the separate right to delete
    // an entire source record, even on routes without their own delete guard.
    const { moduleId } = dataSafetyRegistry.requireByKey(key);
    const permission = accessConfig[moduleId];
    if ((permission?.rules || permission?.departments) && workspacePeople.ruleAllowed(actor, moduleId, permission, true) === true &&
        !hasModulePermission(actor, moduleId, "delete")) {
      return { ok: false, status: 403, reason: `You do not have delete access for ${moduleId}.` };
    }
  }
  if (key === presentation.key) {
    return presentation.protect(actor, rawValue, { ...context, removed, databaseEnabled: isAppStateDatabaseEnabled() });
  }
  if (key === homeTasksStorageKey) {
    return protectHomeTaskWrite(actor, rawValue, { ...context, removed, databaseEnabled: isAppStateDatabaseEnabled() });
  }

  if (key === PLATFORM_APPEARANCE_KEY && removed) {
    return { ok: false, status: 403, reason: "Platform Appearance settings cannot be removed. Publish defaults instead." };
  }

  if (key === SET_PIECES_ROOM_KEY) {
    const setPiecesAuthorization = protectSetPiecesStateWrite(actor, rawValue, {
      removed,
      previousValue: context.previousEntry?.value || "",
    });
    if (!setPiecesAuthorization.ok) return setPiecesAuthorization;
    rawValue = setPiecesAuthorization.value;
  }

  if (key === GAMEPLAN_KEY) {
    const gameplanAuthorization = protectGameplanStateWrite(actor, rawValue, {
      removed,
      previousValue: context.previousEntry?.value || "",
    });
    if (!gameplanAuthorization.ok) return gameplanAuthorization;
    rawValue = gameplanAuthorization.value;
  }

  if (key === PLAYER_PROFILES_KEY && removed) {
    const previous = parsePlayerProfilesStateValue(context.previousEntry?.value);
    if (previous?.academy || hasSquadArchiveHistory(previous)) {
      return { ok: false, status: 403, reason: "Squad data with archive or Academy history cannot be removed." };
    }
  }

  if (actor?.role === "admin") {
    if (key === PLATFORM_APPEARANCE_KEY && !removed) {
      return protectPlatformAppearanceStateValue(rawValue, { ...context, actor });
    }

    if (key === SESSION_PLANNER_KEY && !removed) {
      return protectSessionPlannerStateValue(rawValue, context);
    }

    if (key === SESSION_EXERCISE_LIBRARY_KEY && !removed) {
      return protectSessionPlannerExerciseLibraryValue(rawValue, context);
    }

    if (key === PERIODIZATION_KEY && !removed) {
      return protectPeriodizationStateValue(rawValue, context);
    }

    if (key === PLAYER_PROFILES_KEY && !removed) {
      return protectPlayerProfilesStateValue(rawValue, { ...context, actor });
    }

    if (key === MEDICAL_TEAM_KEY && !removed) {
      return protectMedicalStateValue(rawValue, context);
    }

    if (key === TRANSFER_ROOM_KEY && !removed) {
      return protectTransferRoomStateValue(rawValue, { ...context, actor });
    }

    return { ok: true, value: rawValue };
  }

  if (ADMIN_ONLY_STATE_KEYS.has(key)) {
    return { ok: false, reason: "Only admins can sync this data centrally." };
  }

  if (key === PLATFORM_STRUCTURE_KEY) {
    if (removed) {
      return { ok: false, reason: "Club/team structure cannot be removed through central sync." };
    }
    const role = normalizeActorRole(actor);
    if (role === "admin" || role === "club-admin") {
      return { ok: true, value: rawValue };
    }
    if (role === "team-admin") {
      return createDelegatedTeamLogoStructureWrite(actor, rawValue, context.previousEntry?.value || "");
    }
    return { ok: false, reason: "You do not have edit access for Team." };
  }

  if (key === TRANSFER_ROOM_KEY) {
    const previousValue = context.previousEntry?.value || "";
    const accessSourceValue = previousValue || (TRANSFER_ROOM_ACCESS_ADMIN_ROLES.has(normalizeActorRole(actor)) ? rawValue : "");
    if (!canActorViewTransferRoom(actor, accessSourceValue)) {
      return { ok: false, status: 403, reason: "You do not have access to Transfer Room." };
    }
    if (removed && !canActorManageTransferRoomAccess(actor, accessSourceValue)) {
      return { ok: false, status: 403, reason: "Only team admins can remove Transfer Room state." };
    }
    if (!removed) {
      return protectTransferRoomStateValue(rawValue, { ...context, actor });
    }
    return { ok: true, value: rawValue };
  }

  if (!workspaceId) {
    return { ok: true, value: rawValue };
  }

  if (!canActorEditWorkspace(actor, workspaceId, accessConfig)) {
    return { ok: false, reason: `You do not have edit access for ${workspaceId}.` };
  }

  if (key === SESSION_PLANNER_KEY && !removed) {
    return protectSessionPlannerStateValue(rawValue, context);
  }

  if (key === SESSION_EXERCISE_LIBRARY_KEY && !removed) {
    return protectSessionPlannerExerciseLibraryValue(rawValue, context);
  }

  if (key === PERIODIZATION_KEY && !removed) {
    return protectPeriodizationStateValue(rawValue, context);
  }

  if (key === PLAYER_PROFILES_KEY && !removed) {
    return protectPlayerProfilesStateValue(rawValue, { ...context, actor, accessConfig });
  }

  if (key === MEDICAL_TEAM_KEY && !removed) {
    return protectMedicalStateValue(rawValue, context);
  }

  return { ok: true, value: rawValue };
}

// Dedicated handlers still authorize their own resources. This additional
// check keeps revocations effective even when a handler returns early.
function deniedWorkspace(actor, key, config, edit = false) {
  const primary = STATE_KEY_WORKSPACE_EDIT_MAP[key];
  const workspace = HOME_STATE_KEYS.has(key) ? "home" : primary;
  if (workspace && workspacePeople.ruleAllowed(actor, workspace, config[workspace], edit) === false) return workspace;
  if (primary === "session-planner" && key !== SESSION_PLANNER_KEY &&
      workspacePeople.ruleAllowed(actor, "exercise-library", config["exercise-library"], edit) === false) return "exercise-library";
  return "";
}

async function checkWarmUpAccess(actor, accessConfig, key = SESSION_PLANNER_KEY) {
  if (actor?.role !== "performance") return warmUpAccess.denial();
  const config = accessConfig ?? await readWorkspaceAccessConfig();
  if (deniedWorkspace(actor, key, config, true)) return warmUpAccess.denial();
  return warmUpAccess.authorizePerformanceWarmUp(actor, canActorViewWorkspace(actor, "session-planner", config));
}

async function filterStateEntriesForActor(actor, entries = {}, {
  includeHub = true, requireHome = false, accessConfig = getWorkspaceAccessConfigFromHubValue(entries[WORKSPACE_HUB_KEY]),
} = {}) {
  if (requireHome && deniedWorkspace(actor, homeTasksStorageKey, accessConfig)) return {};
  const hubConfig = includeHub && entries[WORKSPACE_HUB_KEY] ? await academyAccess.project(actor, accessConfig) : null;
  if (entries[PLAYER_PROFILES_KEY] && canActorViewWorkspace(actor, "player-profiles", accessConfig)) {
    const value = await academySchedule.project(entries[PLAYER_PROFILES_KEY], actor,
      entries[WORKSPACE_HUB_KEY] ? () => accessConfig : readWorkspaceAccessConfig);
    entries = { ...entries, [PLAYER_PROFILES_KEY]: value };
  }
  const presentationEntry = Object.hasOwn(entries, presentation.key) && !deniedWorkspace(actor, presentation.key, accessConfig)
    ? await presentation.project(actor, { key: presentation.key, value: entries[presentation.key] }).catch(() => null)
    : null;
  const homeEntry = Object.hasOwn(entries, homeTasksStorageKey) && !deniedWorkspace(actor, homeTasksStorageKey, accessConfig)
    ? await projectHomeTaskEntry(actor, { key: homeTasksStorageKey, value: entries[homeTasksStorageKey] })
    : null;
  return Object.entries(entries).reduce((filtered, [key, value]) => {
    if (deniedWorkspace(actor, key, accessConfig)) return filtered;
    if (key === presentation.key) {
      if (!presentationEntry) return filtered;
      value = presentationEntry.value;
    }
    if (key === PERIODIZATION_KEY) value = weekTemplates.sharedPlan(value);
    if (key === homeTasksStorageKey) {
      if (homeEntry) filtered[key] = homeEntry.value;
      return filtered;
    }

    if (key === WORKSPACE_HUB_KEY) {
      if (hubConfig) filtered[key] = sanitizeWorkspaceHubRead(actor, value, hubConfig);
      else if (!includeHub) filtered[key] = "{}";
      return filtered;
    }

    if (key === TRANSFER_ROOM_KEY) {
      if (canActorViewTransferRoom(actor, value)) {
        filtered[key] = value;
      }
      return filtered;
    }

    if (actor?.role === "admin") {
      filtered[key] = value;
      return filtered;
    }

    if (ADMIN_ONLY_STATE_KEYS.has(key)) {
      return filtered;
    }

    if (key === PLATFORM_STRUCTURE_KEY && ["club-admin", "team-admin"].includes(String(actor?.role || "").trim().toLowerCase())) {
      filtered[key] = value;
      return filtered;
    }

    const workspaceId = STATE_KEY_WORKSPACE_EDIT_MAP[key];
    if (workspaceId && !canActorViewWorkspace(actor, workspaceId, accessConfig)) {
      return filtered;
    }

    if (key === MEDICAL_TEAM_KEY && !canActorViewPrivateMedical(actor)) {
      filtered[key] = sanitizeMedicalTeamStateForCoach(value);
      return filtered;
    }

    filtered[key] = value;
    return filtered;
  }, {});
}

async function projectWriteEntry(actor, entry, accessFor) {
  if (entry.key === WORKSPACE_HUB_KEY && !entry.removed) {
    const config = await academyAccess.project(actor, getWorkspaceAccessConfigFromHubValue(entry.value));
    const value = sanitizeWorkspaceHubRead(actor, entry.value, config);
    return { ...entry, value, hash: hashStateValue(value) };
  }
  if (entry.key === PLAYER_PROFILES_KEY && !entry.removed) {
    const value = await academySchedule.project(entry.value, actor, readWorkspaceAccessConfig);
    return value === entry.value ? entry : { ...entry, value, hash: hashStateValue(value) };
  }
  if (entry.key === presentation.key) return presentation.project(actor, entry, accessFor);
  if (entry.key !== PERIODIZATION_KEY) return projectHomeTaskEntry(actor, entry);
  const value = weekTemplates.sharedPlan(entry.value);
  return { ...entry, value, hash: hashStateValue(value) };
}

function filterStateMetadataForEntries(metadata = {}, entries = {}) {
  return Object.keys(entries || {}).reduce((filtered, key) => {
    const value = String(entries[key] ?? "");
    const baseMetadata = metadata[key] || {};
    filtered[key] = {
      ...(baseMetadata.removed === true ? { removed: true } : {}),
      updatedAt: baseMetadata.updatedAt || "",
      updatedBy: key === homeTasksStorageKey || key === presentation.key ? "" : baseMetadata.updatedBy || "",
      revision: getStateEntryRevision(baseMetadata),
      organizationId: baseMetadata.organizationId || "global",
      moduleId: baseMetadata.moduleId || dataSafetyRegistry.getByKey(key)?.moduleId || "",
      mergePolicy: baseMetadata.mergePolicy || dataSafetyRegistry.getByKey(key)?.mergePolicy || "",
      hash: hashStateValue(value),
      size: Buffer.byteLength(value, "utf8"),
    };
    return filtered;
  }, {});
}

async function writeStorageStateObject(entry) {
  const path = objectPathForKey(entry.key);
  const result = await storageRequest(`/object/${encodeURIComponent(STATE_BUCKET)}/${path}`, {
    method: "PUT",
    headers: {
      "x-upsert": "true",
      "Cache-Control": "no-store",
    },
    body: JSON.stringify(entry),
  });

  if (!result.ok && result.status === 404) {
    const fallback = await storageRequest(`/object/${encodeURIComponent(STATE_BUCKET)}/${path}`, {
      method: "POST",
      headers: {
        "x-upsert": "true",
        "Cache-Control": "no-store",
      },
      body: JSON.stringify(entry),
    });
    if (fallback.ok) {
      clearStateListObjectsCache();
      await removeStateListSnapshot().catch(() => null);
    }
    return fallback;
  }

  if (result.ok) {
    clearStateListObjectsCache();
    await removeStateListSnapshot().catch(() => null);
  }
  return result;
}

async function writeStateObject(entry, measure = (_phase, action) => action(), sessionOperation = null) {
  if (!isAppStateDatabaseEnabled()) {
    return writeStorageStateObject(entry);
  }

  const expectedRevision = Math.max(0, Number(entry?.revision || 1) - 1);
  const databaseResult = await measure("database", () => sessionOperation
    ? commitSessionReceipt(entry, sessionOperation.identity, sessionOperation.effects)
    : writeAppStateRecord(entry, expectedRevision));
  if (!databaseResult.ok) {
    return databaseResult;
  }

  const persistedEntry = normalizeDatabaseStateEntry({ ...entry, ...(databaseResult.entry || {}) });
  if (databaseResult.duplicate) return { ...databaseResult, entry: persistedEntry };
  const backupResult = await measure("compatibility", () => writeStorageStateObject(persistedEntry));
  if (!backupResult.ok) {
    console.error("[app-state] compatibility backup write failed", {
      key: persistedEntry.key,
      revision: persistedEntry.revision,
      status: backupResult.status || 0,
      reason: backupResult.reason || "unknown",
    });
  }
  clearStateListObjectsCache();
  return { ...databaseResult, ok: true, entry: persistedEntry, backupOk: Boolean(backupResult.ok) };
}

async function sessionReceiptResponse(req, entry, change, protocol, acceptedRevision) {
  const value = protocol.sessionDateValue(JSON.parse(entry.value), change.date);
  if (!value.session) throw new Error("Saved training is no longer present. Local changes were retained.");
  return {
    ok: true, key: entry.key, revision: entry.revision, metadata: getStateEntryMetadata(entry),
    updatedAt: entry.updatedAt, updatedBy: entry.updatedBy, organizationId: entry.organizationId,
    moduleId: entry.moduleId, acceptedRevision,
    sessionChange: await encodeSessionStateValue(req, entry.key, JSON.stringify({ id: change.id, date: change.date, value })),
  };
}

async function removeStorageStateObject(key) {
  const path = objectPathForKey(key);
  const result = await storageRequest(`/object/${encodeURIComponent(STATE_BUCKET)}`, {
    method: "DELETE",
    body: JSON.stringify({ prefixes: [path] }),
  });
  if (result.ok || result.status === 404) {
    clearStateListObjectsCache();
    await removeStateListSnapshot().catch(() => null);
  }
  return result;
}

async function removeStateObject(key, tombstoneEntry = null) {
  if (!isAppStateDatabaseEnabled()) {
    return removeStorageStateObject(key);
  }
  if (!tombstoneEntry) {
    return { ok: false, status: 400, reason: "Central app-state delete requires revision metadata." };
  }

  const expectedRevision = Math.max(0, Number(tombstoneEntry.revision || 1) - 1);
  const databaseResult = await writeAppStateRecord(tombstoneEntry, expectedRevision);
  if (!databaseResult.ok) {
    return databaseResult;
  }
  const persistedEntry = normalizeDatabaseStateEntry({
    ...tombstoneEntry,
    ...(databaseResult.entry || {}),
  });
  const backupResult = await removeStorageStateObject(key);
  if (!backupResult.ok && backupResult.status !== 404) {
    console.error("[app-state] compatibility backup delete failed", {
      key,
      revision: persistedEntry.revision,
      status: backupResult.status || 0,
      reason: backupResult.reason || "unknown",
    });
  }
  clearStateListObjectsCache();
  return { ok: true, entry: persistedEntry, backupOk: Boolean(backupResult.ok) };
}

async function removeStateListSnapshot() {
  stateReadSnapshotCache = { updatedAt: 0, result: null, pending: null };
  return storageRequest(`/object/${encodeURIComponent(STATE_BUCKET)}`, {
    method: "DELETE",
    body: JSON.stringify({ prefixes: [STATE_READ_SNAPSHOT_PATH] }),
  });
}

function normalizeStateListSnapshot(payload = {}, nowMs = Date.now()) {
  if (payload?.schema !== STATE_READ_SNAPSHOT_SCHEMA) {
    return null;
  }
  const generatedAtMs = new Date(payload.generatedAt || 0).getTime();
  if (!Number.isFinite(generatedAtMs) || nowMs - generatedAtMs > STATE_READ_SNAPSHOT_MAX_AGE_MS) {
    return null;
  }

  const entries = {};
  const metadata = {};
  Object.entries(payload.entries || {}).forEach(([key, value]) => {
    const normalizedKey = sanitizeStateKey(key);
    if (!normalizedKey || typeof value !== "string") {
      return;
    }
    entries[normalizedKey] = value;
    metadata[normalizedKey] =
      payload.metadata?.[normalizedKey] && typeof payload.metadata[normalizedKey] === "object"
        ? { ...payload.metadata[normalizedKey] }
        : {};
  });
  const presentKeys = new Set(Object.keys(payload.entries || {}).map(sanitizeStateKey));
  const absentKeys = Array.isArray(payload.absentKeys)
    ? Array.from(new Set(payload.absentKeys.filter((key) => CENTRAL_STATE_KEYS.has(key) &&
      !presentKeys.has(key))))
    : [];
  absentKeys.forEach((key) => {
    const entry = payload.metadata?.[key];
    if (entry?.removed === true && Number.isInteger(entry.revision) && entry.revision > 0) metadata[key] = { ...entry };
  });
  return { entries, metadata, absentKeys };
}

async function readStateListSnapshot() {
  const now = Date.now();
  if (stateReadSnapshotCache.result && now - stateReadSnapshotCache.updatedAt < STATE_LIST_CACHE_TTL_MS) {
    return cloneStateListResult(stateReadSnapshotCache.result);
  }
  if (stateReadSnapshotCache.pending) {
    return stateReadSnapshotCache.pending;
  }

  stateReadSnapshotCache.pending = (async () => {
    const result = await storageRequest(`/object/${encodeURIComponent(STATE_BUCKET)}/${STATE_READ_SNAPSHOT_PATH}`, {
      method: "GET",
      raw: true,
      contentType: "",
    });
    if (!result.ok) {
      return null;
    }
    const snapshot = normalizeStateListSnapshot(safeParseJson(result.payload, null), now);
    if (!snapshot) {
      return null;
    }
    stateReadSnapshotCache = { updatedAt: Date.now(), result: cloneStateListResult(snapshot), pending: null };
    return cloneStateListResult(snapshot);
  })();

  try {
    return await stateReadSnapshotCache.pending;
  } finally {
    if (stateReadSnapshotCache.pending) {
      stateReadSnapshotCache.pending = null;
    }
  }
}

async function writeStateListSnapshot(result = {}) {
  const snapshot = {
    schema: STATE_READ_SNAPSHOT_SCHEMA,
    generatedAt: new Date().toISOString(),
    keyCount: Object.keys(result.entries || {}).length,
    entries: { ...(result.entries || {}) },
    absentKeys: Array.isArray(result.absentKeys)
      ? Array.from(new Set(result.absentKeys.filter((key) => CENTRAL_STATE_KEYS.has(key) &&
        !Object.prototype.hasOwnProperty.call(result.entries || {}, key)))) : [],
    metadata: Object.fromEntries(
      Object.entries(result.metadata || {}).map(([key, value]) => [key, { ...(value || {}) }])
    ),
  };
  const writeResult = await storageRequest(`/object/${encodeURIComponent(STATE_BUCKET)}/${STATE_READ_SNAPSHOT_PATH}`, {
    method: "PUT",
    headers: {
      "x-upsert": "true",
      "Cache-Control": "no-store",
    },
    body: JSON.stringify(snapshot),
  });
  const finalResult =
    !writeResult.ok && writeResult.status === 404
      ? await storageRequest(`/object/${encodeURIComponent(STATE_BUCKET)}/${STATE_READ_SNAPSHOT_PATH}`, {
          method: "POST",
          headers: {
            "x-upsert": "true",
            "Cache-Control": "no-store",
          },
          body: JSON.stringify(snapshot),
        })
      : writeResult;

  if (finalResult.ok) {
    stateReadSnapshotCache = { updatedAt: Date.now(), result: cloneStateListResult(result), pending: null };
  }
  return finalResult;
}

async function listStateObjects(options = {}) {
  const now = Date.now();
  const requestedKeys = Array.isArray(options.keys)
    ? Array.from(new Set(options.keys.filter((key) => CENTRAL_STATE_KEYS.has(key))))
    : Array.from(CENTRAL_STATE_KEYS);
  const isPartialRead = Array.isArray(options.keys);
  if (
    !isAppStateDatabaseEnabled() &&
    !options.bypassSnapshot &&
    stateListObjectsCache.result &&
    now - stateListObjectsCache.updatedAt < STATE_LIST_CACHE_TTL_MS
  ) {
    const cachedResult = cloneStateListResult(stateListObjectsCache.result);
    return isPartialRead ? selectStateListResultKeys(cachedResult, requestedKeys) : cachedResult;
  }
  if (!isAppStateDatabaseEnabled() && !options.bypassSnapshot) {
    const snapshot = await readStateListSnapshot();
    if (snapshot) {
      stateListObjectsCache = { updatedAt: Date.now(), result: cloneStateListResult(snapshot) };
      return isPartialRead ? selectStateListResultKeys(snapshot, requestedKeys) : cloneStateListResult(snapshot);
    }
  }

  if (isAppStateDatabaseEnabled()) {
    const databaseResult = await listAppStateRecords("global", isPartialRead ? requestedKeys : null);
    if (databaseResult.ok) {
      const recordsByKey = new Map(
        databaseResult.entries
          .map(normalizeDatabaseStateEntry)
          .filter((entry) => entry && CENTRAL_STATE_KEYS.has(entry.key))
          .map((entry) => [entry.key, entry])
      );
      const missingKeys = requestedKeys.filter((key) => !recordsByKey.has(key));
      await Promise.all(missingKeys.map(async (key) => {
        const backupEntry = await readStorageStateObject(key, { fresh: true, cacheNonce: crypto.randomUUID() });
        if (!backupEntry) {
          return;
        }
        const normalizedBackupEntry = normalizeDatabaseStateEntry(backupEntry);
        const seeded = await writeAppStateRecord(normalizedBackupEntry, 0);
        if (seeded.ok && seeded.entry) {
          recordsByKey.set(key, normalizeDatabaseStateEntry(seeded.entry));
          return;
        }
        if (seeded.conflict) {
          const current = await readAppStateRecord(key);
          if (current.ok && current.entry) {
            recordsByKey.set(key, normalizeDatabaseStateEntry(current.entry));
            return;
          }
        }
        throw new Error(seeded.reason || `Central app-state database bootstrap failed for ${key}.`);
      }));

      const databaseEntries = {};
      const databaseMetadata = {};
      recordsByKey.forEach((entry) => {
        if (!entry?.key) return;
        if (entry.removed) {
          databaseMetadata[entry.key] = { ...getStateEntryMetadata(entry), removed: true };
          return;
        }
        databaseEntries[entry.key] = entry.value ?? "";
        databaseMetadata[entry.key] = getStateEntryMetadata(entry);
      });
      const result = { entries: databaseEntries, metadata: databaseMetadata,
        absentKeys: requestedKeys.filter((key) => !recordsByKey.has(key) || recordsByKey.get(key).removed) };
      if (!isPartialRead) {
        stateListObjectsCache = { updatedAt: Date.now(), result: cloneStateListResult(result) };
      }
      return result;
    }
    throw new Error(databaseResult.reason || "Central app-state database list failed.");
  }

  const entries = {};
  const metadata = {};
  const absentKeys = [];
  const sourceReadOptions = options.bypassSnapshot
    ? { fresh: true, cacheNonce: crypto.randomUUID() }
    : {};
  await Promise.all(requestedKeys.map(async (key) => {
    const entry = await readStateObject(key, sourceReadOptions);
    if (entry?.key && !entry.removed) {
      entries[entry.key] = entry.value ?? "";
      metadata[entry.key] = getStateEntryMetadata(entry);
    } else {
      absentKeys.push(key);
      if (entry?.removed) metadata[key] = { ...getStateEntryMetadata(entry), removed: true };
    }
  }));

  const result = { entries, metadata, absentKeys };
  if (!isPartialRead) {
    stateListObjectsCache = { updatedAt: Date.now(), result: cloneStateListResult(result) };
    await writeStateListSnapshot(result).catch(() => null);
  }
  return result;
}

const BATCH_ACCESS_DENIAL_REASONS = new Set([
  "Only admins can sync this data centrally.",
  "Only admins can remove workspace settings.",
  "You do not have access to Transfer Room.",
  "Only team admins can remove Transfer Room state.",
]);

function isBatchSeedAccessDenial(authorization) {
  const reason = String(authorization?.reason || "");
  if (BATCH_ACCESS_DENIAL_REASONS.has(reason)) {
    return true;
  }
  return /^You do not have edit access for /.test(reason);
}

async function applyStateEntries(actor, entries = {}, metadata = {}) {
  const results = [];
  const skipped = [];
  for (const [key, rawValue] of Object.entries(entries)) {
    const normalizedKey = sanitizeStateKey(key);
    if (!normalizedKey) {
      continue;
    }

    const contract = dataSafetyRegistry.requireByKey(normalizedKey);
    const previousEntry = await readStateObject(normalizedKey, { fresh: true });
    const clientBaseRevision = getClientBaseRevision(metadata, normalizedKey);
    const accessFor = normalizedKey === presentation.key ? presentation.resolveAccess(actor) : undefined;
    const authorization = await authorizeStateWrite(actor, normalizedKey, rawValue, false, {
      previousEntry,
      clientBaseRevision,
      batchSeed: true,
      accessFor,
    });
    if (!authorization.ok) {
      // A batch entries write is used to seed a device's locally-cached state
      // into the server on first hydration. That local cache can legitimately
      // contain keys the current actor's role has no access to at all (e.g. a
      // coach's browser holding a blank medical-team default). Rejecting the
      // whole batch for one inapplicable key would also drop every other key
      // the actor IS authorized to seed, and would leave hydration stuck in a
      // failed state. Skip only pure role/workspace access denials and keep
      // processing the remaining keys; genuine content-safety or write
      // failures for keys the actor can access still abort as before.
      if (isBatchSeedAccessDenial(authorization) ||
          (normalizedKey === presentation.key && authorization.skipSeed) ||
          (normalizedKey === homeTasksStorageKey && (authorization.skipSeed || authorization.status === 403))) {
        skipped.push({ key: normalizedKey, reason: authorization.reason });
        continue;
      }
      return {
        ok: false,
        ...authorization,
        reason: authorization.reason || `Could not sync ${normalizedKey}.`,
      };
    }

    const contentSafety = validateCentralStateContent(normalizedKey, authorization.value, contract);
    if (!contentSafety.ok) {
      return contentSafety;
    }

    const staleWrite = getStaleWriteRejection(
      contract,
      previousEntry,
      authorization,
      clientBaseRevision
    );
    if (staleWrite) {
      return staleWrite;
    }

    const entry = normalizeStateEntry(normalizedKey, authorization.value, actor, false, previousEntry);
    if (!entry) {
      continue;
    }

    const result = await writeStateObject(entry);
    if (!result.ok) {
      return { ok: false, status: result.status || 400, reason: result.reason || `Could not sync ${entry.key}.` };
    }
    const persistedEntry = result.entry || entry;
    await appendDataSafetyWriteAudit(actor, previousEntry, persistedEntry, authorization.merged);
    if (normalizedKey === PLATFORM_APPEARANCE_KEY) {
      await appendPlatformAppearanceAudit(actor, previousEntry, authorization.value);
    }
    if (normalizedKey === SESSION_PLANNER_KEY) {
      await appendSessionPlannerHistory(actor, previousEntry?.value || "", authorization.value);
    }
    if (normalizedKey === WORKSPACE_HUB_KEY) {
      const changedAccess = summarizeWorkspaceAccessChanges(previousEntry?.value || "", authorization.value);
      if (changedAccess.length) {
        await appendAuditLog(actor, {
          action: "access.updated",
          summary: "Updated workspace access permissions",
          details: { changedAccess },
        });
      }
    }
    if (normalizedKey === MEDICAL_TEAM_KEY) {
      await appendMedicalStateAudit(actor, authorization.value);
    }
    if (normalizedKey === TRANSFER_ROOM_KEY) {
      await appendTransferRoomStateAudit(actor, authorization.value);
    }
    results.push({
      key: persistedEntry.key,
      metadata: getStateEntryMetadata(await projectWriteEntry(actor, persistedEntry, accessFor)),
      merged: Boolean(authorization.merged),
      revision: persistedEntry.revision,
    });
  }

  return {
    ok: true,
    keys: results.map((result) => result.key),
    results,
    skipped,
  };
}

async function sendSessionsOfflineGrant(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const { issueSessionsOfflineGrant, readSessionsOfflineActor } = require("./_lib/sessions-offline-grant.js");
  try {
    const authorization = req.headers?.authorization || req.headers?.Authorization;
    const actor = await readSessionsOfflineActor(authorization);
    if (!actor) return sendJson(res, 401, { ok: false, reason: "Sign in online to prepare Sessions." });
    if (!guardApiRequest(req, res, {
      route: "/api/app-state", moduleId: "app-state", actor, enforcePermission: false,
    }).ok) return;
    const result = await issueSessionsOfflineGrant({
      authorization, owner: req.query?.owner, date: req.query?.date,
    }, {
      readActor: () => actor,
      canRead: async currentActor => {
        // Read only the existing policy record. The ordinary endpoint may seed
        // defaults or initialize backup storage, so preparation exits before it.
        const data = isAppStateDatabaseEnabled() ? await readAppStateRecord(WORKSPACE_HUB_KEY) : null;
        if (data && !data.ok) throw new Error("Workspace access unavailable.");
        const entry = data ? data.entry : await readStorageStateObject(WORKSPACE_HUB_KEY, { fresh: true });
        if (!entry?.value || entry.removed) return false;
        const visible = await filterStateEntriesForActor(currentActor, {
          [WORKSPACE_HUB_KEY]: entry.value, [SESSION_PLANNER_KEY]: "{}",
        });
        return Object.hasOwn(visible, SESSION_PLANNER_KEY);
      },
    });
    return sendJson(res, result.ok ? 200 : result.status, result);
  } catch {
    return sendJson(res, 503, { ok: false, reason: "Offline access could not be verified." });
  }
}

async function readPeriodizationAccess() {
  const hub = await readAppStateRecord(WORKSPACE_HUB_KEY);
  if (!hub.ok || !hub.entry?.value || hub.entry.removed) throw new Error("Workspace access unavailable.");
  return normalizeWorkspaceAccessConfig(JSON.parse(hub.entry.value).workspaceAccess || {});
}

async function servePeriodizationHistory(req, res, actor, date, measure, mode = "history") {
  const reuse = mode === "reuse", focus = mode === "focus", week = mode === "templates" || focus;
  const error = (status, reason) => sendJson(res, status, { ok: false, reason });
  if (!periodHistory.validDate(date)) return error(400, "Invalid training date.");
  if (req.method !== "POST" && (reuse || req.method !== "GET")) return error(405, "Method not allowed.");
  if (!isAppStateDatabaseEnabled()) return error(503, "Versioned history is unavailable.");
  try {
    const access = await periodHistory.resolveAccess(actor, {
      canEdit: canActorEditWorkspace, canView: canActorViewWorkspace,
      readAccess: readPeriodizationAccess,
    });
    if (!access.ok) return error(access.status, access.reason);
    if ((reuse || week) && !access.canReuse) return error(403, "Plan reuse access required.");
    if (mode === "history" && req.method === "POST" && !access.canRestore) return error(403, "Restore access required.");
    const read = await readAppStateRecord(PERIODIZATION_KEY);
    if (!read.ok) return error(503, "History is unavailable.");
    const previous = read.entry?.removed ? null : read.entry;
    const weekChange = command => focus
      ? focusOperation(previous, date, actor, command, readAppStateRecord, access.canRestore)
      : weekTemplates.weekOperation(previous, date, actor, command, readAppStateRecord);
    const view = entry => periodHistory.historyView(entry, date, normalizePeriodizationDay, access.canRestore);
    if (req.method === "GET") {
      const data = week ? await weekChange() : view(previous);
      return sendJson(res, data.status || 200, data);
    }

    const command = await parseJsonBody(req, { maxBytes: reuse ? 32768 : 1024 });
    const change = week ? await weekChange(command ?? null)
      : reuse ? await reuseValue(previous, date, actor, command, readAppStateRecord)
      : periodHistory.restoreValue(previous, date, command, normalizePeriodizationDay, PERIODIZATION_FIELD_SET);
    if (!change.ok) return error(change.status, change.reason);
    const validation = validateCentralStateContent(PERIODIZATION_KEY, change.value, dataSafetyRegistry.requireByKey(PERIODIZATION_KEY));
    if (!validation.ok) return error(400, "The plan could not be validated.");
    const entry = normalizeStateEntry(PERIODIZATION_KEY, change.value, actor, false, previous, change.restoredFrom, change.reuse, change.week);
    const result = await writeStateObject(entry, measure);
    if (!result.ok) return error(result.conflict ? 409 : 503, "Refresh history and review the current value.");
    await appendDataSafetyWriteAudit(actor, previous, result.entry);
    if (week) return sendJson(res, 200, { ok: true, start: date, savedRevision: result.entry.revision,
      id: change.id, patches: change.week?.patches });
    if (reuse) return sendJson(res, 200, { ok: true, date, savedRevision: result.entry.revision, fields: change.reuse.fields });
    return sendJson(res, 200, { ...view(result.entry), savedRevision: result.entry.revision });
  } catch (err) {
    if (err?.code === "BODY_TOO_LARGE") return error(413, "Request too large.");
    return error(503, "History unavailable. Refresh to check the saved plan.");
  }
}

module.exports = async (req, res) => {
  sendCorsHeaders(res);
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("CDN-Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    res.statusCode = 200;
    res.end();
    return;
  }

  if (req.method === "GET" && req.query?.sessionOfflineGrant === "1") return sendSessionsOfflineGrant(req, res);

  const measure = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method)
    ? createAppStateWriteTiming(res).measure
    : (_phase, action) => action();
  const { actor, authFailureStatus } = await measure("auth", () => readStaffAuth(req, getCurrentActor));
  if (!actor && !authFailureStatus) {
    return sendJson(res, 401, { ok: false, reason: "You must be signed in." });
  }

  const security = guardApiRequest(req, res, {
    route: "/api/app-state",
    moduleId: "app-state",
    actor,
    authFailureStatus,
    requireAuth: true,
    enforcePermission: false,
  });
  if (!security.ok) {
    return;
  }

  const params = new URL(req.url || "/", "http://localhost").searchParams;
  if (params.has("presentationAccess") || params.has("presentationGate") || params.has("presentationMedia")) {
    if (!workspacePeople.accessAdmin(actor)) {
      try {
        if (deniedWorkspace(actor, presentation.key, await readWorkspaceAccessConfig(), req.method !== "GET")) {
          return sendJson(res, 403, { ok: false, reason: "Home access required." });
        }
      } catch {
        return sendJson(res, 503, { ok: false, reason: "Home access could not be verified." });
      }
    }
    if (params.has("presentationMedia")) {
      return servePresentationMedia(req, res, actor, params, { databaseEnabled: isAppStateDatabaseEnabled(), readStateObject });
    }
    return presentation.serve(req, res, actor, params, {
      databaseEnabled: isAppStateDatabaseEnabled(), readStateObject, normalizeStateEntry,
      writeStateObject: entry => writeStateObject(entry, measure), appendDataSafetyWriteAudit,
    });
  }
  if (params.has("homeMedical")) {
    if (req.method !== "GET") return sendJson(res, 405, { ok: false, reason: "Read only." });
    if (!validHomeMedicalQuery(params, MEDICAL_TEAM_KEY)) {
      return sendJson(res, 400, { ok: false, reason: "Invalid Home availability request." });
    }
    try {
      const result = await readHomeMedicalAvailability(actor, params.get("homeDate"), {
        medicalKey: MEDICAL_TEAM_KEY, profilesKey: PLAYER_PROFILES_KEY, hubKey: WORKSPACE_HUB_KEY,
        readStorageStateObject, sanitizeMedicalRecordForCoach,
        filterStateEntriesForActor: (person, entries) =>
          filterStateEntriesForActor(person, entries, { requireHome: true, includeHub: false }),
      });
      return sendJson(res, 200, result);
    } catch {
      return sendJson(res, 503, { ok: false, reason: "Home availability unavailable." });
    }
  }
  if (params.has("periodizationDelivery")) {
    if (params.size !== 1) return sendJson(res, 400, { ok: false, reason: "Expected a single week." });
    if (!["GET", "POST"].includes(req.method)) return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    if (!isAppStateDatabaseEnabled()) return sendJson(res, 503, { ok: false, reason: "Tactical review unavailable." });
    try {
      const result = await deliveryWeek({
        actor, start: params.get("periodizationDelivery"), planKey: PERIODIZATION_KEY,
        command: req.method === "POST" ? (await parseJsonBody(req, { maxBytes: 8192 })) ?? null : undefined,
        readRecord: readAppStateRecord, readAccess: readPeriodizationAccess,
        canView: canActorViewWorkspace, canEdit: canActorEditWorkspace,
        write: async (previous, value) => {
          const validation = validateCentralStateContent(PERIODIZATION_KEY, value, dataSafetyRegistry.requireByKey(PERIODIZATION_KEY));
          if (!validation.ok) return { ok: false };
          const entry = normalizeStateEntry(PERIODIZATION_KEY, value, actor, false, previous);
          const saved = await writeStateObject(entry, measure);
          if (saved.ok) await appendDataSafetyWriteAudit(actor, previous, saved.entry);
          return saved;
        },
      });
      return sendJson(res, result.status || 200, result);
    } catch (error) {
      return sendJson(res, error?.code === "BODY_TOO_LARGE" ? 413 : 503, { ok: false, reason: "Tactical review unavailable." });
    }
  }
  if (params.has("periodizationInsights")) {
    if (req.method !== "GET") return sendJson(res, 405, { ok: false, reason: "Read only." });
    if (params.size !== 1) return sendJson(res, 400, { ok: false, reason: "Expected a single date." });
    const result = await sessionInsights(actor, params.get("periodizationInsights"), {
      canView: canActorViewWorkspace, readAccess: readPeriodizationAccess,
      readSession: () => readAppStateRecord(SESSION_PLANNER_KEY),
    });
    return sendJson(res, result.status || 200, result);
  }
  const historyDates = params.getAll("periodizationHistory");
  const reuseDates = params.getAll("periodizationReuse");
  const weekStarts = params.getAll("periodizationTemplates");
  const focusStarts = params.getAll("periodizationFocus");
  if (focusStarts.length) {
    const start = focusStarts.length === 1 && !weekStarts.length && !reuseDates.length && !historyDates.length ? focusStarts[0] : "";
    return servePeriodizationHistory(req, res, actor, start, measure, "focus");
  }
  if (weekStarts.length) {
    const start = weekStarts.length === 1 && !reuseDates.length && !historyDates.length ? weekStarts[0] : "";
    return servePeriodizationHistory(req, res, actor, start, measure, "templates");
  }
  if (reuseDates.length) {
    return servePeriodizationHistory(req, res, actor, reuseDates.length === 1 && !historyDates.length ? reuseDates[0] : "", measure, "reuse");
  }
  if (historyDates.length) {
    return servePeriodizationHistory(req, res, actor, historyDates.length === 1 ? historyDates[0] : "", measure);
  }

  const bucket = await measure("bucket", () => ensureStateBucket());
  if (!bucket.ok && !isAppStateDatabaseEnabled()) {
    return sendJson(res, 500, { ok: false, reason: bucket.reason || "Central state bucket is not available." });
  }
  if (!bucket.ok) {
    console.error("[app-state] compatibility backup bucket unavailable", {
      reason: bucket.reason || "unknown",
    });
  }

  try {
    if (req.method === "GET") {
      const requestedKeys = getRequestedStateKeys(req);
      const readKeys = requestedKeys === null
        ? null
        : Array.from(new Set([...requestedKeys, WORKSPACE_HUB_KEY]));
      const bypassSnapshot = shouldBypassStateReadSnapshot(req);
      const stateObjects = await listStateObjects({
        bypassSnapshot,
        keys: readKeys,
      });
      // A shared storage snapshot can outlive a revocation in another
      // instance. Never authorize from its cached grant.
      if (!isAppStateDatabaseEnabled() && !bypassSnapshot) {
        const current = await readStorageStateObject(WORKSPACE_HUB_KEY, { fresh: true });
        if (current && !current.removed) {
          stateObjects.entries[WORKSPACE_HUB_KEY] = current.value;
          stateObjects.metadata[WORKSPACE_HUB_KEY] = getStateEntryMetadata(current);
        } else {
          delete stateObjects.entries[WORKSPACE_HUB_KEY];
          delete stateObjects.metadata[WORKSPACE_HUB_KEY];
        }
      }
      const accessConfig = getWorkspaceAccessConfigFromHubValue(stateObjects.entries[WORKSPACE_HUB_KEY]);
      const actorEntries = await filterStateEntriesForActor(actor, stateObjects.entries,
        { accessConfig, includeHub: !requestedKeys || requestedKeys.includes(WORKSPACE_HUB_KEY) });
      const entries = requestedKeys === null
        ? actorEntries
        : selectStateListResultKeys({ entries: actorEntries }, requestedKeys).entries;
      // Omission alone cannot distinguish revocation from a key never created.
      // Probe only absent registered keys through the same server-side read policy.
      const missingKeys = (stateObjects.absentKeys || []).filter((key) =>
        CENTRAL_STATE_KEYS.has(key) && (!requestedKeys || requestedKeys.includes(key)) && !Object.hasOwn(stateObjects.entries, key));
      const probeEntries = { ...stateObjects.entries };
      delete probeEntries[presentation.key];
      delete probeEntries[PLAYER_PROFILES_KEY];
      const readableMissing = await filterStateEntriesForActor(actor, {
        ...probeEntries, ...Object.fromEntries(missingKeys.map((key) => [key, "{}"])),
      }, { accessConfig, includeHub: false });
      const absentKeys = missingKeys.filter((key) => Object.hasOwn(readableMissing, key));
      // Explicit read-policy evidence; an omitted response alone is not revocation.
      const libraryKeys = [SESSION_EXERCISE_LIBRARY_KEY, SESSION_EXERCISE_LIBRARY_FOLDERS_KEY]
        .filter(key => !requestedKeys || requestedKeys.includes(key));
      const libraryAccess = await filterStateEntriesForActor(actor, { ...probeEntries,
        ...Object.fromEntries(libraryKeys.map(key => [key, "[]"])) }, { accessConfig, includeHub: false });
      const deniedKeys = libraryKeys.filter(key => !Object.hasOwn(libraryAccess, key));
      for (const key of requestedKeys || CENTRAL_STATE_KEYS) {
        if (deniedWorkspace(actor, key, accessConfig) && !deniedKeys.includes(key)) deniedKeys.push(key);
      }
      if ((!requestedKeys || requestedKeys.includes(presentation.key)) &&
          !deniedKeys.includes(presentation.key) &&
          (Object.hasOwn(stateObjects.entries, presentation.key) || missingKeys.includes(presentation.key)) &&
          !Object.hasOwn(entries, presentation.key) && !absentKeys.includes(presentation.key)) {
        deniedKeys.push(presentation.key);
      }
      const requestsWarmUp = !requestedKeys ||
        requestedKeys.includes(SESSION_PLANNER_KEY) || requestedKeys.includes(SESSION_EXERCISE_LIBRARY_KEY);
      const canManageSessionWarmUp = requestsWarmUp && isAppStateDatabaseEnabled() &&
        (await checkWarmUpAccess(actor, accessConfig)).ok;
      return sendJson(res, 200, {
        deniedKeys,
        ...((!requestedKeys || requestedKeys.includes(TRANSFER_ROOM_KEY)) && {
          transferRoomRetry: transferRoomRetryLevel(actor, entries, absentKeys, accessConfig),
        }),
        ...(requestsWarmUp ? { canManageSessionWarmUp } : {}),
        ok: true,
        // A coach projection must never be used to retire a private recovery copy.
        medicalRecoveryRead: { private: Object.hasOwn(entries, MEDICAL_TEAM_KEY) && canActorViewPrivateMedical(actor),
          ...(isAppStateDatabaseEnabled() && Object.hasOwn(entries, MEDICAL_TEAM_KEY) && canActorViewPrivateMedical(actor)
            ? { retryProtocol: "medical-recovery-retry-v1" } : {}) },
        absentKeys,
        entries: Object.hasOwn(entries, SESSION_PLANNER_KEY) ? {
          ...entries,
          [SESSION_PLANNER_KEY]: await encodeSessionStateValue(req, SESSION_PLANNER_KEY, entries[SESSION_PLANNER_KEY]),
        } : entries,
        metadata: filterStateMetadataForEntries(stateObjects.metadata, {
          ...entries, ...Object.fromEntries(absentKeys.filter((key) => stateObjects.metadata[key]?.removed === true).map((key) => [key, ""])),
        }),
        updatedAt: new Date().toISOString(),
      });
    }

    if (req.method !== "POST" && req.method !== "PUT" && req.method !== "PATCH" && req.method !== "DELETE") {
      return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    }

    const body = await parseJsonBody(req, { maxBytes: MAX_APP_STATE_JSON_BODY_BYTES });
    const medicalRetryRoute = new URL(req.url, "http://localhost").searchParams.get("medicalRecoveryRetry") === "1";
    if ((medicalRetryRoute || body?.medicalRetry !== undefined) &&
        (req.method !== "POST" || body?.entries || body?.removed || body?.key !== MEDICAL_TEAM_KEY || !body?.medicalRetry)) {
      return sendJson(res, 400, { ok: false, reason: "Medical recovery requires one versioned copy." });
    }
    if (body?.entries && typeof body.entries === "object" && req.method !== "DELETE") {
      const result = await applyStateEntries(actor, body.entries, body.metadata || body.revisions || {});
      return sendJson(res, result.ok ? 200 : result.status || 400, result);
    }

    const key = sanitizeStateKey(body?.key || new URL(req.url, "http://localhost").searchParams.get("key"));
    if (!key) {
      return sendJson(res, 400, { ok: false, reason: "Missing or invalid state key." });
    }

    const removed = req.method === "DELETE" || body?.removed === true;
    if (removed) {
      const contract = dataSafetyRegistry.requireByKey(key);
      const previousEntry = await readStateObject(key, { fresh: true });
      const clientBaseRevision = getClientBaseRevision(body?.metadata || body, key);
      const authorization = await authorizeStateWrite(actor, key, "", true, {
        previousEntry,
        clientBaseRevision,
      });
      if (!authorization.ok) {
        return sendJson(res, authorization.status || 403, { ok: false, ...authorization });
      }

      const staleWrite = getStaleWriteRejection(
        contract,
        previousEntry,
        authorization,
        clientBaseRevision
      );
      if (staleWrite) {
        return sendJson(res, staleWrite.status, staleWrite);
      }

      const tombstoneEntry = normalizeStateEntry(key, "", actor, true, previousEntry);
      const result = await removeStateObject(key, tombstoneEntry);
      if (!result.ok && result.status !== 404) {
        return sendJson(res, result.status || 400, {
          ok: false,
          currentRevision: result.currentRevision,
          reason: result.reason || "Could not remove central state.",
        });
      }

      return sendJson(res, 200, {
        ok: true,
        key,
        removed: true,
        revision: result.entry?.revision || tombstoneEntry.revision,
      });
    }

    const contract = dataSafetyRegistry.requireByKey(key);
    const previousEntry = await measure("read", () => readStateObject(key, { fresh: true }));
    const clientBaseRevision = getClientBaseRevision(body?.metadata || body, key);
    let sessionChange = null;
    let sessionProtocol = null;
    let sessionIdentity = null;
    let libraryChange = null;
    let setPieceChange = null;
    let setPiecesProtocol = null;
    let delegatedWarmUp = false;
    let incomingValue;
    if (body?.sessionChange !== undefined) {
      if (key !== SESSION_PLANNER_KEY) return sendJson(res, 400, { ok: false, reason: "Date changes are only supported for Sessions." });
      // Authorize before returning any central content or conflict information.
      const access = await measure("authorize", () => authorizeStateWrite(actor, key, previousEntry?.value || '{"sessions":{}}', false, { previousEntry, clientBaseRevision }));
      if (!access.ok) {
        const scoped = await measure("warmUpAccess", () => checkWarmUpAccess(actor));
        if (!scoped.ok) return sendJson(res, scoped.status === 503 ? 503 : access.status || 403, {
          ok: false, reason: scoped.status === 503 ? scoped.reason : access.reason,
        });
        delegatedWarmUp = true;
      }
      if (!isAppStateDatabaseEnabled()) {
        return sendJson(res, 503, { ok: false, code: "SESSION_DATABASE_REQUIRED",
          reason: "Central training storage is not ready. Your local changes are retained for retry." });
      }
      sessionProtocol = await import("../src/modules/session-planner/session-save-protocol.mjs");
      try {
        sessionChange = JSON.parse(await decodeSessionStateValue(key, body.sessionChange));
        sessionProtocol.validateSessionDateChange(sessionChange);
        const state = JSON.parse(previousEntry?.value || '{"sessions":{}}');
        const current = delegatedWarmUp ? sessionProtocol.sessionDateValue(state, sessionChange.date) : null;
        const operation = delegatedWarmUp
          ? warmUpAccess.validateWarmUpTransition(sessionChange.before, sessionChange.after, sessionChange.date, sessionProtocol.sameSessionValue)
          : null;
        if (delegatedWarmUp && !operation) return sendJson(res, 403, warmUpAccess.denial());
        if (isAppStateDatabaseEnabled()) {
          sessionIdentity = operationIdentity(actor, previousEntry || normalizeStateEntry(key, "", actor), sessionChange, sessionProtocol.canonicalSessionValue);
          const receipt = await measure("receiptLookup", () => findSessionReceipt(sessionIdentity));
          if (!receipt.ok) return sendJson(res, receipt.status, { ok: false, reason: receipt.reason });
          if (receipt.found) {
            return sendJson(res, 200, await sessionReceiptResponse(req, receipt.entry, sessionChange, sessionProtocol, receipt.acceptedRevision));
          }
        }
        if (delegatedWarmUp && !warmUpAccess.matchesAuthoritativeWarmUp(current, operation, sessionChange.date)) {
          return sendJson(res, 409, { ok: false, reason: "This Warm Up has changed. Review your local edit.",
            conflicts: ["This Warm Up has changed."], currentRevision: previousEntry?.revision || 0 });
        }
        const merged = sessionProtocol.applySessionDateChange(state, sessionChange);
        if (!merged.ok) return sendJson(res, 409, { ok: false, reason: "This training has conflicting changes. Review your local edit.", conflicts: merged.conflicts, currentRevision: previousEntry?.revision || 0 });
        if (delegatedWarmUp) {
          const result = warmUpAccess.validateWarmUpTransition(current, merged.next, sessionChange.date, sessionProtocol.sameSessionValue, true);
          if (!result || (result.action !== "noop" && (result.action !== operation.action || result.id !== operation.id))) {
            return sendJson(res, 403, warmUpAccess.denial());
          }
        }
        incomingValue = JSON.stringify(merged.state);
      } catch (error) {
        return sendJson(res, error.status || 400, { ok: false, reason: error.message || "Invalid session date change." });
      }
    } else if (body?.libraryChange !== undefined) {
      if (![SESSION_EXERCISE_LIBRARY_KEY, SESSION_EXERCISE_LIBRARY_FOLDERS_KEY].includes(key)) {
        return sendJson(res, 400, { ok: false, reason: "Record changes are only supported for the Exercise Library." });
      }
      const access = await measure("authorize", () => authorizeStateWrite(actor, key, previousEntry?.value || "[]", false, { previousEntry, clientBaseRevision }));
      if (!access.ok) {
        const scoped = key === SESSION_EXERCISE_LIBRARY_KEY
          ? await measure("warmUpAccess", () => checkWarmUpAccess(actor, undefined, key))
          : warmUpAccess.denial();
        if (!scoped.ok) return sendJson(res, scoped.status === 503 ? 503 : access.status || 403, {
          ok: false, reason: scoped.status === 503 ? scoped.reason : access.reason,
        });
        delegatedWarmUp = true;
      }
      if (!isAppStateDatabaseEnabled()) return sendJson(res, 503, { ok: false, reason: "Versioned library storage is unavailable. Local changes were retained." });
      try {
        const protocol = await import("../src/modules/exercise-library/library-save-protocol.mjs");
        libraryChange = body.libraryChange;
        // Older tabs can encounter a newer journal entry. Require the sender
        // itself to understand a merged receipt as well as the original edit.
        if (libraryChange?.fieldMerge === 1 && body.libraryFieldMerge !== 1) {
          libraryChange = { ...libraryChange };
          delete libraryChange.fieldMerge;
        }
        if (libraryChange?.key !== key) throw new Error("Library change key mismatch.");
        if (delegatedWarmUp && !warmUpAccess.validateWarmUpTemplateAdd(libraryChange, actor.id)) {
          return sendJson(res, 403, warmUpAccess.denial());
        }
        const current = previousEntry?.value || "[]";
        const applied = protocol.applyLibraryChange(current, libraryChange);
        if (!applied.ok) return sendJson(res, 409, { ok: false, reason: "This library record has conflicting changes. Your version was retained.", conflicts: applied.conflicts, currentRevision: previousEntry?.revision || 0 });
        if (delegatedWarmUp && !warmUpAccess.validateMergedWarmUpTemplateAdd(
          protocol.libraryRecords(current), protocol.libraryRecords(applied.value), libraryChange.records[0].after, protocol.sameLibraryRecord,
        )) return sendJson(res, 403, warmUpAccess.denial());
        if (applied.unchanged && previousEntry?.revision > 0) return sendJson(res, 200, {
          ok: true, key, value: previousEntry.value, metadata: getStateEntryMetadata(previousEntry), libraryChange: { id: libraryChange.id },
        });
        incomingValue = applied.value;
      } catch (error) {
        return sendJson(res, 400, { ok: false, reason: error.message || "Invalid library change." });
      }
    } else if (body?.setPieceChange !== undefined) {
      if (key !== SET_PIECES_ROOM_KEY) {
        return sendJson(res, 400, { ok: false, reason: "Set-piece changes are only supported for Set Pieces Room." });
      }
      const access = await measure("authorize", () => authorizeStateWrite(
        actor,
        key,
        previousEntry?.value || '{"schemaVersion":4,"activePlayId":"","plays":[],"updatedAt":""}',
        false,
        { previousEntry, clientBaseRevision }
      ));
      if (!access.ok) return sendJson(res, access.status || 403, { ok: false, reason: access.reason });
      setPiecesProtocol = await import("../src/modules/set-pieces-room/set-pieces-save-protocol.mjs");
      try {
        setPieceChange = typeof body.setPieceChange === "string"
          ? JSON.parse(body.setPieceChange)
          : body.setPieceChange;
        const applied = setPiecesProtocol.applySetPiecePlayChange(
          JSON.parse(previousEntry?.value || '{"schemaVersion":4,"activePlayId":"","plays":[],"updatedAt":""}'),
          setPieceChange
        );
        if (!applied.ok) {
          return sendJson(res, 409, {
            ok: false,
            reason: "This set piece has conflicting team changes. Review your local edit.",
            conflicts: applied.conflicts,
            currentRevision: previousEntry?.revision || 0,
          });
        }
        incomingValue = JSON.stringify(applied.state);
      } catch (error) {
        return sendJson(res, 400, { ok: false, reason: error.message || "Invalid Set Pieces change." });
      }
    } else {
      incomingValue = key === SESSION_PLANNER_KEY ? await decodeSessionStateValue(key, body?.value) : body?.value;
    }
    const accessFor = key === presentation.key ? presentation.resolveAccess(actor) : undefined;
    const authorization = delegatedWarmUp ? { ok: true, value: incomingValue, merged: true }
      : await measure("authorize", () => authorizeStateWrite(actor, key, incomingValue, false, {
        previousEntry,
        clientBaseRevision,
        libraryChange,
        accessFor,
      }));
    if (!authorization.ok) {
      return sendJson(res, authorization.status || 403, { ok: false, ...authorization });
    }

    // A recovery retry cannot use legacy whole-state merging. The existing DB
    // compare-and-set below also protects the race after this authorized read.
    const medicalRetry = checkMedicalRecoveryRetry({ request: body?.medicalRetry, key, clientBaseRevision,
      previousEntry, databaseEnabled: isAppStateDatabaseEnabled() });
    if (!medicalRetry.ok) return sendJson(res, medicalRetry.status, medicalRetry);

    // The date protocol has already performed a three-way merge against fresh server content.
    // Legacy timestamp heuristics must not silently undo an explicitly reviewed change.
    if (sessionChange || libraryChange) authorization.value = incomingValue;
    if (libraryChange) authorization.merged = true;
    if (setPieceChange) {
      authorization.value = incomingValue;
      authorization.merged = true;
    }

    const contentSafety = validateCentralStateContent(key, authorization.value, contract);
    if (!contentSafety.ok) {
      return sendJson(res, contentSafety.status || 400, contentSafety);
    }

    const staleWrite = libraryChange ? null : getStaleWriteRejection(
      contract,
      previousEntry,
      authorization,
      clientBaseRevision
    );
    if (staleWrite) {
      return sendJson(res, staleWrite.status, staleWrite);
    }

    const entry = normalizeStateEntry(key, authorization.value, actor, false, previousEntry);
    const visibleEntry = await projectWriteEntry(actor, entry, accessFor);
    if (!visibleEntry) return sendJson(res, 503, { ok: false, reason: homeTaskPolicyUnavailable });
    // Verify the reply fits before committing, not after a durable write has succeeded.
    const responseValue = sessionChange || setPieceChange
      ? undefined
      : await measure("receipt", () => encodeSessionStateValue(req, key, visibleEntry.value));
    const dateReceipt = sessionChange ? {
      id: sessionChange.id, date: sessionChange.date,
      value: sessionProtocol.sessionDateValue(JSON.parse(entry.value), sessionChange.date),
    } : undefined;
    const encodedReceipt = dateReceipt ? await measure("receipt", () => encodeSessionStateValue(req, key, JSON.stringify(dateReceipt))) : undefined;
    let sessionOperation = null;
    if (sessionIdentity) {
      const eventId = sessionEventId(sessionIdentity);
      const before = sessionProtocol.sessionDateValue(JSON.parse(previousEntry?.value || "{}"), sessionChange.date).session;
      const after = dateReceipt.value.session;
      const history = sessionProtocol.sameSessionValue(before, after) ? null
        : { ...createSessionHistoryEntry(actor, sessionChange.date, before, after), id: `${eventId}-history` };
      sessionOperation = { identity: sessionIdentity, effects: {
        schema: "session-save-effects-v1",
        audit: { ...normalizeAuditEntry(actor, dataSafetyWriteEvent(previousEntry, entry, authorization.merged)), id: `${eventId}-audit` },
        history,
        activity: history ? { ...normalizeAuditEntry(actor, { action: "session.updated", summary: "Updated Session Planner",
          details: { sessions: [{ date: history.date, action: history.action, beforeBlockCount: history.beforeBlockCount, afterBlockCount: history.afterBlockCount }] } }), id: `${eventId}-activity` } : null,
      } };
    }
    const setPieceReceipt = setPieceChange ? {
      id: setPieceChange.id,
      playId: setPieceChange.playId,
      value: setPiecesProtocol.setPiecePlayValue(JSON.parse(entry.value), setPieceChange.playId),
    } : undefined;
    const result = await measure("state", () => writeStateObject(entry, measure, sessionOperation));
    if (!result.ok) {
      return sendJson(res, result.status || 400, {
        ok: false,
        currentRevision: key === presentation.key ? undefined : result.currentRevision,
        reason: result.reason || "Could not sync central state.",
      });
    }
    const persistedEntry = result.entry || entry;
    if (result.duplicate) {
      return sendJson(res, 200, await sessionReceiptResponse(req, persistedEntry, sessionChange, sessionProtocol, result.acceptedRevision));
    }

    if (!sessionOperation) await measure("audit", () => appendDataSafetyWriteAudit(actor, previousEntry, persistedEntry, authorization.merged));

    if (key === PLATFORM_APPEARANCE_KEY) {
      await appendPlatformAppearanceAudit(actor, previousEntry, authorization.value);
    }

    if (key === SESSION_PLANNER_KEY && !sessionOperation) {
      const historyEntries = await measure("history", () => appendSessionPlannerHistory(actor, previousEntry?.value || "", authorization.value));
      if (historyEntries.length) {
        await measure("activity", () => appendAuditLog(actor, {
          action: "session.updated",
          summary: "Updated Session Planner",
          details: {
            sessions: historyEntries.map((historyEntry) => ({
              date: historyEntry.date,
              action: historyEntry.action,
              beforeBlockCount: historyEntry.beforeBlockCount,
              afterBlockCount: historyEntry.afterBlockCount,
            })),
          },
        }));
      }
    }

    if (key === WORKSPACE_HUB_KEY) {
      const changedAccess = summarizeWorkspaceAccessChanges(previousEntry?.value || "", authorization.value);
      if (changedAccess.length) {
        await appendAuditLog(actor, {
          action: "access.updated",
          summary: "Updated workspace access permissions",
          details: {
            changedAccess,
          },
        });
      }
    }

    if (key === MEDICAL_TEAM_KEY) {
      await appendMedicalStateAudit(actor, authorization.value);
    }

    if (key === TRANSFER_ROOM_KEY) {
      await appendTransferRoomStateAudit(actor, authorization.value);
    }

    return sendJson(res, 200, {
      ok: true,
      key: persistedEntry.key,
      updatedAt: persistedEntry.updatedAt,
      updatedBy: visibleEntry.updatedBy,
      revision: persistedEntry.revision,
      organizationId: persistedEntry.organizationId,
      moduleId: persistedEntry.moduleId,
      value: responseValue,
      ...(medicalRetry.id ? { medicalRetry: { id: medicalRetry.id, protocol: "medical-recovery-retry-v1" } } : {}),
      ...(libraryChange ? { libraryChange: { id: libraryChange.id } } : {}),
      ...(dateReceipt ? { sessionChange: encodedReceipt } : {}),
      ...(setPieceReceipt ? { setPieceChange: setPieceReceipt } : {}),
      // Hash the same approved Schedule snapshot that was encoded for the Squad receipt.
      metadata: getStateEntryMetadata(key === PLAYER_PROFILES_KEY
        ? { ...persistedEntry, value: visibleEntry.value, hash: visibleEntry.hash }
        : await projectWriteEntry(actor, persistedEntry, accessFor)),
      merged: Boolean(authorization.merged),
    });
  } catch (error) {
    if (error?.code === "SESSION_TRANSPORT") {
      return sendJson(res, error.status || 400, { ok: false, reason: error.message });
    }
    if (error?.code === "BODY_TOO_LARGE") {
      return sendJson(res, 413, { ok: false, reason: error.message || "Request body is too large." });
    }
    return sendJson(res, 500, { ok: false, reason: error?.message || "Central state API failed." });
  }
};
