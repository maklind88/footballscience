import { formatVideoTime } from "../services/videoPlaybackService.js";
import { escapeHtml } from "../components/renderHelpers.js";
import { TIMELINE_LANE_MODES } from "./timeline.constants.js";
import {
  buildTimelineIndex,
  buildTimelineWindowTicks,
  clipBlockStyle,
  clipIntersectsTimelineWindow,
  getTimelineDensity,
  getTimelineDurationMs,
  getTimelineWindow,
  normalizeTimelineLaneMode,
  normalizeTimelineZoom,
  playheadStyle,
  timelineCanvasStyle,
} from "./timeline.service.js";
import {
  clipValue,
  getClipEndMs,
  getClipSecondaryLabel,
  getClipStartMs,
} from "./timeline.selectors.js";
import { timelineSelectedClipIds } from "../services/clipEditingService.js";
import { clipMiniGamePrincipleLabels } from "../services/miniGamePrincipleService.js";
import { formatClipEditorTime } from "./timeline.clip-editor.renderer.js";
import { timelineClipHitInsets } from "./timeline.clip-targets.js";
import { orderTimelineLanes } from "./timeline.row-order.js";
import { canChangeTag, renderStaffPicker, staffLanes, staffTimelineClips } from "./timeline.staff.js";
import { trainingRows } from "../components/TrainingPlan.js";
import { timelineReviewPlan, selectedTimelineRowKeys, selectedRowsForDeletion } from "./timeline.selection.js";
import { observationButton } from "../components/MomentObservations.js";
import { playerHeaderIcon } from "../components/playerHeaderIcons.js";

function outcomeClass(outcome = "") {
  const value = String(outcome || "neutral").trim().toLowerCase();
  if (value === "positive") return " is-positive";
  if (value === "development") return " is-development";
  return " is-neutral";
}

function safeHexColor(value = "") {
  const color = String(value || "").trim();
  return /^#[0-9a-f]{6}$/i.test(color) ? color : "";
}

function clipTargetValue(clip = {}, targetField = "") {
  if (targetField === "subPhase") return clipValue(clip, "subPhase", "sub_phase");
  if (targetField === "teamPrincipleId") return clipValue(clip, "teamPrincipleId", "team_principle_id");
  if (targetField === "miniGamePrincipleId") return clipValue(clip, "miniGamePrincipleId", "mini_game_principle_id");
  return clipValue(clip, targetField, targetField);
}

function buildTemplateButtonLookup(template = {}) {
  const byId = new Map();
  const byFieldValue = new Map();
  for (const button of template.buttons || []) {
    for (const key of [button.id, button.databaseId].filter(Boolean)) byId.set(String(key), button);
    const targetField = button.targetField || button.type || "";
    if (targetField && button.value) byFieldValue.set(`${targetField}:${button.value}`, button);
  }
  return { byId, byFieldValue };
}

function findClipButton(clip = {}, lookup = {}) {
  const clipButtonId = String(clipValue(clip, "codingButtonId", "coding_button_id") || "");
  if (clipButtonId && lookup.byId?.has(clipButtonId)) return lookup.byId.get(clipButtonId);
  for (const tag of Array.isArray(clip.tags) ? clip.tags : []) {
    const tagButton = lookup.byFieldValue?.get(`tags:${tag}`);
    if (tagButton) return tagButton;
  }
  for (const field of ["phase", "subPhase", "miniGamePrincipleId", "outcome"]) {
    const value = clipTargetValue(clip, field);
    const button = lookup.byFieldValue?.get(`${field}:${value}`);
    if (button) return button;
  }
  return null;
}

function timelineModeCount(mode = {}, modeCounts = {}, activeLaneMode = "phase", clipCount = 0) {
  const count = Number(modeCounts[mode.id]);
  if (Number.isFinite(count)) return count;
  return mode.id === activeLaneMode ? Number(clipCount || 0) : 0;
}

