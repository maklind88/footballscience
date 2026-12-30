const { recordClipBatchOperation } = require("./video-analysis-collaboration-database.js");

const invalid = reason => ({ ok: false, status: 400, reason });

async function importEvents(body, actor, normalize, saveClip) {
  if (!body.viewerId || body.viewerId !== actor.id) {
    return { ok: false, status: 403, reason: "Staff account changed. Reopen the video." };
  }
  if (!Array.isArray(body.clips) || !body.clips.length || body.clips.length > 32) {
    return invalid("Choose up to 32 events per request.");
  }
  // Fully validate the group before issuing any writes. XML player names are notes, not IDP links.
  const clips = [];
  for (const payload of body.clips) {
    if (!payload || payload.id || payload.retryViewer || payload.metadata?.source !== "sportscode-xml") {
      return invalid("Only new Sportscode events can be imported.");
    }
    const clip = normalize(payload, actor);
    if (clip.players.length || clip.visibility !== "team" || clip.id ||
      (clips.length && (clips[0].matchId !== clip.matchId || clips[0].videoId !== clip.videoId))) {
      return invalid("Select events for one team video without linked players.");
    }
    clips.push(clip);
  }

  // Reuse the atomic clip RPC. Drain outstanding writes on the first error, then report confirmed IDs.
  const saved = [];
  let next = 0, failure;
  async function worker() {
    while (!failure && next < clips.length) {
      const index = next++;
      try {
        const result = await saveClip(body.clips[index], actor, { importClip: clips[index] });
        const row = result.payload?.clip;
        if (result.ok && row?.id) saved.push(row);
        else failure = "Could not save every event. Review the remaining selection.";
      } catch {
        failure = "Could not confirm all events. Check the timeline before retrying.";
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, clips.length) }, worker));
  if (saved.length) {
    await recordClipBatchOperation("clip.import", clips[0], saved, actor).catch(() => {});
  }
  return { ok: true, payload: { savedIds: saved.map(clip => clip.id), failure } };
}

module.exports = { importEvents };
