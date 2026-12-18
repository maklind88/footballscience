import { uniqueMiniGamePrincipleIds } from "../../video-analysis/services/miniGamePrincipleService.js";
import { IDP_CLIP_PRINCIPLE_IDS_KEY, MAX_IDP_CLIP_PRINCIPLES, normalizeIdpClipPrincipleIds } from "../idp-clip-principles.mjs";
import { IDP_CLIP_CLASSIFICATION_KEY, normalizeIdpClipClassification } from "./idp-clip-classification.mjs";
import {
  idpClipBankStatuses,
  idpDevelopmentCategories,
  idpEvidenceTypes,
  maxObservationNoteLength,
  idpFocusStatuses,
  idpGoalCadences,
  idpGoalMetricTypes,
  idpGoalRoles,
  idpGoalStatuses,
  idpNextActionTypes,
} from "../constants/idp-options.mjs";

export function normalizeText(value = "", maxLength = 240) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

const maxIdpProfileImageUrlLength = 900000;

function normalizeImageUrl(value = "") {
  return String(value ?? "").trim().replace(/\s+/g, "").slice(0, maxIdpProfileImageUrlLength);
}

export function normalizeDate(value = "") {
  const text = normalizeText(value, 24);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
}

function normalizeNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.round(number)) : fallback;
}

function normalizeOptionalNumber(value) {
  if (value === null || value === undefined || value === "") return "";
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number * 100) / 100 : "";
}

function normalizeDecimal(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(100, Math.max(0, Math.round(number * 10) / 10)) : fallback;
}

function normalizeBoardColor(value, fallback = "#38bdf8") {
  const color = normalizeText(value, 20);
  return /^#[0-9a-f]{6}$/i.test(color) ? color : fallback;
}

function normalizeBoardLineStyle(value, fallback = "dashed") {
  const style = normalizeText(value, 20).toLowerCase();
  return ["solid", "dashed", "dotted"].includes(style) ? style : fallback;
}

function normalizeBoardLineWidth(value, fallback = 2.4) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(6, Math.max(.25, number)) : fallback;
}

function normalizeBoardArrowType(value, fallback = "run") {
  const type = normalizeText(value, 20).toLowerCase();
  return ["arrow", "pass", "run", "line", "curve"].includes(type) ? type : fallback;
}

function normalizeTacticalElementType(value, fallback = "blue-player") {
  const type = normalizeText(value, 40).toLowerCase();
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

function normalizeTacticalPlayerBadge(value = "") {
  return normalizeText(value, 8).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 2);
}

function normalizeTacticalElement(value = {}, index = 0) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const type = normalizeTacticalElementType(value.type);
  const points = Array.isArray(value.points)
    ? value.points.slice(0, 200).map((point = {}) => ({
      x: normalizeDecimal(point.x, 50),
      y: normalizeDecimal(point.y, 50),
    }))
    : [];
  return {
    id: normalizeText(value.id || `tactical-${index + 1}`, 120),
    type,
    x: normalizeDecimal(value.x, 50),
    y: normalizeDecimal(value.y, 50),
    x2: value.x2 === null || value.x2 === undefined ? null : normalizeDecimal(value.x2, 50),
    y2: value.y2 === null || value.y2 === undefined ? null : normalizeDecimal(value.y2, 50),
    controlX: value.controlX === null || value.controlX === undefined ? null : normalizeDecimal(value.controlX, 50),
    controlY: value.controlY === null || value.controlY === undefined ? null : normalizeDecimal(value.controlY, 50),
    label: normalizeText(value.label, 180),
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
  return Array.isArray(values)
    ? values.slice(0, limit).map(normalizeTacticalElement).filter(Boolean)
    : [];
}

function normalizeTacticalFrame(value = {}, index = 0) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return {
    id: normalizeText(value.id || `tactical-frame-${index + 1}`, 120),
    label: normalizeText(value.label || `Frame ${index + 1}`, 80),
    elements: normalizeTacticalElements(value.elements),
  };
}

