import {
  normalizeText,
  normalizeExerciseNote,
  normalizeImageUrl,
  normalizeDate,
  normalizeNumber,
  pickOption,
  normalizeLabelList,
  normalizeOptionalNumber,
} from "./idp-model-values.mjs";
import {
  idpDevelopmentCategories,
  idpFocusStatuses,
  idpClipBankStatuses,
  idpEvidenceTypes,
  maxObservationNoteLength,
  idpNextActionTypes,
  idpGoalRoles,
  idpGoalMetricTypes,
  idpGoalCadences,
  idpGoalStatuses,
} from "../constants/idp-options.mjs";
import {
  normalizeIdpClipPrincipleIds,
  IDP_CLIP_PRINCIPLE_IDS_KEY,
  MAX_IDP_CLIP_PRINCIPLES,
} from "../idp-clip-principles.mjs";
import { normalizeIdpClipClassification, IDP_CLIP_CLASSIFICATION_KEY } from "./idp-clip-classification.mjs";
import { uniqueMiniGamePrincipleIds } from "../../video-analysis/services/miniGamePrincipleService.js";
import { normalizeTacticalPitchMode, normalizeBoardState } from "./idp-board-state.mjs";

export { normalizeText, normalizeDate } from "./idp-model-values.mjs";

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
    ...(value.technicalSkillId || value.metadata?.technical_skill_id
      ? { technicalSkillId: normalizeText(value.technicalSkillId || value.metadata?.technical_skill_id, 160) } : {}),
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
    objective: normalizeExerciseNote(value.objective),
    coachingCue: normalizeExerciseNote(value.coachingCue || value.coaching_cue, 800),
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
