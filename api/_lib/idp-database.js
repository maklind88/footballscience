const { parseJsonBody, sendJson } = require("./supabase-admin.js");
const {
  MAX_BODY_BYTES,
  asLimit,
  actorScope,
  buildTeamParams,
  insertRow,
  normalizeNote,
  normalizeText,
  normalizeUuid,
  patchRows,
  selectRows,
} = require("./idp-database-core.js");
const { enrichClipBankItems } = require("./idp-clip-bank-metadata.js");
const { saveClipBankPrinciples, saveClipBankClassification } = require("./idp-clip-bank-edit.js");
const { gameModelActionMetadata } = require("./idp-game-model-action.js");
const { clipsShareIdpMoment } = require("./idp-clip-bank-moments.js");
const { handleIdpPlayerPublication } = require("./idp-player-publication.js");
const { handleIdpPlayerSharing } = require("./idp-player-sharing.js");
const { leadershipDashboard, saveLeadershipGoal } = require("./idp-leadership.js");
const { handleIdpPlayerHistory } = require("./idp-player-history.js");
const { archiveFields, handleIdpArchive } = require("./idp-archive.js");
const { handleStaffFeedbackVideo, handleProfileFeedback } = require("./idp-staff-feedback-video.js");
const { handleIdpProfileConversation } = require("./idp-profile-conversation.js");
const { readStaffPlayerGoalAttempts, validateGoalAttemptTracking } = require("./idp-goal-attempts.js");

const IDP_SCHEMA = "footballscience-idp-v1";
const CATEGORIES = new Set(["Technical", "Tactical", "Physical", "Psychological", "Leadership"]);
const FOCUS_STATUSES = new Set(["Draft", "Active", "Needs Evidence", "Ready For Review", "Reviewed", "Completed", "Archived"]);
const CLIP_STATUSES = new Set(["New", "Reviewed", "Linked To Focus", "Marked As Evidence", "Archived", "Hidden"]);
const INTERVENTION_STATUSES = new Set(["draft", "active", "review", "completed", "archived"]);
const PITCH_MODES = new Set(["full", "half", "final-third", "box", "full-wide", "attacking-half", "defending-half", "goalkeeper"]);
const GOAL_ROLES = new Set(["primary", "supporting", "leadership"]);
const GOAL_METRIC_TYPES = new Set(["observation", "count", "percentage", "rating", "time", "distance", "custom"]);
const GOAL_CADENCES = new Set(["daily", "weekly", "biweekly", "monthly", "review"]);
const GOAL_STATUSES = new Set(["draft", "active", "at_risk", "achieved", "paused", "archived"]);
const EVIDENCE_TYPES = new Set([
  "Video Clip",
  "Coach Note",
  "Training Observation",
  "Match Observation",
  "Performance Note",
  "Medical Note",
  "Leadership Note",
  "Player Reflection",
  "Review Meeting",
]);
const SYNC_TABLES = Object.freeze([
  { table: "idp_profiles", column: "updated_at" },
  { table: "idp_development_areas", column: "updated_at" },
  { table: "idp_focuses", column: "updated_at" },
  { table: "idp_clip_bank_items", column: "updated_at" },
  { table: "idp_evidence", column: "updated_at" },
  { table: "idp_reviews", column: "updated_at" },
  { table: "idp_next_actions", column: "updated_at" },
  { table: "idp_milestones", column: "created_at" },
  { table: "idp_staff_ownership", column: "updated_at" },
  { table: "idp_development_interventions", column: "updated_at" },
  { table: "idp_development_goals", column: "updated_at" },
  { table: "idp_goal_checkins", column: "updated_at" },
]);
const OPTIONAL_MIGRATION_TABLES = new Set(["idp_development_interventions", "idp_development_goals", "idp_goal_checkins"]);

function isMissingOptionalTable(table, result) {
  if (!OPTIONAL_MIGRATION_TABLES.has(table) || result?.ok) return false;
  const haystack = `${result?.reason || ""} ${JSON.stringify(result?.payload || {})}`.toLowerCase();
  const tableName = String(table || "").toLowerCase();
  const looksLikeMissingRelation = haystack.includes("schema cache")
    || haystack.includes("could not find the table")
    || haystack.includes("does not exist")
    || haystack.includes("42p01")
    || haystack.includes("pgrst205");
  return haystack.includes(tableName) && looksLikeMissingRelation;
}

function rowList(result) {
  return result.ok && Array.isArray(result.payload) ? result.payload : [];
}

function normalizeCategory(value) {
  const category = normalizeText(value, 40);
  return CATEGORIES.has(category) ? category : "Tactical";
}

function normalizeFocusStatus(value, fallback = "Active") {
  const status = normalizeText(value, 60);
  return FOCUS_STATUSES.has(status) ? status : fallback;
}

function normalizeClipStatus(value, fallback = "Reviewed") {
  const status = normalizeText(value, 80);
  return CLIP_STATUSES.has(status) ? status : fallback;
}

function normalizeFocusLevel(value) {
  const level = normalizeText(value, 40).toLowerCase();
  return ["main", "secondary", "personal"].includes(level) ? level : "main";
}

function normalizeEvidenceType(value, fallback = "Coach Note") {
  const type = normalizeText(value, 80);
  return EVIDENCE_TYPES.has(type) ? type : fallback;
}

function normalizeInterventionStatus(value, fallback = "active") {
  const status = normalizeText(value, 40).toLowerCase();
  return INTERVENTION_STATUSES.has(status) ? status : fallback;
}

function normalizePitchMode(value, fallback = "half") {
  const mode = normalizeText(value, 40).toLowerCase();
  return PITCH_MODES.has(mode) ? mode : fallback;
}

function normalizeGoalRole(value, fallback = "supporting") {
  const role = normalizeText(value, 40).toLowerCase();
  return GOAL_ROLES.has(role) ? role : fallback;
}

function normalizeGoalMetricType(value, fallback = "observation") {
  const metricType = normalizeText(value, 40).toLowerCase();
  return GOAL_METRIC_TYPES.has(metricType) ? metricType : fallback;
}

function normalizeGoalCadence(value, fallback = "weekly") {
  const cadence = normalizeText(value, 40).toLowerCase();
  return GOAL_CADENCES.has(cadence) ? cadence : fallback;
}

function normalizeGoalStatus(value, fallback = "active") {
  const status = normalizeText(value, 40).toLowerCase();
  return GOAL_STATUSES.has(status) ? status : fallback;
}

function normalizeRowVersion(value) {
  const version = Number(value);
  return Number.isInteger(version) && version > 0 ? version : 0;
}

function normalizeOptionalNumeric(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number * 100) / 100 : null;
}

function normalizeConfidence(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return Math.min(5, Math.max(1, Math.round(number)));
}

function normalizeTextList(value, maxItems = 6, maxLength = 160) {
  const source = Array.isArray(value) ? value : String(value || "").split(/[\n,]+/);
  return source.map((item) => normalizeText(item, maxLength)).filter(Boolean).slice(0, maxItems);
}

function clampPercent(value, fallback = 50) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(100, Math.max(0, Math.round(number * 10) / 10));
}

function normalizeBoardLabel(value, maxLength = 120) {
  return normalizeText(value, maxLength);
}

function normalizeBoardPoints(value = {}, fallback = { x: 50, y: 50 }) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    x: clampPercent(source.x, fallback.x),
    y: clampPercent(source.y, fallback.y),
  };
}

function normalizeBoardArray(value, limit, mapper) {
  return Array.isArray(value)
    ? value.slice(0, limit).map(mapper).filter(Boolean)
    : [];
}

function normalizeBoardLineWidth(value, fallback = 2.5) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(6, Math.max(.25, number)) : fallback;
}

function normalizeBoardColor(value, fallback = "#38bdf8") {
  const color = normalizeText(value, 20);
  return /^#[0-9a-f]{6}$/i.test(color) ? color : fallback;
}

function normalizeBoardLineStyle(value, fallback = "dashed") {
  const style = normalizeBoardLabel(value, 20).toLowerCase();
  return ["solid", "dashed", "dotted"].includes(style) ? style : fallback;
}

function normalizeBoardArrowType(value, fallback = "run") {
  const type = normalizeBoardLabel(value, 20).toLowerCase();
  return ["arrow", "pass", "run", "line", "curve"].includes(type) ? type : fallback;
}

function normalizeTacticalElementType(value, fallback = "blue-player") {
  const type = normalizeBoardLabel(value, 40).toLowerCase();
  return [
    "blue-player",
    "red-player",
    "neutral-player",
    "coach",
    "ball",
    "cone",
    "mini-goal",
    "big-goal",
    "mannequin",
    "pole",
    "gate",
    "dashed-line",
    "zone",
    "dashed-zone",
    "ellipse",
    "arrow",
    "pass",
    "run",
    "line",
    "curve",
    "freehand",
    "text",
  ].includes(type) ? type : fallback;
}

function normalizeTacticalPlayerBadge(value) {
  return normalizeBoardLabel(value, 8).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 2);
}

// A metre on a 12 m board is 8.333… percent. Only round display labels.
function tacticalPercent(value, fallback = 50) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : fallback;
}

function normalizeTacticalElement(value = {}, index = 0) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const type = normalizeTacticalElementType(value.type);
  const points = normalizeBoardArray(value.points, 200, (point = {}) => ({
    x: tacticalPercent(point.x, 50),
    y: tacticalPercent(point.y, 50),
  }));
  return {
    id: normalizeBoardLabel(value.id || `tactical-${index + 1}`, 120),
    type,
    x: tacticalPercent(value.x, 50),
    y: tacticalPercent(value.y, 50),
    x2: value.x2 === null || value.x2 === undefined ? null : tacticalPercent(value.x2, 50),
    y2: value.y2 === null || value.y2 === undefined ? null : tacticalPercent(value.y2, 50),
    controlX: value.controlX === null || value.controlX === undefined ? null : tacticalPercent(value.controlX, 50),
    controlY: value.controlY === null || value.controlY === undefined ? null : tacticalPercent(value.controlY, 50),
    label: normalizeBoardLabel(value.label, 180),
    playerNumber: normalizeTacticalPlayerBadge(value.playerNumber || value.player_number) || null,
    color: normalizeBoardColor(value.color, "#111827"),
    lineWidth: normalizeBoardLineWidth(value.lineWidth || value.line_width, 1.1),
    lineStyle: normalizeBoardLineStyle(value.lineStyle || value.line_style, "solid"),
    size: Math.min(1.65, Math.max(0.75, Number(value.size) || 1)),
    rotation: Number.isFinite(Number(value.rotation)) ? Math.round(((Number(value.rotation) % 360) + 360) % 360) : 0,
    points,
  };
}

function normalizeTacticalElements(values = [], limit = 250) {
  return normalizeBoardArray(values, limit, normalizeTacticalElement);
}

function normalizeTacticalFrame(value = {}, index = 0) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return {
    id: normalizeBoardLabel(value.id || `tactical-frame-${index + 1}`, 120),
    label: normalizeBoardLabel(value.label || `Frame ${index + 1}`, 80),
    elements: normalizeTacticalElements(value.elements, 250),
  };
}

function normalizeTacticalFrames(values = []) {
  return normalizeBoardArray(values, 8, normalizeTacticalFrame);
}

function normalizeTacticalActiveFrameId(value = "", frames = []) {
  const activeFrameId = normalizeBoardLabel(value, 120);
  return frames.some((frame) => frame.id === activeFrameId) ? activeFrameId : frames[0]?.id || "";
}

// Older editors send the drawing without its measured area. Keep the saved
// dimensions in that case and only carry the two validated spans in metres.
async function boardAreaFields(value, previous) {
  if (value === undefined && previous === undefined) return {};
  const { trainingArea } = await import("../../src/modules/tactical-board/training-area.mjs");
  const area = trainingArea(value) || trainingArea(previous);
  return area ? { trainingArea: area } : {};
}

async function interventionForRead(row) {
  if (row.board_state?.trainingArea === undefined) return row;
  const { trainingArea, ...drawing } = row.board_state;
  return { ...row, board_state: { ...drawing, ...await boardAreaFields(trainingArea) } };
}