function normalizeTacticalFrames(values = []) {
  return Array.isArray(values)
    ? values.slice(0, 8).map(normalizeTacticalFrame).filter(Boolean)
    : [];
}

function normalizeTacticalPitchMode(value = "full") {
  const normalized = normalizeText(value, 40);
  const aliases = { half: "attacking-half", "final-third": "attacking-half", box: "goalkeeper" };
  const resolved = aliases[normalized] || normalized;
  return ["full", "full-wide", "attacking-half", "defending-half", "goalkeeper"].includes(resolved) ? resolved : "full";
}

function normalizeTacticalActiveFrameId(value = "", frames = []) {
  const activeFrameId = normalizeText(value, 120);
  return frames.some((frame) => frame.id === activeFrameId) ? activeFrameId : frames[0]?.id || "";
}

function normalizeBoardPlayer(value = {}, fallback = {}) {
  return {
    x: normalizeDecimal(value?.x, normalizeDecimal(fallback?.x, 50)),
    y: normalizeDecimal(value?.y, normalizeDecimal(fallback?.y, 70)),
  };
}

function normalizeBoardReferencePlayers(values = [], fallback = []) {
  const source = Array.isArray(values) && values.length ? values : fallback;
  return Array.isArray(source) ? source.slice(0, 6).map((item = {}, index) => ({
    id: normalizeText(item.id || `ref-${index + 1}`, 80),
    label: normalizeText(item.label || "REF", 24),
    x: normalizeDecimal(item.x, 50),
    y: normalizeDecimal(item.y, 45),
  })) : [];
}

function normalizeBoardCones(values = [], fallback = []) {
  const source = Array.isArray(values) && values.length ? values : fallback;
  return Array.isArray(source) ? source.slice(0, 12).map((item = {}, index) => ({
    id: normalizeText(item.id || `cone-${index + 1}`, 80),
    x: normalizeDecimal(item.x, 50),
    y: normalizeDecimal(item.y, 50),
  })) : [];
}

function normalizeBoardZones(values = [], fallback = []) {
  const source = Array.isArray(values) && values.length ? values : fallback;
  return Array.isArray(source) ? source.slice(0, 6).map((item = {}, index) => ({
    id: normalizeText(item.id || `zone-${index + 1}`, 80),
    label: normalizeText(item.label || "Development zone", 80),
    x: normalizeDecimal(item.x, 36),
    y: normalizeDecimal(item.y, 34),
    width: normalizeDecimal(item.width, 28),
    height: normalizeDecimal(item.height, 22),
  })) : [];
}

function normalizeBoardArrows(values = [], fallback = []) {
  const source = Array.isArray(values) && values.length ? values : fallback;
  return Array.isArray(source) ? source.slice(0, 8).map((item = {}, index) => {
    const type = normalizeBoardArrowType(item.type, "run");
    return {
      id: normalizeText(item.id || `arrow-${index + 1}`, 80),
      type,
      label: normalizeText(item.label || "Movement", 80),
      color: normalizeBoardColor(item.color, type === "pass" ? "#fbbf24" : "#38bdf8"),
      lineStyle: normalizeBoardLineStyle(item.lineStyle || item.line_style, type === "pass" ? "dotted" : type === "run" ? "dashed" : "solid"),
      lineWidth: normalizeBoardLineWidth(item.lineWidth || item.line_width, 2.5),
      from: { x: normalizeDecimal(item.from?.x, 45), y: normalizeDecimal(item.from?.y, 70) },
      to: { x: normalizeDecimal(item.to?.x, 60), y: normalizeDecimal(item.to?.y, 44) },
    };
  }) : [];
}

function normalizeBoardNotes(values = [], fallback = []) {
  const source = Array.isArray(values) && values.length ? values : fallback;
  return Array.isArray(source) ? source.slice(0, 6).map((item = {}, index) => ({
    id: normalizeText(item.id || `note-${index + 1}`, 80),
    text: normalizeText(item.text, 220),
    x: normalizeDecimal(item.x, 12),
    y: normalizeDecimal(item.y, 14),
  })).filter((item) => item.text) : [];
}

