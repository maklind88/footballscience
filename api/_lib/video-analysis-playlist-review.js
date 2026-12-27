const { createHash } = require("node:crypto");
const { attachClipSharingState, canActorViewClip } = require("./video-analysis-clip-sharing.js");
const { buildTeamParams, normalizeText, normalizeUuid, selectRows } = require("./video-analysis-database-core.js");

async function rows(table, params) {
  const result = await selectRows(table, params);
  if (!result.ok) throw new Error("Playlist lookup failed.");
  return result.payload;
}

async function savedSource(scope, input, reopening = false) {
  const [kind, id] = input.reference.split(":");
  if (!normalizeUuid(id) || !["presentation", "timeline"].includes(kind)) return null;
  const timeline = kind === "timeline";
  const params = buildTeamParams(scope);
  params.set("id", "eq." + id);
  params.set("select", "id,title");
  params.set("status", timeline ? "eq.active" : "neq.archived");
  const [parent] = await rows(timeline ? "video_timelines" : "video_presentations", params);
  if (parent?.id !== id) return null;
  if (!timeline) return input.reference === "presentation:" + id ? { id, title: parent.title } : null;
  const laneId = normalizeUuid(input.rowId);
  if (!reopening && !laneId) return null;
  params.set("select", "id,label,query_json");
  if (reopening) params.delete("id");
  else params.set("id", "eq." + laneId);
  params.set("timeline_id", "eq." + id);
  params.set("source_type", "eq.manual");
  // A timeline save can recreate a lane. Follow only its original, unique playlist key.
  const lanes = (await rows("video_timeline_lanes", params)).filter(lane =>
    (reopening || lane.id === laneId) && lane.query_json?.source === "fs-player-playlist"
    && input.reference === `timeline:${id}:${lane.query_json.playlistKey || lane.id}`);
  if (lanes.length !== 1) return null;
  const [lane] = lanes;
  return { id, laneId: lane.id, title: lane.label, edits: lane.query_json.clipEdits || {} };
}

async function orderedItems(scope, source) {
  const params = buildTeamParams(scope);
  const timeline = Boolean(source.laneId);
  params.set(timeline ? "timeline_id" : "presentation_id", "eq." + source.id);
  if (timeline) params.set("lane_id", "eq." + source.laneId);
  params.set("status", "eq.active");
  params.set("select", timeline ? "clip_instance_id" : "clip_instance_id,section_id,start_ms,end_ms");
  params.set("order", "sort_order.asc,id.asc");
  params.set("limit", "500");
  const items = [];
  for (let offset = 0; ; offset += 500) {
    params.set("offset", String(offset));
    const page = await rows(timeline ? "video_timeline_lane_clips" : "video_presentation_items", params);
    items.push(...page);
    if (page.length < 500) break;
  }
  if (!timeline && items.some(item => item.section_id)) {
    params.delete("offset");
    params.set("select", "id");
    const sections = await rows("video_presentation_sections", params);
    const order = new Map(sections.map((section, index) => [section.id, index]));
    if (items.some(item => !order.has(item.section_id))) return [];
    items.sort((a, b) => order.get(a.section_id) - order.get(b.section_id));
  }
  return items;
}

function reviewDrawings(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 24).flatMap(drawing => {
    if (!drawing || !["spotlight", "arrow", "line", "circle", "area", "track"].includes(drawing.tool) ||
        typeof drawing.sourceId !== "string" || !/^local-video-[a-f0-9]{40}$/.test(drawing.sourceId) ||
        !Number.isSafeInteger(drawing.atMs) || drawing.atMs < 0) return [];
    const keys = ["spotlight", "circle", "track"].includes(drawing.tool) ? ["cx", "cy", "rx", "ry"] : ["x1", "y1", "x2", "y2"];
    if (!keys.every(key => Number.isFinite(drawing.geometry?.[key]))) return [];
    const extra = drawing.tool === "area" ? ["x3","y3","x4","y4"]
      : ["arrow","line"].includes(drawing.tool) ? ["qx","qy"] : [];
    if (extra.every(k => Number.isFinite(drawing.geometry[k]) && drawing.geometry[k] >= 0 && drawing.geometry[k] <= 100)) keys.push(...extra);
    const points = drawing.tool === "track" ? drawing.points : null;
    if (drawing.tool === "track" && (!Array.isArray(points) || points.length < 2 || points.length > 120 ||
      !points.every((p, i) => Array.isArray(p) && (p.length === 3 || (i > 0 && p.length === 4 && p[3] === 1))
        && Number.isSafeInteger(p[0]) && p[0] <= 7000
        && (i ? p[0] > points[i-1][0] && p[0] - points[i-1][0] <= (p[3] === 1 ? 650 : 250) : p[0] === 0)
        && p.slice(1,3).every(n => Number.isFinite(n) && n >= 0 && n <= 100)))) return [];
    return [{ tool: drawing.tool, sourceId: drawing.sourceId, atMs: drawing.atMs,
      ...(points ? { points } : {}),
      ...(!points && ["fine","bold"].includes(drawing.weight) ? { weight:drawing.weight } : {}),
      color: normalizeText(drawing.color, 12), pauseSeconds: Number.isInteger(drawing.pauseSeconds) ? drawing.pauseSeconds : undefined,
      geometry: Object.fromEntries(keys.map(key => [key, drawing.geometry[key]])) }];
  });
}