async function normalizeBoardState(value = {}, previousArea) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const player = normalizeBoardPoints(source.player, { x: 50, y: 70 });
  const tacticalFrames = normalizeTacticalFrames(source.tacticalFrames || source.tactical_frames);
  const tacticalActiveFrameId = normalizeTacticalActiveFrameId(source.tacticalActiveFrameId || source.tactical_active_frame_id, tacticalFrames);
  const activeTacticalFrame = tacticalFrames.find((frame) => frame.id === tacticalActiveFrameId) || tacticalFrames[0] || null;
  const tacticalElements = normalizeTacticalElements(
    source.tacticalElements || source.tactical_elements || activeTacticalFrame?.elements || []
  );
  return {
    schema: normalizeBoardLabel(source.schema || "idp-player-board-v1", 80),
    player,
    ...await boardAreaFields(source.trainingArea, previousArea),
    tacticalPitchMode: normalizePitchMode(source.tacticalPitchMode || source.tactical_pitch_mode || source.pitchMode || source.pitch_mode, "full"),
    tacticalActiveFrameId,
    tacticalFrames: tacticalFrames.length
      ? tacticalFrames.map((frame) => ({
        ...frame,
        elements: frame.id === tacticalActiveFrameId ? tacticalElements : frame.elements,
      }))
      : [],
    tacticalElements,
    visualImage: normalizeText(source.visualImage || source.visual_image, 4000),
    referencePlayers: normalizeBoardArray(source.referencePlayers, 6, (item = {}, index) => ({
      id: normalizeBoardLabel(item.id || `ref-${index + 1}`, 80),
      label: normalizeBoardLabel(item.label || "REF", 24) || "REF",
      x: clampPercent(item.x, 50),
      y: clampPercent(item.y, 45),
    })),
    cones: normalizeBoardArray(source.cones, 12, (item = {}, index) => ({
      id: normalizeBoardLabel(item.id || `cone-${index + 1}`, 80),
      x: clampPercent(item.x, 50),
      y: clampPercent(item.y, 50),
    })),
    zones: normalizeBoardArray(source.zones, 6, (item = {}, index) => ({
      id: normalizeBoardLabel(item.id || `zone-${index + 1}`, 80),
      label: normalizeBoardLabel(item.label || "Development zone", 80),
      x: clampPercent(item.x, 36),
      y: clampPercent(item.y, 34),
      width: Math.min(80, Math.max(8, clampPercent(item.width, 28))),
      height: Math.min(80, Math.max(8, clampPercent(item.height, 22))),
    })),
    arrows: normalizeBoardArray(source.arrows, 8, (item = {}, index) => {
      const type = normalizeBoardArrowType(item.type, "run");
      return {
        id: normalizeBoardLabel(item.id || `arrow-${index + 1}`, 80),
        type,
        label: normalizeBoardLabel(item.label || "Movement", 80),
        color: normalizeBoardColor(item.color, type === "pass" ? "#fbbf24" : "#38bdf8"),
        lineStyle: normalizeBoardLineStyle(item.lineStyle || item.line_style, type === "pass" ? "dotted" : type === "run" ? "dashed" : "solid"),
        lineWidth: normalizeBoardLineWidth(item.lineWidth || item.line_width, 2.5),
        from: normalizeBoardPoints(item.from, { x: 45, y: 70 }),
        to: normalizeBoardPoints(item.to, { x: 60, y: 44 }),
      };
    }),
    notes: normalizeBoardArray(source.notes, 6, (item = {}, index) => ({
      id: normalizeBoardLabel(item.id || `note-${index + 1}`, 80),
      text: normalizeNote(item.text, 220),
      x: clampPercent(item.x, 12),
      y: clampPercent(item.y, 14),
    })).filter((item) => item.text),
    frames: normalizeBoardArray(source.frames, 8, (item = {}, index) => ({
      id: normalizeBoardLabel(item.id || `frame-${index + 1}`, 80),
      label: normalizeBoardLabel(item.label || `Frame ${index + 1}`, 80),
    })),
    linkedClipIds: normalizeBoardArray(source.linkedClipIds, 12, (item) => normalizeText(item, 160)).filter(Boolean),
  };
}

function boardStateSummary(boardState = {}) {
  return {
    tacticalObjects: Array.isArray(boardState.tacticalElements) ? boardState.tacticalElements.length : 0,
    zones: Array.isArray(boardState.zones) ? boardState.zones.length : 0,
    arrows: Array.isArray(boardState.arrows) ? boardState.arrows.length : 0,
    notes: Array.isArray(boardState.notes) ? boardState.notes.length : 0,
    frames: Array.isArray(boardState.frames) ? boardState.frames.length : 0,
    linkedClips: Array.isArray(boardState.linkedClipIds) ? boardState.linkedClipIds.length : 0,
  };
}

function interventionAuditSummary(row = {}) {
  return {
    title: normalizeText(row.title, 180),
    status: normalizeText(row.status, 40),
    pitch_mode: normalizeText(row.pitch_mode, 40),
    focus_id: normalizeText(row.focus_id, 80),
    goal_id: normalizeText(row.goal_id, 80),
    board: boardStateSummary(row.board_state || {}),
  };
}

function goalAuditSummary(row = {}) {
  return {
    title: normalizeText(row.title, 180),
    status: normalizeText(row.status, 40),
    goal_role: normalizeText(row.goal_role, 40),
    category: normalizeText(row.category, 40),
    metric_label: normalizeText(row.metric_label, 160),
    current_value: row.current_value ?? null,
    target_value: row.target_value ?? null,
    player_tracks_attempts: row.player_tracks_attempts === true,
    due_on: normalizeText(row.due_on, 40),
  };
}

function clipBankAuditSummary(row = {}) {
  return {
    status: normalizeText(row.status, 80),
    player_id: normalizeText(row.player_id, 160),
    clip_instance_id: normalizeText(row.clip_instance_id, 80),
    linked_focus_id: normalizeText(row.linked_focus_id, 80),
    source_module: normalizeText(row.source_module, 80),
  };
}

function focusAuditSummary(row = {}) {
  return {
    title: normalizeText(row.title, 180),
    status: normalizeText(row.status, 40),
    evidence_status: normalizeText(row.evidence_status, 80),
    category: normalizeText(row.category, 40),
    owner_id: normalizeText(row.owner_id, 160),
    review_date: normalizeText(row.review_date, 40),
  };
}

async function insertAuditEvent(scope, event = {}) {
  return insertRow("idp_audit_events", {
    organization_id: scope.organizationId,
    team_id: scope.teamId,
    player_id: normalizeText(event.playerId || event.player_id, 160) || null,
    action: normalizeText(event.action, 120),
    entity_type: normalizeText(event.entityType || event.entity_type, 80),
    entity_id: normalizeUuid(event.entityId || event.entity_id) || null,
    actor_id: scope.actorId,
    changed_fields: Array.isArray(event.changedFields) ? event.changedFields.map((item) => normalizeText(item, 80)).filter(Boolean) : [],
    before_summary: event.beforeSummary || null,
    after_summary: event.afterSummary || null,
    metadata: event.metadata && typeof event.metadata === "object" && !Array.isArray(event.metadata) ? event.metadata : {},
  });
}

function dateOrNull(value) {
  const text = normalizeText(value, 24);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
}

function idFilter(ids = []) {
  return `in.(${ids.filter(Boolean).join(",")})`;
}

function dashboardStatus(profile = {}, focus = null, clipCount = 0) {
  if (!focus) return "No Active Focus";
  if (clipCount > 0) return "New Clips To Review";
  if (focus.status === "Needs Evidence" || focus.evidence_status === "Needs Evidence") return "Needs Evidence";
  if (focus.review_date && new Date(`${focus.review_date}T00:00:00Z`) < new Date()) return "Review Due";
  if (focus.status === "Completed") return "Completed";
  return profile.status === "watch" ? "Needs Evidence" : "On Track";
}

function buildNextAction(profile = {}, focus = null, explicitAction = null, clipCount = 0) {
  if (explicitAction?.title) return explicitAction.title;
  if (!focus) return "Create current focus";
  if (clipCount > 0) return "Review clip bank";
  if (focus.evidence_status === "Needs Evidence") return "Add evidence";
  if (focus.status === "Ready For Review") return "Complete review";
  if (focus.review_date) return "Review focus";
  return profile.next_review_on ? "Prepare next review" : "Set review date";
}

// Profile notes and guided meetings are restricted to the verified coaching endpoint.
// Keep their content out of bulk reads, general workspace responses and owner updates.
const workspaceProfileFields = [
  "id", "organization_id", "club_id", "team_id", "season_id", "player_id", "squad_player_id", "roster_membership_id",
  "position_label", "role_label", "primary_owner_id", "secondary_staff_ids", "strengths", "super_strengths",
  "leadership_profile", "status", "last_review_on", "next_review_on", "row_version", "created_by", "updated_by",
  "deleted_by", "deleted_at", "created_at", "updated_at",
];
const workspaceProfileSelect = workspaceProfileFields.join(",");

function workspaceProfile(row) {
  if (!row) return null;
  return Object.fromEntries(workspaceProfileFields.filter((key) => Object.hasOwn(row, key)).map((key) => [key, row[key]]));
}

async function listByPlayer(table, scope, playerId, options = {}) {
  const params = buildTeamParams(scope);
  params.set("select", table === "idp_profiles" ? workspaceProfileSelect : "*");
  params.set("player_id", `eq.${playerId}`);
  if (options.notDeleted !== false) params.set("deleted_at", "is.null");
  if (options.status) params.set("status", options.status);
  params.set("order", options.order || "created_at.desc");
  params.set("limit", String(asLimit(options.limit, 100)));
  const result = await selectRows(table, params);
  if (isMissingOptionalTable(table, result)) return { ok: true, payload: [] };
  return result;
}

async function latestTimestampForTable(scope, playerId, tableConfig) {
  const params = buildTeamParams(scope);
  params.set("select", tableConfig.column);
  if (playerId) params.set("player_id", `eq.${playerId}`);
  params.set("order", `${tableConfig.column}.desc`);
  params.set("limit", "1");
  const result = await selectRows(tableConfig.table, params);
  if (isMissingOptionalTable(tableConfig.table, result)) return { ok: true, payload: "" };
  if (!result.ok) return result;
  return { ok: true, payload: normalizeText(result.payload?.[0]?.[tableConfig.column], 80) };
}

async function buildSyncMeta(scope, playerId = "") {
  const safePlayerId = normalizeText(playerId, 160);
  const results = await Promise.all(SYNC_TABLES.map((tableConfig) => latestTimestampForTable(scope, safePlayerId, tableConfig)));
  const failed = results.find((result) => !result.ok);
  if (failed) return failed;
  const updatedAt = results
    .map((result) => normalizeText(result.payload, 80))
    .filter(Boolean)
    .sort()
    .pop() || "";
  return {
    ok: true,
    payload: {
      scope: {
        organizationId: scope.organizationId,
        teamId: scope.teamId,
      },
      playerId: safePlayerId,
      updatedAt,
      revision: updatedAt,
    },
  };
}