function formatTimelineModeLabel(mode = {}, modeCounts = {}, activeLaneMode = "phase", clipCount = 0) {
  return `${mode.label} (${timelineModeCount(mode, modeCounts, activeLaneMode, clipCount)})`;
}

function buildTimelineLaneModeCounts(clips = []) {
  return TIMELINE_LANE_MODES.reduce((counts, mode) => ({
    ...counts,
    [mode.id]: buildTimelineIndex(clips, mode.id).clipCount,
  }), {});
}

function renderLaneSelector(activeLaneMode, clipCount, modeCounts, loadStatus) {
  const statusText = !clipCount && (loadStatus === "loading" ? "Loading tags..." : loadStatus === "error" ? "Tags unavailable" : "");
  const label = mode => modeCounts
    ? formatTimelineModeLabel(mode, modeCounts, activeLaneMode, clipCount)
    : mode.id === "all" ? "All types" : mode.label;
  return `
      <span class="video-analysis-timeline-view-control${!statusText && activeLaneMode !== "all" ? " is-filtered" : ""}">
        <select data-video-analysis-timeline-lane-select aria-label="Timeline view" title="Tag type"${statusText ? " disabled" : ""}>
          ${statusText ? `<option value="">${statusText}</option>` : `
          ${activeLaneMode === "workspace" ? `<option value="workspace" selected>Custom (${escapeHtml(clipCount)})</option>` : ""}
          ${TIMELINE_LANE_MODES.map((mode) => `
            <option value="${escapeHtml(mode.id)}"${activeLaneMode === mode.id ? " selected" : ""}>${escapeHtml(label(mode))}</option>
          `).join("")}
          `}
        </select>
        ${playerHeaderIcon(modeCounts ? "listFilter" : "tags")}
        ${playerHeaderIcon("chevronDown")}
      </span>
  `;
}

function renderTimelineRuler(ticks = [], window = {}) {
  const durationMs = Math.max(1, Number(window.durationMs || 1));
  const startMs = Math.max(0, Number(window.startMs || 0));
  const endLabelGap = ticks.length > 2 ? ticks.at(-1).left - ticks.at(-2).left : 100;
  return `
    <div
      class="video-analysis-timeline-ruler"
      style="--fs-timeline-end-label-gap:${endLabelGap}cqi"
      data-video-analysis-timeline-ruler
      data-video-analysis-timeline-duration-ms="${escapeHtml(durationMs)}"
      data-video-analysis-timeline-window-start-ms="${escapeHtml(startMs)}"
      aria-hidden="true"
    >
      ${ticks.map((tick) => `
        <span class="video-analysis-timeline-tick" style="left:${tick.left}%">
          <i></i>
          <b>${escapeHtml(formatVideoTime(tick.ms))}</b>
        </span>
      `).join("")}
    </div>
  `;
}

function renderTimelinePlayhead(playheadMs = 0, window = {}) {
  const durationMs = Math.max(1, Number(window.durationMs || 1));
  const startMs = Math.max(0, Number(window.startMs || 0));
  return `
    <div
      class="video-analysis-playhead"
      style="${playheadStyle(playheadMs, durationMs, startMs)}"
      data-video-analysis-timeline-scrub
      aria-hidden="true"
    ></div>
    <div
      class="video-analysis-playhead-time"
      style="${playheadStyle(playheadMs, durationMs, startMs)}"
      data-video-analysis-timeline-scrub-time
      aria-hidden="true"
    >${escapeHtml(formatVideoTime(playheadMs))}</div>
  `;
}

