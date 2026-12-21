import { escapeHtml } from "../components/renderHelpers.js";
import { playerHeaderIcon } from "../components/playerHeaderIcons.js";
import { TIMELINE_MIN_ZOOM, TIMELINE_MAX_ZOOM } from "./timeline.constants.js";
import { exerciseLanes, inExercise, selectedExercise, setupFor } from "../services/trainingSession.js";

export function tagOwner(clip = {}) {
  return String(clip.ownerId || clip.owner_id || clip.metadata?.ownerId || clip.metadata?.owner_id
    || clip.createdBy || clip.created_by || "").trim();
}

export function canChangeTag(state, clip) {
  return !state.staff?.viewerId || state.staff.viewerId === tagOwner(clip);
}

export function staffIdentity(context = {}) {
  const user = context.currentUser || context.getCurrentPlatformUser?.() || context.user || {};
  const viewerId = String(user.id || user.userId || user.user_id || "").trim();
  const names = new Map();
  for (const staff of Array.isArray(context.users) ? context.users : []) {
    const name = context.formatUserName?.(staff) || staff.name || staff.displayName;
    if (staff.id && name) names.set(String(staff.id), name);
  }
  return { viewerId, names };
}

function scopedTags(state) {
  const exercise = selectedExercise(state);
  return (state.clips || []).filter(clip =>
    (clip.visibility !== "private" || !state.staff?.viewerId || tagOwner(clip) === state.staff.viewerId)
    && (!exercise || inExercise(clip, exercise, state)));
}

// Only the timeline is projected. Library, playlists and the original clips stay intact.
export function staffTimelineClips(state) {
  const clips = scopedTags(state);
  const viewer = state.staff?.viewerId;
  const ids = state.timeline?.staffIds ?? (viewer ? [viewer] : []);
  if (!ids.length) return clips;
  const selected = new Set(ids);
  return clips.filter(clip => selected.has(tagOwner(clip)));
}

export function ownerLabel(state, clip) {
  const owner = tagOwner(clip);
  if (!owner) return "Unassigned";
  if (owner === state.staff?.viewerId) return "My tags";
  return state.staff?.names?.get(owner) || clip.ownerName || clip.createdByName
    || clip.metadata?.ownerName || `Staff ${owner.slice(0, 6)}`;
}

// Separate simultaneous tags on the same lane so neither block covers the other.
export function staffLanes(state, lanes) {
  const showOwners = state.timeline?.staffIds && state.timeline.staffIds.length !== 1;
  const pitches = new Map(setupFor(state).exercises.map(ex => [ex.id, ex.pitch]));
  const showPitches = !selectedExercise(state) && exerciseLanes(setupFor(state).exercises).length > 1;
  if (!showOwners && !showPitches) return lanes;
  const pitch = clip => showPitches ? pitches.get(clip.metadata?.trainingExercise?.id) || "" : "";
  const suffixFor = clip => [pitch(clip), showOwners && ownerLabel(state, clip)].filter(Boolean).join(" / ");
  return lanes.flatMap(lane => {
    const groups = new Map();
    for (const clip of lane.clips) {
      const id = showPitches ? JSON.stringify([tagOwner(clip), pitch(clip)]) : tagOwner(clip);
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(clip);
    }
    if (groups.size < 2) return lane.clips.length ? { ...lane, taggedBy: suffixFor(lane.clips[0]) } : lane;
    const names = [...groups.values()].map(group => suffixFor(group[0]) || "Unassigned");
    return [...groups].map(([id, clips], index) => {
      const name = names[index];
      const suffix = names.indexOf(name) === names.lastIndexOf(name) ? name : `${name} (${index + 1})`;
      return { ...lane, id: JSON.stringify([lane.id, id]), label: `${lane.label} / ${suffix}`,
        baseLabel: lane.label, staffSuffix: suffix,
        clips, clipCount: clips.length, clipIds: clips.map(clip => clip.id),
        firstStartMs: clips[0].startMs, lastEndMs: Math.max(...clips.map(clip => clip.endMs)) };
    });
  });
}