async function listDashboard(query, actor) {
  const scope = actorScope(actor);
  const sync = await buildSyncMeta(scope);
  if (!sync.ok) return sync;
  const profileParams = buildTeamParams(scope);
  profileParams.set("select", workspaceProfileSelect);
  profileParams.set("deleted_at", "is.null");
  profileParams.set("order", "updated_at.desc");
  profileParams.set("limit", String(asLimit(query.limit, 80)));
  const profiles = await selectRows("idp_profiles", profileParams);
  if (!profiles.ok) return profiles;
  const playerIds = profiles.payload.map((profile) => profile.player_id).filter(Boolean);
  if (!playerIds.length) return { ok: true, payload: { schema: IDP_SCHEMA, players: [], sync: sync.payload } };

  const scopedChildParams = (table, order = "updated_at.desc") => {
    const params = buildTeamParams(scope);
    params.set("select", "*");
    params.set("player_id", idFilter(playerIds));
    params.set("deleted_at", "is.null");
    params.set("order", order);
    return [table, params];
  };
  const [focuses, clips, actions, evidence] = await Promise.all([
    selectRows(...scopedChildParams("idp_focuses")),
    selectRows(...scopedChildParams("idp_clip_bank_items", "created_at.desc")),
    selectRows(...scopedChildParams("idp_next_actions", "created_at.desc")),
    selectRows(...scopedChildParams("idp_evidence", "created_at.desc")),
  ]);
  const activeFocusByPlayer = new Map();
  for (const focus of rowList(focuses)) {
    if (!["Active", "Needs Evidence", "Ready For Review", "Reviewed"].includes(focus.status)) continue;
    const current = activeFocusByPlayer.get(focus.player_id);
    const levels = { main: 0, secondary: 1, personal: 2 };
    if (!current || (levels[focus.focus_level || "main"] ?? 3) < (levels[current.focus_level || "main"] ?? 3)) {
      activeFocusByPlayer.set(focus.player_id, focus);
    }
  }
  const countByPlayer = (rows, predicate = () => true) => rows.reduce((map, row) => {
    if (predicate(row)) map.set(row.player_id, (map.get(row.player_id) || 0) + 1);
    return map;
  }, new Map());
  const clipCounts = countByPlayer(rowList(clips), (clip) => clip.status === "New");
  const evidenceCounts = countByPlayer(rowList(evidence));
  const actionByPlayer = new Map(rowList(actions).filter((action) => action.status === "open").map((action) => [action.player_id, action]));
  const players = profiles.payload.map((profile) => {
    const focus = activeFocusByPlayer.get(profile.player_id) || null;
    const newClipCount = clipCounts.get(profile.player_id) || 0;
    return {
      profile: workspaceProfile(profile),
      focus,
      evidenceCount: evidenceCounts.get(profile.player_id) || 0,
      newClipCount,
      nextAction: buildNextAction(profile, focus, actionByPlayer.get(profile.player_id), newClipCount),
      overallStatus: dashboardStatus(profile, focus, newClipCount),
    };
  });
  const leadership = await leadershipDashboard(actor, players);
  return { ok: true, payload: { schema: IDP_SCHEMA, players, sync: sync.payload, ...leadership } };
}

async function getPlayerDevelopment(query, actor) {
  const scope = actorScope(actor);
  const playerId = normalizeText(query.playerId || query.player_id, 160);
  if (!playerId) return { ok: false, status: 400, reason: "playerId is required." };
  const sync = await buildSyncMeta(scope, playerId);
  if (!sync.ok) return sync;
  const [profiles, focuses, clipBank, evidence, reviews, actions, milestones, ownership, interventions, goals, goalCheckins] = await Promise.all([
    listByPlayer("idp_profiles", scope, playerId, { limit: 1, order: "updated_at.desc" }),
    listByPlayer("idp_focuses", scope, playerId, { limit: 50, order: "updated_at.desc" }),
    listByPlayer("idp_clip_bank_items", scope, playerId, { limit: 120, order: "created_at.desc" }),
    listByPlayer("idp_evidence", scope, playerId, { limit: 120, order: "created_at.desc" }),
    listByPlayer("idp_reviews", scope, playerId, { limit: 80, order: "created_at.desc" }),
    listByPlayer("idp_next_actions", scope, playerId, { limit: 40, order: "created_at.desc" }),
    listByPlayer("idp_milestones", scope, playerId, { notDeleted: false, limit: 80, order: "occurred_on.desc,created_at.desc" }),
    listByPlayer("idp_staff_ownership", scope, playerId, { limit: 60, order: "created_at.desc" }),
    listByPlayer("idp_development_interventions", scope, playerId, { limit: 60, order: "updated_at.desc" }),
    listByPlayer("idp_development_goals", scope, playerId, { limit: 80, order: "updated_at.desc" }),
    listByPlayer("idp_goal_checkins", scope, playerId, { limit: 120, order: "checkin_on.desc,created_at.desc" }),
  ]);
  const failed = [profiles, focuses, clipBank, evidence, reviews, actions, milestones, ownership, interventions, goals, goalCheckins].find((result) => !result.ok);
  if (failed) return failed;
  const [enrichedClipBank, playerGoalAttempts] = await Promise.all([
    enrichClipBankItems(clipBank.payload, scope),
    goals.payload.some((goal) => goal.player_tracks_attempts === true) ? readStaffPlayerGoalAttempts(actor, playerId) : [],
  ]);
  return {
    ok: true,
    payload: {
      schema: IDP_SCHEMA,
      profile: workspaceProfile(profiles.payload[0]),
      focuses: focuses.payload,
      clipBank: enrichedClipBank,
      evidence: evidence.payload,
      reviews: reviews.payload,
      nextActions: actions.payload,
      milestones: milestones.payload,
      ownership: ownership.payload,
      interventions: await Promise.all(interventions.payload.map(interventionForRead)),
      goals: goals.payload,
      goalCheckins: goalCheckins.payload,
      ...(playerGoalAttempts.length ? { playerGoalAttempts } : {}),
      sync: sync.payload,
    },
  };
}

async function getSyncStatus(query, actor) {
  const scope = actorScope(actor);
  const sync = await buildSyncMeta(scope, query.playerId || query.player_id || "");
  return sync.ok ? { ok: true, payload: { schema: IDP_SCHEMA, sync: sync.payload } } : sync;
}

async function ensureProfile(scope, playerId, payload = {}) {
  const existing = await listByPlayer("idp_profiles", scope, playerId, { limit: 1 });
  if (!existing.ok) return existing;
  if (existing.payload[0]) return { ok: true, payload: existing.payload[0] };
  const result = await insertRow("idp_profiles", {
    organization_id: scope.organizationId,
    club_id: scope.clubId,
    team_id: scope.teamId,
    player_id: playerId,
    position_label: normalizeText(payload.positionLabel || payload.position_label, 80) || null,
    role_label: normalizeText(payload.roleLabel || payload.role_label, 120) || null,
    primary_owner_id: normalizeText(payload.ownerId || payload.owner_id || scope.actorId, 160) || null,
    created_by: scope.actorId,
    updated_by: scope.actorId,
  });
  return result.ok ? { ok: true, payload: result.payload?.[0] || null } : result;
}

async function selectVideoClipMoment(scope, clipId) {
  const safeClipId = normalizeUuid(clipId);
  if (!safeClipId) return null;
  const params = buildTeamParams(scope);
  params.set("select", "id,match_id,video_id,start_ms,end_ms,metadata,created_at");
  params.set("id", `eq.${safeClipId}`);
  params.set("limit", "1");
  const result = await selectRows("video_clip_instances", params);
  return result.ok ? result.payload?.[0] || null : null;
}

async function findExistingClipBankItemForMoment(scope, playerId, incomingClip) {
  if (!incomingClip?.id) return null;
  const itemParams = buildTeamParams(scope);
  itemParams.set("select", "*");
  itemParams.set("player_id", `eq.${playerId}`);
  itemParams.set("source_module", "eq.video-analysis");
  itemParams.set("deleted_at", "is.null");
  itemParams.set("order", "created_at.desc");
  itemParams.set("limit", "500");
  const items = await selectRows("idp_clip_bank_items", itemParams);
  if (!items.ok) return null;

  const candidateItems = rowList(items).filter((item) => item.clip_instance_id && item.clip_instance_id !== incomingClip.id);
  const clipIds = candidateItems.map((item) => normalizeUuid(item.clip_instance_id)).filter(Boolean);
  if (!clipIds.length) return null;

  const clipParams = buildTeamParams(scope);
  clipParams.set("select", "id,match_id,video_id,start_ms,end_ms,metadata,created_at");
  clipParams.set("id", idFilter(clipIds));
  clipParams.set("limit", String(Math.max(1, clipIds.length)));
  const clips = await selectRows("video_clip_instances", clipParams);
  if (!clips.ok) return null;

  const clipsById = new Map(rowList(clips).map((clip) => [clip.id, clip]));
  return candidateItems.find((item) => clipsShareIdpMoment(incomingClip, clipsById.get(item.clip_instance_id))) || null;
}

async function requireOwnedFocus(scope, playerId, focusId) {
  const safeFocusId = normalizeUuid(focusId);
  if (!safeFocusId) return { ok: false, status: 400, reason: "focusId is invalid." };
  const params = buildTeamParams(scope);
  params.set("select", "*");
  params.set("id", `eq.${safeFocusId}`);
  params.set("player_id", `eq.${playerId}`);
  params.set("deleted_at", "is.null");
  params.set("limit", "1");
  const result = await selectRows("idp_focuses", params);
  if (!result.ok) return result;
  const focus = result.payload?.[0] || null;
  return focus
    ? { ok: true, payload: focus }
    : { ok: false, status: 404, reason: "Focus was not found for this player." };
}

async function requireOwnedGoal(scope, playerId, goalId) {
  const safeGoalId = normalizeUuid(goalId);
  if (!safeGoalId) return { ok: false, status: 400, reason: "goalId is invalid." };
  const params = buildTeamParams(scope);
  params.set("select", "*");
  params.set("id", `eq.${safeGoalId}`);
  params.set("player_id", `eq.${playerId}`);
  params.set("deleted_at", "is.null");
  params.set("limit", "1");
  const result = await selectRows("idp_development_goals", params);
  if (isMissingOptionalTable("idp_development_goals", result)) return { ok: false, status: 404, reason: "Development goal was not found." };
  if (!result.ok) return result;
  const goal = result.payload?.[0] || null;
  return goal
    ? { ok: true, payload: goal }
    : { ok: false, status: 404, reason: "Development goal was not found." };
}

async function createFocus(payload, actor) {
  if (normalizeFocusStatus(payload.status) === "Archived") return { ok: false, status: 400, reason: "Create a focus before archiving it." };
  const scope = actorScope(actor);
  const playerId = normalizeText(payload.playerId || payload.player_id, 160);
  const title = normalizeText(payload.title, 180);
  if (!playerId || !title) return { ok: false, status: 400, reason: "playerId and title are required." };
  const gameModel = await gameModelActionMetadata(payload, {}, actor);
  if (!gameModel.ok) return gameModel;
  const profileResult = await ensureProfile(scope, playerId, payload);
  if (!profileResult.ok) return profileResult;
  const focusResult = await insertRow("idp_focuses", {
    organization_id: scope.organizationId,
    club_id: scope.clubId,
    team_id: scope.teamId,
    profile_id: profileResult.payload.id,
    player_id: playerId,
    title,
    description: normalizeNote(payload.description, 1200) || null,
    category: normalizeCategory(payload.category),
    focus_level: normalizeFocusLevel(payload.focusLevel || payload.focus_level),
    linked_phase: normalizeText(payload.linkedPhase || payload.linked_phase, 80) || null,
    linked_sub_phase: normalizeText(payload.linkedSubPhase || payload.linked_sub_phase, 80) || null,
    team_principle_id: normalizeText(payload.teamPrincipleId || payload.team_principle_id, 120) || null,
    mini_game_principle_id: normalizeText(payload.miniGamePrincipleId || payload.mini_game_principle_id, 120) || null,
    owner_id: normalizeText(payload.ownerId || payload.owner_id || scope.actorId, 160) || null,
    status: normalizeFocusStatus(payload.status),
    evidence_status: "Needs Evidence",
    review_date: dateOrNull(payload.reviewDate || payload.review_date),
    created_by: scope.actorId,
    updated_by: scope.actorId,
    ...(gameModel.metadata ? { metadata: gameModel.metadata } : {}),
  });
  if (!focusResult.ok) return focusResult;
  const focus = focusResult.payload?.[0] || null;
  await insertRow("idp_milestones", {
    organization_id: scope.organizationId,
    team_id: scope.teamId,
    player_id: playerId,
    profile_id: profileResult.payload.id,
    focus_id: focus?.id,
    milestone_type: "Current Focus Created",
    title: "Current focus created",
    source_module: "idp",
    source_id: focus?.id || null,
    created_by: scope.actorId,
  });
  const sync = await buildSyncMeta(scope, playerId);
  return { ok: true, payload: { schema: IDP_SCHEMA, focus, sync: sync.ok ? sync.payload : null } };
}

