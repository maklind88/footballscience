const { verifiedStaffTeam } = require("./video-analysis-bench.js");
const { playlistStaff, playlistScopes } = require("./video-analysis-playlist-staff.js");
const { savedSource, readPlaylist, reviewClips } = require("./video-analysis-playlist-review.js");
const { actorScope, buildTeamParams, insertRow, normalizeText, normalizeUuid, selectRows } =
  require("./video-analysis-database-core.js");

const table = "video_analysis_operations";
const fail = (status, reason) => ({ ok: false, status, reason });
const unavailable = fail(503, "Playlist sharing is unavailable. Try again.");
const success = data => ({ ok: true, payload: { ok: true, ...data } });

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
  const checked = await readPlaylist(scope, source, recipients, team);
  if (!checked) {
    return fail(409, "Some clips are private or unavailable. Nothing was shared.");
  }
  if (checked.ownPrivate && input.includeOwnPrivate !== true) {
    return fail(412, "This playlist contains your private clips. Include them for the selected staff only?");
  }
  const review = checked.ownPrivate || playlistScopes(team, scope).length > 1 ? checked.review : null;
  // One atomic delivery to exactly the reviewed people, never a dynamic role grant.
  const key = "playlist:" + scope.actorId + ":" + requestId;
  const result = await insertRow(table, {
    organization_id: scope.organizationId, team_id: scope.teamId,
    actor_id: scope.actorId, actor_name: normalizeText([actor.firstName, actor.lastName].filter(Boolean).join(" "), 180),
    entity_type: "playlist", entity_id: source.id, operation_type: "playlist.share", operation_status: "applied",
    idempotency_key: key, payload: { reference: input.reference, recipients, ...(review ? { review } : {}) }, applied_at: new Date().toISOString(),
  });
  if (!result.ok && result.status === 409) {
    const params = shareParams(scope);
    params.set("select", "payload");
    params.set("idempotency_key", "eq." + key);
    params.set("actor_id", "eq." + scope.actorId);
    const existing = await selectRows(table, params);
    const saved = existing.ok && existing.payload[0]?.payload;
    if (saved?.reference !== input.reference || JSON.stringify(saved.recipients) !== JSON.stringify(recipients)
      || saved.review?.version !== review?.version) {
      return fail(409, "Check the playlist before sharing again.");
    }
  } else if (!result.ok) return unavailable;
  return success({ shared: recipients.length });
}

async function received(team, scope, external, id) {
  const params = shareParams(scope);
  params.set("select", "id,entity_id,actor_id,payload,actor_name,created_at");
  if (id) params.set("id", "eq." + id);
  if (external) params.set("payload->review->>teamId", "eq." + team.id);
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
      const review = row.payload.review;
      if ((external || review || id) && (review?.teamId !== team.id || !normalizeUuid(row.id))) continue;
      if (id) {
        if (row.id === id) return { ok: true, operation: row };
        continue;
      }
      shares.set(reference, { reference, sharedBy: row.actor_name || "Team staff", sharedAt: row.created_at,
        ...(review ? { reviewId: row.id, title: review.title, clipCount: review.clipCount } : {}) });
    }
    if (result.payload.length < 250) break;
  }
  return { ok: true, shares: [...shares.values()] };
}

async function inbox(team, scope, id) {
  const shares = [];
  for (const location of playlistScopes(team, scope)) {
    const result = await received(team, location, location !== scope, id);
    if (!result.ok) return unavailable;
    if (result.operation) {
      const review = await reviewClips(team, location, result.operation);
      return review ? success(review) : fail(409, "This playlist changed or is unavailable. Ask the sender to share it again.");
    }
    shares.push(...result.shares);
  }
  return id ? fail(404, "Shared playlist unavailable.") : success({ shares });
}

async function playlistSharing(action, actor, input) {
  const scope = actorScope(actor);
  try {
    const team = await verifiedStaffTeam(actor, scope, !["playlist-inbox", "playlist-review"].includes(action));
    if (!team) return fail(403, "Active team staff access is required.");
    if (action === "playlist-inbox") return await inbox(team, scope);
    if (action === "playlist-review") {
      const id = normalizeUuid(input?.id);
      return id ? await inbox(team, scope, id) : fail(400, "Choose a shared playlist.");
    }
    if (action === "playlist-staff") return success({ staff: await playlistStaff(team, scope) });
    if (action === "share-playlist") return await send(team, scope, actor, input);
    return fail(400, "Unknown playlist action.");
  } catch {
    return unavailable;
  }
}

module.exports = { playlistSharing };
