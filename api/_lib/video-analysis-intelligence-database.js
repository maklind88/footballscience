const {
  actorScope,
  buildTeamParams,
  normalizeText,
  normalizeUuid,
  selectRows,
} = require("./video-analysis-database-core.js");
const { canActorViewClip } = require("./video-analysis-clip-sharing.js");
const { displayedPhase, filterPhase } = require("./video-analysis-player-phase.js");

const VIDEO_ANALYSIS_SCHEMA = "footballscience-video-analysis-v2";
const DEFAULT_FACT_LIMIT = 500;
const MAX_FACT_LIMIT = 500;
const MAX_FACT_OFFSET = 100000;

function boundedInteger(value, fallback, maximum) {
  const numeric = Math.floor(Number(value));
  if (!Number.isFinite(numeric) || numeric < 0) return fallback;
  return Math.min(numeric, maximum);
}

function isoDate(value = "") {
  const date = normalizeText(value, 20);
  return /^20\d{2}-\d{2}-\d{2}$/.test(date) ? date : "";
}

function buildFactParams(query = {}, scope = {}) {
  const limit = Math.max(1, boundedInteger(query.limit, DEFAULT_FACT_LIMIT, MAX_FACT_LIMIT));
  const offset = boundedInteger(query.offset, 0, MAX_FACT_OFFSET);
  const params = buildTeamParams(scope);
  params.set("select", "*");
  const matchId = normalizeUuid(query.matchId || query.match_id);
  const videoId = normalizeUuid(query.videoId || query.video_id);
  const phase = normalizeText(query.phase, 80);
  const subPhase = normalizeText(query.subPhase || query.sub_phase, 80);
  const outcome = normalizeText(query.outcome, 40);
  const eventType = normalizeText(query.eventType || query.event_type, 40).toLowerCase();
  if (matchId) params.set("match_id", `eq.${matchId}`);
  if (videoId) params.set("video_id", `eq.${videoId}`);
  filterPhase(params, phase);
  if (subPhase) params.set("sub_phase", `eq.${subPhase}`);
  if (outcome) params.set("outcome", `eq.${outcome}`);
  if (["match", "training"].includes(eventType)) params.set("event_type", `eq.${eventType}`);
  const dateFrom = isoDate(query.dateFrom || query.date_from);
  const dateTo = isoDate(query.dateTo || query.date_to);
  if (dateFrom) params.append("match_date", `gte.${dateFrom}`);
  if (dateTo) params.append("match_date", `lte.${dateTo}`);
  params.set("order", "match_date.desc.nullslast,match_title.asc,start_ms.asc,id.asc");
  params.set("limit", String(limit + 1));
  params.set("offset", String(offset));
  return { limit, offset, params };
}

// The read model lacks moment keys and visibility. Restrict the lookup to this
// team's page, and never return the full clip metadata to the analysis client.
async function visibleFacts(rows, scope, actor) {
  const ids = rows.map(row => normalizeUuid(row.id)).filter(Boolean);
  const metadataById = new Map();
  for (let index = 0; index < ids.length; index += 150) {
    const params = buildTeamParams(scope);
    params.set("select", "id,created_by,metadata");
    params.set("status", "eq.active");
    params.set("id", `in.(${ids.slice(index, index + 150).join(",")})`);
    const result = await selectRows("video_clip_instances", params);
    if (!result.ok) return result;
    for (const clip of result.payload) {
      if (!canActorViewClip(clip, actor)) continue;
      const metadata = clip.metadata || {};
      const exercise = metadata.trainingExercise;
      metadataById.set(clip.id, {
        momentKey: normalizeText(metadata.momentKey || metadata.moment_key, 320),
        ownerId: normalizeText(metadata.ownerId || metadata.owner_id || clip.created_by, 160),
        clipKind: normalizeText(metadata.clipKind || metadata.clip_kind, 60),
        observationOf: normalizeUuid(metadata.observationOf),
        ...(exercise ? { trainingExercise: {
          id: normalizeText(exercise.id, 160), pitch: normalizeText(exercise.pitch, 160),
        } } : {}),
      });
    }
  }
  return { ok: true, payload: rows.filter(row => metadataById.has(row.id))
    .map(row => {
      const metadata = metadataById.get(row.id);
      return { ...row, phase: displayedPhase(row, metadata), metadata };
    }) };
}

async function listAnalysisFacts(query = {}, actor = {}) {
  const scope = actorScope(actor);
  const { limit, offset, params } = buildFactParams(query, scope);
  const result = await selectRows("video_clip_analysis_facts", params);
  if (!result.ok) return result;
  const rows = Array.isArray(result.payload) ? result.payload : [];
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  const visible = await visibleFacts(page, scope, actor);
  if (!visible.ok) return visible;
  const phase = normalizeText(query.phase, 80);
  const facts = phase ? visible.payload.filter(row => row.phase === phase) : visible.payload;
  return {
    ok: true,
    payload: {
      schema: VIDEO_ANALYSIS_SCHEMA,
      facts,
      pageSize: facts.length,
      offset,
      nextOffset: hasMore ? offset + page.length : null,
      hasMore,
    },
  };
}

module.exports = {
  buildFactParams,
  listAnalysisFacts,
};
