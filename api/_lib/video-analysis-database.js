const { createHash } = require("node:crypto");
const { setPlayerVideoArchive } = require("./video-analysis-player-archive.js");
const { matchBench } = require("./video-analysis-bench.js");
const { importEvents } = require("./video-analysis-event-import.js");
const { playlistSharing } = require("./video-analysis-playlist-sharing.js");
const { localPlaybackTicket } = require("./video-analysis-local-playback.js");
const { parseJsonBody, sendJson } = require("./supabase-admin.js");
const {
  MAX_BODY_BYTES,
  asLimit,
  asOffset,
  asMs,
  actorScope,
  buildTeamParams,
  containsForbiddenVideoPayload,
  dbRequest,
  insertRow,
  normalizeCodingMode,
  normalizeDescriptorType,
  normalizeLabelType,
  normalizeNote,
  normalizeOutcome,
  normalizePlayerRole,
  normalizeText,
  normalizeUuid,
  patchRows,
  rejectForbiddenPayload,
  selectRows,
} = require("./video-analysis-database-core.js");
const { DISCONNECTED_VIDEO_STATUS, createIdpSession, disconnectVideoLink, listMatches, normalizeMetadata, normalizeVideoEventType, updateMatchLink } = require("./video-analysis-library-database.js");
const { archiveCodingTemplate, listCodingTemplates, saveCodingTemplate } = require("./video-analysis-coding-template-database.js");
const {
  addPresentationClip,
  archivePresentation,
  getPresentation,
  listPresentations,
  saveDrawingLayer,
  savePresentation,
  saveShareTargets,
  saveSmartCollection,
  saveSmartCollectionShareTargets,
} = require("./video-analysis-presentation-database.js");
const { upsertClipBankItem } = require("./idp-database.js");
const { readTrainingSetup, saveTrainingSetup } = require("./video-analysis-training.js");
const { saveReviewSession } = require("./video-analysis-review-database.js");
const {
  getCollaborationState,
  joinCollaborationSession,
  leaveCollaborationSession,
  recordClipAnalysisOperation,
  recordClipBatchOperation,
  recordClipLifecycleOperation,
  startCollaborationSession,
} = require("./video-analysis-collaboration-database.js");
const {
  listTimelineOperations,
  listTimelines,
  saveTimeline,
} = require("./video-analysis-workstation-database.js");
const {
  listTrackingWorkspace,
  saveDynamicGraphic,
  saveObjectTrack,
  saveTrackCorrection,
} = require("./video-analysis-tracking-database.js");
const {
  listPitchCalibration,
  savePitchCalibration,
} = require("./video-analysis-spatial-database.js");
const {
  listMediaWorkspace,
  saveExportManifest,
  saveMediaAngle,
} = require("./video-analysis-media-database.js");
const {
  completePortableMedia,
  listPortableMedia,
  openPortableMedia,
  reservePortableMedia,
  resumePlayerClipDelivery,
  revokePortableMedia,
} = require("./video-analysis-portable-database.js");
const { listPlayerClipDeliveryStatus } = require("./video-analysis-player-delivery-database.js");
const { listPlayerClipHistory } = require("./video-analysis-player-clip-history.js");
const { listAnalysisFacts } = require("./video-analysis-intelligence-database.js");
const { storagePhase, displayedPhase, filterPhase } = require("./video-analysis-player-phase.js");
const {
  attachClipSharingState,
  buildClipSharingMetadata,
  canActorMutateClip,
  canActorViewClip,
  normalizeClipVisibility,
} = require("./video-analysis-clip-sharing.js");

const VIDEO_ANALYSIS_SCHEMA = "footballscience-video-analysis-v2";

function rowList(result) {
  return result.ok && Array.isArray(result.payload) ? result.payload : [];
}

function buildClipSearchParams(query = {}, scope = actorScope()) {
  const params = buildTeamParams(scope);
  params.set("select", "*");
  params.set("status", "eq.active");
  const matchId = normalizeUuid(query.matchId || query.match_id);
  const matchIds = Array.isArray(query.matchIds || query.match_ids)
    ? (query.matchIds || query.match_ids).map(normalizeUuid).filter(Boolean)
    : [];
  if (matchId) params.set("match_id", `eq.${matchId}`);
  else if (matchIds.length) params.set("match_id", `in.(${matchIds.join(",")})`);
  if (normalizeUuid(query.videoId || query.video_id)) params.set("video_id", `eq.${normalizeUuid(query.videoId || query.video_id)}`);
  filterPhase(params, normalizeText(query.phase, 80));
  if (normalizeText(query.subPhase || query.sub_phase, 80)) params.set("sub_phase", `eq.${normalizeText(query.subPhase || query.sub_phase, 80)}`);
  if (normalizeText(query.outcome, 40)) params.set("outcome", `eq.${normalizeOutcome(query.outcome)}`);
  if (normalizeText(query.teamPrincipleId || query.team_principle_id || query.principleId, 120)) {
    params.set("team_principle_id", `eq.${normalizeText(query.teamPrincipleId || query.team_principle_id || query.principleId, 120)}`);
  }
  params.set("order", query.searchMode === "words" ? "created_at.desc,id.desc" : "start_ms.asc,id.asc");
  params.set("limit", String(asLimit(query.limit)));
  params.set("offset", String(asOffset(query.offset)));
  return params;
}

async function matchIdsForDate(query = {}, scope = {}) {
  const date = normalizeText(query.date || query.matchDate || query.match_date, 20);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || normalizeUuid(query.matchId || query.match_id)) return [];
  const params = buildTeamParams(scope);
  params.set("select", "id");
  params.set("match_date", `eq.${date}`);
  params.set("status", "eq.active");
  params.set("limit", "500");
  const result = await selectRows("video_matches", params);
  if (!result.ok) return result;
  return rowList(result).map((row) => row.id).filter(Boolean);
}

function normalizeVideoSourcePayload(payload = {}, actor = {}) {
  rejectForbiddenPayload(payload);
  const scope = actorScope(actor);
  const displayName = normalizeText(payload.displayName || payload.title || "Local match video", 180);
  const localVideoIdentifier = normalizeText(payload.localVideoIdentifier || payload.local_video_identifier, 240);
  if (localVideoIdentifier.length < 8) {
    const error = new Error("Local video identifier is required.");
    error.status = 400;
    throw error;
  }
  return {
    ...scope,
    matchId: normalizeUuid(payload.matchId || payload.match_id),
    title: normalizeText(payload.matchTitle || payload.title || displayName, 180),
    matchDate: normalizeText(payload.matchDate || payload.match_date, 20) || null,
    eventType: normalizeVideoEventType(payload.eventType || payload.event_type || payload.type),
    scheduleEventId: normalizeText(payload.scheduleEventId || payload.schedule_event_id, 160) || null,
    scheduleDayKey: normalizeText(payload.scheduleDayKey || payload.schedule_day_key, 40) || null,
    opponent: normalizeText(payload.opponent, 180) || null,
    displayName,
    localVideoIdentifier,
    durationMs: asMs(payload.durationMs || payload.duration_ms, 0),
    fileSizeBytes: Number.isFinite(Number(payload.fileSizeBytes || payload.file_size_bytes))
      ? Math.max(0, Math.round(Number(payload.fileSizeBytes || payload.file_size_bytes)))
      : null,
    actorId: scope.actorId,
  };
}