function normalizeBoardFrame(value = {}, index = 0, fallbackState = {}) {
  const hasOwn = (key) => Object.prototype.hasOwnProperty.call(value, key);
  return {
    id: normalizeText(value.id || `frame-${index + 1}`, 80),
    label: normalizeText(value.label || `Frame ${index + 1}`, 80),
    coachCue: normalizeText(value.coachCue || value.coach_cue, 220),
    playerCue: normalizeText(value.playerCue || value.player_cue, 220),
    clipAnchor: normalizeText(value.clipAnchor || value.clip_anchor, 160),
    player: normalizeBoardPlayer(value.player, fallbackState.player),
    referencePlayers: normalizeBoardReferencePlayers(value.referencePlayers, hasOwn("referencePlayers") ? [] : fallbackState.referencePlayers),
    cones: normalizeBoardCones(value.cones, hasOwn("cones") ? [] : fallbackState.cones),
    zones: normalizeBoardZones(value.zones, hasOwn("zones") ? [] : fallbackState.zones),
    arrows: normalizeBoardArrows(value.arrows, hasOwn("arrows") ? [] : fallbackState.arrows),
    notes: normalizeBoardNotes(value.notes, hasOwn("notes") ? [] : fallbackState.notes),
  };
}

function normalizeBoardFrameIndex(value, total = 1) {
  const count = Math.max(1, Number(total) || 1);
  const index = Number(value);
  return Number.isInteger(index) && index >= 0 && index < count ? index : 0;
}

function normalizeLabelList(values = []) {
  return Array.isArray(values)
    ? values.map((entry) => ({
      type: normalizeText(entry.type || entry.label_type || "mini_game_principle", 80),
      value: normalizeText(entry.value || entry.label_value, 160),
      label: normalizeText(entry.label || entry.label_text || entry.value || entry.label_value, 180),
    })).filter((entry) => entry.value || entry.label)
    : [];
}

function pickOption(value, options, fallback) {
  const text = normalizeText(value, 80);
  return options.includes(text) ? text : fallback;
}

function normalizeBoardState(value = {}) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const fallbackState = {
    player: normalizeBoardPlayer(source.player),
    referencePlayers: normalizeBoardReferencePlayers(source.referencePlayers),
    cones: normalizeBoardCones(source.cones),
    zones: normalizeBoardZones(source.zones),
    arrows: normalizeBoardArrows(source.arrows),
    notes: normalizeBoardNotes(source.notes),
  };
  const frames = Array.isArray(source.frames)
    ? source.frames.slice(0, 8).map((item = {}, index) => normalizeBoardFrame(item, index, fallbackState))
    : [];
  const activeFrameIndex = normalizeBoardFrameIndex(source.activeFrameIndex ?? source.active_frame_index, frames.length || 1);
  const primaryFrame = frames[activeFrameIndex] || frames[0] || {};
  const tacticalFrames = normalizeTacticalFrames(source.tacticalFrames || source.tactical_frames);
  const tacticalActiveFrameId = normalizeTacticalActiveFrameId(source.tacticalActiveFrameId || source.tactical_active_frame_id, tacticalFrames);
  const activeTacticalFrame = tacticalFrames.find((frame) => frame.id === tacticalActiveFrameId) || tacticalFrames[0] || null;
  const tacticalElements = normalizeTacticalElements(source.tacticalElements || source.tactical_elements || activeTacticalFrame?.elements || []);
  return {
    schema: normalizeText(source.schema || "idp-player-board-v1", 80),
    activeFrameIndex,
    tacticalPitchMode: normalizeTacticalPitchMode(source.tacticalPitchMode || source.tactical_pitch_mode || source.pitchMode || source.pitch_mode),
    tacticalActiveFrameId,
    tacticalFrames: tacticalFrames.map((frame) => ({
      ...frame,
      elements: frame.id === tacticalActiveFrameId ? tacticalElements : frame.elements,
    })),
    tacticalElements,
    visualImage: normalizeText(source.visualImage || source.visual_image, 4000),
    player: primaryFrame.player || fallbackState.player,
    referencePlayers: primaryFrame.referencePlayers || fallbackState.referencePlayers,
    cones: primaryFrame.cones || fallbackState.cones,
    zones: primaryFrame.zones || fallbackState.zones,
    arrows: primaryFrame.arrows || fallbackState.arrows,
    notes: primaryFrame.notes || fallbackState.notes,
    frames,
    linkedClipIds: Array.isArray(source.linkedClipIds) ? source.linkedClipIds.slice(0, 12).map((item) => normalizeText(item, 160)).filter(Boolean) : [],
  };
}