export function selectStaff(state, staffIds) {
  return {
    ...state, selectedClipId: "",
    timeline: { ...state.timeline, staffIds, selectedCategory: {}, selectedClipIds: [],
      selectedReviewClips: {}, rowSelection: null, editorOpen: false },
  };
}

export function includeTagAuthor(state) {
  const ids = state.timeline?.staffIds;
  const viewer = state.staff?.viewerId;
  return ids?.length && viewer && !ids.includes(viewer) ? selectStaff(state, [...ids, viewer]) : state;
}

export function paintStaffCheck(root, text) {
  const button = root?.querySelector?.("[data-staff-refresh]");
  if (!button) return;
  button.title = text ? "Refresh staff tags · " + text : "Refresh staff tags";
  button.disabled = !text || text === "Reopen video";
  button.dataset.warning = String(Boolean(text && !text.startsWith("Checked")));
  const label = root.querySelector("[data-staff-status]");
  if (label) label.textContent = text;
}

function timelineTools(zoom = 1) {
  const tool = (action, label, icon, disabled) => `<button type="button" data-fs-scale="${action}"
    title="${label}" aria-label="${label}" ${disabled ? "disabled" : ""}>${playerHeaderIcon(icon)}</button>`;
  return `<div class="fs-timeline-tools" role="group" aria-label="Timeline zoom">
    ${tool("out", "Zoom out", "minus", zoom <= TIMELINE_MIN_ZOOM)}
    <strong>${Math.round(zoom * 100)}%</strong>
    ${tool("in", "Zoom in", "plus", zoom >= TIMELINE_MAX_ZOOM)}
    ${tool("center", "Center playhead", "focus")}
    ${tool("fit", "Fit timeline", "minimize")}
  </div>`;
}

function repositionTimeline(target, store, action) {
  const doc = target.ownerDocument;
  const scroll = doc.querySelector("[data-video-analysis-timeline-pan]");
  const top = scroll.scrollTop;
  if (action !== "center") store.update(state => {
    const current = state.timeline?.zoom || 1;
    const next = action === "fit" ? 1 : current + (action === "in" ? 1 : -1);
    const zoom = Math.max(TIMELINE_MIN_ZOOM, Math.min(TIMELINE_MAX_ZOOM, next));
    return { ...state, timeline: { ...state.timeline, zoom } };
  });
  doc.defaultView.requestAnimationFrame(() => {
    const pane = doc.querySelector("[data-video-analysis-timeline-pan]");
    const marker = pane?.querySelector(".video-analysis-playhead");
    if (!marker) return;
    const labels = pane.querySelector(".video-analysis-timeline-view-select").offsetWidth;
    const left = marker.getBoundingClientRect().left - pane.getBoundingClientRect().left;
    pane.scrollTop = top;
    pane.scrollLeft = action === "fit" ? 0 : pane.scrollLeft + left - (pane.clientWidth + labels) / 2;
    const bar = pane.closest("[data-video-analysis-timeline-module]");
    const tool = bar?.querySelector(`[data-fs-scale="${action}"]:enabled`) || bar?.querySelector("[data-fs-scale=center]");
    tool?.focus({ preventScroll: true });
  });
}

