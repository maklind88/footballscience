import { fsPlayerWorkspaceElement, runtime } from "./video-analysis.context.js";
import {
  CODE_PIP_MIN_WIDTH, CODE_PIP_MARGIN, CODE_PIP_MIN_HEIGHT, codePipConfig, CODE_PIP_BOUND_MARGIN,
  CODE_MODE_LAYOUT_VERSION,
} from "./services/codePipLayoutService.js";
import { setupFor, exerciseLanes } from "./services/trainingSession.js";
import { eventElement } from "./video-analysis.dom-events.js";
import { ensureRuntime } from "./video-analysis.runtime.js";

function clampNumber(value, min, max) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return min;
  return Math.min(max, Math.max(min, numeric));
}

function codePipBounds(context = {}) {
  const workspace = fsPlayerWorkspaceElement(context);
  const rect = workspace?.getBoundingClientRect?.();
  const win = context.win || window;
  const width = Math.max(CODE_PIP_MIN_WIDTH + (CODE_PIP_MARGIN * 2), Number(rect?.width || win.innerWidth || 1280));
  const height = Math.max(CODE_PIP_MIN_HEIGHT + (CODE_PIP_MARGIN * 2), Number(rect?.height || win.innerHeight || 720));
  return { width, height };
}

function normalizeCodePipBox(box = {}, context = {}) {
  const config = codePipConfig(box.target);
  const bounds = codePipBounds(context);
  const maxWidth = Math.max(config.minWidth, bounds.width - (CODE_PIP_BOUND_MARGIN * 2));
  const maxHeight = Math.max(config.minHeight, bounds.height - (CODE_PIP_BOUND_MARGIN * 2));
  const width = clampNumber(box.width, config.minWidth, maxWidth);
  const height = clampNumber(box.height, config.minHeight, maxHeight);
  const x = clampNumber(box.x, CODE_PIP_BOUND_MARGIN, Math.max(CODE_PIP_BOUND_MARGIN, bounds.width - width - CODE_PIP_BOUND_MARGIN));
  const y = clampNumber(box.y, CODE_PIP_BOUND_MARGIN, Math.max(CODE_PIP_BOUND_MARGIN, bounds.height - height - CODE_PIP_BOUND_MARGIN));
  return {
    target: config.target,
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
}

function resizeCodePipBox(startBox = {}, direction = "se", dx = 0, dy = 0, context = {}) {
  const config = codePipConfig(startBox.target);
  const bounds = codePipBounds(context);
  const normalizedDirection = String(direction || "se").toLowerCase();
  const minX = CODE_PIP_BOUND_MARGIN;
  const minY = CODE_PIP_BOUND_MARGIN;
  const maxX = Math.max(minX, bounds.width - CODE_PIP_BOUND_MARGIN);
  const maxY = Math.max(minY, bounds.height - CODE_PIP_BOUND_MARGIN);
  let left = Number(startBox.x || 0);
  let top = Number(startBox.y || 0);
  let right = left + Number(startBox.width || config.minWidth);
  let bottom = top + Number(startBox.height || config.minHeight);

  if (normalizedDirection.includes("w")) {
    left = clampNumber(left + dx, minX, Math.max(minX, right - config.minWidth));
  }
  if (normalizedDirection.includes("e")) {
    right = clampNumber(right + dx, Math.min(maxX, left + config.minWidth), maxX);
  }
  if (normalizedDirection.includes("n")) {
    top = clampNumber(top + dy, minY, Math.max(minY, bottom - config.minHeight));
  }
  if (normalizedDirection.includes("s")) {
    bottom = clampNumber(bottom + dy, Math.min(maxY, top + config.minHeight), maxY);
  }

  return normalizeCodePipBox({
    target: config.target,
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  }, context);
}

function codeModeDefaultLayout(context = {}) {
  const win = context.win || globalThis.window;
  const viewportWidth = Math.max(720, Number(win?.innerWidth || 1280));
  const viewportHeight = Math.max(520, Number(win?.innerHeight || 720));
  const edge = Math.round(clampNumber(Math.min(viewportWidth, viewportHeight) * 0.006, 4, 8));
  const gutter = Math.round(clampNumber(viewportWidth * 0.003, 2, 6));
  const codeRatio = viewportWidth >= 1800 ? 0.18 : viewportWidth >= 1280 ? 0.21 : 0.27;
  const codeWidth = Math.round(clampNumber(viewportWidth * codeRatio, 260, 390));
  const exerciseRows = exerciseLanes(setupFor(runtime?.store.getState() || {}).exercises);
  // Leave two full lanes below the review bar and sticky ruler, including when the bar wraps.
  const minTimelineHeight = viewportWidth <= 940 ? 172 : 144;
  const timelineHeight = Math.max(minTimelineHeight, Math.round(Math.min(viewportHeight * 0.16, 168))) + Math.min(2, exerciseRows.length) * 32;
  const upperHeight = Math.max(CODE_PIP_MIN_HEIGHT, viewportHeight - timelineHeight - edge);
  const deckX = edge + codeWidth + gutter;
  const deckWidth = Math.max(CODE_PIP_MIN_WIDTH, viewportWidth - deckX - edge);
  const deckHeight = upperHeight;
  return {
    codeWindowPip: normalizeCodePipBox({
      target: "code-window",
      x: edge,
      y: edge,
      width: codeWidth,
      height: upperHeight,
    }, context),
    pip: normalizeCodePipBox({
      target: "video",
      x: deckX,
      y: edge,
      width: deckWidth,
      height: deckHeight,
    }, context),
    timelinePip: normalizeCodePipBox({
      target: "timeline",
      x: 0,
      y: viewportHeight - timelineHeight,
      width: viewportWidth,
      height: timelineHeight,
    }, context),
  };
}

export function codeModeLayoutPatch(context = {}, currentFsPlayer = {}, options = {}) {
  if (!options.force && Number(currentFsPlayer.codeModeLayoutVersion || 0) === CODE_MODE_LAYOUT_VERSION) {
    return {};
  }
  const layout = codeModeDefaultLayout(context);
  return {
    pip: layout.pip,
    timelinePip: layout.timelinePip,
    codeWindowPip: layout.codeWindowPip,
    codeModeLayoutVersion: CODE_MODE_LAYOUT_VERSION,
  };
}

function codePipBoxFromElement(deck = null, context = {}) {
  const workspace = fsPlayerWorkspaceElement(context);
  const deckRect = deck?.getBoundingClientRect?.();
  const workspaceRect = workspace?.getBoundingClientRect?.();
  const target = codePipConfig(deck?.getAttribute?.("data-video-analysis-code-pip")).target;
  if (!deckRect || !workspaceRect) return normalizeCodePipBox({ target }, context);
  return normalizeCodePipBox({
    target,
    x: deckRect.left - workspaceRect.left,
    y: deckRect.top - workspaceRect.top,
    width: deckRect.width,
    height: deckRect.height,
  }, context);
}

function applyCodePipBox(deck = null, box = {}) {
  if (!deck?.style) return;
  const target = box.target || deck.getAttribute?.("data-video-analysis-code-pip");
  const config = codePipConfig(target);
  deck.style.setProperty(`${config.cssPrefix}-x`, `${box.x}px`);
  deck.style.setProperty(`${config.cssPrefix}-y`, `${box.y}px`);
  deck.style.setProperty(`${config.cssPrefix}-width`, `${box.width}px`);
  deck.style.setProperty(`${config.cssPrefix}-height`, `${box.height}px`);
}

function isCodePipBlockedDragTarget(target = null) {
  if (!target?.closest) return true;
  return Boolean(target.closest([
    "button",
    "input",
    "textarea",
    "select",
    "option",
    "a[href]",
    "[contenteditable='true']",
    "[data-video-analysis-code-pip-resize]",
    "[data-video-analysis-timeline-module]",
    "[data-video-analysis-timeline-pan]",
    "[data-video-analysis-timeline-ruler]",
    "[data-video-analysis-timeline-scrub]",
    "[data-video-analysis-timeline-scrub-surface]",
    "[data-video-analysis-timeline-track]",
    "[data-video-analysis-timeline-lane-select]",
    "[data-video-analysis-seek]",
    "[data-video-analysis-drawing-surface]",
  ].join(",")));
}

export function startCodePipInteraction(event = {}, context = {}) {
  const target = eventElement(event);
  const resizeHandle = target?.closest?.("[data-video-analysis-code-pip-resize]");
  const dragHandle = target?.closest?.("[data-video-analysis-code-pip-drag]");
  const dragDeck = !resizeHandle && !dragHandle && !isCodePipBlockedDragTarget(target)
    ? target?.closest?.("[data-video-analysis-code-pip]")
    : null;
  const handle = resizeHandle || dragHandle || dragDeck;
  if (!handle) return false;
  const run = ensureRuntime(context);
  const state = run.store.getState();
  if (state.fsPlayer?.mode !== "code") return false;
  const deck = dragDeck || handle.closest?.("[data-video-analysis-code-pip]");
  if (!deck) return false;
  if (deck.ownerDocument?.defaultView?.getComputedStyle(deck).position !== "absolute") return false;
  const pipTarget = codePipConfig(deck.getAttribute?.("data-video-analysis-code-pip")).target;
  const startBox = codePipBoxFromElement(deck, context);
  run.codePipInteraction = {
    target: pipTarget,
    type: resizeHandle ? "resize" : "move",
    direction: resizeHandle?.dataset?.videoAnalysisCodePipResize || "se",
    pointerId: event.pointerId,
    pointerHandle: handle,
    startX: Number(event.clientX || 0),
    startY: Number(event.clientY || 0),
    startBox,
    deck,
  };
  handle.setPointerCapture?.(event.pointerId);
  event.preventDefault?.();
  return true;
}

export function updateCodePipInteraction(event = {}, context = {}) {
  const run = ensureRuntime(context);
  const interaction = run.codePipInteraction;
  if (!interaction?.deck) return false;
  const dx = Number(event.clientX || 0) - interaction.startX;
  const dy = Number(event.clientY || 0) - interaction.startY;
  let nextBox;
  if (interaction.type === "resize") {
    nextBox = resizeCodePipBox(interaction.startBox, interaction.direction, dx, dy, context);
  } else {
    nextBox = {
      ...interaction.startBox,
      x: interaction.startBox.x + dx,
      y: interaction.startBox.y + dy,
    };
  }
  applyCodePipBox(interaction.deck, normalizeCodePipBox({ ...nextBox, target: interaction.target }, context));
  event.preventDefault?.();
  return true;
}

export function finishCodePipInteraction(event = {}, context = {}) {
  const run = ensureRuntime(context);
  const interaction = run.codePipInteraction;
  if (!interaction?.deck) return false;
  const nextPip = codePipBoxFromElement(interaction.deck, context);
  const config = codePipConfig(interaction.target);
  const storedPip = {
    x: nextPip.x,
    y: nextPip.y,
    width: nextPip.width,
    height: nextPip.height,
  };
  run.codePipInteraction = null;
  interaction.pointerHandle?.releasePointerCapture?.(interaction.pointerId);
  run.store.update((state) => ({
    ...state,
    fsPlayer: {
      ...(state.fsPlayer || {}),
      [config.stateKey]: storedPip,
    },
  }));
  event.preventDefault?.();
  return true;
}