function renderClipBlock(clip = {}, window = {}, label = "", selectedClipIds = new Set(), hitInsets = "", categorySelected = false, button = null, rowColor = "") {
  const startMs = getClipStartMs(clip);
  const endMs = getClipEndMs(clip);
  const outcome = clip.outcome || "Neutral";
  const selected = selectedClipIds.has(String(clip.id || ""));
  const buttonColor = safeHexColor(button?.color) || safeHexColor(rowColor);
  const principles = clipMiniGamePrincipleLabels(clip).filter(value => value !== label).join(" + ");
  const description = [label, `${formatClipEditorTime(startMs)} - ${formatClipEditorTime(endMs)}`,
    `Duration: ${(endMs - startMs) / 1000} s`, outcome !== "Neutral" ? `Outcome: ${outcome}` : "", principles]
    .filter(Boolean).join(" · ");
  return `
    <button type="button" class="video-analysis-clip-block${outcomeClass(outcome)}${selected ? " is-selected" : ""}${categorySelected ? " is-category-selected" : ""}"
      style="${clipBlockStyle(clip, window.durationMs, { windowStartMs: window.startMs, windowDurationMs: window.durationMs })}${hitInsets}${buttonColor ? `--video-analysis-clip-color:${escapeHtml(buttonColor)};` : ""}"
      data-video-analysis-seek="${escapeHtml(clip.id)}"
      aria-pressed="${selected ? "true" : "false"}"
      aria-label="${escapeHtml(description)}"
      title="${escapeHtml(description)}"></button>
  `;
}

function laneDisplayLabel(label = "", laneMode = "phase") {
  return laneMode === "all" ? label.replace(/^(Phase|Sub-phase|MG Principle|Player) \/ /, "") : label;
}

function renderTimelineLanes(lanes = [], window = {}, laneMode = "phase", selectedClipIds = new Set(), timeline = {}, buttonLookup = {}) {
  const selectedRows = selectedTimelineRowKeys(timeline, laneMode);
  const visibleLanes = lanes
    .map((lane) => ({
      lane,
      visibleClips: lane.clips.filter((clip) => clipIntersectsTimelineWindow(clip, window)),
    }))
    .filter(({ visibleClips }) => window.mode !== "focus" || visibleClips.length);
  if (!visibleLanes.length) {
    return `
      <div class="video-analysis-lane is-empty">
        <div class="video-analysis-lane__label">
          <strong>Timeline <span class="video-analysis-lane__count">(0)</span></strong>
        </div>
        <div
          class="video-analysis-lane__track"
          data-video-analysis-timeline-track
          data-video-analysis-timeline-duration-ms="${escapeHtml(window.durationMs)}"
          data-video-analysis-timeline-window-start-ms="${escapeHtml(window.startMs)}"
        >
        </div>
      </div>
    `;
  }
  return visibleLanes.map(({ lane, visibleClips }) => {
    const selected = selectedRows?.has(lane.id) ?? (lane.clips.length > 0 && lane.clips.every(clip => selectedClipIds.has(clip.id)));
    const hitInsets = timelineClipHitInsets(visibleClips, window);
    const caption = laneDisplayLabel(lane.baseLabel || lane.label, laneMode);
    const author = lane.staffSuffix || lane.taggedBy;
    const display = [caption, author].filter(Boolean).join(" / ");
    const countLabel = window.mode === "focus" && visibleClips.length !== lane.clips.length
      ? `${visibleClips.length}/${lane.clips.length}`
      : String(lane.clips.length);
    return `
      <div class="video-analysis-lane${selected ? " is-selected" : ""}" data-video-analysis-row-key="${escapeHtml(lane.id)}"${safeHexColor(lane.color) ? ` style="--video-analysis-lane-color:${escapeHtml(safeHexColor(lane.color))};"` : ""}>
        <button
          type="button"
          class="video-analysis-lane__label"
          data-video-analysis-timeline-category
          data-video-analysis-timeline-category-mode="${escapeHtml(laneMode)}"
          data-video-analysis-timeline-category-label="${escapeHtml(lane.label)}"
          ${lane.playlistRow ? `data-video-analysis-playlist-row="${escapeHtml(lane.id)}"` : ""}
          data-video-analysis-row-drag="${escapeHtml(lane.id)}"
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
          aria-pressed="${selected ? "true" : "false"}"
          title="${escapeHtml(`${display}: drag to reorder`)}"
        >
          <span class="video-analysis-row-grip" data-video-analysis-row-grip aria-hidden="true">${playerHeaderIcon("gripVertical")}</span>
          <strong><span class="video-analysis-lane__name">${author
            ? `<span>${escapeHtml(caption)}</span> <span class="fs-lane-author">${escapeHtml(author)}</span>`
            : escapeHtml(caption)}</span> <span class="video-analysis-lane__count">(${escapeHtml(countLabel)})</span></strong>
        </button>
        <div
          class="video-analysis-lane__track"
          data-video-analysis-timeline-track
          data-video-analysis-timeline-duration-ms="${escapeHtml(window.durationMs)}"
          data-video-analysis-timeline-window-start-ms="${escapeHtml(window.startMs)}"
        >
          ${visibleClips.map((clip, index) => renderClipBlock(
            clip,
            window,
            display,
            selectedClipIds,
            hitInsets[index],
            selected,
            findClipButton(clip, buttonLookup),
            lane.color
          )).join("")}
        </div>
      </div>
    `;
  }).join("");
}