export function renderStaffPicker(state, review = "") {
  const viewer = state.staff?.viewerId;
  if (!viewer) return "<span>Timeline</span>";
  const selected = state.timeline?.staffIds ?? [viewer];
  const owners = new Map([[viewer, { label: "My tags", count: 0 }]]);
  const visible = scopedTags(state);
  for (const clip of visible) {
    const id = tagOwner(clip);
    if (!owners.has(id)) owners.set(id, { label: ownerLabel(state, clip), count: 0 });
    owners.get(id).count++;
  }
  const title = !selected.length ? "All staff" : selected.length > 1 ? `${selected.length} selected`
    : owners.get(selected[0])?.label || "Selected staff";
  const mine = selected.length === 1 && selected[0] === viewer;
  const custom = !mine && selected.length > 0;
  const rows = [...owners].sort((a, b) => a[1].label.localeCompare(b[1].label));
  return `
    <div class="fs-review-bar" role="group" aria-label="Timeline tools">
      <div class="fs-staff-line" role="group" aria-label="Timeline staff filter">
      <button type="button" data-staff-switch="mine" aria-pressed="${mine}">My tags <b>${owners.get(viewer).count}</b></button>
      <button type="button" data-staff-switch="all" aria-pressed="${!selected.length}">All staff <b>${visible.length}</b></button>
      <button type="button" data-staff-picker aria-label="Timeline: ${escapeHtml(title)}" aria-pressed="${custom}" aria-haspopup="dialog"
        title="Tagged by: ${escapeHtml(title)}" popovertarget="fs-timeline-staff">
        <b>${custom ? escapeHtml(title) : "Staff"}</b>${playerHeaderIcon("chevronDown")}
      </button>
      <button type="button" data-staff-refresh aria-label="Refresh staff tags" title="Refresh staff tags">
        ${playerHeaderIcon("refreshCw")}<span data-staff-status></span>
      </button>
      </div>
      ${review}
      ${timelineTools(state.timeline?.zoom)}
    </div>
    <div popover id="fs-timeline-staff" role="dialog" aria-label="Timeline staff">
      <button type="button" data-staff-scope="mine" aria-pressed="${mine}">My tags <small>${owners.get(viewer).count}</small></button>
      <button type="button" data-staff-scope="all" aria-pressed="${!selected.length}">All staff <small>${visible.length}</small></button>
      ${owners.size > 1 ? `
        <fieldset><legend>Tagged by</legend>
          ${rows.map(([id, item]) => `
            <label><input type="checkbox" value="${escapeHtml(id)}" ${!mine && selected.includes(id) ? "checked" : ""}>
              ${escapeHtml(id === viewer ? "Me" : item.label)} <small>${item.count}</small>
            </label>`).join("")}
        </fieldset>
        <button type="button" data-staff-scope="apply" ${mine || !selected.length ? "disabled" : ""}>Apply</button>` : ""}
      ${state.video?.id && state.match?.id ? '<button type="button" data-bench-inbox aria-haspopup="dialog">Bench inbox</button>' : ""}
    </div>`;
}

export function handleStaffPicker(target, store) {
  const shortcut = target.closest("[data-staff-switch]");
  if (shortcut) {
    if (shortcut.getAttribute("aria-pressed") !== "true") {
      const scope = shortcut.dataset.staffSwitch;
      store.update(state => selectStaff(state, scope === "mine" ? null : []));
      shortcut.ownerDocument.querySelector(`[data-staff-switch="${scope}"]`)?.focus({ preventScroll: true });
    }
    return true;
  }
  const scale = target.closest("[data-fs-scale]");
  if (scale) {
    repositionTimeline(scale, store, scale.dataset.fsScale);
    return true;
  }
  const trigger = target.closest("[data-staff-picker]");
  if (trigger) {
    const menu = trigger.popoverTargetElement;
    const rect = trigger.getBoundingClientRect();
    const win = trigger.ownerDocument.defaultView;
    const above = rect.top > win.innerHeight / 2;
    menu.style.left = Math.max(8, Math.min(rect.left, win.innerWidth - 268)) + "px";
    menu.style.top = above ? "auto" : `${rect.bottom + 5}px`;
    menu.style.bottom = above ? `${win.innerHeight - rect.top + 5}px` : "auto";
    menu.style.maxHeight = `${(above ? rect.top : win.innerHeight - rect.bottom) - 16}px`;
    return true;
  }
  const menu = target.closest("#fs-timeline-staff");
  if (!menu) return false;
  const action = target.closest("[data-staff-scope]")?.dataset.staffScope;
  const ids = [...menu.querySelectorAll("input:checked")].map(input => input.value);
  if (!action) {
    const apply = menu.querySelector('[data-staff-scope="apply"]');
    if (apply) apply.disabled = !ids.length;
    return true;
  }
  const root = menu.closest(".video-analysis-fs-player-timeline");
  store.update(state => selectStaff(state, action === "mine" ? null : action === "all" ? [] : ids));
  root?.ownerDocument.querySelector("[data-staff-picker]")?.focus({ preventScroll: true });
  return true;
}
