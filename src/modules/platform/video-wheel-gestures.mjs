const videoDialogSelector = 'dialog[open], [role="dialog"][aria-modal="true"]';
const excludedVideoSelector = "[data-dashboard-chat-camera-preview], [data-video-analysis-media-secondary], [data-video-analysis-clip-preview]";
const editableSelector = "input, select, textarea, [contenteditable]:not([contenteditable='false'])";
const scrollableOverflow = new Set(["auto", "scroll", "overlay"]);
const clipEndInsetSeconds = 1 / 30;

function isSeekableVideo(video, win) {
  return Boolean(video && !video.srcObject && !video.matches(excludedVideoSelector)
    && !video.closest('[hidden], [inert], [aria-hidden="true"]')
    && video.readyState > 0 && Number.isFinite(video.duration) && video.duration > 0
    && video.getClientRects().length && win.getComputedStyle(video).visibility === "visible");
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

function seekVideo(video, event) {
  const start = Math.min(video.duration, Math.max(0, Number(video.dataset.startMs) / 1000 || 0));
  const clipEnd = Number(video.dataset.endMs) / 1000;
  const end = clipEnd > start
    ? Math.max(start, Math.min(video.duration, clipEnd) - clipEndInsetSeconds)
    : video.duration;
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 240 : 1;
  const seconds = Math.min(3, Math.abs(event.deltaX) * unit * 0.015);
  video.currentTime = Math.min(end, Math.max(start, video.currentTime + Math.sign(event.deltaX) * seconds));
}

export function bindPlatformVideoWheel(win) {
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
