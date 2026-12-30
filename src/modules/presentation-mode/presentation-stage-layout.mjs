// Both windows use the same 16:9 layout and fit text at their own display resolution.
export function sizePresentationStage(stage, presenting) {
  const documentRef = stage.ownerDocument;
  const win = documentRef.defaultView;
  const rect = stage.getBoundingClientRect();
  const stageWidth = Math.max(0, Number(rect.width) || 0);
  const stageHeight = Math.max(0, Number(rect.height) || 0);
  if (!stageWidth || !stageHeight) {
    return;
  }
  const slideHeight = Math.min(stageHeight, stageWidth * (9 / 16));
  const slideWidth = slideHeight * (16 / 9);
  const naturalScale = Math.min(slideWidth / 1280, slideHeight / 720);
  const readabilityScale = presenting ? Math.min(1.18, Math.max(1, naturalScale)) : 1;
  const displaySize =
    slideWidth >= 1600 && slideHeight >= 900
      ? "large"
      : slideWidth <= 980 || slideHeight <= 552
        ? "compact"
        : "standard";
  const halfPitchAspect = 68 / 52.5;
  const lineupPitchHeightRatio =
    presenting && displaySize === "large" ? 0.86 : presenting && displaySize === "compact" ? 0.74 : 0.78;
  let lineupPitchHeight = slideHeight * lineupPitchHeightRatio;
  const activeSlide = stage.querySelector(".presentation-slide");
  const activeLineupLayout = activeSlide?.querySelector(".presentation-lineup-layout");
  if (presenting && activeSlide && activeLineupLayout) {
    const slideBody = activeSlide.querySelector(".presentation-slide-body");
    const heading = activeLineupLayout.querySelector(".presentation-lineup-heading");
    const slideBodyStyle = win?.getComputedStyle?.(slideBody || activeSlide);
    const lineupLayoutStyle = win?.getComputedStyle?.(activeLineupLayout);
    const readPx = (value) => {
      const parsed = Number.parseFloat(value || "");
      return Number.isFinite(parsed) ? parsed : 0;
    };
    const verticalPadding =
      readPx(slideBodyStyle?.paddingTop) +
      readPx(slideBodyStyle?.paddingBottom) +
      readPx(activeLineupLayout ? lineupLayoutStyle?.paddingTop : "") +
      readPx(activeLineupLayout ? lineupLayoutStyle?.paddingBottom : "");
    const rowGap = readPx(lineupLayoutStyle?.rowGap || lineupLayoutStyle?.gap);
    const headingHeight = heading?.getBoundingClientRect?.().height || 0;
    const availablePitchHeight = slideHeight - verticalPadding - rowGap - headingHeight;
    if (availablePitchHeight > 0) {
      lineupPitchHeight = Math.min(lineupPitchHeight, availablePitchHeight);
    }
  }
  const lineupPitchWidth = Math.min(slideWidth * 0.88, lineupPitchHeight * halfPitchAspect);
  const rootFontSize = Number.parseFloat(win?.getComputedStyle?.(documentRef.documentElement)?.fontSize) || 16;
  const setReadableSize = (name, value, minRem, maxRem) => {
    const min = minRem * rootFontSize;
    const max = maxRem * rootFontSize;
    const safeValue = Math.min(max, Math.max(min, Number(value) || min));
    stage.style.setProperty(name, `${Number(safeValue.toFixed(2))}px`);
  };
  stage.style.setProperty("--presentation-stage-width", `${Number(stageWidth.toFixed(2))}px`);
  stage.style.setProperty("--presentation-stage-height", `${Number(stageHeight.toFixed(2))}px`);
  stage.style.setProperty("--presentation-slide-width", `${Number(slideWidth.toFixed(2))}px`);
  stage.style.setProperty("--presentation-slide-height", `${Number(slideHeight.toFixed(2))}px`);
  stage.style.setProperty("--presentation-readability-scale", Number(readabilityScale.toFixed(3)));
  stage.style.setProperty("--presentation-lineup-pitch-width", `${Number(lineupPitchWidth.toFixed(2))}px`);
  setReadableSize("--presentation-readable-label-font", slideWidth * 0.0096 * readabilityScale, 0.74, 1.08);
  setReadableSize("--presentation-readable-metric-font", slideWidth * 0.0155 * readabilityScale, 1.02, 1.82);
  setReadableSize("--presentation-readable-matchday-font", slideWidth * 0.0135 * readabilityScale, 1, 1.62);
  setReadableSize("--presentation-readable-day-font", slideWidth * 0.0152 * readabilityScale, 1, 1.82);
  setReadableSize("--presentation-readable-support-font", slideWidth * 0.0102 * readabilityScale, 0.74, 1.18);
  setReadableSize("--presentation-readable-block-row-font", slideWidth * 0.0138 * readabilityScale, 0.98, 1.64);
  setReadableSize("--presentation-readable-block-title-font", slideWidth * 0.0372 * readabilityScale, 2.1, 4.5);
  setReadableSize("--presentation-readable-block-meta-font", slideWidth * 0.0142 * readabilityScale, 0.94, 1.7);
  setReadableSize("--presentation-readable-detail-font", slideWidth * 0.0124 * readabilityScale, 0.96, 1.52);
  setReadableSize("--presentation-readable-medical-avatar", slideHeight * 0.048 * readabilityScale, 1.95, 3.7);
  setReadableSize("--presentation-readable-medical-initials-font", slideHeight * 0.0136 * readabilityScale, 0.62, 0.96);
  setReadableSize("--presentation-readable-medical-name-font", slideHeight * 0.0154 * readabilityScale, 0.76, 1.16);
  setReadableSize("--presentation-readable-medical-badge-font", slideHeight * 0.0116 * readabilityScale, 0.58, 0.88);
  setReadableSize("--presentation-readable-muted-title-font", slideWidth * 0.0128 * readabilityScale, 0.88, 1.34);
  setReadableSize("--presentation-readable-muted-name-font", slideWidth * 0.0105 * readabilityScale, 0.76, 1.12);
  setReadableSize("--presentation-readable-muted-meta-font", slideWidth * 0.0088 * readabilityScale, 0.62, 0.94);
  setReadableSize("--presentation-readable-footer-font", slideWidth * 0.0108 * readabilityScale, 0.9, 1.22);
  setReadableSize("--presentation-readable-lineup-card-width", slideWidth * 0.092 * readabilityScale, 6.35, 10.85);
  setReadableSize("--presentation-readable-lineup-card-height", slideHeight * 0.149 * readabilityScale, 5.95, 10.15);
  setReadableSize("--presentation-readable-lineup-avatar", slideHeight * 0.073 * readabilityScale, 2.9, 5.7);
  setReadableSize("--presentation-readable-lineup-name-font", slideWidth * 0.0118 * readabilityScale, 0.86, 1.36);
  stage.dataset.presentationDisplaySize = displaySize;
}

