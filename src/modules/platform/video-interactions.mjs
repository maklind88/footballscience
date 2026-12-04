const videoDialogSelector = 'dialog[open], [role="dialog"][aria-modal="true"]';
const excludedVideoSelector = "[data-dashboard-chat-camera-preview], [data-video-analysis-media-secondary], [data-video-analysis-clip-preview]";
const editableSelector = "input, select, textarea, [contenteditable]:not([contenteditable='false'])";
const activationSelector = `${editableSelector}, button, a[href], summary, audio, [role="button"], [role="checkbox"], [role="menuitem"], [role="slider"], [role="switch"]`;
const scrollableOverflow = new Set(["auto", "scroll", "overlay"]);
const clipEndInsetSeconds = 1 / 30;

function isVisible(element, win) {
  return Boolean(element?.getClientRects().length && !element.closest('[hidden], [inert], [aria-hidden="true"]')
    && win.getComputedStyle(element).visibility === "visible");
}

function isPlatformVideo(video, win) {
  return Boolean(video && !video.srcObject && !video.matches(excludedVideoSelector) && isVisible(video, win));
}

function isSeekableVideo(video, win) {
  return isPlatformVideo(video, win) && video.readyState > 0 && Number.isFinite(video.duration) && video.duration > 0;
}

function singleVideoInOpenSurface(target, win) {
  if (!target || target.closest(editableSelector)) return null;
  const fullscreen = win.document.fullscreenElement;
  const surface = target.closest(videoDialogSelector) || (fullscreen?.contains(target) ? fullscreen : null);
  if (!surface) return null;
  const videos = Array.from(surface.querySelectorAll("video")).filter(video => isSeekableVideo(video, win));
  return videos.length === 1 ? videos[0] : null;
}

function canScrollHorizontally(target, deltaX, win) {
  for (let node = target; node; node = node.parentElement) {
    const max = node.scrollWidth - node.clientWidth;
    if (max <= 1) continue;
    const style = win.getComputedStyle(node);
    if (!scrollableOverflow.has(style.overflowX)) continue;
    const rtl = style.direction === "rtl";
    const minLeft = rtl ? -max : 0;
    const maxLeft = rtl ? 0 : max;
    if (deltaX < 0 ? node.scrollLeft > minLeft + 1 : node.scrollLeft < maxLeft - 1) return true;
    if (style.overscrollBehaviorX !== "auto") return false;
  }
  return false;
}

function clipBounds(video) {
  const start = Math.min(video.duration, Math.max(0, Number(video.dataset.startMs) / 1000 || 0));
  const clipEnd = Number(video.dataset.endMs) / 1000;
  return { start, end: clipEnd > start ? Math.min(video.duration, clipEnd) : video.duration };
}

function seekVideo(video, event) {
  const bounds = clipBounds(video);
  const { start } = bounds;
  const hasClipEnd = Number(video.dataset.endMs) / 1000 > start;
  const end = hasClipEnd ? Math.max(start, bounds.end - clipEndInsetSeconds) : bounds.end;
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 240 : 1;
  const seconds = Math.min(3, Math.abs(event.deltaX) * unit * 0.015);
  video.currentTime = Math.min(end, Math.max(start, video.currentTime + Math.sign(event.deltaX) * seconds));
}

function bindPlatformVideoWheel(win) {
  win.addEventListener("wheel", (event) => {
    if (event.defaultPrevented || !event.cancelable || event.ctrlKey || event.metaKey || event.altKey
      || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;

    const target = event.target?.closest ? event.target : event.target?.parentElement;
    const directVideo = target?.closest("video");
    const seekable = isSeekableVideo(directVideo, win);
    if (!seekable && canScrollHorizontally(target, event.deltaX, win)) return;

    // Also consume boundary swipes in browsers that still offer history navigation despite the root CSS.
    event.preventDefault();
    const video = directVideo || singleVideoInOpenSurface(target, win);
    if (directVideo && !seekable) return;
    if (video) seekVideo(video, event);
  }, { passive: false });
}

function lastVisible(scope, selector, win) {
  return Array.from(scope.querySelectorAll(selector)).findLast(element => isVisible(element, win));
}

function activeVideoSurface(win) {
  const document = win.document;
  const fullscreen = document.fullscreenElement;
  const scope = fullscreen || document;
  return lastVisible(document, "dialog:modal", win)
    || lastVisible(scope, videoDialogSelector, win)
    || fullscreen
    || lastVisible(document, "[data-presentation-mode-shell].is-presenting", win);
}

function playbackVideo(surface, target, win) {
  const focused = target?.closest("video");
  if (focused && surface.contains(focused) && isPlatformVideo(focused, win)) return focused;
  const videos = surface.matches("video") ? [surface] : Array.from(surface.querySelectorAll("video"));
  const playable = videos.filter(video => isPlatformVideo(video, win) && (video.currentSrc || video.getAttribute("src")));
  return playable.length === 1 ? playable[0] : null;
}

function togglePlayback(video) {
  if (!video.paused && !video.ended) {
    video.pause();
    return;
  }
  if (Number.isFinite(video.duration)) {
    const { start, end } = clipBounds(video);
    if (video.ended || video.currentTime < start || video.currentTime >= end) video.currentTime = start;
  }
  void video.play().catch(() => {});
}

function bindPlatformVideoKeys(win) {
  win.addEventListener("keydown", (event) => {
    if (event.key !== " " || event.defaultPrevented || event.isComposing
      || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const target = event.target?.closest ? event.target : null;
    if (target?.closest(editableSelector)) return;

    const surface = activeVideoSurface(win);
    if (!surface || (target && surface.contains(target) && target.closest(activationSelector))) return;
    const video = playbackVideo(surface, target, win);
    if (!video) return;

    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    const transport = surface.querySelector("[data-platform-video-toggle]:not(:disabled)");
    if (transport) transport.click();
    else togglePlayback(video);
  }, { capture: true });
}

export function bindPlatformVideoInteractions(win) {
  bindPlatformVideoWheel(win);
  bindPlatformVideoKeys(win);
}