function selectedTimelineLane(lanes = [], laneMode = "phase", timeline = {}) {
  const selected = timeline.selectedCategory || {};
  if (selected.laneMode !== laneMode || !selected.label) return null;
  return lanes.find((lane) => lane.label === selected.label) || null;
}

function renderTimelineCategoryTray(lane = null, laneMode = "phase", timeline = {}) {
  const selectedCategory = timeline.selectedCategory || {};
  if (!lane || !selectedCategory.menuOpen) {
    return "";
  }
  const viewOpen = Boolean(selectedCategory.viewOpen);
  const firstClip = lane.clips[0];
  const activeClipId = selectedCategory.activeClipId || "";
  const activeClip = lane.clips.find((clip) => clip.id === activeClipId) || firstClip;
  const menuX = Math.max(12, Math.round(Number(selectedCategory.menuX || 12)));
  const menuY = Math.max(12, Math.round(Number(selectedCategory.menuY || 12)));
  const rangeStartMs = lane.clips.reduce((minMs, clip) => Math.min(minMs, getClipStartMs(clip)), Number.POSITIVE_INFINITY);
  const rangeEndMs = lane.clips.reduce((maxMs, clip) => Math.max(maxMs, getClipEndMs(clip)), 0);
  const rangeLabel = Number.isFinite(rangeStartMs)
    ? `${formatVideoTime(rangeStartMs)} - ${formatVideoTime(rangeEndMs)}`
    : "";
  return `
    <div
      class="video-analysis-timeline-category-tray video-analysis-timeline-category-menu"
      style="--video-analysis-category-menu-x:${escapeHtml(String(menuX))}px;--video-analysis-category-menu-y:${escapeHtml(String(menuY))}px;"
      role="menu"
      aria-label="${escapeHtml(`${lane.label} clip actions`)}"
    >
      <div class="video-analysis-timeline-category-tray__summary">
        <div>
          <strong>${escapeHtml(lane.label)} clips</strong>
          <span>${escapeHtml(`${lane.clips.length} clip${lane.clips.length === 1 ? "" : "s"} selected`)}</span>
          ${rangeLabel ? `<span>${escapeHtml(rangeLabel)}</span>` : ""}
          ${activeClip ? `<span>${escapeHtml(`Active: ${formatVideoTime(getClipStartMs(activeClip))}`)}</span>` : ""}
        </div>
        <button type="button" class="video-analysis-timeline-category-tray__close" data-video-analysis-timeline-category-close aria-label="Close clip actions">x</button>
      </div>
      <div class="video-analysis-timeline-category-tray__actions">
        <button type="button" role="menuitem" data-video-analysis-timeline-category-step="-1" data-video-analysis-timeline-category-mode="${escapeHtml(laneMode)}" data-video-analysis-timeline-category-label="${escapeHtml(lane.label)}">Previous</button>
        <button type="button" role="menuitem" data-video-analysis-timeline-category-play data-video-analysis-timeline-category-mode="${escapeHtml(laneMode)}" data-video-analysis-timeline-category-label="${escapeHtml(lane.label)}">Play active</button>
        <button type="button" role="menuitem" data-video-analysis-timeline-category-step="1" data-video-analysis-timeline-category-mode="${escapeHtml(laneMode)}" data-video-analysis-timeline-category-label="${escapeHtml(lane.label)}">Next</button>
        <button type="button" role="menuitem" data-video-analysis-timeline-category-open data-video-analysis-timeline-category-mode="${escapeHtml(laneMode)}" data-video-analysis-timeline-category-label="${escapeHtml(lane.label)}">${viewOpen ? "Close clips" : "Open clips"}</button>
        <button type="button" role="menuitem" data-video-analysis-timeline-category-add-selected data-video-analysis-timeline-category-mode="${escapeHtml(laneMode)}" data-video-analysis-timeline-category-label="${escapeHtml(lane.label)}">Add active</button>
        <button type="button" role="menuitem" data-video-analysis-timeline-category-add-presentation data-video-analysis-timeline-category-mode="${escapeHtml(laneMode)}" data-video-analysis-timeline-category-label="${escapeHtml(lane.label)}">Add all to presentation</button>
      </div>
      ${viewOpen ? `
        <ol class="video-analysis-timeline-category-view" aria-label="${escapeHtml(`${lane.label} clips`)}">
          ${lane.clips.map((clip, index) => `
            <li class="${clip.id === activeClip?.id ? "is-active" : ""}">
              <button type="button" data-video-analysis-seek="${escapeHtml(clip.id)}">
                <strong>${escapeHtml(String(index + 1))}</strong>
                <span>${escapeHtml(formatVideoTime(getClipStartMs(clip)))}</span>
                <em>${escapeHtml(getClipSecondaryLabel(clip))}</em>
              </button>
            </li>
          `).join("")}
        </ol>
      ` : ""}
    </div>
  `;
}