export function normalizeIdpProfile(value = {}) {
  return {
    id: normalizeText(value.id, 120),
    playerId: normalizeText(value.playerId || value.player_id, 160),
    playerName: normalizeText(value.playerName || value.player_name || value.name, 180),
    squadNumber: normalizeText(value.squadNumber || value.squad_number || value.number || value.shirtNumber || value.shirt_number, 20),
    position: normalizeText(value.position || value.positionLabel || value.position_label, 80),
    role: normalizeText(value.role || value.roleLabel || value.role_label || value.primaryRole, 120),
    photoUrl: normalizeImageUrl(value.photoUrl || value.photo_url || value.imageUrl || value.image_url || value.profileImageUrl || value.profile_image_url),
    ownerId: normalizeText(value.ownerId || value.owner_id || value.primaryOwnerId || value.primary_owner_id, 160),
    status: normalizeText(value.status || "active", 40),
    lastReviewOn: normalizeDate(value.lastReviewOn || value.last_review_on),
    nextReviewOn: normalizeDate(value.nextReviewOn || value.next_review_on || value.reviewDate),
    strengths: Array.isArray(value.strengths) ? value.strengths.map((item) => normalizeText(item, 120)).filter(Boolean) : [],
    leadershipProfile: normalizeText(value.leadershipProfile || value.leadership_profile, 600),
  };
}

function normalizeGameModelAction(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const snapshot = {
    actionId: normalizeText(value.actionId, 180),
    positionId: normalizeText(value.positionId, 20),
    positionLabel: normalizeText(value.positionLabel, 30),
    phase: normalizeText(value.phase, 80),
    subPhase: normalizeText(value.subPhase, 80),
    title: normalizeText(value.title, 180),
    when: normalizeText(value.when, 400),
    detail: normalizeText(value.detail, 1200),
  };
  return Object.values(snapshot).every(Boolean) ? snapshot : null;
}

export function normalizeIdpFocus(value = {}) {
  return {
    rowVersion: normalizeNumber(value.rowVersion || value.row_version, 1),
    id: normalizeText(value.id, 120),
    playerId: normalizeText(value.playerId || value.player_id, 160),
    title: normalizeText(value.title || value.primaryFocus, 180),
    description: normalizeText(value.description || value.focusAreas, 1200),
    category: pickOption(value.category, idpDevelopmentCategories, "Tactical"),
    focusLevel: normalizeText(value.focusLevel || value.focus_level || "main", 40),
    gameModelAction: normalizeGameModelAction(value.gameModelAction || value.metadata?.game_model_action),
    linkedPhase: normalizeText(value.linkedPhase || value.linked_phase, 80),
    linkedSubPhase: normalizeText(value.linkedSubPhase || value.linked_sub_phase, 80),
    teamPrincipleId: normalizeText(value.teamPrincipleId || value.team_principle_id, 120),
    miniGamePrincipleId: normalizeText(value.miniGamePrincipleId || value.mini_game_principle_id, 120),
    ownerId: normalizeText(value.ownerId || value.owner_id, 160),
    status: pickOption(value.status, idpFocusStatuses, "Active"),
    evidenceStatus: normalizeText(value.evidenceStatus || value.evidence_status || "Needs Evidence", 80),
    reviewDate: normalizeDate(value.reviewDate || value.review_date),
  };
}

