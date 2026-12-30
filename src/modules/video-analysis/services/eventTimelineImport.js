import { videoAnalysisPhases } from "../constants/phases.js";
import { timelineClipLimit } from "../timeline/timeline.staff-sync.js";
import { toApiClipPayload } from "./clipInstanceService.js";
import { previewEventRows } from "./eventXmlPreview.js";
import { phaseForSubPhase } from "./footballLanguageService.js";
import { canChangeTag } from "../timeline/timeline.staff.js";
import { sameTagSession } from "./pendingTagOutcome.js";
import { withSessionContext } from "./trainingSession.js";

function eventPayload(state, event, tagPhase) {
  const { start, end, code, kind, players } = event;
  const phase = kind === "phase" ? code : kind === "subPhase" ? phaseForSubPhase(code) : tagPhase;
  if (!videoAnalysisPhases.includes(phase)) throw new Error("Choose a phase for custom tags.");
  // XML labels are free text, not verified roster IDs. Never create IDP links from names.
  return toApiClipPayload({
    matchId: state.match.id, videoId: state.video.id, startMs: start, endMs: end,
    phase, subPhase: kind === "tag" ? "Tag" : code, outcome: "Neutral",
    codingMode: "instant", visibility: "team", preRollMs: 0, postRollMs: end - start,
    metadata: {
      source: "sportscode-xml", taggedAtMs: start, clipKind: kind,
      sportscodePlayers: players, sportscodeEvent: { start, end, code },
    },
    tags: kind === "tag" ? [code] : [],
    notes: players.length ? [{ note: `Players: ${players.join(", ")}` }] : [],
  });
}

// Keep each request below the API's 128 KiB limit, including session and collaboration metadata.
function* batches(payloads) {
  const encoder = new TextEncoder();
  let group = [], size = 0;
  for (const payload of payloads) {
    const bytes = encoder.encode(JSON.stringify(payload)).length;
    if (group.length && (group.length === 32 || size + bytes > 88 * 1024)) {
      yield group;
      group = [];
      size = 0;
    }
    group.push(payload);
    size += bytes;
  }
  if (group.length) yield group;
}

export async function saveEventRows({ store, repository, reload, current, stopped, progress }, rows, mapping, selected) {
  async function refresh() {
    await reload();
    const state = store.getState();
    if (!current() || state.clipLoadStatus !== "ready") {
      throw new Error("Could not verify the timeline. Reload before importing again.");
    }
    return state;
  }

  if (!current() || !store.getState().match?.id || !store.getState().video?.id) {
    throw new Error("Open a match or training video first.");
  }
  // Another coach may have added events since the file was opened.
  const state = await refresh();
  if (state.pendingTagCount || state.timeline?.pendingArchiveClipIds?.length) {
    throw new Error("Resolve pending timeline changes before importing.");
  }
  const events = previewEventRows(rows, state, mapping).events.filter(item => selected.has(item.row));
  if (events.length !== selected.size) throw new Error("Timeline changed. Check the remaining events before saving.");
  if (events.length + state.clips.length > timelineClipLimit) throw new Error("Selection exceeds the timeline limit.");
  const ids = new Set();
  const payloads = events.map(event => eventPayload(state, event, mapping.phases?.get(event.code) || mapping.tagPhase));
  const viewer = state.staff?.viewerId;
  const running = () => current() && !stopped();
  let attempted = false;
  async function send(group) {
    for (let attempt = 0; running(); attempt++) {
      try {
        attempted = true;
        return await repository.importEvents(group, viewer);
      } catch (error) {
        // Only the pre-write rate guard authorizes a retry. Never replay a timed-out write.
        if (error.status !== 429 || !error.retryAfter || attempt >= 2) throw error;
        for (let left = error.retryAfter; left && running(); left--) {
          progress(ids.size, left);
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
        progress(ids.size);
      }
    }
  }
  try {
    if (events.length > 2 && viewer && repository.importEvents) {
      for (const group of batches(payloads)) {
        if (!running()) break;
        const result = await send(group);
        if (!result && !running()) break;
        const confirmed = result?.savedIds;
        if (!Array.isArray(confirmed) || confirmed.some(id => !id)) throw new Error("Import not confirmed.");
        const before = ids.size;
        for (const id of confirmed) ids.add(id);
        progress(ids.size);
        if (result.failure || ids.size - before !== group.length) throw new Error(result.failure || "Import incomplete.");
      }
    } else {
      for (const [index, payload] of payloads.entries()) {
        if (!running()) break;
        attempted = true;
        const result = await repository.save(payload);
        if (!result?.clip?.id) throw new Error(`Could not confirm row ${events[index].row}.`);
        ids.add(result.clip.id);
        progress(ids.size);
      }
    }
  } finally {
    if (current() && attempted) {
      const latest = await refresh();
      const available = new Set(latest.clips.map(clip => clip.id));
      if ([...ids].some(id => !available.has(id))) throw new Error("Some saved events are not visible. Reload the timeline.");
    }
  }
  if (ids.size !== events.length) throw new Error("Import stopped.");
  return events[0].start;
}

export async function updateImportedEvent(run, draft, reload, active) {
  const state = run.store.getState();
  const clip = state.clips.find(item => item.id === draft.id);
  if (!active() || !state.canEdit || clip?.metadata?.source !== "sportscode-xml" || !canChangeTag(state, clip)
    || clip.videoId !== state.video?.id || clip.matchId !== state.match?.id || clip.revision !== draft.revision) {
    throw new Error("Cannot update this event. Reopen the timeline.");
  }
  const payload = toApiClipPayload(draft);
  // The editor shows a comma-separated list. A single XML code may itself contain commas.
  if (payload.tags.join(", ") === clip.tags.join(", ") || payload.tags.join(",") === clip.tags.join(",")) {
    payload.tags = clip.tags;
  }
  const metadata = { ...clip.metadata, taggedAtMs: draft.startMs };
  if (draft.startMs !== clip.startMs) {
    const context = withSessionContext(state, {
      videoId: clip.videoId, matchId: clip.matchId, startMs: draft.startMs, players: clip.players,
    }).metadata;
    metadata.trainingExercise = context.trainingExercise;
    metadata.matchHalf = context.matchHalf;
  }
  if (draft.subPhase !== clip.subPhase || draft.phase !== clip.phase) {
    metadata.clipKind = draft.subPhase === "Phase" ? "phase" : "subPhase";
    if (metadata.clipKind === "phase") payload.subPhase = draft.phase;
    payload.labels = payload.labels.filter(label => !["phase","sub_phase","subPhase"].includes(label.type || label.label_type));
  }
  if (metadata.clipKind === "tag" && !payload.tags.length) throw new Error("Keep a tag or choose a sub-phase.");
  if (payload.tags.length > 20 || payload.tags.some(tag => tag.length > 80)) throw new Error("Use up to 20 tags of 80 characters each.");
  payload.metadata = metadata;
  payload.postRollMs = draft.endMs - draft.startMs;
  const result = await run.clips.save(payload);
  const current = () => active() && sameTagSession(state, run.store.getState());
  if (!current() || result?.clip?.id !== clip.id) throw new Error("Could not verify the updated tag.");
  await reload(null, { expectedViewer: state.staff?.viewerId || undefined });
  const latest = run.store.getState();
  const updated = latest.clips.find(item => item.id === clip.id);
  if (!current() || latest.clipLoadStatus !== "ready" || !updated || updated.revision <= clip.revision) {
    throw new Error("Could not verify changes. Reload the timeline.");
  }
  return updated;
}