function reviewActions(state, clips, visible) {
  const { selected, unique, situationCount, tagCount, durationMs } = timelineReviewPlan(state, clips, visible);
  const total = formatVideoTime(durationMs).replace(/^0:0?/, "");
  const count = selected.length;
  const summary = `${situationCount} ${situationCount === 1 ? "situation" : "situations"} · ${tagCount} ${tagCount === 1 ? "tag" : "tags"} · ${total} video`;
  const skip = state.timeline?.skipRepeats && count > unique.length;
  const deletion = state.canEdit && selectedRowsForDeletion(state);
  const canDelete = deletion && !state.timeline.pendingArchiveClipIds?.length
    && selected.every(clip => canChangeTag(state, clip));
  return `<div class="fs-review-actions" role="group" aria-label="Selected clips">
    <strong class="fs-review-stats${count ? " is-selected" : ""}" role="status"
      title="${count ? "Selected" : "Visible"}: ${summary}">${count ? "Selected: " : ""}${summary}</strong>
    ${count > unique.length ? `<label class="fs-skip-repeats" title="Review ${unique.length} instead of ${count} clips">
      <input type="checkbox" data-fs-skip-repeats ${skip ? "checked" : ""}>Skip repeats</label>` : ""}
    <button type="button" data-fs-review-selection title="Review selected clips" aria-label="Review selected clips" ${count ? "" : "disabled"}>
      ${playerHeaderIcon("play")}<span>Review${count > unique.length ? " " + (skip ? unique.length : count) : ""}</span>
    </button>
    ${count === 1 ? observationButton(state, true) : ""}
    ${canDelete ? `<button type="button" data-fs-delete-rows title="Delete ${deletion.rows.length} selected rows" aria-label="Delete ${deletion.rows.length} selected rows" aria-haspopup="dialog">
      ${playerHeaderIcon("trash2")}
    </button>` : ""}
    <button type="button" data-video-analysis-timeline-clear-selection title="Clear selection" aria-label="Clear selection" ${count ? "" : "disabled"}>
      ${playerHeaderIcon("x")}
    </button>
  </div>`;
}