async function updateFocus(payload, actor) {
  const scope = actorScope(actor);
  const focusId = normalizeUuid(payload.id || payload.focusId || payload.focus_id);
  const playerId = normalizeText(payload.playerId || payload.player_id, 160);
  const rowVersion = normalizeRowVersion(payload.rowVersion || payload.row_version);
  if (!focusId || !playerId || !rowVersion) return { ok: false, status: 400, reason: "focusId, playerId and rowVersion are required. Reload and try again." };
  const current = await requireOwnedFocus(scope, playerId, focusId);
  if (!current.ok) return current;
  if (Number(current.payload.row_version) !== rowVersion) return { ok: false, status: 409, reason: "Focus changed elsewhere. Reload and try again." };
  if (current.payload.status === "Archived" || normalizeFocusStatus(payload.status) === "Archived") {
    return { ok: false, status: 409, reason: "Use Archive focus or reactivate the focus in History." };
  }
  const gameModel = await gameModelActionMetadata(payload, current.payload.metadata, actor);
  if (!gameModel.ok) return gameModel;
  const params = buildTeamParams(scope);
  params.set("id", `eq.${focusId}`);
  params.set("player_id", `eq.${playerId}`);
  params.set("row_version", `eq.${rowVersion}`);
  params.set("deleted_at", "is.null");
  const patch = {
    updated_by: scope.actorId,
  };
  if ("title" in payload) patch.title = normalizeText(payload.title, 180);
  if ("description" in payload) patch.description = normalizeNote(payload.description, 1200) || null;
  if ("category" in payload) patch.category = normalizeCategory(payload.category);
  if ("focusLevel" in payload || "focus_level" in payload) patch.focus_level = normalizeFocusLevel(payload.focusLevel || payload.focus_level);
  if ("status" in payload) patch.status = normalizeFocusStatus(payload.status);
  if ("ownerId" in payload || "owner_id" in payload) patch.owner_id = normalizeText(payload.ownerId || payload.owner_id, 160) || null;
  if ("reviewDate" in payload || "review_date" in payload) patch.review_date = dateOrNull(payload.reviewDate || payload.review_date);
  if ("evidenceStatus" in payload || "evidence_status" in payload) {
    patch.evidence_status = normalizeText(payload.evidenceStatus || payload.evidence_status, 80);
  }
  if (gameModel.metadata) patch.metadata = gameModel.metadata;
  const result = await patchRows("idp_focuses", params, patch);
  if (!result.ok) return result;
  const focus = result.payload?.[0] || null;
  if (!focus) return { ok: false, status: 409, reason: "Focus changed elsewhere. Reload and try again." };
  await insertAuditEvent(scope, {
    playerId, action: "focus.updated", entityType: "idp_focus", entityId: focus.id,
    changedFields: Object.keys(patch).filter((key) => key !== "updated_by"),
    beforeSummary: { title: current.payload.title, focus_level: current.payload.focus_level, status: current.payload.status },
    afterSummary: { title: focus.title, focus_level: focus.focus_level, status: focus.status },
  });
  const sync = await buildSyncMeta(scope, focus?.player_id || "");
  return { ok: true, payload: { schema: IDP_SCHEMA, focus, sync: sync.ok ? sync.payload : null } };
}

async function archiveFocus(payload, actor) {
  const scope = actorScope(actor);
  const focusId = normalizeUuid(payload.id || payload.focusId || payload.focus_id);
  const playerId = normalizeText(payload.playerId || payload.player_id, 160);
  const rowVersion = normalizeRowVersion(payload.rowVersion || payload.row_version);
  if (!focusId || !playerId || !rowVersion) return { ok: false, status: 400, reason: "focusId, playerId and rowVersion are required. Reload and try again." };
  const current = await requireOwnedFocus(scope, playerId, focusId);
  if (!current.ok) return current;
  const before = current.payload;
  if (Number(before.row_version) !== rowVersion) return { ok: false, status: 409, reason: "Focus changed elsewhere. Reload and try again." };
  const params = buildTeamParams(scope);
  params.set("id", `eq.${focusId}`);
  params.set("player_id", `eq.${playerId}`);
  params.set("row_version", `eq.${rowVersion}`);
  params.set("deleted_at", "is.null");
  const result = await patchRows("idp_focuses", params, archiveFields(before, scope.actorId, "focus"));
  if (!result.ok) return result;
  const focus = result.payload?.[0] || null;
  if (!focus) return { ok: false, status: 409, reason: "Focus changed elsewhere. Reload and try again." };
  await insertAuditEvent(scope, {
    playerId,
    action: "focus.archived",
    entityType: "idp_focus",
    entityId: focus.id,
    changedFields: ["status", "deleted_at", "deleted_by"],
    beforeSummary: focusAuditSummary(before),
    afterSummary: focusAuditSummary(focus),
  });
  const sync = await buildSyncMeta(scope, playerId);
  return { ok: true, payload: { schema: IDP_SCHEMA, focus, sync: sync.ok ? sync.payload : null } };
}

async function upsertClipBankItem(payload, actor) {
  const scope = actorScope(actor);
  const playerId = normalizeText(payload.playerId || payload.player_id, 160);
  const clipId = normalizeUuid(payload.clipInstanceId || payload.clip_instance_id || payload.clipId || payload.clip_id);
  if (!playerId || !clipId) return { ok: false, status: 400, reason: "playerId and clipInstanceId are required." };
  const profileResult = await ensureProfile(scope, playerId, payload);
  if (!profileResult.ok) return profileResult;
  const existingParams = buildTeamParams(scope);
  existingParams.set("select", "*");
  existingParams.set("player_id", `eq.${playerId}`);
  existingParams.set("clip_instance_id", `eq.${clipId}`);
  existingParams.set("deleted_at", "is.null");
  existingParams.set("limit", "1");
  const existing = await selectRows("idp_clip_bank_items", existingParams);
  if (!existing.ok) return existing;
  if (existing.payload[0]) {
    const sync = await buildSyncMeta(scope, playerId);
    return { ok: true, payload: { schema: IDP_SCHEMA, clipBankItem: existing.payload[0], created: false, sync: sync.ok ? sync.payload : null } };
  }
  const incomingClip = await selectVideoClipMoment(scope, clipId);
  const existingMomentItem = await findExistingClipBankItemForMoment(scope, playerId, incomingClip);
  if (existingMomentItem) {
    const sync = await buildSyncMeta(scope, playerId);
    return { ok: true, payload: { schema: IDP_SCHEMA, clipBankItem: existingMomentItem, created: false, sync: sync.ok ? sync.payload : null } };
  }
  const result = await insertRow("idp_clip_bank_items", {
    organization_id: scope.organizationId,
    team_id: scope.teamId,
    player_id: playerId,
    profile_id: profileResult.payload.id,
    clip_instance_id: clipId,
    source_module: "video-analysis",
    source_id: clipId,
    status: "New",
    created_by: scope.actorId,
    updated_by: scope.actorId,
  });
  if (!result.ok) return result;
  const sync = await buildSyncMeta(scope, playerId);
  return { ok: true, payload: { schema: IDP_SCHEMA, clipBankItem: result.payload?.[0] || null, created: true, sync: sync.ok ? sync.payload : null } };
}

async function reviewClipBank(payload, actor) {
  const scope = actorScope(actor);
  const itemId = normalizeUuid(payload.id || payload.clipBankItemId || payload.clip_bank_item_id);
  if (!itemId) return { ok: false, status: 400, reason: "clip bank item id is required." };
  const params = buildTeamParams(scope);
  params.set("id", `eq.${itemId}`);
  params.set("deleted_at", "is.null");
  const status = normalizeClipStatus(payload.status);
  const focusId = normalizeUuid(payload.focusId || payload.focus_id) || null;
  const playerId = normalizeText(payload.playerId || payload.player_id, 160);
  const version = normalizeRowVersion(payload.rowVersion || payload.row_version);
  if (!scope.actorId || !playerId || !version || !CLIP_STATUSES.has(payload.status)
    || ((payload.focusId || payload.focus_id) && !focusId)
    || (["Linked To Focus", "Marked As Evidence"].includes(status) && !focusId)
    || (status === "Reviewed" && focusId)) {
    return { ok: false, status: 400, reason: "Choose the player, current clip version and a valid focus." };
  }
  if (focusId) {
    const owned = await requireOwnedFocus(scope, playerId, focusId);
    if (!owned.ok) return owned;
    if (owned.payload.player_id !== playerId || owned.payload.id !== focusId
      || !["Active", "Needs Evidence", "Ready For Review", "Reviewed"].includes(owned.payload.status)) {
      return { ok: false, status: 409, reason: "Choose an active focus for this player." };
    }
  }
  params.set("player_id", `eq.${playerId}`);
  params.set("row_version", `eq.${version}`);
  if (["Linked To Focus", "Reviewed"].includes(status)) params.set("status", 'in.(New,Reviewed,"Linked To Focus")');
  const patch = {
    status,
    linked_focus_id: focusId,
    reviewed_by: scope.actorId,
    reviewed_at: new Date().toISOString(),
    updated_by: scope.actorId,
  };
  const result = await patchRows("idp_clip_bank_items", params, patch);
  if (!result.ok) return result;
  const item = result.payload?.[0] || null;
  if (!item) return { ok: false, status: 409, reason: "The clip changed elsewhere. Reload and try again." };
  await insertAuditEvent(scope, {
    playerId, action: "clip_bank.reviewed", entityType: "idp_clip_bank_item", entityId: item.id,
    changedFields: ["status", "linked_focus_id"], afterSummary: { status, linked_focus_id: focusId },
  });
  if (status === "Marked As Evidence" && item?.linked_focus_id) {
    await addEvidence({
      playerId: item.player_id,
      focusId: item.linked_focus_id,
      clipBankItemId: item.id,
      evidenceType: "Video Clip",
      sourceModule: "video-analysis",
      sourceTable: "video_clip_instances",
      sourceId: item.clip_instance_id,
      note: payload.note,
    }, actor);
  }
  const sync = await buildSyncMeta(scope, item?.player_id || "");
  return { ok: true, payload: { schema: IDP_SCHEMA, clipBankItem: item, sync: sync.ok ? sync.payload : null } };
}

async function updateClipBankMetadata(payload, actor, { save, auditAction }) {
  const scope = actorScope(actor);
  const result = await save(payload, scope);
  if (!result.ok) return result;
  const { item, metadataKey } = result;
  const [, sync] = await Promise.allSettled([
    insertAuditEvent(scope, {
      playerId: item.player_id,
      action: auditAction,
      entityType: "idp_clip_bank_item",
      entityId: item.id,
      changedFields: [`metadata.${metadataKey}`],
      afterSummary: { ...clipBankAuditSummary(item), [metadataKey]: item.metadata[metadataKey] },
    }),
    buildSyncMeta(scope, item.player_id),
  ]);
  return { ok: true, payload: { schema: IDP_SCHEMA, clipBankItem: item, sync: sync.value?.ok ? sync.value.payload : null } };
}

const clipBankMetadataActions = Object.freeze({
  "update-clip-bank-principles": { save: saveClipBankPrinciples, auditAction: "clip_bank.principles_updated" },
  "update-clip-bank-classification": { save: saveClipBankClassification, auditAction: "clip_bank.classification_updated" },
});

async function removeClipBankItem(payload, actor) {
  const scope = actorScope(actor);
  const itemId = normalizeUuid(payload.id || payload.clipBankItemId || payload.clip_bank_item_id);
  const playerId = normalizeText(payload.playerId || payload.player_id, 160);
  if (!itemId || !playerId) return { ok: false, status: 400, reason: "clip bank item id and playerId are required." };
  const beforeParams = buildTeamParams(scope);
  beforeParams.set("select", "*");
  beforeParams.set("id", `eq.${itemId}`);
  beforeParams.set("player_id", `eq.${playerId}`);
  beforeParams.set("deleted_at", "is.null");
  beforeParams.set("limit", "1");
  const beforeResult = await selectRows("idp_clip_bank_items", beforeParams);
  if (!beforeResult.ok) return beforeResult;
  const before = beforeResult.payload?.[0] || null;
  if (!before) return { ok: false, status: 404, reason: "Clip bank item was not found." };
  const params = buildTeamParams(scope);
  params.set("id", `eq.${itemId}`);
  params.set("player_id", `eq.${playerId}`);
  params.set("deleted_at", "is.null");
  const result = await patchRows("idp_clip_bank_items", params, {
    status: "Hidden",
    deleted_at: new Date().toISOString(),
    deleted_by: scope.actorId,
    updated_by: scope.actorId,
  });
  if (!result.ok) return result;
  const item = result.payload?.[0] || null;
  if (!item) return { ok: false, status: 404, reason: "Clip bank item was not found." };
  await insertAuditEvent(scope, {
    playerId,
    action: "clip_bank.removed",
    entityType: "idp_clip_bank_item",
    entityId: item.id,
    changedFields: ["status", "deleted_at", "deleted_by"],
    beforeSummary: clipBankAuditSummary(before),
    afterSummary: clipBankAuditSummary(item),
  });
  const sync = await buildSyncMeta(scope, playerId);
  return { ok: true, payload: { schema: IDP_SCHEMA, clipBankItem: item, sync: sync.ok ? sync.payload : null } };
}

