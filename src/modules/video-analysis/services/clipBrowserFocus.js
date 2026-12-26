export function preserveClipBrowserFocus(root) {
  const focused = root.querySelector(":focus");
  const attribute = [
    "data-video-analysis-clip-library-select", "data-clip-library-select-all", "data-clip-library-open-clip", "data-clip-library-delete",
    "data-video-analysis-timeline-lane-select", "data-video-analysis-timeline-category-label", "data-video-analysis-seek",
    "data-playlist-library-open", "data-playlist-library-sort", "data-playlist-library-page", "data-playlist-share", "data-playlist-delete", "data-playlist-inbox",
  ].find(name => focused?.hasAttribute(name));
  if (!attribute) return () => {};
  const value = focused.getAttribute(attribute);
  const rowKey = focused.closest(".video-analysis-lane")?.dataset.videoAnalysisRowKey;
  return () => {
    const target = [...root.querySelectorAll(`[${attribute}]`)].find(element =>
      element.getAttribute(attribute) === value
      && element.closest(".video-analysis-lane")?.dataset.videoAnalysisRowKey === rowKey);
    target?.focus({ preventScroll: true });
  };
}