export function normalizeIdpClipBankItem(value = {}) {
  return {
    id: normalizeText(value.id, 120),
    organizationId: normalizeText(value.organizationId || value.organization_id, 160),
    teamId: normalizeText(value.teamId || value.team_id, 160),
    playerId: normalizeText(value.playerId || value.player_id, 160),
    clipInstanceId: normalizeText(value.clipInstanceId || value.clip_instance_id || value.clipId, 160),
    rowVersion: normalizeNumber(value.rowVersion ?? value.row_version),
    idpPrincipleIds: normalizeIdpClipPrincipleIds(value.idpPrincipleIds ?? value.metadata?.[IDP_CLIP_PRINCIPLE_IDS_KEY]),
    idpClassification: normalizeIdpClipClassification(value.idpClassification ?? value.metadata?.[IDP_CLIP_CLASSIFICATION_KEY]),
    linkedFocusId: normalizeText(value.linkedFocusId || value.linked_focus_id, 160),
    status: pickOption(value.status, idpClipBankStatuses, "New"),
    sourceModule: normalizeText(value.sourceModule || value.source_module || "video-analysis", 80),
    matchId: normalizeText(value.matchId || value.match_id, 160),
    videoId: normalizeText(value.videoId || value.video_id, 160),
    matchTitle: normalizeText(value.matchTitle || value.match_title || value.title, 180),
    matchDate: normalizeDate(value.matchDate || value.match_date || value.date) || normalizeText(value.matchDate || value.match_date, 40),
    eventType: normalizeText(value.eventType || value.event_type || "training", 40),
    opponent: normalizeText(value.opponent, 180),
    videoTitle: normalizeText(value.videoTitle || value.video_title, 180),
    localVideoIdentifier: normalizeText(value.localVideoIdentifier || value.local_video_identifier, 240),
    clipDeliverySourceId: normalizeText(value.clipDeliverySourceId || value.clip_delivery_source_id, 160),
    clipDeliveryDurationMs: normalizeNumber(value.clipDeliveryDurationMs || value.clip_delivery_duration_ms, 0),
    startMs: normalizeNumber(value.startMs || value.start_ms, 0),
    endMs: normalizeNumber(value.endMs || value.end_ms, 0),
    phase: normalizeText(value.phase, 80),
    subPhase: normalizeText(value.subPhase || value.sub_phase, 80),
    outcome: normalizeText(value.outcome, 40),
    miniGamePrincipleId: normalizeText(value.miniGamePrincipleId || value.mini_game_principle_id, 120),
    miniGamePrinciples: normalizeLabelList(value.miniGamePrinciples || value.mini_game_principles || value.labels),
    durationMs: normalizeNumber(value.durationMs || value.duration_ms, 0),
    createdAt: normalizeText(value.createdAt || value.created_at, 80),
    reviewedAt: normalizeText(value.reviewedAt || value.reviewed_at, 80),
  };
}

export function idpClipBankPrincipleSelection(clip = {}) {
  if (Array.isArray(clip.idpPrincipleIds)) return clip.idpPrincipleIds;
  const inherited = Array.isArray(clip.miniGamePrinciples)
    ? clip.miniGamePrinciples.filter((entry) => entry?.type === "mini_game_principle") : [];
  return uniqueMiniGamePrincipleIds([
    clip.miniGamePrincipleId,
    ...inherited.flatMap((entry) => [entry.value, entry.label]),
  ]).slice(0, MAX_IDP_CLIP_PRINCIPLES);
}

export function normalizeIdpEvidence(value = {}) {
  return {
    id: normalizeText(value.id, 120),
    status: normalizeText(value.status || "active", 40),
    rowVersion: normalizeNumber(value.rowVersion ?? value.row_version),
    playerId: normalizeText(value.playerId || value.player_id, 160),
    focusId: normalizeText(value.focusId || value.focus_id, 160),
    evidenceType: pickOption(value.evidenceType || value.evidence_type, idpEvidenceTypes, "Coach Note"),
    clipBankItemId: normalizeText(value.clipBankItemId || value.clip_bank_item_id, 160),
    sourceModule: normalizeText(value.sourceModule || value.source_module || "idp", 80),
    sourceId: normalizeText(value.sourceId || value.source_id, 160),
    // Match the observation API so opening and resaving a note preserves the full text.
    note: String(value.note ?? "").replace(/\r\n/g, "\n").trim().slice(0, maxObservationNoteLength),
    createdAt: normalizeText(value.createdAt || value.created_at, 80),
  };
}