export function renderTimeline(state = {}) {
  const clips = staffTimelineClips(state);
  const allClips = state.allClips?.length ? state.allClips : state.clips || [];
  const totalMs = getTimelineDurationMs({ ...state, clips: allClips.length ? allClips : clips });
  const timeline = state.timeline || {};
  const laneMode = normalizeTimelineLaneMode(timeline.laneMode);
  const zoom = normalizeTimelineZoom(timeline.zoom);
  const timelineIndex = buildTimelineIndex(clips, laneMode);
  const lanes = orderTimelineLanes(staffLanes(state, timelineIndex.lanes), timeline.rowOrder);
  // The staff toolbar already displays the result count in its review summary.
  const laneModeCounts = state.staff?.viewerId ? null : buildTimelineLaneModeCounts(clips);
  const density = getTimelineDensity(timelineIndex, totalMs);
  const selectedLane = selectedTimelineLane(lanes, laneMode, timeline);
  const buttonLookup = buildTemplateButtonLookup(state.template || {});
  const selectedClipIds = new Set(timelineSelectedClipIds(state));
  const timelineWindow = getTimelineWindow(totalMs);
  const ticks = buildTimelineWindowTicks(timelineWindow, { zoom });
  const laneSelector = renderLaneSelector(laneMode, density.clipCount, laneModeCounts, state.clipLoadStatus);
  // The interior ticks share a step; the match end can land between steps.
  const guideStep = ticks[1]?.left < 100 ? `--fs-timeline-guide-step:${ticks[1].left}%;` : "";
  return `
    <section
      class="video-analysis-timeline video-analysis-timeline-module${density.isDense ? " is-dense" : ""}"
      data-video-analysis-timeline-module
      data-video-analysis-timeline-duration-ms="${escapeHtml(totalMs)}"
      data-video-analysis-timeline-window-start-ms="${escapeHtml(timelineWindow.startMs)}"
      data-video-analysis-timeline-window-duration-ms="${escapeHtml(timelineWindow.durationMs)}"
      data-video-analysis-timeline-density="${density.isDense ? "dense" : "normal"}"
      data-video-analysis-timeline-clip-count="${escapeHtml(density.clipCount)}"
    >
      ${state.staff?.viewerId ? renderStaffPicker(state, reviewActions(state, clips, timelineIndex.clipsById.values()), laneSelector, laneMode) : ""}
      <div class="video-analysis-timeline-scroll" data-video-analysis-timeline-pan>
        <div class="video-analysis-timeline-canvas" style="${timelineCanvasStyle(zoom)}${guideStep}">
          <div class="video-analysis-timeline-toolbar">
            <div class="video-analysis-timeline-view-select">
              <span>Timeline</span>
              ${state.staff?.viewerId ? "" : laneSelector}
            </div>
            ${renderTimelineRuler(ticks, timelineWindow)}
          </div>
          <div
            class="video-analysis-playhead-rail"
            data-video-analysis-timeline-scrub-surface
            data-video-analysis-timeline-duration-ms="${escapeHtml(timelineWindow.durationMs)}"
            data-video-analysis-timeline-window-start-ms="${escapeHtml(timelineWindow.startMs)}"
          >
            ${renderTimelinePlayhead(timeline.playheadMs, timelineWindow)}
          </div>
          <div class="video-analysis-lane-stack">
            ${trainingRows(state, totalMs)}
            ${renderTimelineLanes(lanes, timelineWindow, laneMode, selectedClipIds, timeline, buttonLookup)}
          </div>
        </div>
      </div>
      ${renderTimelineCategoryTray(selectedLane, laneMode, timeline)}
      <div class="video-analysis-row-order-status" data-video-analysis-row-order-status role="status" aria-live="polite"></div>
    </section>
  `;
}