function getTextFitMinimum(element) {
  if (element.matches?.(".presentation-info-title")) return 34;
  if (element.matches?.(".presentation-info-body")) return 26;
  if (element.matches?.(".presentation-cover-copy p")) return 24;
  if (element.matches?.(".presentation-block-copy .presentation-section-heading h2")) return 30;
  if (element.matches?.(".presentation-block-copy .presentation-section-heading p")) return 18;
  if (element.matches?.(".presentation-detail-text")) return 17;
  if (element.matches?.(".presentation-overview-video-notes")) return 11;
  if (element.matches?.(".presentation-day-overview strong")) return 18;
  if (element.matches?.(".presentation-day-subphase")) return 14;
  if (element.matches?.(".presentation-overview-metric strong")) return 17;
  if (element.matches?.(".presentation-block-flow strong")) return 16;
  return 14;
}

function elementOverflows(element) {
  const isHeadline = element.matches?.(
    ".presentation-info-title, .presentation-block-copy .presentation-section-heading h2"
  );
  const verticalTolerance = isHeadline ? 12 : 5;
  return (
    element.scrollHeight > element.clientHeight + verticalTolerance ||
    element.scrollWidth > element.clientWidth + 3
  );
}

function fitPresentingTextElement(element) {
  if (!element?.isConnected) {
    return;
  }
  const editable = element.matches("[data-presentation-info-field], .is-text .presentation-free-text-box");
  const chosenSize = editable && element.style.getPropertyValue("--presentation-editable-font-size");
  if (chosenSize) element.style.fontSize = chosenSize;
  else element.style.removeProperty("font-size");
  element.style.removeProperty("--presentation-editable-fit-size");
  element.style.removeProperty("--presentation-run-scale");
  const computed = element.ownerDocument.defaultView.getComputedStyle(element);
  const startingSize = Number.parseFloat(computed?.fontSize || "");
  if (!Number.isFinite(startingSize) || startingSize <= 0) {
    return;
  }
  const minimumSize = Math.min(startingSize, getTextFitMinimum(element));
  let nextSize = startingSize;
  const iterations = editable ? 30 : 12;
  for (let index = 0; index < iterations && nextSize > minimumSize && elementOverflows(element); index += 1) {
    nextSize = Math.max(minimumSize, nextSize * 0.92);
    element.style.fontSize = `${Number(nextSize.toFixed(2))}px`;
    element.style.setProperty("--presentation-run-scale", String(nextSize / startingSize));
  }
}

export function fitPresentationText(root) {
  const selectors = [
    ".presentation-cover-copy p",
    ".presentation-info-title",
    ".presentation-info-body",
    ".presentation-slide:not(.presentation-slide-overview) .is-text .presentation-free-text-box",
    ".presentation-overview-metric strong",
    ".presentation-overview-video-notes",
    ".presentation-day-overview strong",
    ".presentation-day-subphase",
    ".presentation-block-flow strong",
    ".presentation-block-copy .presentation-section-heading h2",
    ".presentation-block-copy .presentation-section-heading p",
    ".presentation-detail-text",
  ].join(", ");
  root.querySelectorAll(selectors).forEach(fitPresentingTextElement);
}