async function addEvidence(payload, actor) {
  const scope = actorScope(actor);
  const playerId = normalizeText(payload.playerId || payload.player_id, 160);
  const focusId = normalizeUuid(payload.focusId || payload.focus_id);
  if (!playerId || !focusId) return { ok: false, status: 400, reason: "playerId and focusId are required." };
  const focusResult = await requireOwnedFocus(scope, playerId, focusId);
  if (!focusResult.ok) return focusResult;
  const profileResult = await ensureProfile(scope, playerId, payload);
  if (!profileResult.ok) return profileResult;
  const result = await insertRow("idp_evidence", {
    organization_id: scope.organizationId,
    team_id: scope.teamId,
    player_id: playerId,
    profile_id: profileResult.payload.id,
    focus_id: focusId,
    clip_bank_item_id: normalizeUuid(payload.clipBankItemId || payload.clip_bank_item_id) || null,
    evidence_type: normalizeEvidenceType(payload.evidenceType || payload.evidence_type),
    source_module: normalizeText(payload.sourceModule || payload.source_module || "idp", 80),
    source_table: normalizeText(payload.sourceTable || payload.source_table, 80) || null,
    source_id: normalizeText(payload.sourceId || payload.source_id, 160) || null,
    note: normalizeNote(payload.note, 1200) || null,
    created_by: scope.actorId,
    updated_by: scope.actorId,
  });
  if (!result.ok) return result;
  const focusParams = buildTeamParams(scope);
  focusParams.set("id", `eq.${focusId}`);
  await patchRows("idp_focuses", focusParams, { evidence_status: "Has Evidence", updated_by: scope.actorId });
  await insertRow("idp_milestones", {
    organization_id: scope.organizationId,
    team_id: scope.teamId,
    player_id: playerId,
    profile_id: profileResult.payload.id,
    focus_id: focusId,
    milestone_type: "First Evidence Added",
    title: "Evidence added",
    source_module: "idp",
    source_id: result.payload?.[0]?.id || null,
    created_by: scope.actorId,
  });
  const sync = await buildSyncMeta(scope, playerId);
  return { ok: true, payload: { schema: IDP_SCHEMA, evidence: result.payload?.[0] || null, sync: sync.ok ? sync.payload : null } };
}

async function updateEvidence(payload, actor) {
  const scope = actorScope(actor);
  const evidenceId = normalizeUuid(payload.id || payload.evidenceId || payload.evidence_id);
  const playerId = normalizeText(payload.playerId || payload.player_id, 160);
  if (!evidenceId || !playerId) return { ok: false, status: 400, reason: "evidenceId and playerId are required." };
  const params = buildTeamParams(scope);
  params.set("id", `eq.${evidenceId}`);
  params.set("player_id", `eq.${playerId}`);
  params.set("deleted_at", "is.null");
  const patch = {
    evidence_type: normalizeEvidenceType(payload.evidenceType || payload.evidence_type),
    note: normalizeNote(payload.note, 1200) || null,
    updated_by: scope.actorId,
  };
  const result = await patchRows("idp_evidence", params, patch);
  if (!result.ok) return result;
  const evidence = result.payload?.[0] || null;
  if (!evidence) return { ok: false, status: 404, reason: "Observation was not found." };
  const sync = await buildSyncMeta(scope, playerId);
  return { ok: true, payload: { schema: IDP_SCHEMA, evidence, sync: sync.ok ? sync.payload : null } };
}

async function deleteEvidence(payload, actor) {
  const scope = actorScope(actor);
  const evidenceId = normalizeUuid(payload.id || payload.evidenceId || payload.evidence_id);
  const playerId = normalizeText(payload.playerId || payload.player_id, 160);
  if (!evidenceId || !playerId) return { ok: false, status: 400, reason: "evidenceId and playerId are required." };
  const params = buildTeamParams(scope);
  params.set("id", `eq.${evidenceId}`);
  params.set("player_id", `eq.${playerId}`);
  params.set("deleted_at", "is.null");
  const result = await patchRows("idp_evidence", params, {
    status: "archived",
    deleted_at: new Date().toISOString(),
    deleted_by: scope.actorId,
    updated_by: scope.actorId,
  });
  if (!result.ok) return result;
  const evidence = result.payload?.[0] || null;
  if (!evidence) return { ok: false, status: 404, reason: "Observation was not found." };
  const sync = await buildSyncMeta(scope, playerId);
  return { ok: true, payload: { schema: IDP_SCHEMA, evidence, sync: sync.ok ? sync.payload : null } };
}

async function deactivateOwnership(scope, playerId, ownershipType, focusId = "") {
  const params = buildTeamParams(scope);
  params.set("player_id", `eq.${playerId}`);
  params.set("ownership_type", `eq.${ownershipType}`);
  params.set("status", "eq.active");
  params.set("deleted_at", "is.null");
  if (focusId) params.set("focus_id", `eq.${focusId}`);
  return patchRows("idp_staff_ownership", params, {
    status: "inactive",
    updated_by: scope.actorId,
  });
}

async function insertOwnership(scope, profile, playerId, ownerId, ownershipType, focusId = "") {
  if (!ownerId) return { ok: true, payload: [] };
  return insertRow("idp_staff_ownership", {
    organization_id: scope.organizationId,
    team_id: scope.teamId,
    player_id: playerId,
    profile_id: profile?.id || null,
    focus_id: focusId || null,
    owner_id: ownerId,
    ownership_type: ownershipType,
    status: "active",
    created_by: scope.actorId,
    updated_by: scope.actorId,
  });
}

async function assignOwner(payload, actor) {
  const scope = actorScope(actor);
  const playerId = normalizeText(payload.playerId || payload.player_id, 160);
  const ownerId = normalizeText(payload.ownerId || payload.owner_id, 160);
  const focusId = normalizeUuid(payload.focusId || payload.focus_id);
  if (!playerId) return { ok: false, status: 400, reason: "playerId is required." };
  const profileResult = await ensureProfile(scope, playerId, { ownerId });
  if (!profileResult.ok) return profileResult;

  const profileParams = buildTeamParams(scope);
  profileParams.set("id", `eq.${profileResult.payload.id}`);
  profileParams.set("select", workspaceProfileSelect);
  profileParams.set("deleted_at", "is.null");
  const profilePatch = await patchRows("idp_profiles", profileParams, {
    primary_owner_id: ownerId || null,
    updated_by: scope.actorId,
  });
  if (!profilePatch.ok) return profilePatch;

  let focus = null;
  if (focusId) {
    const focusParams = buildTeamParams(scope);
    focusParams.set("id", `eq.${focusId}`);
    focusParams.set("deleted_at", "is.null");
    const focusPatch = await patchRows("idp_focuses", focusParams, {
      owner_id: ownerId || null,
      updated_by: scope.actorId,
    });
    if (!focusPatch.ok) return focusPatch;
    focus = focusPatch.payload?.[0] || null;
  }

  const inactivePlayerOwner = await deactivateOwnership(scope, playerId, "player-owner");
  if (!inactivePlayerOwner.ok) return inactivePlayerOwner;
  if (focusId) {
    const inactiveFocusOwner = await deactivateOwnership(scope, playerId, "focus-owner", focusId);
    if (!inactiveFocusOwner.ok) return inactiveFocusOwner;
  }
  const playerOwner = await insertOwnership(scope, profilePatch.payload?.[0] || profileResult.payload, playerId, ownerId, "player-owner");
  if (!playerOwner.ok) return playerOwner;
  if (focusId) {
    const focusOwner = await insertOwnership(scope, profilePatch.payload?.[0] || profileResult.payload, playerId, ownerId, "focus-owner", focusId);
    if (!focusOwner.ok) return focusOwner;
  }

  const sync = await buildSyncMeta(scope, playerId);
  return {
    ok: true,
    payload: {
      schema: IDP_SCHEMA,
      focus,
      ownerId: ownerId || "",
      profile: workspaceProfile(profilePatch.payload?.[0]),
      sync: sync.ok ? sync.payload : null,
    },
  };
}

async function completeReview(payload, actor) {
  const scope = actorScope(actor);
  const playerId = normalizeText(payload.playerId || payload.player_id, 160);
  const focusId = normalizeUuid(payload.focusId || payload.focus_id);
  if (!playerId || !focusId) return { ok: false, status: 400, reason: "playerId and focusId are required." };
  const focusResult = await requireOwnedFocus(scope, playerId, focusId);
  if (!focusResult.ok) return focusResult;
  const focus = focusResult.payload;
  const rowVersion = normalizeRowVersion(payload.rowVersion || payload.row_version);
  const active = ["Active", "Needs Evidence", "Ready For Review", "Reviewed"];
  if (!active.includes(focus.status) || (payload.decision && !rowVersion) || (rowVersion && rowVersion !== focus.row_version)) {
    return { ok: false, status: 409, reason: "Focus changed elsewhere. Reload before reviewing." };
  }
  const reviewId = normalizeUuid(payload.reviewId);
  const decision = payload.decision || "continue";
  const status = decision === "complete" ? "Completed" : "Reviewed";
  const nextAction = normalizeText(payload.nextAction || payload.next_action, 400);
  const legacyStatus = payload.statusChange || payload.status_change;
  if (!["continue", "adjust", "complete"].includes(decision) || (legacyStatus && legacyStatus !== status)
    || (payload.reviewId && !reviewId) || (decision === "adjust" && !nextAction)) {
    return { ok: false, status: 400, reason: "Choose a review decision and describe any adjustment in Next action." };
  }
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const followUp = dateOrNull(payload.followUpOn);
  if (payload.followUpOn && (!followUp || followUp <= today || status === "Completed"
    || !Number.isFinite(Date.parse(followUp)) || new Date(followUp).toISOString().slice(0, 10) !== followUp)) {
    return { ok: false, status: 400, reason: "Choose a future follow-up date for an ongoing focus." };
  }
  const reviewDate = status === "Completed" ? null
    : !("followUpOn" in payload) && focus.review_date > today ? focus.review_date : followUp;
  const base = {
    organization_id: scope.organizationId, team_id: scope.teamId, player_id: playerId,
    profile_id: focus.profile_id, focus_id: focusId, created_by: scope.actorId,
  };
  const result = await insertRow("idp_reviews", {
    ...base,
    ...(reviewId ? { id: reviewId } : {}),
    review_type: normalizeText(payload.reviewType || payload.review_type || "coach-review", 80),
    progress_summary: normalizeNote(payload.progressSummary || payload.progress_summary, 1200) || null,
    evidence_summary: normalizeNote(payload.evidenceSummary || payload.evidence_summary, 1200) || null,
    coach_note: normalizeNote(payload.coachNote || payload.coach_note, 1200) || null,
    player_response: normalizeNote(payload.playerResponse || payload.player_response, 1200) || null,
    next_action: nextAction || null,
    status_change: status,
    metadata: { decision, follow_up_on: reviewDate, focus_title: focus.title },
    updated_by: scope.actorId,
  });
  if (result.status === 409) return { ok: false, status: 409, reason: "Check History before submitting this review again." };
  if (!result.ok) return result;
  const review = result.payload?.[0];
  if (!review?.id) return { ok: false, status: 502, reason: "Could not confirm this review. Check History before trying again." };

  // Once the review is stored, report incomplete follow-up writes without asking for a second submission.
  const focusParams = buildTeamParams(scope);
  focusParams.set("id", `eq.${focusId}`);
  focusParams.set("player_id", `eq.${playerId}`);
  focusParams.set("row_version", `eq.${focus.row_version}`);
  focusParams.set("deleted_at", "is.null");
  const updated = await patchRows("idp_focuses", focusParams, {
    status, review_date: reviewDate,
    ...(status === "Completed" ? { completed_at: now } : {}),
    ...(focus.evidence_status === "Ready For Review" ? { evidence_status: "Has Evidence" } : {}),
    updated_by: scope.actorId,
  }).catch(() => null);
  const focusSaved = updated?.ok && updated.payload?.[0]?.id === focusId;
  const source = { ...base, source_module: "idp", source_id: review.id };
  const [milestone, action] = await Promise.all([
    insertRow("idp_milestones", {
      ...source, milestone_type: "First Review Completed", title: "Review completed",
    }).catch(() => null),
    focusSaved && nextAction ? insertRow("idp_next_actions", {
      ...source,
      action_type: status === "Completed" ? "Create Next Focus" : "Update Focus",
      title: nextAction.slice(0, 180), owner_id: scope.actorId, status: "open",
      due_on: reviewDate || dateOrNull(payload.nextActionDueOn || payload.next_action_due_on),
      updated_by: scope.actorId,
    }).catch(() => null) : null,
  ]);
  const pending = [];
  if (!focusSaved) pending.push("focus status and date");
  if (nextAction && !action?.payload?.[0]?.id) pending.push("next action");
  if (!milestone?.payload?.[0]?.id) pending.push("milestone");
  const warning = pending.length ? `Review saved. Check the ${pending.join(", ")} before continuing.` : "";
  const sync = await buildSyncMeta(scope, playerId).catch(() => null);
  return { ok: true, payload: { schema: IDP_SCHEMA, review, warning, sync: sync?.ok ? sync.payload : null } };
}