function normalizeDescriptors(payload = {}) {
  const source = payload.descriptors || {};
  const entries = Array.isArray(source)
    ? source
    : Object.entries(source).map(([type, value]) => ({ type, value }));
  return entries
    .map((entry = {}) => ({
      type: normalizeDescriptorType(entry.type || entry.descriptorType || entry.descriptor_type),
      value: normalizeText(entry.value || entry.descriptorValue || entry.descriptor_value, 180),
      label: normalizeText(entry.label || entry.descriptorLabel || entry.descriptor_label, 180) || null,
    }))
    .filter((entry) => entry.value)
    .slice(0, 80);
}

function clipKindValue(clip = {}) {
  const value = normalizeText(clip.metadata?.clipKind || clip.metadata?.clip_kind, 80);
  return value === "sub_phase" ? "subPhase" : value;
}

function normalizeLabels(payload = {}, clip = {}) {
  const clipKind = clipKindValue(clip);
  let base = [
    ["phase", clip.phase, clip.phase],
    ["sub_phase", clip.subPhase, clip.subPhase],
    ["team_principle", clip.teamPrincipleId, clip.teamPrincipleId],
    ["mini_game_principle", clip.miniGamePrincipleId, clip.miniGamePrincipleId],
    ["outcome", clip.outcome, clip.outcome],
  ];
  if (clipKind === "player") {
    base = [];
  } else if (clipKind === "phase") {
    base = [["phase", clip.phase, clip.phase]];
  } else if (clipKind === "subPhase") {
    base = [
      ["sub_phase", clip.subPhase, clip.subPhase],
      ["team_principle", clip.teamPrincipleId, clip.teamPrincipleId],
      ["mini_game_principle", clip.miniGamePrincipleId, clip.miniGamePrincipleId],
      ["outcome", clip.outcome, clip.outcome],
    ];
  } else if (clipKind === "miniGamePrinciple") {
    base = [["mini_game_principle", clip.miniGamePrincipleId, clip.miniGamePrincipleId]];
  }
  const custom = Array.isArray(payload.labels) ? payload.labels : [];
  const seen = new Set();
  return custom.map((entry = {}) => ({
      type: entry.type || entry.labelType || entry.label_type,
      value: entry.value || entry.labelValue || entry.label_value,
      label: entry.label || entry.labelText || entry.label_text,
    }))
    .concat(base.map(([type, value, label]) => ({ type, value, label })))
    .map((entry = {}) => ({
      type: normalizeLabelType(entry.type),
      value: normalizeText(entry.value, 180),
      label: normalizeText(entry.label, 180) || null,
    }))
    .filter((entry) => entry.value)
    .filter((entry) => {
      const key = `${entry.type}:${entry.value}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 80);
}

function normalizeClipPayload(payload = {}, actor = {}) {
  rejectForbiddenPayload(payload);
  const scope = actorScope(actor);
  const startMs = asMs(payload.startMs ?? payload.start_ms);
  const endMs = asMs(payload.endMs ?? payload.end_ms);
  if (endMs <= startMs) {
    const error = new Error("Clip end_ms must be greater than start_ms.");
    error.status = 400;
    throw error;
  }
  const matchId = normalizeUuid(payload.matchId || payload.match_id);
  const videoId = normalizeUuid(payload.videoId || payload.video_id);
  if (!matchId || !videoId) {
    const error = new Error("match_id and video_id are required.");
    error.status = 400;
    throw error;
  }
  const players = Array.isArray(payload.players) ? payload.players : [];
  if (players.length > 64) {
    throw Object.assign(new Error("Select at most 64 players per clip."), { status: 400 });
  }
  const tags = Array.isArray(payload.tags) ? payload.tags : [];
  const metadata = normalizeMetadata(payload.metadata);
  const clip = {
    ...scope,
    id: normalizeUuid(payload.id),
    expectedRevision: Math.max(0, Math.round(Number(payload.expectedRevision ?? payload.expected_revision) || 0)) || null,
    collaborationSessionId: normalizeUuid(payload.collaborationSessionId || payload.collaboration_session_id) || null,
    clientId: normalizeText(payload.clientId || payload.client_id, 160) || null,
    matchId,
    videoId,
    startMs,
    endMs,
    period: normalizeText(payload.period, 40) || null,
    phase: normalizeText(payload.phase, 80) || "In Possession",
    subPhase: normalizeText(payload.subPhase || payload.sub_phase, 80) || "Build Up",
    teamPrincipleId: normalizeText(payload.teamPrincipleId || payload.team_principle_id, 120) || null,
    miniGamePrincipleId: normalizeText(payload.miniGamePrincipleId || payload.mini_game_principle_id, 120) || null,
    outcome: normalizeOutcome(payload.outcome),
    codingMode: normalizeCodingMode(payload.codingMode || payload.coding_mode),
    codingTemplateId: normalizeUuid(payload.codingTemplateId || payload.coding_template_id) || null,
    codingButtonId: normalizeUuid(payload.codingButtonId || payload.coding_button_id) || null,
    preRollMs: asMs(payload.preRollMs || payload.pre_roll_ms, 0),
    postRollMs: asMs(payload.postRollMs || payload.post_roll_ms, 0),
    visibility: normalizeClipVisibility(
      payload.visibility || payload.clipVisibility || payload.clip_visibility || metadata.visibility || (payload.isShared === true || payload.is_shared === true ? "team" : ""),
      players.length ? "idp" : "private"
    ),
    metadata,
    note: normalizeNote(payload.note || payload.notes, 4000),
    tags: tags.map((tag) => normalizeText(tag, 80)).filter(Boolean).slice(0, 20),
    players: players
      .map((player) => ({
        playerId: normalizeText(player.playerId || player.player_id || player.id, 160),
        playerLabel: normalizeText(player.playerLabel || player.player_label || player.label || player.name, 180) || null,
        role: normalizePlayerRole(player.role),
      }))
      .filter((player) => player.playerId),
  };
  return {
    ...clip,
    descriptors: normalizeDescriptors(payload),
    labels: normalizeLabels(payload, clip),
  };
}

async function findExistingVideo(scope, localVideoIdentifier) {
  const params = buildTeamParams(scope);
  params.set("select", "*");
  params.set("local_video_identifier", `eq.${localVideoIdentifier}`);
  params.set("status", "neq.archived");
  params.set("limit", "1");
  const result = await selectRows("video_videos", params);
  return result.ok ? result.payload[0] || null : null;
}

async function createLocalVideoSource(payload, actor) {
  const normalized = normalizeVideoSourcePayload(payload, actor);
  const scope = { organizationId: normalized.organizationId, teamId: normalized.teamId };
  const matchMetadata = { eventType: normalized.eventType, scheduleEventId: normalized.scheduleEventId, scheduleDayKey: normalized.scheduleDayKey || normalized.matchDate, linkedFrom: "video-analysis-library" };
  let video = await findExistingVideo(scope, normalized.localVideoIdentifier);
  if (video && normalized.matchId && normalized.matchId !== video.match_id) {
    return { ok: false, status: 409, reason: "This file is registered to another match or training session." };
  }
  let matchId = video?.match_id || normalized.matchId;
  let match = null;
  if (!matchId) {
    const matchResult = await insertRow("video_matches", {
      organization_id: normalized.organizationId,
      team_id: normalized.teamId,
      title: normalized.title,
      match_date: normalized.matchDate,
      opponent: normalized.opponent,
      created_by: normalized.actorId,
      metadata: Object.fromEntries(Object.entries(matchMetadata).filter(([, value]) => value)),
    });
    if (!matchResult.ok) return matchResult;
    match = matchResult.payload?.[0] || null;
    matchId = match?.id;
  } else if (normalized.matchDate || normalized.scheduleEventId || normalized.eventType) {
    const params = buildTeamParams(scope);
    params.set("id", `eq.${matchId}`);
    const existingMatchResult = await selectRows("video_matches", params);
    const existingMatch = existingMatchResult.ok ? existingMatchResult.payload?.[0] || null : null;
    if (!normalized.matchId && existingMatch?.metadata?.sessionKind === "idp") {
      return { ok: false, status: 409, reason: "This file is already linked to an IDP session." };
    }
    const metadata = {
      ...normalizeMetadata(existingMatch?.metadata),
      ...Object.fromEntries(Object.entries(matchMetadata).filter(([, value]) => value)),
    };
    const patch = {
      metadata,
      match_date: normalized.matchDate || existingMatch?.match_date || null,
    };
    const patched = await patchRows("video_matches", params, patch);
    if (!patched.ok) return patched;
    match = patched.payload?.[0] || existingMatch;
  }
  if (!video) {
    const videoResult = await insertRow("video_videos", {
      organization_id: normalized.organizationId,
      team_id: normalized.teamId,
      match_id: matchId,
      title: normalized.displayName,
      duration_ms: normalized.durationMs,
      local_video_identifier: normalized.localVideoIdentifier,
      created_by: normalized.actorId,
    });
    if (!videoResult.ok) return videoResult;
    video = videoResult.payload?.[0] || null;
  }
  const sourceResult = await insertRow("video_sources", {
    organization_id: normalized.organizationId,
    team_id: normalized.teamId,
    match_id: video.match_id || matchId,
    video_id: video.id,
    local_video_identifier: normalized.localVideoIdentifier,
    display_name: normalized.displayName,
    duration_ms: normalized.durationMs,
    file_size_bytes: normalized.fileSizeBytes,
    created_by: normalized.actorId,
  });
  if (!sourceResult.ok && sourceResult.status !== 409) return sourceResult;
  if (video.status === DISCONNECTED_VIDEO_STATUS) {
    const params = buildTeamParams(scope);
    params.set("id", `eq.${video.id}`);
    params.set("match_id", `eq.${video.match_id}`);
    params.set("status", `eq.${DISCONNECTED_VIDEO_STATUS}`);
    const linked = await patchRows("video_videos", params, { status: "active" });
    if (!linked.ok) return linked;
    if (!linked.payload?.length) return { ok: false, status: 409, reason: "The video link changed. Reload and try again." };
    video = linked.payload[0];
  }
  return { ok: true, payload: { schema: VIDEO_ANALYSIS_SCHEMA, match, video, source: sourceResult.payload?.[0] || null } };
}

async function findClipById(scope = {}, id = "") {
  const clipId = normalizeUuid(id);
  if (!clipId) return null;
  const params = buildTeamParams(scope);
  params.set("select", "*");
  params.set("id", `eq.${clipId}`);
  params.set("limit", "1");
  const result = await selectRows("video_clip_instances", params);
  return result.ok ? result.payload?.[0] || null : null;
}

async function clipHasPlayerLinks(scope = {}, clipId = "") {
  const id = normalizeUuid(clipId);
  if (!id) return false;
  const params = buildTeamParams(scope);
  params.set("select", "id");
  params.set("clip_instance_id", `eq.${id}`);
  params.set("archived_at", "is.null");
  params.set("limit", "1");
  const result = await selectRows("video_clip_players", params);
  return result.ok && Boolean(result.payload?.[0]?.id);
}

function uniqueIds(values = []) {
  return Array.from(new Set(values.map(normalizeUuid).filter(Boolean)));
}

function mapRowsById(rows = []) {
  const map = new Map();
  for (const row of rows) {
    if (row?.id) map.set(row.id, row);
  }
  return map;
}

async function selectSourceRows(table, scope = {}, ids = [], select = "*") {
  const safeIds = uniqueIds(ids);
  if (!safeIds.length) return [];
  const params = buildTeamParams(scope);
  params.set("select", select);
  params.set("id", `in.(${safeIds.join(",")})`);
  params.set("limit", String(Math.max(1, safeIds.length)));
  const result = await selectRows(table, params);
  return result.ok ? rowList(result) : [];
}

function clipSourceMetadata(clip = {}, matchMap = new Map(), videoMap = new Map()) {
  const match = matchMap.get(clip.match_id) || {};
  const video = videoMap.get(clip.video_id) || {};
  const metadata = normalizeMetadata(match.metadata);
  const explicitType = normalizeText(metadata.eventType || metadata.event_type || match.event_type, 40);
  const title = normalizeText(match.title || metadata.title || video.title, 180);
  const inferredType = explicitType
    ? normalizeVideoEventType(explicitType)
    : (normalizeText(match.opponent || metadata.opponent, 180) || /\bmatch\b|\s@\s|\svs\.?\s/i.test(title) ? "match" : "training");
  return {
    phase: displayedPhase(clip),
    match_title: title,
    match_date: normalizeText(match.match_date || metadata.matchDate || metadata.match_date, 20),
    event_type: inferredType,
    opponent: normalizeText(match.opponent || metadata.opponent, 180),
    video_title: normalizeText(video.title, 180),
    video_source_identifier: normalizeText(video.local_video_identifier, 240),
    video_duration_ms: asMs(video.duration_ms),
  };
}

async function attachClipRelations(clips, scope) {
  const ids = clips.map((clip) => clip.id).filter(Boolean);
  if (!ids.length) return clips;
  const idFilter = `in.(${ids.join(",")})`;
  const childParams = (select) => {
    const params = buildTeamParams(scope);
    params.set("select", select);
    params.set("clip_instance_id", idFilter);
    params.set("archived_at", "is.null");
    return params;
  };
  // A single page of clips can exceed the REST row limit in its child tables.
  async function readRelations(table) {
    const params = childParams("*");
    params.set("order", "created_at.asc,id.asc");
    params.set("limit", "1000");
    const payload = [];
    for (;;) {
      params.set("offset", String(payload.length));
      const result = await selectRows(table, params);
      if (!result.ok) throw Object.assign(new Error("Could not load all clip details."), { status: result.status });
      payload.push(...result.payload);
      if (result.payload.length < 1000) return { ok: true, payload };
    }
  }
  const [players, tags, notes, labels, descriptors, matches, videos] = await Promise.all([
    readRelations("video_clip_players"),
    readRelations("video_clip_tags"),
    readRelations("video_clip_notes"),
    readRelations("video_clip_labels"),
    readRelations("video_clip_descriptors"),
    selectSourceRows("video_matches", scope, clips.map((clip) => clip.match_id), "id,title,match_date,opponent,metadata"),
    selectSourceRows("video_videos", scope, clips.map((clip) => clip.video_id), "id,title,match_id,duration_ms,local_video_identifier"),
  ]);
  const byClip = (rows) => {
    const map = new Map();
    for (const row of rowList(rows)) {
      const list = map.get(row.clip_instance_id) || [];
      list.push(row);
      map.set(row.clip_instance_id, list);
    }
    return map;
  };
  const playerMap = byClip(players);
  const tagMap = byClip(tags);
  const noteMap = byClip(notes);
  const labelMap = byClip(labels);
  const descriptorMap = byClip(descriptors);
  const matchMap = mapRowsById(matches);
  const videoMap = mapRowsById(videos);
  return clips.map((clip) => attachClipSharingState({
    ...clip,
    ...clipSourceMetadata(clip, matchMap, videoMap),
    players: playerMap.get(clip.id) || [],
    tags: (tagMap.get(clip.id) || []).map((entry) => entry.tag),
    notes: noteMap.get(clip.id) || [],
    labels: labelMap.get(clip.id) || [],
    descriptors: descriptorMap.get(clip.id) || [],
  }));
}

function searchWords(value) {
  return normalizeText(value, 4000).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
}

function clipMatchesSearch(clip = {}, search = "", words = null) {
  if (!search) return true;
  const fields = [clip.phase, clip.sub_phase, clip.outcome, clip.team_principle_id, clip.mini_game_principle_id,
    clip.match_title, clip.video_title, clip.opponent, clip.match_date, clip.event_type]
    .concat(clip.tags || [])
    .concat((clip.players || []).map((player) => player.player_label || player.player_id))
    .concat((clip.notes || []).map((note) => note.note))
    .concat((clip.labels || []).map((label) => label.label_text || label.label_value))
    .concat((clip.descriptors || []).map((descriptor) => descriptor.descriptor_label || descriptor.descriptor_value));
  if (!words) return fields.some((value) => normalizeText(value, 4000).toLowerCase().includes(search));
  const tokens = fields.flatMap(searchWords);
  return words.length > 0 && words.every(word => tokens.some(token => token.startsWith(word)));
}

function clipMatchesPrinciple(clip, principleId) {
  const matches = (value) => normalizeText(value, 180).toLowerCase() === principleId;
  return matches(clip.mini_game_principle_id) || (clip.labels || []).some((label) => label.label_type === "mini_game_principle"
    && (matches(label.label_value) || matches(label.label_text)));
}

function parseClipLibraryFacets(query = {}) {
  if (query.searchMode !== "words" || typeof query.libraryFacets !== "string" || query.libraryFacets.length > 20000) return {};
  let parsed;
  try { parsed = JSON.parse(query.libraryFacets); } catch { return {}; }
  const read = (key, length) => Array.isArray(parsed?.[key])
    ? parsed[key].filter((item) => typeof item === "string").map((item) => normalizeText(item, length)).filter(Boolean) : [];
  return { subPhase: read("subPhase", 80), outcome: read("outcome", 40), playerId: read("playerId", 160), miniGamePrincipleId: read("miniGamePrincipleId", 120) };
}

function clipMatchesLibraryFacets(clip, facets) {
  const matchesAny = (values, test) => !values?.length || values.some(test);
  return matchesAny(facets.subPhase, value => value === clip.sub_phase)
    && matchesAny(facets.outcome, value => normalizeOutcome(value) === clip.outcome)
    && matchesAny(facets.playerId, value => (clip.players || []).some(player => player.player_id === value))
    && matchesAny(facets.miniGamePrincipleId, value => clipMatchesPrinciple(clip, value.toLowerCase()));
}

function clipMatchesFilters(clip = {}, query = {}) {
  const playerId = normalizeText(query.playerId || query.player_id, 160);
  const unit = normalizeText(query.unit, 120).toLowerCase();
  const descriptorValue = normalizeText(query.descriptorValue || query.descriptor_value, 180).toLowerCase();
  const miniGamePrincipleId = normalizeText(query.miniGamePrincipleId || query.mini_game_principle_id, 120).toLowerCase();
  if (playerId && !(clip.players || []).some((player) => player.player_id === playerId)) return false;
  if (unit && !(clip.descriptors || []).some((entry) => entry.descriptor_type === "unit" && normalizeText(entry.descriptor_value, 180).toLowerCase() === unit)) return false;
  if (descriptorValue && !(clip.descriptors || []).some((entry) => normalizeText(entry.descriptor_value, 180).toLowerCase() === descriptorValue)) return false;
  return !miniGamePrincipleId || clipMatchesPrinciple(clip, miniGamePrincipleId);
}

// A check covers up to five normal pages without loading notes, labels or media.
function timelineVersions(rows, actor) {
  const versions = [];
  for (let start = 0; start < rows.length; start += 200) {
    const page = rows.slice(start, start + 200).filter(row => canActorViewClip(row, actor));
    versions.push(createHash("sha256").update(JSON.stringify(page.map(row => [row.id, row.revision]))).digest("hex"));
  }
  return versions;
}

async function listClips(query, actor) {
  const scope = actorScope(actor);
  const timeline = query.timeline === "load" || query.timeline === "check";
  if (timeline && (!normalizeUuid(query.matchId) || !normalizeUuid(query.videoId))) {
    return { ok: false, status: 400, reason: "A match and video are required for timeline updates." };
  }
  const dateMatchIds = await matchIdsForDate(query, scope);
  if (dateMatchIds?.ok === false) return dateMatchIds;
  if (Array.isArray(dateMatchIds) && /^\d{4}-\d{2}-\d{2}$/.test(normalizeText(query.date || query.matchDate || query.match_date, 20)) && !dateMatchIds.length) {
    return { ok: true, payload: { schema: VIDEO_ANALYSIS_SCHEMA, clips: [] } };
  }
  const params = buildClipSearchParams(
    Array.isArray(dateMatchIds) && dateMatchIds.length ? { ...query, matchIds: dateMatchIds } : query,
    scope
  );
  if (query.timeline === "check") {
    params.set("select", "id,revision,created_by,metadata");
    params.set("limit", "1000");
  }
  const result = await selectRows("video_clip_instances", params);
  if (!result.ok) return result;
  const pageSize = rowList(result).length;
  const stamp = timeline ? { viewerId: scope.actorId, versions: timelineVersions(rowList(result), actor) } : {};
  if (timeline && (query.training === "1" || query.matchSetup === "1") && !Number(query.offset)) {
    const setup = await readTrainingSetup(query, scope);
    if (setup) {
      stamp.versions.push("training:" + setup.revision);
      if (query.timeline === "load") stamp.trainingSetup = setup;
    }
  }
  if (query.timeline === "check") return { ok: true, payload: { ...stamp, pageSize } };
  let clips = await attachClipRelations(result.payload, scope);
  const search = normalizeText(query.search || query.q, 120).toLowerCase();
  const words = query.searchMode === "words" ? searchWords(search) : null;
  const facets = parseClipLibraryFacets(query);
  const phase = normalizeText(query.phase, 80);
  clips = clips.filter((clip) => (!phase || clip.phase === phase) && canActorViewClip(clip, actor) && clipMatchesSearch(clip, search, words)
    && clipMatchesFilters(clip, query) && clipMatchesLibraryFacets(clip, facets));
  return { ok: true, payload: { schema: VIDEO_ANALYSIS_SCHEMA, clips, pageSize, ...stamp } };
}

async function syncClipPlayersToIdp(clip = {}, saved = {}, actor = {}) {
  const playerIds = Array.from(new Set((clip.players || []).map((player) => player.playerId).filter(Boolean)));
  if (!playerIds.length || !saved.id) {
    return { attempted: false, synced: 0, failed: 0 };
  }
  const results = [];
  for (let offset = 0; offset < playerIds.length; offset += 8) {
    results.push(...await Promise.all(playerIds.slice(offset, offset + 8).map((playerId) =>
      upsertClipBankItem({
        playerId,
        clipInstanceId: saved.id,
        sourceModule: "video-analysis",
      }, actor).catch((error) => ({ ok: false, reason: error?.message || "IDP clip bank sync failed." }))
    )));
  }
  return {
    attempted: true,
    synced: results.filter((result) => result.ok).length,
    failed: results.filter((result) => !result.ok).length,
  };
}

const clipRelations = clip => ({
  players: clip.players, tags: clip.tags, labels: clip.labels, descriptors: clip.descriptors, note: clip.note,
});

async function saveClip(payload, actor, { autoPhase = false, importClip } = {}) {
  const clip = importClip || normalizeClipPayload(payload, actor);
  if (payload.retryViewer) {
    const key = normalizeUuid(clip.metadata.recoveryKey);
    if (!key || clip.id || payload.retryViewer !== clip.actorId) return { ok:false, status:403, reason:"Reopen the original staff account." };
    // A response can be lost after the database has already committed the tag.
    const params = buildTeamParams(clip);
    params.set("created_by", "eq." + clip.actorId);
    params.set("match_id", "eq." + clip.matchId);
    params.set("video_id", "eq." + clip.videoId);
    params.set("metadata->>recoveryKey", "eq." + key);
    params.set("select", "id");
    params.set("limit", "1");
    const found = await selectRows("video_clip_instances", params);
    if (!found.ok) return found;
    if (found.payload?.length) return { ok:true, payload:{ clip:found.payload[0] } };
  }
  autoPhase ||= !clip.id && clip.metadata.clipKind === "subPhase" && clip.metadata.source === "sub-phase-button";
  if (autoPhase && (payload.id || clip.metadata.clipKind !== "subPhase" || !clip.metadata.momentKey)) {
    return { ok: false, status: 400, reason: "A new sub-phase tag and its moment are required." };
  }
  const scope = { organizationId: clip.organizationId, teamId: clip.teamId };
  const existing = clip.id ? await findClipById(scope, clip.id) : null;
  if (clip.id && !existing) return { ok: false, status: 404, reason: "Clip could not be found." };
  if (existing && clip.expectedRevision && Number(existing.revision || 1) !== clip.expectedRevision) {
    return { ok: false, status: 409, reason: "Clip revision conflict. Reload the clip before saving again." };
  }
  if (existing && !canActorMutateClip(existing, actor)) {
    return { ok: false, status: 403, reason: "Only the owner can change this clip." };
  }
  const metadata = buildClipSharingMetadata({ payload, clip, existing, actor });
  const row = {
    organization_id: clip.organizationId,
    team_id: clip.teamId,
    match_id: clip.matchId,
    video_id: clip.videoId,
    start_ms: clip.startMs,
    end_ms: clip.endMs,
    period: clip.period,
    phase: storagePhase(clip),
    sub_phase: clip.subPhase,
    team_principle_id: clip.teamPrincipleId,
    mini_game_principle_id: clip.miniGamePrincipleId,
    outcome: clip.outcome,
    coding_mode: clip.codingMode,
    coding_template_id: clip.codingTemplateId,
    coding_button_id: clip.codingButtonId,
    pre_roll_ms: clip.preRollMs,
    post_roll_ms: clip.postRollMs,
    metadata,
    created_by: existing?.created_by || clip.actorId,
    revision: existing ? Number(existing.revision || 1) + 1 : 1,
    updated_by: clip.actorId || null,
  };
  if (existing) {
    const result = await dbRequest("/rpc/video_analysis_update_clip", {
      method: "POST",
      body: {
        p_organization_id: clip.organizationId, p_team_id: clip.teamId, p_actor_id: clip.actorId,
        p_id: clip.id, p_expected_revision: clip.expectedRevision || Number(existing.revision || 1),
        p_clip: row,
        p_relations: clipRelations(clip),
      },
    });
    if (!result.ok) {
      if (["PGRST202", "42883"].includes(result.payload?.code)) {
        return { ok: false, status: 503, reason: "Clip editing needs a database update. Your changes were not saved." };
      }
      const status = { "40001": 409, "42501": 403, P0002: 404 }[result.payload?.code];
      return status ? { ...result, status } : result;
    }
    const saved = result.payload?.clip;
    if (!saved?.id || saved.id !== clip.id) return { ok: false, status: 500, reason: "The saved clip could not be verified. Reload before retrying." };
    const withRelations = attachClipSharingState({ ...saved, ...clipSourceMetadata(saved,
      new Map([[saved.match_id, result.payload.match]]), new Map([[saved.video_id, result.payload.video]])) });
    const idpClipBank = await syncClipPlayersToIdp(clip, saved, actor);
    // The durable revision is already committed; an optional collaboration log must not turn success into failure.
    const auditResult = await recordClipAnalysisOperation(clip, existing, saved, actor).catch(() => ({ ok: false }));
    return { ok: true, payload: { schema: VIDEO_ANALYSIS_SCHEMA, clip: withRelations, idpClipBank, operationRecorded: auditResult.ok } };
  }
  const result = await dbRequest("/rpc/video_analysis_create_clip", {
    method: "POST",
    body: {
      p_organization_id: clip.organizationId, p_team_id: clip.teamId, p_actor_id: clip.actorId,
      p_clip: row, p_relations: clipRelations(clip), p_auto_phase: autoPhase,
    },
  });
  if (!result.ok) {
    const code = result.payload?.code;
    if (["PGRST202", "42883"].includes(code)) {
      return { ok: false, status: 503, reason: "Clip saving needs a database update. Nothing was saved." };
    }
    const status = { "22023": 400, "42501": 403, P0002: 404 }[code];
    return status ? { ...result, status } : result;
  }
  const saved = result.payload?.clip;
  if (!saved?.id) return { ok: false, status: 500, reason: "The saved clip could not be verified. Reload before retrying." };
  if (importClip) return { ok: true, payload: { clip: saved } };
  const withRelations = attachClipSharingState({ ...saved, ...clipSourceMetadata(saved,
    new Map([[saved.match_id, result.payload.match]]), new Map([[saved.video_id, result.payload.video]])) });
  if (result.payload.reused) return { ok: true, payload: { schema: VIDEO_ANALYSIS_SCHEMA, clip: withRelations } };
  const idpClipBank = await syncClipPlayersToIdp(clip, saved, actor).catch(() => ({ ok: false }));
  const auditResult = await recordClipAnalysisOperation(clip, null, saved, actor).catch(() => ({ ok: false }));
  const phase = result.payload.phaseClip;
  if (phase) {
    const phaseActorContext = { ...clip, subPhase: phase.sub_phase };
    await recordClipAnalysisOperation(phaseActorContext, null, phase, actor).catch(() => ({ ok: false }));
  }
  return {
    ok: true,
    payload: {
      schema: VIDEO_ANALYSIS_SCHEMA,
      clip: withRelations,
      idpClipBank,
      operationRecorded: auditResult.ok,
    },
  };
}

async function trimClip(payload, actor) {
  rejectForbiddenPayload(payload);
  const scope = actorScope(actor);
  const id = normalizeUuid(payload.id || payload.clipId || payload.clip_id);
  const startMs = asMs(payload.startMs ?? payload.start_ms);
  const endMs = asMs(payload.endMs ?? payload.end_ms);
  const expectedRevision = Math.max(0, Math.round(Number(payload.expectedRevision ?? payload.expected_revision) || 0)) || null;
  if (!id) return { ok: false, status: 400, reason: "clip id is required." };
  if (endMs <= startMs) return { ok: false, status: 400, reason: "Clip end_ms must be greater than start_ms." };

  const params = buildTeamParams(scope);
  params.set("id", `eq.${id}`);
  params.set("status", "eq.active");
  const existing = await findClipById(scope, id);
  if (!existing) return { ok: false, status: 404, reason: "Clip could not be found." };
  if (!canActorMutateClip(existing, actor)) {
    return { ok: false, status: 403, reason: "Only the owner can change this clip." };
  }
  if (expectedRevision && Number(existing.revision || 1) !== expectedRevision) {
    return { ok: false, status: 409, reason: "Clip revision conflict. Reload the clip before trimming again." };
  }
  if (expectedRevision) params.set("revision", `eq.${expectedRevision}`);
  const result = await patchRows("video_clip_instances", params, {
    start_ms: startMs,
    end_ms: endMs,
    revision: Number(existing.revision || 1) + 1,
    updated_by: scope.actorId || null,
  });
  if (!result.ok) return result;
  const saved = result.payload?.[0];
  if (!saved?.id) {
    return expectedRevision
      ? { ok: false, status: 409, reason: "Clip revision conflict. Reload the clip before trimming again." }
      : { ok: false, status: 404, reason: "Clip could not be found." };
  }
  const [withRelations] = await attachClipRelations([saved], scope);
  const auditResult = await recordClipLifecycleOperation("clip.trim", payload, existing, saved, actor);
  return { ok: true, payload: { schema: VIDEO_ANALYSIS_SCHEMA, clip: withRelations, operationRecorded: auditResult.ok } };
}

async function archiveClip(payload, actor) {
  const scope = actorScope(actor);
  const id = normalizeUuid(payload.id || payload.clipId || payload.clip_id);
  const expectedRevision = Math.max(0, Math.round(Number(payload.expectedRevision ?? payload.expected_revision) || 0)) || null;
  if (!id) return { ok: false, status: 400, reason: "clip id is required." };
  const params = buildTeamParams(scope);
  params.set("id", `eq.${id}`);
  const existing = await findClipById(scope, id);
  if (!existing) return { ok: false, status: 404, reason: "Clip could not be found." };
  if (!canActorMutateClip(existing, actor)) {
    return { ok: false, status: 403, reason: "Only the owner can change this clip." };
  }
  if (expectedRevision && Number(existing.revision || 1) !== expectedRevision) {
    return { ok: false, status: 409, reason: "Clip revision conflict. Reload the clip before archiving it." };
  }
  if (expectedRevision) params.set("revision", `eq.${expectedRevision}`);
  const result = await patchRows("video_clip_instances", params, {
    status: "archived",
    archived_at: new Date().toISOString(),
    revision: Number(existing.revision || 1) + 1,
    updated_by: scope.actorId || null,
  });
  if (!result.ok) return result;
  const saved = result.payload?.[0] || null;
  if (!saved && expectedRevision) {
    return { ok: false, status: 409, reason: "Clip revision conflict. Reload the clip before archiving it." };
  }
  const auditResult = saved
    ? await recordClipLifecycleOperation("clip.archive", payload, existing, saved, actor)
    : { ok: false };
  return { ok: true, payload: { schema: VIDEO_ANALYSIS_SCHEMA, clip: saved, operationRecorded: auditResult.ok } };
}

function chunkValues(values = [], size = 100) {
  const chunks = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}

async function selectClipsByIds(scope = {}, ids = []) {
  const rows = [];
  for (const chunk of chunkValues(uniqueIds(ids), 100)) {
    const params = buildTeamParams(scope);
    params.set("select", "*");
    params.set("id", `in.(${chunk.join(",")})`);
    params.set("limit", String(chunk.length));
    const result = await selectRows("video_clip_instances", params);
    if (!result.ok) return result;
    rows.push(...rowList(result));
  }
  return { ok: true, payload: rows };
}

async function archiveClips(payload, actor) {
  const scope = actorScope(actor);
  const ids = uniqueIds(payload.ids || payload.clipIds || payload.clip_ids || []);
  if (!ids.length) return { ok: false, status: 400, reason: "clip ids are required." };
  if (ids.length > 500) return { ok: false, status: 400, reason: "Archive at most 500 clips at a time." };

  const existingResult = await selectClipsByIds(scope, ids);
  if (!existingResult.ok) return existingResult;
  const existingRows = rowList(existingResult);
  const existingIds = new Set(existingRows.map((row) => row.id).filter(Boolean));
  const missingIds = ids.filter((id) => !existingIds.has(id));
  if (missingIds.length) return { ok: false, status: 404, reason: "One or more clips could not be found." };
  if (existingRows.some((row) => !canActorMutateClip(row, actor))) {
    return { ok: false, status: 403, reason: "Only the owner can change these clips." };
  }

  const archivedAt = new Date().toISOString();
  const archived = [];
  for (const chunk of chunkValues(ids, 100)) {
    const params = buildTeamParams(scope);
    params.set("id", `in.(${chunk.join(",")})`);
    const result = await patchRows("video_clip_instances", params, {
      status: "archived",
      archived_at: archivedAt,
      updated_by: scope.actorId || null,
    });
    if (!result.ok) return result;
    archived.push(...rowList(result));
  }
  const auditResult = await recordClipBatchOperation("clip.archive-batch", payload, existingRows, actor);
  return {
    ok: true,
    payload: { schema: VIDEO_ANALYSIS_SCHEMA, archivedIds: ids, clips: archived, operationRecorded: auditResult.ok },
  };
}

async function restoreClips(payload, actor) {
  const scope = actorScope(actor);
  const ids = uniqueIds(payload.ids || payload.clipIds || payload.clip_ids || []);
  if (!ids.length) return { ok: false, status: 400, reason: "clip ids are required." };
  if (ids.length > 500) return { ok: false, status: 400, reason: "Restore at most 500 clips at a time." };

  const existingResult = await selectClipsByIds(scope, ids);
  if (!existingResult.ok) return existingResult;
  const existingRows = rowList(existingResult);
  const existingIds = new Set(existingRows.map((row) => row.id).filter(Boolean));
  const missingIds = ids.filter((id) => !existingIds.has(id));
  if (missingIds.length) return { ok: false, status: 404, reason: "One or more clips could not be found." };
  if (existingRows.some((row) => !canActorMutateClip(row, actor))) {
    return { ok: false, status: 403, reason: "Only the owner can change these clips." };
  }

  const restored = [];
  for (const chunk of chunkValues(ids, 100)) {
    const params = buildTeamParams(scope);
    params.set("id", `in.(${chunk.join(",")})`);
    const result = await patchRows("video_clip_instances", params, {
      status: "active",
      archived_at: null,
      updated_by: scope.actorId || null,
    });
    if (!result.ok) return result;
    restored.push(...rowList(result));
  }
  const auditResult = await recordClipBatchOperation("clip.restore-batch", payload, existingRows, actor);
  return {
    ok: true,
    payload: { schema: VIDEO_ANALYSIS_SCHEMA, restoredIds: ids, clips: restored, operationRecorded: auditResult.ok },
  };
}

async function shareClip(payload, actor) {
  rejectForbiddenPayload(payload);
  const scope = actorScope(actor);
  const id = normalizeUuid(payload.id || payload.clipId || payload.clip_id);
  if (!id) return { ok: false, status: 400, reason: "clip id is required." };
  const existing = await findClipById(scope, id);
  if (!existing) return { ok: false, status: 404, reason: "Clip could not be found." };
  if (!canActorMutateClip(existing, actor)) {
    return { ok: false, status: 403, reason: "Only the owner can change sharing for this clip." };
  }
  const hasPlayerLinks = await clipHasPlayerLinks(scope, id);
  const metadata = buildClipSharingMetadata({
    payload,
    clip: hasPlayerLinks ? { players: [{ playerId: "idp-linked" }] } : {},
    existing,
    actor,
  });
  const params = buildTeamParams(scope);
  params.set("id", `eq.${id}`);
  const expectedRevision = Math.max(0, Math.round(Number(payload.expectedRevision ?? payload.expected_revision) || 0)) || null;
  if (expectedRevision && Number(existing.revision || 1) !== expectedRevision) {
    return { ok: false, status: 409, reason: "Clip revision conflict. Reload the clip before sharing it." };
  }
  if (expectedRevision) params.set("revision", `eq.${expectedRevision}`);
  const result = await patchRows("video_clip_instances", params, {
    metadata,
    revision: Number(existing.revision || 1) + 1,
    updated_by: scope.actorId || null,
  });
  if (!result.ok) return result;
  const saved = result.payload?.[0] || null;
  if (!saved && expectedRevision) {
    return { ok: false, status: 409, reason: "Clip revision conflict. Reload the clip before sharing it." };
  }
  const [withRelations] = await attachClipRelations(saved ? [saved] : [], scope);
  const auditResult = saved
    ? await recordClipLifecycleOperation("clip.share", payload, existing, saved, actor)
    : { ok: false };
  return {
    ok: true,
    payload: { schema: VIDEO_ANALYSIS_SCHEMA, clip: withRelations || null, operationRecorded: auditResult.ok },
  };
}

async function listSavedSearches(query, actor) {
  const scope = actorScope(actor);
  const params = buildTeamParams(scope);
  params.set("select", "*");
  params.set("status", "eq.active");
  params.set("order", "created_at.desc");
  params.set("limit", String(asLimit(query.limit, 40)));
  const result = await selectRows("video_saved_clip_searches", params);
  return result.ok ? { ok: true, payload: { schema: VIDEO_ANALYSIS_SCHEMA, savedSearches: result.payload } } : result;
}

async function saveSearch(payload, actor) {
  rejectForbiddenPayload(payload);
  const scope = actorScope(actor);
  const title = normalizeText(payload.title, 180);
  if (!title) return { ok: false, status: 400, reason: "Search title is required." };
  const result = await insertRow("video_saved_clip_searches", {
    organization_id: scope.organizationId,
    team_id: scope.teamId,
    title,
    search_json: payload.search || payload.searchJson || payload.search_json || {},
    is_shared: payload.isShared !== false,
    created_by: scope.actorId,
  });
  return result.ok ? { ok: true, payload: { schema: VIDEO_ANALYSIS_SCHEMA, savedSearch: result.payload?.[0] || null } } : result;
}

function statusPayload(actor) {
  return {
    ok: true,
    schema: VIDEO_ANALYSIS_SCHEMA,
    mode: "local-video-metadata",
    enabled: true,
    scope: actorScope(actor),
    storesVideoFiles: false,
    precision: "milliseconds",
    workstation: ["templates", "hotkeys", "multiple-timelines", "timeline-row-operations", "descriptors", "matrix-find", "natural-language-search", "cohort-comparison", "analysis-reports", "cross-match-analytics", "review-sections", "presentation-builder", "drawing-layers", "audited-collaboration", "object-tracking", "dynamic-graphics", "pitch-calibration", "spatial-analysis", "multi-angle", "replay", "local-render-export"],
  };
}

async function handleVideoAnalysisRequest(req, res, actor) {
  const url = new URL(req.url || "/api/video-analysis", "https://footballscience.local");
  const playlistAction = url.searchParams.get("action");
  if (playlistAction === "local-playback-ticket") {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method !== "GET") return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    const result = await localPlaybackTicket(Object.fromEntries(url.searchParams), actor);
    return sendJson(res, result.ok ? 200 : result.status, result.ok ? result.payload : { ok: false, reason: result.reason });
  }
  if (["playlist-staff", "playlist-inbox", "playlist-review", "share-playlist"].includes(playlistAction)) {
    res.setHeader("Cache-Control", "private, no-store");
    const write = playlistAction === "share-playlist";
    if (req.method !== (write ? "POST" : "GET")) return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    const result = await playlistSharing(playlistAction, actor, write ? await parseJsonBody(req, { maxBytes: 8192 }) : { id: url.searchParams.get("id") });
    return sendJson(res, result.ok ? 200 : result.status, result.ok ? result.payload : { ok: false, reason: result.reason });
  }
  if (["bench-inbox", "send-bench-clip"].includes(url.searchParams.get("action"))) {
    res.setHeader("Cache-Control", "private, no-store");
    const write = url.searchParams.get("action") === "send-bench-clip";
    if (req.method !== (write ? "POST" : "GET")) return sendJson(res, 405, { ok:false, reason:"Method not allowed." });
    const input = write ? await parseJsonBody(req, { maxBytes:4096 }) : Object.fromEntries(url.searchParams);
    const result = await matchBench(input, actor, write);
    return sendJson(res, result.ok ? 200 : result.status || 500, result.ok ? result.payload : { ok:false, reason:result.reason });
  }
  if (url.searchParams.get("action") === "archive-player-video" && req.method !== "POST") {
    return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
  }
  if (url.searchParams.get("action") === "player-clip-history") {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method !== "GET") return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    const result = await listPlayerClipHistory(Object.fromEntries(url.searchParams), actor);
    return sendJson(res, result.ok ? 200 : result.status || 500, result.ok ? result.payload : { ok: false, reason: result.reason });
  }
  if (req.method === "GET") {
    const action = normalizeText(url.searchParams.get("action") || "clips", 40);
    const query = Object.fromEntries(url.searchParams.entries());
    const result = action === "status"
      ? { ok: true, payload: statusPayload(actor) }
      : action === "matches"
        ? await listMatches(query, actor)
        : action === "saved-searches"
          ? await listSavedSearches(query, actor)
          : action === "analysis-facts"
            ? await listAnalysisFacts(query, actor)
          : action === "presentations" || action === "list-presentations"
            ? await listPresentations(query, actor)
            : action === "presentation" || action === "get-presentation"
              ? await getPresentation(query, actor)
              : action === "presentation-clips" || action === "list-presentation-clips"
                ? await listClips(query, actor)
          : action === "coding-templates"
            ? await listCodingTemplates(query, actor)
            : action === "timelines"
              ? await listTimelines(query, actor)
              : action === "timeline-operations"
                ? await listTimelineOperations(query, actor)
              : action === "collaboration-state"
                  ? await getCollaborationState(query, actor)
                  : action === "tracking-workspace"
                    ? await listTrackingWorkspace(query, actor)
                    : action === "pitch-calibration" || action === "spatial-workspace"
                      ? await listPitchCalibration(query, actor)
                      : action === "media-workspace"
                        ? await listMediaWorkspace(query, actor)
                        : action === "portable-media"
                          ? await listPortableMedia(query, actor)
                          : action === "player-clip-delivery-status"
                            ? await listPlayerClipDeliveryStatus(query, actor)
            : await listClips(query, actor);
    if (action === "player-clip-delivery-status" || action === "clips" || action === "portable-media") res.setHeader("Cache-Control", "private, no-store");
    return sendJson(res, result.ok ? 200 : result.status || 500, result.ok ? result.payload : { ok: false, reason: result.reason });
  }
  const body = await parseJsonBody(req, { maxBytes: MAX_BODY_BYTES });
  const action = normalizeText(body.action || url.searchParams.get("action"), 60);
  if (action === "import-events") {
    if (req.method !== "POST") return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    const result = await importEvents(body, actor, normalizeClipPayload, saveClip);
    return sendJson(res, result.ok ? 200 : result.status, result.ok ? result.payload : { ok: false, reason: result.reason });
  }
  if (action === "archive-player-video") {
    if (req.method !== "POST") return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    const result = await setPlayerVideoArchive(body, actor);
    return sendJson(res, result.ok ? 200 : result.status, result.ok ? result.payload : { ok: false, reason: result.reason });
  }
  if (action === "add-presentation-clip") {
    if (req.method !== "POST") return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    const clip = await findClipById(actorScope(actor), body.clipId);
    if (clip?.status !== "active" || !canActorViewClip(clip, actor)) {
      return sendJson(res, 404, { ok: false, reason: "This clip is no longer available." });
    }
    const result = await addPresentationClip(body, clip.id, actor);
    return sendJson(res, result.ok ? 200 : result.status || 500, result.ok ? result.payload : { ok: false, reason: result.reason });
  }
  if (action === "create-idp-session") {
    if (req.method !== "POST") return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    const result = await createIdpSession(body, actor);
    return sendJson(res, result.ok ? 200 : result.status || 500, result.ok ? result.payload : { ok: false, reason: result.reason });
  }
  if (action === "save-training-setup") {
    if (req.method !== "POST") return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    const result = await saveTrainingSetup(body, actor);
    return sendJson(res, result.ok ? 200 : result.status || 500, result.ok ? result.payload : { ok: false, reason: result.reason });
  }
  if (action === "disconnect-video-link" || action === "archive-coding-template") {
    if (req.method !== "POST") return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    const result = action === "disconnect-video-link" ? await disconnectVideoLink(body, actor) : await archiveCodingTemplate(body, actor);
    return sendJson(res, result.ok ? 200 : result.status || 500, result.ok ? result.payload : { ok: false, reason: result.reason });
  }
  const result =
    action === "create-local-video-source"
      ? await createLocalVideoSource(body, actor)
      : action === "update-match-link"
        ? await updateMatchLink(body.match || body, actor)
        : action === "save-clip" || action === "save-tag"
          ? await saveClip(body.clip || body, actor, { autoPhase: action === "save-tag" })
          : action === "trim-clip"
            ? await trimClip(body.clip || body, actor)
            : action === "archive-clip"
              ? await archiveClip(body, actor)
              : action === "archive-clips"
                ? await archiveClips(body, actor)
                : action === "restore-clips"
                  ? await restoreClips(body, actor)
                  : action === "share-clip"
                    ? await shareClip(body.clip || body, actor)
                    : action === "save-search"
                      ? await saveSearch(body.search || body, actor)
                      : action === "save-presentation"
                        ? await savePresentation(body.presentation || body, actor)
                        : action === "archive-presentation"
                          ? await archivePresentation(body, actor)
                          : action === "save-smart-collection"
                            ? await saveSmartCollection(body.smartCollection || body.collection || body, actor)
                            : action === "save-drawing-layer"
                              ? await saveDrawingLayer(body.drawingLayer || body.layer || body, actor)
                              : action === "save-share-targets"
                                ? await saveShareTargets(body, actor)
                                : action === "save-smart-collection-share-targets"
                                  ? await saveSmartCollectionShareTargets(body, actor)
                                  : action === "save-review-session"
                                    ? await saveReviewSession(body.reviewSession || body, actor)
                                    : action === "save-coding-template"
                                      ? await saveCodingTemplate(body.template || body, actor)
                                      : action === "save-timeline"
                                        ? await saveTimeline(body.timeline || body, actor)
                                        : action === "start-collaboration-session"
                                          ? await startCollaborationSession(body.collaborationSession || body.session || body, actor)
                                          : action === "join-collaboration-session"
                                            ? await joinCollaborationSession(body.collaborationSession || body.session || body, actor)
                                          : action === "leave-collaboration-session"
                                              ? await leaveCollaborationSession(body.collaborationSession || body.session || body, actor)
                                              : action === "save-object-track"
                                                ? await saveObjectTrack(body.objectTrack || body.track || body, actor)
                                                : action === "save-track-correction"
                                                  ? await saveTrackCorrection(body.correction || body, actor)
                                                  : action === "save-dynamic-graphic"
                                                    ? await saveDynamicGraphic(body.dynamicGraphic || body.graphic || body, actor)
                                                    : action === "save-pitch-calibration"
                                                      ? await savePitchCalibration(body.calibration || body, actor)
                                                      : action === "save-media-angle"
                                                        ? await saveMediaAngle(body.angle || body.mediaAngle || body, actor)
                                                        : action === "save-export-manifest"
                                                          ? await saveExportManifest(body.exportManifest || body.manifest || body, actor)
                                                          : action === "reserve-portable-media"
                                                            ? await reservePortableMedia(body.portableMedia || body.asset || body, actor)
                                                            : action === "complete-portable-media"
                                                              ? await completePortableMedia(body, actor)
                                                              : action === "open-portable-media"
                                                                ? await openPortableMedia(body, actor)
                                                                : action === "revoke-portable-media"
                                                                  ? await revokePortableMedia(body, actor)
                                                                  : action === "resume-player-clip-delivery"
                                                                    ? await resumePlayerClipDelivery(body, actor)
                                      : { ok: false, status: 400, reason: "Unsupported Video Analysis action." };
  return sendJson(res, result.ok ? 200 : result.status || 500, result.ok ? result.payload : { ok: false, reason: result.reason });
}

module.exports = {
  VIDEO_ANALYSIS_SCHEMA,
  asLimit,
  buildClipSearchParams,
  clipMatchesSearch,
  clipMatchesLibraryFacets,
  parseClipLibraryFacets,
  searchWords,
  containsForbiddenVideoPayload,
  handleVideoAnalysisRequest,
  listCodingTemplates,
  normalizeClipPayload,
  normalizeClipVisibility,
  normalizeOutcome,
  rejectForbiddenPayload,
  savePresentation,
  saveCodingTemplate,
  shareClip,
  syncClipPlayersToIdp,
};