export function normalizeIdpReview(value = {}) {
  return {
    id: normalizeText(value.id, 120),
    playerId: normalizeText(value.playerId || value.player_id, 160),
    focusId: normalizeText(value.focusId || value.focus_id, 160),
    focusTitle: normalizeText(value.focusTitle || value.metadata?.focus_title, 180),
    decision: normalizeText(value.decision || value.metadata?.decision, 40),
    followUpOn: normalizeDate(value.followUpOn || value.metadata?.follow_up_on),
    createdBy: normalizeText(value.createdBy || value.created_by, 160),
    progressSummary: normalizeText(value.progressSummary || value.progress_summary, 1200),
    evidenceSummary: normalizeText(value.evidenceSummary || value.evidence_summary, 1200),
    coachNote: normalizeText(value.coachNote || value.coach_note, 800),
    nextAction: normalizeText(value.nextAction || value.next_action, 400),
    createdAt: normalizeText(value.createdAt || value.created_at, 80),
  };
}

export function normalizeIdpNextAction(value = {}) {
  return {
    id: normalizeText(value.id, 120),
    playerId: normalizeText(value.playerId || value.player_id, 160),
    focusId: normalizeText(value.focusId || value.focus_id, 160),
    actionType: pickOption(value.actionType || value.action_type, idpNextActionTypes, "Add Evidence"),
    title: normalizeText(value.title || value.nextAction, 180),
    ownerId: normalizeText(value.ownerId || value.owner_id, 160),
    dueOn: normalizeDate(value.dueOn || value.due_on),
    status: normalizeText(value.status || "open", 40),
  };
}

export function normalizeIdpDevelopmentGoal(value = {}) {
  return {
    id: normalizeText(value.id, 120),
    playerId: normalizeText(value.playerId || value.player_id, 160),
    focusId: normalizeText(value.focusId || value.focus_id, 160),
    goalRole: pickOption(value.goalRole || value.goal_role, idpGoalRoles, "supporting"),
    category: pickOption(value.category, idpDevelopmentCategories, "Tactical"),
    title: normalizeText(value.title, 180),
    description: normalizeText(value.description, 800),
    metricLabel: normalizeText(value.metricLabel || value.metric_label || "Coach observation", 160),
    metricType: pickOption(value.metricType || value.metric_type, idpGoalMetricTypes, "observation"),
    baselineValue: normalizeOptionalNumber(value.baselineValue ?? value.baseline_value),
    currentValue: normalizeOptionalNumber(value.currentValue ?? value.current_value),
    targetValue: normalizeOptionalNumber(value.targetValue ?? value.target_value),
    playerTracksAttempts: (value.playerTracksAttempts ?? value.player_tracks_attempts) === true,
    unit: normalizeText(value.unit, 40),
    cadence: pickOption(value.cadence, idpGoalCadences, "weekly"),
    dueOn: normalizeDate(value.dueOn || value.due_on),
    status: pickOption(value.status, idpGoalStatuses, "active"),
    rowVersion: Number(value.rowVersion || value.row_version || 1) || 1,
    createdBy: normalizeText(value.createdBy || value.created_by, 160),
    updatedBy: normalizeText(value.updatedBy || value.updated_by, 160),
    createdAt: normalizeText(value.createdAt || value.created_at, 80),
    updatedAt: normalizeText(value.updatedAt || value.updated_at, 80),
  };
}