async function validateGoalSettings(actor, scope, playerId, payload, fields, before = {}) {
  const tracking = await validateGoalAttemptTracking({ actor, scope, payload, fields, before });
  if (!tracking.ok) return tracking;
  const focusId = Object.hasOwn(fields, "focus_id") ? fields.focus_id : before.focus_id;
  if (focusId && (focusId !== before.focus_id || tracking.checkFocus)) {
    const focus = await requireOwnedFocus(scope, playerId, focusId);
    if (!focus.ok) return focus;
    if (tracking.checkFocus && !["Active", "Needs Evidence", "Ready For Review", "Reviewed"].includes(focus.payload.status)) {
      return { ok: false, status: 400, reason: "Choose an active focus for weekly attempts." };
    }
  }
  return tracking;
}

async function createDevelopmentGoal(payload, actor) {
  const scope = actorScope(actor);
  const playerId = normalizeText(payload.playerId || payload.player_id, 160);
  const title = normalizeText(payload.title, 180);
  const metricLabel = normalizeText(payload.metricLabel || payload.metric_label, 160) || "Coach observation";
  if (!playerId || !title) return { ok: false, status: 400, reason: "playerId and title are required." };
  const focusId = normalizeUuid(payload.focusId || payload.focus_id) || null;
  if ((payload.focusId || payload.focus_id) && !focusId) return { ok: false, status: 400, reason: "focusId is invalid." };
  const fields = {
    organization_id: scope.organizationId,
    club_id: scope.clubId,
    team_id: scope.teamId,
    player_id: playerId,
    focus_id: focusId,
    goal_role: normalizeGoalRole(payload.goalRole || payload.goal_role),
    category: normalizeCategory(payload.category),
    title,
    description: normalizeNote(payload.description, 1200) || null,
    metric_label: metricLabel,
    metric_type: normalizeGoalMetricType(payload.metricType || payload.metric_type),
    baseline_value: normalizeOptionalNumeric(payload.baselineValue ?? payload.baseline_value),
    current_value: normalizeOptionalNumeric(payload.currentValue ?? payload.current_value),
    target_value: normalizeOptionalNumeric(payload.targetValue ?? payload.target_value),
    unit: normalizeText(payload.unit, 40) || null,
    cadence: normalizeGoalCadence(payload.cadence),
    due_on: dateOrNull(payload.dueOn || payload.due_on),
    status: normalizeGoalStatus(payload.status),
    created_by: scope.actorId,
    updated_by: scope.actorId,
  };
  const tracking = await validateGoalSettings(actor, scope, playerId, payload, fields);
  if (!tracking.ok) return tracking;
  const profileResult = await ensureProfile(scope, playerId, payload);
  if (!profileResult.ok) return profileResult;
  const result = await insertRow("idp_development_goals", {
    ...fields, profile_id: profileResult.payload.id,
    ...(tracking.setting ? { player_tracks_attempts: true } : {}),
  });
  if (!result.ok) return result;
  const goal = result.payload?.[0] || null;
  await insertAuditEvent(scope, {
    playerId,
    action: "development_goal.created",
    entityType: "idp_development_goal",
    entityId: goal?.id,
    changedFields: ["title", "goal_role", "category", "metric_label", "target_value", "status",
      ...(tracking.setting ? ["player_tracks_attempts"] : [])],
    afterSummary: goalAuditSummary(goal),
  });
  const sync = await buildSyncMeta(scope, playerId);
  return { ok: true, payload: { schema: IDP_SCHEMA, goal, sync: sync.ok ? sync.payload : null } };
}

async function updateDevelopmentGoal(payload, actor) {
  const scope = actorScope(actor);
  const goalId = normalizeUuid(payload.id || payload.goalId || payload.goal_id);
  const playerId = normalizeText(payload.playerId || payload.player_id, 160);
  const expectedRowVersion = normalizeRowVersion(payload.rowVersion || payload.row_version || payload.expectedRowVersion || payload.expected_row_version);
  if (!goalId || !playerId || !expectedRowVersion) {
    return { ok: false, status: 400, reason: "goalId, playerId and rowVersion are required." };
  }
  const currentParams = buildTeamParams(scope);
  currentParams.set("select", "*");
  currentParams.set("id", `eq.${goalId}`);
  currentParams.set("player_id", `eq.${playerId}`);
  currentParams.set("deleted_at", "is.null");
  currentParams.set("limit", "1");
  const current = await selectRows("idp_development_goals", currentParams);
  if (!current.ok) return current;
  const before = current.payload?.[0] || null;
  if (!before) return { ok: false, status: 404, reason: "Development goal was not found." };
  if (before.status === "archived") return { ok: false, status: 409, reason: "Reactivate this goal in History before editing." };
  if (Number(before.row_version) !== expectedRowVersion) return { ok: false, status: 409, reason: "Development goal changed elsewhere. Reload and try again." };

  const patch = { updated_by: scope.actorId };
  const changedFields = [];
  if ("focusId" in payload || "focus_id" in payload) {
    patch.focus_id = normalizeUuid(payload.focusId || payload.focus_id) || null;
    if ((payload.focusId || payload.focus_id) && !patch.focus_id) return { ok: false, status: 400, reason: "focusId is invalid." };
    changedFields.push("focus_id");
  }
  if ("goalRole" in payload || "goal_role" in payload) {
    patch.goal_role = normalizeGoalRole(payload.goalRole || payload.goal_role);
    changedFields.push("goal_role");
  }
  if ("category" in payload) {
    patch.category = normalizeCategory(payload.category);
    changedFields.push("category");
  }
  if ("title" in payload) {
    patch.title = normalizeText(payload.title, 180);
    changedFields.push("title");
  }
  if ("description" in payload) {
    patch.description = normalizeNote(payload.description, 1200) || null;
    changedFields.push("description");
  }
  if ("metricLabel" in payload || "metric_label" in payload) {
    patch.metric_label = normalizeText(payload.metricLabel || payload.metric_label, 160) || "Coach observation";
    changedFields.push("metric_label");
  }
  if ("metricType" in payload || "metric_type" in payload) {
    patch.metric_type = normalizeGoalMetricType(payload.metricType || payload.metric_type);
    changedFields.push("metric_type");
  }
  if ("baselineValue" in payload || "baseline_value" in payload) {
    patch.baseline_value = normalizeOptionalNumeric(payload.baselineValue ?? payload.baseline_value);
    changedFields.push("baseline_value");
  }
  if ("currentValue" in payload || "current_value" in payload) {
    patch.current_value = normalizeOptionalNumeric(payload.currentValue ?? payload.current_value);
    changedFields.push("current_value");
  }
  if ("targetValue" in payload || "target_value" in payload) {
    patch.target_value = normalizeOptionalNumeric(payload.targetValue ?? payload.target_value);
    changedFields.push("target_value");
  }
  if ("unit" in payload) {
    patch.unit = normalizeText(payload.unit, 40) || null;
    changedFields.push("unit");
  }
  if ("cadence" in payload) {
    patch.cadence = normalizeGoalCadence(payload.cadence);
    changedFields.push("cadence");
  }
  if ("dueOn" in payload || "due_on" in payload) {
    patch.due_on = dateOrNull(payload.dueOn || payload.due_on);
    changedFields.push("due_on");
  }
  if ("status" in payload) {
    patch.status = normalizeGoalStatus(payload.status);
    changedFields.push("status");
  }
  const tracking = await validateGoalSettings(actor, scope, playerId, payload, patch, before);
  if (!tracking.ok) return tracking;
  if (tracking.setting !== undefined) {
    patch.player_tracks_attempts = tracking.setting;
    changedFields.push("player_tracks_attempts");
  }
  const params = buildTeamParams(scope);
  params.set("id", `eq.${goalId}`);
  params.set("player_id", `eq.${playerId}`);
  params.set("row_version", `eq.${expectedRowVersion}`);
  params.set("deleted_at", "is.null");
  const result = await patchRows("idp_development_goals", params, patch);
  if (!result.ok) return result;
  const goal = result.payload?.[0] || null;
  if (!goal) return { ok: false, status: 409, reason: "Development goal changed elsewhere. Reload and try again." };
  await insertAuditEvent(scope, {
    playerId,
    action: "development_goal.updated",
    entityType: "idp_development_goal",
    entityId: goal.id,
    changedFields,
    beforeSummary: goalAuditSummary(before),
    afterSummary: goalAuditSummary(goal),
  });
  const sync = await buildSyncMeta(scope, playerId);
  return { ok: true, payload: { schema: IDP_SCHEMA, goal, sync: sync.ok ? sync.payload : null } };
}

async function archiveDevelopmentGoal(payload, actor) {
  const scope = actorScope(actor);
  const goalId = normalizeUuid(payload.id || payload.goalId || payload.goal_id);
  const playerId = normalizeText(payload.playerId || payload.player_id, 160);
  const expectedRowVersion = normalizeRowVersion(payload.rowVersion || payload.row_version || payload.expectedRowVersion || payload.expected_row_version);
  if (!goalId || !playerId || !expectedRowVersion) {
    return { ok: false, status: 400, reason: "goalId, playerId and rowVersion are required." };
  }
  const currentParams = buildTeamParams(scope);
  currentParams.set("select", "*");
  currentParams.set("id", `eq.${goalId}`);
  currentParams.set("player_id", `eq.${playerId}`);
  currentParams.set("deleted_at", "is.null");
  currentParams.set("limit", "1");
  const current = await selectRows("idp_development_goals", currentParams);
  if (!current.ok) return current;
  const before = current.payload?.[0] || null;
  if (!before) return { ok: false, status: 404, reason: "Development goal was not found." };
  if (Number(before.row_version) !== expectedRowVersion) return { ok: false, status: 409, reason: "Development goal changed elsewhere. Reload and try again." };
  const params = buildTeamParams(scope);
  params.set("id", `eq.${goalId}`);
  params.set("player_id", `eq.${playerId}`);
  params.set("row_version", `eq.${expectedRowVersion}`);
  params.set("deleted_at", "is.null");
  const result = await patchRows("idp_development_goals", params, archiveFields(before, scope.actorId, "goal"));
  if (!result.ok) return result;
  const goal = result.payload?.[0] || null;
  if (!goal) return { ok: false, status: 409, reason: "Development goal changed elsewhere. Reload and try again." };
  await insertAuditEvent(scope, {
    playerId,
    action: "development_goal.archived",
    entityType: "idp_development_goal",
    entityId: goal.id,
    changedFields: ["status", "deleted_at", "deleted_by"],
    beforeSummary: goalAuditSummary(before),
    afterSummary: goalAuditSummary(goal),
  });
  const sync = await buildSyncMeta(scope, playerId);
  return { ok: true, payload: { schema: IDP_SCHEMA, goal, sync: sync.ok ? sync.payload : null } };
}

