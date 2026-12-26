const { verifiedStaffTeam } = require("./video-analysis-bench.js");
const { canActorViewClip } = require("./video-analysis-clip-sharing.js");
const { playlistStaff } = require("./video-analysis-playlist-staff.js");
const { actorScope, buildTeamParams, insertRow, normalizeText, normalizeUuid, selectRows } =
  require("./video-analysis-database-core.js");

const table = "video_analysis_operations";
const fail = (status, reason) => ({ ok: false, status, reason });
const unavailable = fail(503, "Playlist sharing is unavailable. Try again.");
const success = data => ({ ok: true, payload: { ok: true, ...data } });

async function savedSource(scope, input) {
  const [kind, id] = input.reference.split(":");
  if (!normalizeUuid(id) || !["presentation", "timeline"].includes(kind)) return null;
  const params = buildTeamParams(scope);
  params.set("id", "eq." + id);
  params.set("select", "id");
  const timeline = kind === "timeline";
  params.set("status", timeline ? "eq.active" : "neq.archived");
  const parent = await selectRows(timeline ? "video_timelines" : "video_presentations", params);
  if (!parent.ok) throw new Error("Playlist lookup failed.");
  if (parent.payload[0]?.id !== id) return null;
  if (!timeline) return input.reference === "presentation:" + id ? id : null;
  const laneId = normalizeUuid(input.rowId);
  if (!laneId) return null;
  params.set("select", "id,query_json");
  params.set("id", "eq." + laneId);
  params.set("timeline_id", "eq." + id);
  params.set("source_type", "eq.manual");
  const lanes = await selectRows("video_timeline_lanes", params);
  if (!lanes.ok) throw new Error("Playlist lookup failed.");
  const lane = lanes.payload[0];
  if (lane?.id !== laneId || lane.query_json?.source !== "fs-player-playlist") return null;
  // Use the same stable key as staff links, even when a timeline save recreates its lanes.
  return input.reference === `timeline:${id}:${lane.query_json.playlistKey || lane.id}` ? id : null;
}

async function canReadPlaylistClips(scope, source, input, recipients) {
  const timeline = input.reference.startsWith("timeline:");
  const items = buildTeamParams(scope);
  items.set(timeline ? "timeline_id" : "presentation_id", "eq." + source);
  if (timeline) items.set("lane_id", "eq." + normalizeUuid(input.rowId));
  items.set("status", "eq.active");
  items.set("select", "clip_instance_id");
  items.set("order", "id.asc");
  items.set("limit", "500");
  const ids = new Set();
  for (let offset = 0; ; offset += 500) {
    items.set("offset", String(offset));
    const rows = await selectRows(timeline ? "video_timeline_lane_clips" : "video_presentation_items", items);
    if (!rows.ok) throw new Error("Playlist items unavailable.");
    for (const row of rows.payload) {
      const id = normalizeUuid(row.clip_instance_id);
      if (!id) return false;
      ids.add(id);
    }
    if (rows.payload.length < 500) break;
  }
  if (!ids.size) return false;

  // Read the saved list, not a client-supplied subset or just the sender's visible clips.
  const viewers = [scope.actorId, ...recipients].map(id => ({ id }));
  const params = buildTeamParams(scope);
  params.set("select", "id,created_by,metadata");
  params.set("status", "eq.active");
  params.set("archived_at", "is.null");
  const clipIds = [...ids];
  for (let i = 0; i < clipIds.length; i += 100) {
    const batch = clipIds.slice(i, i + 100);
    params.set("id", "in.(" + batch.join(",") + ")");
    const clips = await selectRows("video_clip_instances", params);
    if (!clips.ok) throw new Error("Clips unavailable.");
    const byId = new Map(clips.payload.map(clip => [clip.id, clip]));
    if (!batch.every(id => byId.has(id) && viewers.every(actor => canActorViewClip(byId.get(id), actor)))) return false;
  }
  return true;
}