export function normalizeIdpGoalCheckin(value = {}) {
  return {
    id: normalizeText(value.id, 120),
    playerId: normalizeText(value.playerId || value.player_id, 160),
    focusId: normalizeText(value.focusId || value.focus_id, 160),
    goalId: normalizeText(value.goalId || value.goal_id, 160),
    entrySource: (value.entrySource ?? value.entry_source) === "player_attempts" ? "player_attempts" : "staff",
    value: normalizeOptionalNumber(value.value),
    confidence: normalizeOptionalNumber(value.confidence),
    note: normalizeText(value.note, 800),
    statusSnapshot: normalizeText(value.statusSnapshot || value.status_snapshot, 80),
    checkinOn: normalizeDate(value.checkinOn || value.checkin_on),
    rowVersion: Number(value.rowVersion || value.row_version || 1) || 1,
    createdBy: normalizeText(value.createdBy || value.created_by, 160),
    updatedBy: normalizeText(value.updatedBy || value.updated_by, 160),
    createdAt: normalizeText(value.createdAt || value.created_at, 80),
    updatedAt: normalizeText(value.updatedAt || value.updated_at, 80),
  };
}

export function normalizeIdpPlayerGoalAttempts(value) {
  const goalId = normalizeText(value?.goalId, 160);
  const weekStart = normalizeDate(value?.weekStart);
  const weekEnd = normalizeDate(value?.weekEnd);
  const { target, total } = value ?? {};
  if (!goalId || !weekStart || !weekEnd || weekEnd < weekStart || !Number.isSafeInteger(target) || target < 1
    || !Number.isSafeInteger(total) || total < 0) return null;
  const entries = (Array.isArray(value.entries) ? value.entries : []).flatMap((entry) => {
    const sessionDate = normalizeDate(entry?.sessionDate);
    const attempts = entry?.attempts;
    return sessionDate && Number.isSafeInteger(attempts) && attempts >= 0 ? [{ sessionDate, attempts }] : [];
  });
  return { goalId, weekStart, weekEnd, target, total, entries };
}

export function normalizeIdpMilestone(value = {}) {
  return {
    id: normalizeText(value.id, 120),
    playerId: normalizeText(value.playerId || value.player_id, 160),
    focusId: normalizeText(value.focusId || value.focus_id, 160),
    milestoneType: normalizeText(value.milestoneType || value.milestone_type || value.title, 160),
    title: normalizeText(value.title || value.milestoneType || value.milestone_type, 180),
    occurredOn: normalizeDate(value.occurredOn || value.occurred_on) || normalizeDate(value.createdAt || value.created_at),
    sourceModule: normalizeText(value.sourceModule || value.source_module || "idp", 80),
    sourceId: normalizeText(value.sourceId || value.source_id, 160),
    createdBy: normalizeText(value.createdBy || value.created_by, 160),
    createdAt: normalizeText(value.createdAt || value.created_at, 80),
  };
}

export function normalizeIdpDevelopmentIntervention(value = {}) {
  return {
    id: normalizeText(value.id, 120),
    playerId: normalizeText(value.playerId || value.player_id, 160),
    focusId: normalizeText(value.focusId || value.focus_id, 160),
    goalId: normalizeText(value.goalId || value.goal_id, 160),
    title: normalizeText(value.title || "Individual exercise", 180),
    objective: normalizeText(value.objective, 800),
    coachingCue: normalizeText(value.coachingCue || value.coaching_cue, 800),
    successCriteria: Array.isArray(value.successCriteria || value.success_criteria)
      ? (value.successCriteria || value.success_criteria).map((item) => normalizeText(item, 160)).filter(Boolean).slice(0, 6)
      : [],
    pitchMode: normalizeTacticalPitchMode(value.pitchMode || value.pitch_mode || value.boardState?.tacticalPitchMode || value.board_state?.tacticalPitchMode || "full"),
    boardState: normalizeBoardState(value.boardState || value.board_state),
    status: normalizeText(value.status || "active", 40),
    rowVersion: Number(value.rowVersion || value.row_version || 1) || 1,
    createdBy: normalizeText(value.createdBy || value.created_by, 160),
    updatedBy: normalizeText(value.updatedBy || value.updated_by, 160),
    createdAt: normalizeText(value.createdAt || value.created_at, 80),
    updatedAt: normalizeText(value.updatedAt || value.updated_at, 80),
  };
}