async function addGoalCheckin(payload, actor) {
  const scope = actorScope(actor);
  const goalId = normalizeUuid(payload.goalId || payload.goal_id);
  const playerId = normalizeText(payload.playerId || payload.player_id, 160);
  if (!goalId || !playerId) return { ok: false, status: 400, reason: "goalId and playerId are required." };
  const goalResult = await requireOwnedGoal(scope, playerId, goalId);
  if (!goalResult.ok) return goalResult;
  const goal = goalResult.payload;
  if (goal.status === "archived") return { ok: false, status: 409, reason: "Reactivate this goal in History before adding a check-in." };
  const checkinId = normalizeUuid(payload.checkinId);
  if (payload.checkinId && !checkinId) return { ok: false, status: 400, reason: "Invalid check-in ID." };
  if (payload.rowVersion != null && normalizeRowVersion(payload.rowVersion) !== Number(goal.row_version)) {
    return { ok: false, status: 409, reason: "Goal changed elsewhere. Reload the goal before adding a check-in." };
  }
  const checkinOn = dateOrNull(payload.checkinOn || payload.checkin_on) || new Date().toISOString().slice(0, 10);
  const value = normalizeOptionalNumeric(payload.value);
  const changesValue = value !== null && value !== normalizeOptionalNumeric(goal.current_value);
  let backdated = false;
  if (changesValue) {
    const newerParams = buildTeamParams(scope);
    newerParams.set("select", "id");
    newerParams.set("player_id", `eq.${playerId}`);
    newerParams.set("goal_id", `eq.${goalId}`);
    newerParams.set("entry_source", "eq.staff");
    newerParams.set("deleted_at", "is.null");
    newerParams.set("value", "not.is.null");
    newerParams.set("checkin_on", `gt.${checkinOn}`);
    newerParams.set("limit", "1");
    const newer = await selectRows("idp_goal_checkins", newerParams);
    if (!newer.ok) return newer;
    backdated = newer.payload.length > 0;
  }
  const checkinResult = await insertRow("idp_goal_checkins", {
    ...(checkinId ? { id: checkinId } : {}),
    organization_id: scope.organizationId,
    club_id: scope.clubId,
    team_id: scope.teamId,
    player_id: playerId,
    profile_id: goal.profile_id,
    goal_id: goal.id,
    focus_id: goal.focus_id || null,
    value,
    confidence: normalizeConfidence(payload.confidence),
    note: normalizeNote(payload.note, 1200) || null,
    status_snapshot: normalizeGoalStatus(payload.statusSnapshot || payload.status_snapshot || goal.status),
    checkin_on: checkinOn,
    created_by: scope.actorId,
    updated_by: scope.actorId,
  });
  if (checkinResult.status === 409) return { ok: false, status: 409, reason: "Check the goal history before submitting this check-in again." };
  if (!checkinResult.ok) return checkinResult;
  const checkin = checkinResult.payload?.[0];
  if (!checkin?.id) return { ok: false, status: 502, reason: "Could not confirm this check-in. Check the goal before trying again." };
  let refreshShare = false;
  const warnings = [];
  if (changesValue && !backdated) {
    const patchParams = buildTeamParams(scope);
    patchParams.set("id", `eq.${goal.id}`);
    patchParams.set("player_id", `eq.${playerId}`);
    patchParams.set("row_version", `eq.${goal.row_version}`);
    patchParams.set("deleted_at", "is.null");
    const updated = await patchRows("idp_development_goals", patchParams, { current_value: value, updated_by: scope.actorId }).catch(() => null);
    if (!updated?.ok || updated.payload?.[0]?.id !== goal.id) {
      warnings.push("Check the goal’s current value. Its update could not be confirmed.");
    } else {
      refreshShare = goal.player_tracks_attempts === true;
    }
  }
  const audit = await insertAuditEvent(scope, {
    playerId,
    action: "development_goal.checkin_added",
    entityType: "idp_goal_checkin",
    entityId: checkin?.id,
    changedFields: ["value", "confidence", "note", "status_snapshot"],
    afterSummary: {
      goal_id: goal.id,
      value,
      checkin_on: normalizeText(checkin?.checkin_on, 40),
      status_snapshot: normalizeText(checkin?.status_snapshot, 40),
    },
  }).catch(() => null);
  if (!audit?.ok) warnings.push("Could not confirm the activity log entry.");
  const warning = warnings.length ? `Check-in saved. ${warnings.join(" ")}` : "";
  const sync = await buildSyncMeta(scope, playerId).catch(() => null);
  return { ok: true, payload: { schema: IDP_SCHEMA, checkin, refreshShare, backdated, warning, sync: sync?.ok ? sync.payload : null } };
}

async function createDevelopmentIntervention(payload, actor) {
  const scope = actorScope(actor);
  const playerId = normalizeText(payload.playerId || payload.player_id, 160);
  const requestedFocus = payload.focusId ?? payload.focus_id ?? "";
  const focusId = normalizeUuid(requestedFocus) || null;
  if (requestedFocus && !focusId) return { ok: false, status: 400, reason: "focusId is invalid." };
  const title = normalizeText(payload.title, 180);
  if (!playerId || !title) return { ok: false, status: 400, reason: "playerId and title are required." };
  const profileResult = await ensureProfile(scope, playerId, payload);
  if (!profileResult.ok) return profileResult;
  const boardState = await normalizeBoardState(payload.boardState || payload.board_state);
  if (focusId) {
    const focusResult = await requireOwnedFocus(scope, playerId, focusId);
    if (!focusResult.ok) return focusResult;
  }
  const goalId = normalizeUuid(payload.goalId || payload.goal_id) || null;
  if (goalId) {
    const goalResult = await requireOwnedGoal(scope, playerId, goalId);
    if (!goalResult.ok) return goalResult;
    if (goalResult.payload.focus_id && goalResult.payload.focus_id !== focusId) {
      return { ok: false, status: 409, reason: "Development goal belongs to a different focus." };
    }
  }
  const result = await insertRow("idp_development_interventions", {
    organization_id: scope.organizationId,
    club_id: scope.clubId,
    team_id: scope.teamId,
    player_id: playerId,
    profile_id: profileResult.payload.id,
    focus_id: focusId,
    goal_id: goalId,
    title,
    objective: normalizeNote(payload.objective, 1200) || null,
    coaching_cue: normalizeNote(payload.coachingCue || payload.coaching_cue, 800) || null,
    success_criteria: normalizeTextList(payload.successCriteria || payload.success_criteria),
    pitch_mode: normalizePitchMode(payload.pitchMode || payload.pitch_mode),
    board_state: boardState,
    status: normalizeInterventionStatus(payload.status),
    created_by: scope.actorId,
    updated_by: scope.actorId,
  });
  if (!result.ok) return result;
  const intervention = result.payload?.[0] || null;
  await insertAuditEvent(scope, {
    playerId,
    action: "development_intervention.created",
    entityType: "idp_development_intervention",
    entityId: intervention?.id,
    changedFields: ["title", "objective", "focus_id", "goal_id", "coaching_cue", "success_criteria", "pitch_mode", "board_state", "status"],
    afterSummary: interventionAuditSummary(intervention),
  });
  const sync = await buildSyncMeta(scope, playerId);
  return { ok: true, payload: { schema: IDP_SCHEMA, intervention, sync: sync.ok ? sync.payload : null } };
}

async function updateDevelopmentIntervention(payload, actor) {
  const scope = actorScope(actor);
  const interventionId = normalizeUuid(payload.id || payload.interventionId || payload.intervention_id);
  const playerId = normalizeText(payload.playerId || payload.player_id, 160);
  const expectedRowVersion = normalizeRowVersion(payload.rowVersion || payload.row_version || payload.expectedRowVersion || payload.expected_row_version);
  if (!interventionId || !playerId || !expectedRowVersion) {
    return { ok: false, status: 400, reason: "interventionId, playerId and rowVersion are required." };
  }
  const currentParams = buildTeamParams(scope);
  currentParams.set("select", "*");
  currentParams.set("id", `eq.${interventionId}`);
  currentParams.set("player_id", `eq.${playerId}`);
  currentParams.set("deleted_at", "is.null");
  currentParams.set("limit", "1");
  const current = await selectRows("idp_development_interventions", currentParams);
  if (!current.ok) return current;
  const before = current.payload?.[0] || null;
  if (!before) return { ok: false, status: 404, reason: "Individual exercise was not found." };
  if (before.status === "archived") return { ok: false, status: 409, reason: "Reactivate this exercise in History before editing." };
  if (Number(before.row_version) !== expectedRowVersion) return { ok: false, status: 409, reason: "Individual exercise changed elsewhere. Reload and try again." };

  const patch = { updated_by: scope.actorId };
  const changedFields = [];
  if ("focusId" in payload || "focus_id" in payload) {
    const requestedFocus = payload.focusId ?? payload.focus_id ?? "";
    patch.focus_id = normalizeUuid(requestedFocus) || null;
    if (requestedFocus && !patch.focus_id) return { ok: false, status: 400, reason: "focusId is invalid." };
    // Unchanged historical links stay valid even after their focus was archived.
    if (patch.focus_id && patch.focus_id !== before.focus_id) {
      const focusResult = await requireOwnedFocus(scope, playerId, patch.focus_id);
      if (!focusResult.ok) return focusResult;
    }
    changedFields.push("focus_id");
  }
  if ("title" in payload) {
    patch.title = normalizeText(payload.title, 180);
    changedFields.push("title");
  }
  if ("objective" in payload) {
    patch.objective = normalizeNote(payload.objective, 1200) || null;
    changedFields.push("objective");
  }
  if ("goalId" in payload || "goal_id" in payload) {
    patch.goal_id = normalizeUuid(payload.goalId || payload.goal_id) || null;
    if (patch.goal_id) {
      const goalResult = await requireOwnedGoal(scope, playerId, patch.goal_id);
      if (!goalResult.ok) return goalResult;
      const effectiveFocusId = "focus_id" in patch ? patch.focus_id : before.focus_id;
      if (goalResult.payload.focus_id && goalResult.payload.focus_id !== effectiveFocusId) {
        return { ok: false, status: 409, reason: "Development goal belongs to a different focus." };
      }
    }
    changedFields.push("goal_id");
  }
  if ("focus_id" in patch && !("goal_id" in patch) && before.goal_id) {
    const goalResult = await requireOwnedGoal(scope, playerId, before.goal_id);
    if (!goalResult.ok) return goalResult;
    if (goalResult.payload.focus_id && goalResult.payload.focus_id !== patch.focus_id) {
      return { ok: false, status: 409, reason: "Development goal belongs to a different focus." };
    }
  }
  if ("coachingCue" in payload || "coaching_cue" in payload) {
    patch.coaching_cue = normalizeNote(payload.coachingCue || payload.coaching_cue, 800) || null;
    changedFields.push("coaching_cue");
  }
  if ("successCriteria" in payload || "success_criteria" in payload) {
    patch.success_criteria = normalizeTextList(payload.successCriteria || payload.success_criteria);
    changedFields.push("success_criteria");
  }
  if ("pitchMode" in payload || "pitch_mode" in payload) {
    patch.pitch_mode = normalizePitchMode(payload.pitchMode || payload.pitch_mode);
    changedFields.push("pitch_mode");
  }
  if ("boardState" in payload || "board_state" in payload) {
    patch.board_state = await normalizeBoardState(payload.boardState || payload.board_state, before.board_state?.trainingArea);
    changedFields.push("board_state");
  }
  if ("status" in payload) {
    patch.status = normalizeInterventionStatus(payload.status);
    changedFields.push("status");
  }
  const params = buildTeamParams(scope);
  params.set("id", `eq.${interventionId}`);
  params.set("player_id", `eq.${playerId}`);
  params.set("row_version", `eq.${expectedRowVersion}`);
  params.set("deleted_at", "is.null");
  const result = await patchRows("idp_development_interventions", params, patch);
  if (!result.ok) return result;
  const intervention = result.payload?.[0] || null;
  if (!intervention) return { ok: false, status: 409, reason: "Individual exercise changed elsewhere. Reload and try again." };
  await insertAuditEvent(scope, {
    playerId,
    action: "development_intervention.updated",
    entityType: "idp_development_intervention",
    entityId: intervention.id,
    changedFields,
    beforeSummary: interventionAuditSummary(before),
    afterSummary: interventionAuditSummary(intervention),
  });
  const sync = await buildSyncMeta(scope, playerId);
  return { ok: true, payload: { schema: IDP_SCHEMA, intervention, sync: sync.ok ? sync.payload : null } };
}

