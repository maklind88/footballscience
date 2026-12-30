import { timelineSelectedClipIds, clipsForTimelineSelection } from "../services/clipEditingService.js";
import { staffTimelineClips } from "./timeline.staff.js";
import { getClipStartMs, getClipEndMs } from "./timeline.selectors.js";
import { clipSituations, situationStats } from "../services/clipSituations.js";
import { normalizeTimelineLaneMode } from "./timeline.service.js";

// Use the current staff/exercise projection. A remote removal must not be
// resurrected from the row snapshot saved when the selection was made.
export function selectedReviewClips(state, clips = staffTimelineClips(state)) {
  const remaining = new Set(timelineSelectedClipIds(state));
  if (!remaining.size) return [];
  return clips.filter(clip => remaining.delete(clip.id))
    .sort((a, b) => getClipStartMs(a) - getClipStartMs(b) || getClipEndMs(a) - getClipEndMs(b));
}

// Playback may skip an identical range within a situation, never a different
// cut, another exercise or an overlapping moment. Keep the original selection.
export function timelineReviewPlan(state, clips = staffTimelineClips(state), visible = clips) {
  const selected = selectedReviewClips(state, clips);
  const situations = clipSituations(selected.length ? selected : visible);
  const stats = situationStats(situations);
  const keep = new Set();
  if (selected.length) {
    for (const { tags } of situations) {
      const ranges = new Map();
      for (const clip of tags) {
        const range = getClipStartMs(clip) + ":" + getClipEndMs(clip);
        const previous = ranges.get(range);
        if (!previous || (previous.metadata?.clipKind !== "subPhase" && clip.metadata?.clipKind === "subPhase")) {
          ranges.set(range, clip);
        }
      }
      for (const clip of ranges.values()) keep.add(clip);
    }
  }
  return { ...stats, selected, unique: selected.filter(clip => keep.has(clip)) };
}

export function selectTimelineGroup(state, clips, { toggle = false, category = null } = {}) {
  const ids = [...new Set(clips.map(clip => clip.id).filter(Boolean))];
  const selected = new Set(timelineSelectedClipIds(state));
  const alreadySelected = ids.length > 0 && ids.every(id => selected.has(id));
  if (toggle) {
    for (const id of ids) {
      if (alreadySelected) selected.delete(id);
      else selected.add(id);
    }
  } else if (!alreadySelected) {
    selected.clear();
    for (const id of ids) selected.add(id);
  }
  const selectedClipId = ids.find(id => selected.has(id)) || [...selected].at(-1) || "";
  const versions = { ...state.timeline?.selectedReviewClips };
  if (!toggle && !alreadySelected) for (const id of Object.keys(versions)) delete versions[id];
  for (const clip of clips) if ((!toggle || !alreadySelected) && selected.has(clip.id)) versions[clip.id] = clip;
  for (const id of Object.keys(versions)) if (!selected.has(id)) delete versions[id];
  return {
    ...state, selectedClipId,
    timeline: {
      ...state.timeline, selectedClipIds: [...selected], selectedReviewClips: versions, rowSelection: null, editorOpen: false,
      selectedCategory: {
        ...state.timeline?.selectedCategory, ...category,
        activeClipId: selectedClipId, viewOpen: false, menuOpen: false,
        keyboardDeleteScope: category ? "category" : "clip",
      },
    },
  };
}

function activeRowSelection(timeline, laneMode) {
  const selection = timeline?.rowSelection;
  return selection && selection.laneMode === laneMode && selection.clipIds === timeline.selectedClipIds ? selection : null;
}

export function selectedTimelineRowKeys(timeline, laneMode) {
  const selection = activeRowSelection(timeline, laneMode);
  return selection ? new Set(selection.rows.map(row => row.key)) : null;
}

export function selectedRowsForDeletion(state) {
  const timeline = state.timeline;
  const selection = activeRowSelection(timeline, normalizeTimelineLaneMode(timeline?.laneMode));
  if (!selection || selection.rows.length < 2) return null;
  // Only explicitly selected rows count, not extra clips selected for review or a focused button.
  const clipIds = [...new Set(selection.rows.flatMap(row => row.clipIds))];
  return { rows: selection.rows, clipIds };
}

export function selectTimelineRows(state, rows, { laneMode, toggle = false, extend = toggle } = {}) {
  if (!rows.length) return state;
  const current = new Set(timelineSelectedClipIds(state));
  const previous = activeRowSelection(state.timeline, laneMode);
  // The first click of a double-click on an already selected row keeps the full review selection.
  const keep = extend || rows.every(row => previous
    ? previous.rows.some(entry => entry.key === row.key)
    : row.clips.every(clip => current.has(clip.id)));
  const selectedRows = new Map(keep ? previous?.rows.map(row => [row.key, row]) : []);
  const individual = new Set(keep ? previous?.individual || current : []);
  const versions = keep ? { ...state.timeline?.selectedReviewClips } : {};
  for (const row of rows) {
    const clipIds = row.clips.map(clip => clip.id).filter(Boolean);
    if (toggle && selectedRows.has(row.key)) {
      selectedRows.delete(row.key);
    } else if (toggle && clipIds.length && clipIds.every(id => individual.has(id))) {
      for (const id of clipIds) individual.delete(id);
    } else if (clipIds.length) {
      selectedRows.set(row.key, { key: row.key, label: row.label, clipIds });
      for (const id of clipIds) individual.delete(id);
      for (const clip of row.clips) versions[clip.id] = clip;
    }
  }
  const entries = [...selectedRows.values()];
  const selected = new Set([...individual, ...entries.flatMap(row => row.clipIds)]);
  const clipIds = [...selected];
  for (const id of Object.keys(versions)) if (!selected.has(id)) delete versions[id];
  const activeRow = rows.map(row => selectedRows.get(row.key)).find(Boolean) || entries.at(-1);
  const activeClipId = activeRow?.clipIds[0] || clipIds.at(-1) || "";
  return {
    ...state,
    selectedClipId: activeClipId,
    timeline: {
      ...state.timeline, selectedClipIds: clipIds, selectedReviewClips: versions, editorOpen: false,
      rowSelection: { laneMode, rows: entries, individual: [...individual], clipIds },
      selectedCategory: {
        laneMode, label: activeRow?.label || "", activeClipId, viewOpen: false, menuOpen: false,
        keyboardDeleteScope: activeRow ? "category" : "clip",
      },
    },
  };
}

export function timelineReviewSelection(state, clickedClips) {
  const selected = clipsForTimelineSelection(state).map(clip => state.timeline?.selectedReviewClips?.[clip.id] || clip);
  const ids = new Set(selected.map(clip => clip.id));
  return clickedClips.length && clickedClips.every(clip => ids.has(clip.id)) ? selected : clickedClips;
}