function shareParams(scope) {
  const params = buildTeamParams(scope);
  params.set("operation_type", "eq.playlist.share");
  params.set("operation_status", "eq.applied");
  params.set("entity_type", "eq.playlist");
  return params;
}

async function send(team, scope, actor, input) {
  const requestId = normalizeUuid(input?.requestId);
  const ids = input?.recipientIds;
  if (!requestId || typeof input.reference !== "string" || input.reference.length > 240 ||
      !Array.isArray(ids) || !ids.length || ids.length > 100 ||
      ids.some(id => !id || normalizeUuid(id) !== id || id === scope.actorId)) {
    return fail(400, "Choose a saved playlist and up to 100 staff members.");
  }
  const recipients = [...new Set(ids)].sort();
  const source = await savedSource(scope, input);
  if (!source) return fail(409, "Playlist changed. Reopen it before sharing.");
  const staff = await playlistStaff(team, scope, recipients);
  if (!recipients.every(id => staff.some(person => person.id === id))) {
    return fail(409, "Staff access changed. Reopen sharing and check your selection.");
  }
  if (!await canReadPlaylistClips(scope, source, input, recipients)) {
    return fail(409, "Some clips are private or unavailable. Nothing was shared.");
  }
  // One atomic delivery to exactly the reviewed people, never a dynamic role grant.
  const key = "playlist:" + scope.actorId + ":" + requestId;
  const result = await insertRow(table, {
    organization_id: scope.organizationId, team_id: scope.teamId,
    actor_id: scope.actorId, actor_name: normalizeText([actor.firstName, actor.lastName].filter(Boolean).join(" "), 180),
    entity_type: "playlist", entity_id: source, operation_type: "playlist.share", operation_status: "applied",
    idempotency_key: key, payload: { reference: input.reference, recipients }, applied_at: new Date().toISOString(),
  });
  if (!result.ok && result.status === 409) {
    const params = shareParams(scope);
    params.set("select", "payload");
    params.set("idempotency_key", "eq." + key);
    params.set("actor_id", "eq." + scope.actorId);
    const existing = await selectRows(table, params);
    const saved = existing.ok && existing.payload[0]?.payload;
    if (saved?.reference !== input.reference || JSON.stringify(saved.recipients) !== JSON.stringify(recipients)) {
      return fail(409, "Check the playlist before sharing again.");
    }
  } else if (!result.ok) return unavailable;
  return success({ shared: recipients.length });
}

async function received(scope) {
  const params = shareParams(scope);
  params.set("select", "payload,actor_name,created_at");
  params.set("payload", "cs." + JSON.stringify({ recipients: [scope.actorId] }));
  params.set("order", "created_at.desc,id.desc");
  params.set("limit", "250");
  const shares = new Map();
  for (let offset = 0; ; offset += 250) {
    params.set("offset", String(offset));
    const result = await selectRows(table, params);
    if (!result.ok) return unavailable;
    for (const row of result.payload) {
      const { reference, recipients } = row.payload || {};
      if (typeof reference !== "string" || !Array.isArray(recipients) ||
          !recipients.includes(scope.actorId) || shares.has(reference)) continue;
      shares.set(reference, { reference, sharedBy: row.actor_name || "Team staff", sharedAt: row.created_at });
    }
    if (result.payload.length < 250) break;
  }
  return success({ shares: [...shares.values()] });
}

async function playlistSharing(action, actor, input) {
  const scope = actorScope(actor);
  try {
    const team = await verifiedStaffTeam(actor, scope, action !== "playlist-inbox");
    if (!team) return fail(403, "Active team staff access is required.");
    if (action === "playlist-inbox") return await received(scope);
    if (action === "playlist-staff") return success({ staff: await playlistStaff(team, scope) });
    if (action === "share-playlist") return await send(team, scope, actor, input);
    return fail(400, "Unknown playlist action.");
  } catch {
    return unavailable;
  }
}

module.exports = { playlistSharing };