async function archiveDevelopmentIntervention(payload, actor) {
  const scope = actorScope(actor);
  const interventionId = normalizeUuid(payload.id || payload.interventionId || payload.intervention_id);
  const playerId = normalizeText(payload.playerId || payload.player_id, 160);
  const expectedRowVersion = normalizeRowVersion(payload.rowVersion || payload.row_version || payload.expectedRowVersion || payload.expected_row_version);
  if (!interventionId || !playerId || !expectedRowVersion) {
    return { ok: false, status: 400, reason: "interventionId, playerId and rowVersion are required." };
  }
  const currentParams = buildTeamParams(scope);
  currentParams.set("select", "*");
  currentParams.set("id", `eq.${interventionId}`);
  currentParams.set("player_id", `eq.${playerId}`);
  currentParams.set("deleted_at", "is.null");
  currentParams.set("limit", "1");
  const current = await selectRows("idp_development_interventions", currentParams);
  if (!current.ok) return current;
  const before = current.payload?.[0] || null;
  if (!before) return { ok: false, status: 404, reason: "Individual exercise was not found." };
  if (Number(before.row_version) !== expectedRowVersion) return { ok: false, status: 409, reason: "Individual exercise changed elsewhere. Reload and try again." };
  const params = buildTeamParams(scope);
  params.set("id", `eq.${interventionId}`);
  params.set("player_id", `eq.${playerId}`);
  params.set("row_version", `eq.${expectedRowVersion}`);
  params.set("deleted_at", "is.null");
  const result = await patchRows("idp_development_interventions", params, archiveFields(before, scope.actorId, "exercise"));
  if (!result.ok) return result;
  const intervention = result.payload?.[0] || null;
  if (!intervention) return { ok: false, status: 409, reason: "Individual exercise changed elsewhere. Reload and try again." };
  await insertAuditEvent(scope, {
    playerId,
    action: "development_intervention.archived",
    entityType: "idp_development_intervention",
    entityId: intervention.id,
    changedFields: ["status", "deleted_at", "deleted_by"],
    beforeSummary: interventionAuditSummary(before),
    afterSummary: interventionAuditSummary(intervention),
  });
  const sync = await buildSyncMeta(scope, playerId);
  return { ok: true, payload: { schema: IDP_SCHEMA, intervention, sync: sync.ok ? sync.payload : null } };
}

function statusPayload(actor) {
  return {
    ok: true,
    schema: IDP_SCHEMA,
    mode: "player-development-system",
    enabled: true,
    scope: actorScope(actor),
    ownsPlayerIdentity: false,
    ownsClipMetadata: false,
    evidenceIsCurated: true,
  };
}

async function handleIdpRequest(req, res, actor) {
  const url = new URL(req.url || "/api/idp", "https://footballscience.local");
  if (url.searchParams.get("action") === "leadership-goal") {
    res.setHeader("Cache-Control","private, no-store");
    if (req.method !== "POST") return sendJson(res,405,{ok:false,reason:"Method not allowed."});
    if (url.searchParams.size !== 1 || !/^application\/json(?:\s*;|$)/i.test(req.headers?.["content-type"] || "")) {
      return sendJson(res,400,{ok:false,reason:"Send one assignment as JSON."});
    }
    const result = await saveLeadershipGoal(actor, await parseJsonBody(req,{maxBytes:12288}));
    return sendJson(res,result.status,result.payload);
  }
  if (url.searchParams.get("action") === "archive") {
    res.setHeader("Cache-Control", "private, no-store");
    if (!["GET", "POST"].includes(req.method)) return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    if (req.method === "POST" && String(req.headers?.["content-type"] || "").split(";")[0].trim().toLowerCase() !== "application/json") {
      return sendJson(res, 415, { ok: false, reason: "Send the archive action as JSON." });
    }
    const body = req.method === "POST" ? await parseJsonBody(req, { maxBytes: 1024 }) : undefined;
    const result = await handleIdpArchive({ actor, query: url.searchParams, body }, { audit: insertAuditEvent });
    return sendJson(res, result.status, result.payload);
  }
  if (url.searchParams.get("action") === "training") {
    res.setHeader("Cache-Control", "private, no-store");
    if (!["GET", "POST"].includes(req.method)) return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    if (req.method === "POST" && String(req.headers?.["content-type"] || "").split(";")[0].trim().toLowerCase() !== "application/json") {
      return sendJson(res, 415, { ok: false, reason: "Send a training decision as JSON." });
    }
    const body = req.method === "POST" ? await parseJsonBody(req, { maxBytes: 4096 }) : undefined;
    const { handleTraining } = require("./idp-training.js");
    const result = await handleTraining({ actor, query: url.searchParams, body });
    return sendJson(res, result.status, result.payload);
  }
  if (url.searchParams.get("action") === "profile-conversation") {
    res.setHeader("Cache-Control", "private, no-store");
    if (!["GET", "POST"].includes(req.method)) return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    const contentType = String(req.headers?.["content-type"] || "").split(";")[0].trim().toLowerCase();
    if (req.method === "POST" && contentType !== "application/json") {
      return sendJson(res, 415, { ok: false, reason: "Send the conversation as JSON." });
    }
    const body = req.method === "POST" ? await parseJsonBody(req, { maxBytes: 8192 }) : undefined;
    const result = await handleIdpProfileConversation({ actor, query: url.searchParams, body });
    return sendJson(res, result.status, result.payload);
  }
  if (url.searchParams.get("action") === "player-feedback-video") {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method !== "POST") return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    if (String(req.headers?.["content-type"] || "").split(";")[0].trim().toLowerCase() !== "application/json") {
      return sendJson(res, 415, { ok: false, reason: "Send a feedback ID as JSON." });
    }
    const body = await parseJsonBody(req, { maxBytes: 512 });
    const result = await handleStaffFeedbackVideo({ actor, query: url.searchParams, body });
    return sendJson(res, result.status, result.payload);
  }
  if (url.searchParams.get("action") === "player-history") {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method !== "GET") return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    const result = await handleIdpPlayerHistory({ actor, query: url.searchParams });
    return sendJson(res, result.status, result.payload);
  }
  const feedbackStatus = url.searchParams.get("action") === "player-feedback-status";
  const feedbackReply = url.searchParams.get("action") === "player-feedback-reply";
  if (feedbackStatus || feedbackReply || url.searchParams.get("action") === "player-feedback") {
    res.setHeader("Cache-Control", "private, no-store");
    const writeFeedback = (feedbackStatus || feedbackReply) && req.method === "POST";
    if (!writeFeedback && (req.method !== "GET" || feedbackReply)) return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    const contentType = String(req.headers?.["content-type"] || "").split(";")[0].trim().toLowerCase();
    if (writeFeedback && contentType !== "application/json") {
      return sendJson(res, 415, { ok: false, reason: "Send feedback as JSON." });
    }
    const body = writeFeedback ? await parseJsonBody(req, { maxBytes: feedbackReply ? 8192 : 4096 }) : undefined;
    const result = await handleProfileFeedback({ actor, query: url.searchParams, body });
    return sendJson(res, result.status, result.payload);
  }
  if (url.searchParams.get("action") === "player-sharing") {
    if (!["GET", "POST"].includes(req.method)) return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    res.setHeader("Cache-Control", "private, no-store");
    const body = req.method === "POST" ? await parseJsonBody(req, { maxBytes: 12 * 1024 }) : null;
    if (body === null && req.method === "POST") return sendJson(res, 400, { ok: false, reason: "Choose a saved IDP record." });
    const result = await handleIdpPlayerSharing({ actor, query: url.searchParams, body });
    return sendJson(res, result.status, result.payload);
  }
  if (url.searchParams.get("action") === "player-publication") {
    if (!["GET", "POST"].includes(req.method)) return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    res.setHeader("Cache-Control", "private, no-store");
    const body = req.method === "POST" ? await parseJsonBody(req, { maxBytes: 12 * 1024 }) : {};
    const result = await handleIdpPlayerPublication({ actor, playerId: url.searchParams.get("playerId"), body });
    return sendJson(res, result.status, result.payload);
  }
  if (req.method === "GET") {
    const action = normalizeText(url.searchParams.get("action") || "dashboard", 40);
    if (Object.hasOwn(clipBankMetadataActions, action)) return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    const query = Object.fromEntries(url.searchParams.entries());
    const result = action === "status"
      ? { ok: true, payload: statusPayload(actor) }
      : action === "sync"
        ? await getSyncStatus(query, actor)
        : action === "player"
          ? await getPlayerDevelopment(query, actor)
          : await listDashboard(query, actor);
    return sendJson(res, result.ok ? 200 : result.status || 500, result.ok ? result.payload : { ok: false, reason: result.reason });
  }

  const body = await parseJsonBody(req, { maxBytes: MAX_BODY_BYTES });
  const action = normalizeText(body.action || url.searchParams.get("action"), 80);
  if (Object.hasOwn(clipBankMetadataActions, action)) {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method !== "POST") return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    const result = await updateClipBankMetadata(body.clipBankItem, actor, clipBankMetadataActions[action]);
    return sendJson(res, result.ok ? 200 : result.status || 500, result.ok ? result.payload : { ok: false, reason: result.reason });
  }
  const result =
    action === "create-focus"
      ? await createFocus(body.focus || body, actor)
      : action === "update-focus"
        ? await updateFocus(body.focus || body, actor)
        : action === "archive-focus"
          ? await archiveFocus(body.focus || body, actor)
          : action === "delete-focus"
            ? { ok: false, status: 409, reason: "Archive the focus first. Delete is only available in History." }
            : action === "video-player-tagged"
              ? await upsertClipBankItem(body.clip || body, actor)
              : action === "review-clip-bank"
                ? await reviewClipBank(body.clipBankItem || body, actor)
                : action === "remove-clip-bank-item"
                  ? await removeClipBankItem(body.clipBankItem || body, actor)
                  : action === "add-evidence"
                    ? await addEvidence(body.evidence || body, actor)
                  : action === "update-evidence"
                    ? await updateEvidence(body.evidence || body, actor)
                    : action === "delete-evidence"
                      ? await deleteEvidence(body.evidence || body, actor)
                      : action === "assign-owner"
                        ? await assignOwner(body.ownership || body, actor)
                        : action === "complete-review"
                          ? await completeReview(body.review || body, actor)
                          : action === "create-goal"
                            ? await createDevelopmentGoal(body.goal || body, actor)
                            : action === "update-goal"
                              ? await updateDevelopmentGoal(body.goal || body, actor)
                              : action === "archive-goal"
                                ? await archiveDevelopmentGoal(body.goal || body, actor)
                                : action === "add-goal-checkin"
                                  ? await addGoalCheckin(body.checkin || body, actor)
                                  : action === "create-intervention"
                                    ? await createDevelopmentIntervention(body.intervention || body, actor)
                                    : action === "update-intervention"
                                      ? await updateDevelopmentIntervention(body.intervention || body, actor)
                                      : action === "archive-intervention"
                                        ? await archiveDevelopmentIntervention(body.intervention || body, actor)
                                        : { ok: false, status: 400, reason: "Unsupported IDP action." };
  return sendJson(res, result.ok ? 200 : result.status || 500, result.ok ? result.payload : { ok: false, reason: result.reason });
}

module.exports = {
  IDP_SCHEMA,
  addEvidence,
  addGoalCheckin,
  archiveFocus,
  archiveDevelopmentIntervention,
  archiveDevelopmentGoal,
  assignOwner,
  buildSyncMeta,
  completeReview,
  createDevelopmentGoal,
  createDevelopmentIntervention,
  createFocus,
  dashboardStatus,
  deleteEvidence,
  getSyncStatus,
  handleIdpRequest,
  normalizeCategory,
  removeClipBankItem,
  reviewClipBank,
  updateDevelopmentGoal,
  updateDevelopmentIntervention,
  updateEvidence,
  updateFocus,
  upsertClipBankItem,
};