// Bind recipient-only playback to the reviewed version. Never serialize original
// metadata, unrelated lanes, clip notes or an entire library into the inbox.
async function readPlaylist(scope, source, recipients, team) {
  const items = await orderedItems(scope, source);
  const ids = [...new Set(items.map(item => normalizeUuid(item.clip_instance_id)))];
  if (!ids.length || ids.includes("")) return null;
  const params = buildTeamParams(scope);
  params.set("select", "id,created_by,metadata,match_id,video_id,start_ms,end_ms,phase,sub_phase,outcome,mini_game_principle_id");
  params.set("status", "eq.active");
  params.set("archived_at", "is.null");
  const clips = new Map();
  let ownPrivate = false;
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100);
    params.set("id", "in.(" + batch.join(",") + ")");
    const byId = new Map((await rows("video_clip_instances", params)).map(clip => [clip.id, clip]));
    for (const id of batch) {
      const row = byId.get(id);
      if (!row || !canActorViewClip(row, scope)) return null;
      const clip = attachClipSharingState(row);
      if (clip.visibility === "private") {
        if (clip.owner_id === scope.actorId) ownPrivate = true;
        else if (!recipients.every(viewer => canActorViewClip(row, { id: viewer }))) return null;
      }
      clips.set(id, clip);
    }
  }
  const versions = items.map(item => {
    const clip = clips.get(item.clip_instance_id);
    const edits = source.edits?.[clip.id] || {};
    return {
      id: clip.id, matchId: clip.match_id, videoId: clip.video_id,
      startMs: edits.startMs ?? item.start_ms ?? clip.start_ms, endMs: edits.endMs ?? item.end_ms ?? clip.end_ms,
      phase: normalizeText(edits.phase || clip.phase, 120), subPhase: normalizeText(edits.subPhase || clip.sub_phase, 120),
      outcome: normalizeText(edits.outcome || clip.outcome, 60), miniGamePrincipleId: normalizeText(clip.mini_game_principle_id, 120),
      drawings: reviewDrawings(edits.drawings),
    };
  });
  const title = normalizeText(source.title, 180) || "Shared playlist";
  const version = createHash("sha256").update(JSON.stringify([title, ownPrivate, versions])).digest("hex");
  return { ownPrivate, versions, review: { teamId: team.id, title, version, clipCount: versions.length } };
}

async function reviewClips(team, scope, operation) {
  const { payload, actor_id: sender } = operation;
  if (!normalizeUuid(sender) || payload.review?.teamId !== team.id || !payload.recipients.includes(scope.actorId)) return null;
  const source = await savedSource(scope, payload, true);
  if (!source || source.id !== operation.entity_id) return null;
  const checked = await readPlaylist({ ...scope, actorId: sender }, source, payload.recipients, team);
  if (!checked || checked.review.version !== payload.review.version) return null;
  const ids = [...new Set(checked.versions.map(item => normalizeUuid(item.videoId)))];
  if (ids.includes("")) return null;
  const videos = new Map();
  const params = buildTeamParams(scope);
  params.set("select", "id,match_id,title,local_video_identifier,duration_ms");
  params.set("archived_at", "is.null");
  params.set("status", "neq.archived");
  for (let i = 0; i < ids.length; i += 100) {
    params.set("id", "in.(" + ids.slice(i, i + 100).join(",") + ")");
    for (const video of await rows("video_videos", params)) videos.set(video.id, video);
  }
  const clips = [];
  for (const item of checked.versions) {
    const video = videos.get(item.videoId);
    if (!video || video.match_id !== item.matchId || !video.local_video_identifier) return null;
    clips.push({ ...item, videoTitle: video.title, videoDurationMs: video.duration_ms,
      videoSourceIdentifier: video.local_video_identifier });
  }
  return { clips, title: checked.review.title };
}

module.exports = { savedSource, readPlaylist, reviewClips };
