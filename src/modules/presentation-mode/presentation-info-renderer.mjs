import { playerPortraitUrl } from "../../core/player-portrait.mjs";
import { renderBuildUp } from "./presentation-build-up.mjs";
import { weekContent } from "./presentation-week-renderer.mjs";
import { renderTextRuns } from "./presentation-text-runs.mjs";
import { usesInlineText } from "./presentation-motion-text.mjs";
import { normalizeBirthdayAge } from "./presentation-birthday-slide.mjs";
import { normalizePresentationSlideStyle } from "./presentation-mode-themes.mjs";
import {
  normalizeFontSize,
  normalizeHexColor,
  normalizeInfoMediaOffset,
  normalizeInfoMediaSize,
} from "./presentation-style-values.mjs";

function getInfoSizeStyle(value = "") {
  const size = Number(normalizeFontSize(value));
  const remValue = `${Number((size / 16).toFixed(3))}rem`;
  const responsiveValue = `${Number((size / 12.8).toFixed(3))}cqw`;
  return `--presentation-info-body-size: max(${remValue}, ${responsiveValue});`;
}

export function createPresentationInfoRenderer({
  escapeHtml, getActiveTextAttribute, getTextFieldStyleAttribute, renderSlideFrame, resizeDirections,
}) {
  function getInfoSlideMediaKind(infoSlide = {}) {
    const requestedKind = String(infoSlide.mediaKind || "").trim();
    if (requestedKind === "video" || infoSlide.layout === "video") {
      return "video";
    }
    if (requestedKind === "image" || infoSlide.layout === "media" || infoSlide.layout === "split") {
      return "image";
    }
    return "";
  }

  function renderInfoSlideMedia(model = {}, infoSlide = {}) {
    const mediaKind = getInfoSlideMediaKind(infoSlide);
    if (!mediaKind) {
      return "";
    }
    const mediaSrc = String(infoSlide.mediaSrc || "").trim();
    const mediaName = String(infoSlide.mediaName || (mediaKind === "video" ? "Local video" : "Local image")).trim();
    const hasMedia = Boolean(mediaSrc);
    const mediaStatus = String(infoSlide.mediaStatus || "").trim();
    const hasMediaReference = Boolean(String(infoSlide.mediaId || "").trim());
    const isLoading = hasMediaReference && !hasMedia && mediaStatus === "loading";
    const isMissing = hasMediaReference && !hasMedia && !isLoading;
    const chooseLabel = `${isMissing ? "Relink" : hasMedia ? "Replace" : "Choose"} ${mediaKind === "video" ? "Video" : "Image"}`;
    const emptyLabel = isLoading
      ? `Loading ${mediaKind}`
      : isMissing && infoSlide.mediaId.startsWith("shared-v1-") ? "File unavailable · Reopen to retry"
      : isMissing
        ? `${mediaKind === "video" ? "Video" : "Image"} file missing`
        : mediaKind === "video"
          ? "Video"
          : "Image";
    const mediaWidth = normalizeInfoMediaSize(infoSlide.mediaWidth, 100);
    const mediaHeight = normalizeInfoMediaSize(infoSlide.mediaHeight, 100);
    const mediaOffsetX = normalizeInfoMediaOffset(infoSlide.mediaOffsetX, 0);
    const mediaOffsetY = normalizeInfoMediaOffset(infoSlide.mediaOffsetY, 0);
    const resizeZones =
      !model.presenting && mediaKind === "image" && hasMedia
        ? resizeDirections
            .map(
              (axis) => `<span
                class="presentation-info-media-resize-zone is-${axis}"
                data-presentation-resize-info-media="${escapeHtml(infoSlide.id)}"
                data-presentation-resize-axis="${axis}"
                contenteditable="false"
                aria-hidden="true"
              ></span>`
            )
            .join("")
        : "";
    return `
      <figure
        class="presentation-info-media-panel is-${escapeHtml(mediaKind)}${hasMedia ? " has-media" : " is-empty"}${isLoading ? " is-loading" : ""}${isMissing ? " is-missing" : ""}"
        data-presentation-info-media-panel="${escapeHtml(infoSlide.id)}"
        data-presentation-motion-field="info.media"
        style="--presentation-info-media-width: ${mediaWidth}%; --presentation-info-media-height: ${mediaHeight}%; transform: translate3d(calc(var(--presentation-slide-width, 1px) * ${mediaOffsetX / 100}), calc(var(--presentation-slide-height, 1px) * ${mediaOffsetY / 100}), 0);"
      >
        <div class="presentation-info-media-stage">
          ${
            hasMedia
              ? mediaKind === "video"
                ? `<video class="presentation-info-media-object" src="${escapeHtml(mediaSrc)}" controls preload="metadata" playsinline title="${escapeHtml(mediaName)}"></video>`
                : `<img class="presentation-info-media-object" src="${escapeHtml(mediaSrc)}" alt="" />`
              : emptyLabel
                ? `<span class="presentation-info-media-empty-mark">${escapeHtml(emptyLabel)}</span>`
                : ""
          }
        </div>
        <figcaption class="presentation-info-media-caption">
          ${mediaKind === "video" ? `<span>${escapeHtml(hasMedia ? mediaName : "")}</span>` : ""}
          ${
            model.presenting || infoSlide.systemGenerated
              ? ""
              : `<button
                  type="button"
                  class="presentation-info-media-pick"
                  data-presentation-info-media-pick="${escapeHtml(mediaKind)}"
                  data-presentation-info-id="${escapeHtml(infoSlide.id)}"
                >${escapeHtml(chooseLabel)}</button>`
          }
        </figcaption>
        ${resizeZones}
      </figure>
    `;
  }

  function getBirthdayInitials(name = "Player") {
    return String(name || "Player")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0))
      .join("")
      .toUpperCase() || "P";
  }

  function renderBirthdayCakeIcon() {
    return `
      <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
        <path d="M16 17V10M24 17V8M32 17V10" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="3" />
        <path d="M14 10.5c0-1.7 2.6-1.7 2.6 0s2.6 1.7 2.6 0M22 8.5c0-1.7 2.6-1.7 2.6 0s2.6 1.7 2.6 0M30 10.5c0-1.7 2.6-1.7 2.6 0s2.6 1.7 2.6 0" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2" />
        <path d="M10 19h28v7c0 3.3-2.7 6-6 6H16c-3.3 0-6-2.7-6-6v-7Z" fill="currentColor" opacity=".92" />
        <path d="M10 25c2.3 0 2.3 2.2 4.7 2.2s2.3-2.2 4.7-2.2 2.3 2.2 4.7 2.2 2.3-2.2 4.7-2.2 2.3 2.2 4.7 2.2 2.3-2.2 4.7-2.2" fill="none" stroke="#fff8ed" stroke-linecap="round" stroke-width="2" />
        <path d="M13 32h22v6H13z" fill="currentColor" opacity=".74" />
        <path d="M10 39h28" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="3" />
      </svg>
    `;
  }

  function renderBirthdayPlayer(player = {}, index = 0) {
    const name = String(player.name || "Player").trim() || "Player";
    const photoUrl = playerPortraitUrl(player, player.photoUrl);
    const age = normalizeBirthdayAge(player.turningAge);
    const playerClass = photoUrl ? "has-photo" : "is-fallback";
    return `
      <figure class="presentation-birthday-player${index === 0 ? " is-primary" : ""}">
        <div class="presentation-birthday-player-portrait ${playerClass}">
          ${photoUrl ? `<img src="${escapeHtml(photoUrl)}" alt="" loading="eager" onerror="this.hidden=true;this.parentElement.classList.remove('has-photo');this.parentElement.classList.add('is-fallback');" />` : ""}
          <span class="presentation-birthday-player-initials">${escapeHtml(getBirthdayInitials(name))}</span>
          ${index === 0 ? `<span class="presentation-birthday-cake" aria-hidden="true">${renderBirthdayCakeIcon()}</span>` : ""}
        </div>
        <figcaption>
          <strong>${escapeHtml(name)}</strong>
          <small>${age === null ? "Birthday player" : `Turns ${age}`}</small>
        </figcaption>
      </figure>
    `;
  }

  function renderBirthdaySlideLayout(infoSlide = {}) {
    const titleValue = infoSlide.title || "Happy Birthday!";
    const bodyValue = infoSlide.body || "";
    const birthdayPlayers = Array.isArray(infoSlide.birthdayPlayers) ? infoSlide.birthdayPlayers.slice(0, 4) : [];
    const galleryClass = birthdayPlayers.length > 1 ? " is-multi" : " is-single";
    return `
      <div class="presentation-birthday-layout">
        <div class="presentation-birthday-copy">
          <span class="presentation-system-slide-kicker">Team moment</span>
          <h1 class="presentation-info-title">${escapeHtml(titleValue)}</h1>
          <span class="presentation-info-rule" aria-hidden="true"></span>
          <p class="presentation-info-body">${escapeHtml(bodyValue).replaceAll("\n", "<br>")}</p>
        </div>
        <div class="presentation-birthday-gallery${galleryClass}" aria-label="Birthday player${birthdayPlayers.length > 1 ? "s" : ""}">
          ${birthdayPlayers.map((player, index) => renderBirthdayPlayer(player, index)).join("")}
        </div>
      </div>
    `;
  }

  function renderInfoSlide(model = {}, slide = {}) {
    const infoSlide = slide.infoSlide || {};
    const week = weekContent(model, slide);
    if (week) return renderSlideFrame(model, slide, `<section class="presentation-week" aria-label="Weekly schedule">${week}</section>`);
    if (infoSlide.layout === "lineups") return renderSlideFrame(model, { ...slide, type: "lineups" });
    if (infoSlide.layout === "build-up") return renderSlideFrame(model, { ...slide, type: "build-up" },
      renderBuildUp({ step: model.buildStep, data: infoSlide.buildUp, presenting: model.presenting, title: infoSlide.title }));
    const slideStyle = normalizePresentationSlideStyle(slide.style, {
      accentColor: infoSlide.accentColor,
      textColor: infoSlide.textColor,
    });
    const accentColor = normalizeHexColor(slideStyle.accentColor, "#38bdf8");
    const textColor = normalizeHexColor(slideStyle.textColor, "#f8fafc");
    const readonly = model.presenting || slide.readOnly ? "readonly" : "";
    const systemSlide = Boolean(slide.systemGenerated || infoSlide.systemGenerated);
    const birthdaySystemSlide = systemSlide && infoSlide.systemKind === "birthday";
    const frameSlide = {
      id: slide.id,
      type: "info",
      precisionCanvas: infoSlide.precisionCanvas === true,
      label: slide.label,
      accentColor,
      style: slide.style,
      shapes: slide.shapes,
      textBoxes: slide.textBoxes,
      textFieldStyles: slide.textFieldStyles,
      textOverrides: slide.textOverrides,
      readOnly: slide.readOnly,
      systemGenerated: slide.systemGenerated,
    };
    const titleValue = String(infoSlide.title ?? "");
    const bodyValue = infoSlide.body || "";
    // Native input/textarea cannot render individual styled or animated words.
    function richField(name, value) {
      const key = "info." + name;
      const multiline = name === "body";
      return `<div class="presentation-info-${name}" data-presentation-info-field="${name}"
        data-presentation-info-id="${escapeHtml(infoSlide.id)}" data-presentation-slide-id="${escapeHtml(frameSlide.id)}"
        data-presentation-motion-field="${key}" data-presentation-text-field="${key}"
        ${multiline ? 'data-presentation-text-multiline="true" aria-multiline="true"' : ""}
        ${getActiveTextAttribute(model, frameSlide, key)} ${getTextFieldStyleAttribute(frameSlide, key)}
        ${readonly ? 'contenteditable="false" readonly' : 'role="textbox" contenteditable="true" spellcheck="true"'}
        aria-label="Info slide ${multiline ? "content" : "title"}">${renderTextRuns(value, slide.textFieldStyles[key], escapeHtml)}</div>`;
    }
    const titleMarkup = systemSlide
      ? `<h1 class="presentation-info-title">${escapeHtml(titleValue)}</h1>`
      : usesInlineText(slide.textFieldStyles?.["info.title"]) ? richField("title", titleValue)
      : `<input
            class="presentation-info-title"
            value="${escapeHtml(titleValue)}"
            data-presentation-info-field="title"
            data-presentation-info-id="${escapeHtml(infoSlide.id)}"
            data-presentation-slide-id="${escapeHtml(frameSlide.id)}"
            data-presentation-motion-field="info.title"
            data-presentation-text-field="info.title"
            ${getActiveTextAttribute(model, frameSlide, "info.title")}
            aria-label="Info slide title"
            ${getTextFieldStyleAttribute(frameSlide, "info.title")}
            ${readonly}
          />`;
    const bodyMarkup = systemSlide
      ? `<p class="presentation-info-body">${escapeHtml(bodyValue).replaceAll("\n", "<br>")}</p>`
      : usesInlineText(slide.textFieldStyles?.["info.body"]) ? richField("body", bodyValue)
      : `<textarea
            class="presentation-info-body"
            data-presentation-info-field="body"
            data-presentation-info-id="${escapeHtml(infoSlide.id)}"
            data-presentation-slide-id="${escapeHtml(frameSlide.id)}"
            data-presentation-motion-field="info.body"
            data-presentation-text-field="info.body"
            data-presentation-text-multiline="true"
            ${getActiveTextAttribute(model, frameSlide, "info.body")}
            aria-label="Info slide content"
            ${infoSlide.layout === "media" && !model.presenting ? 'placeholder="Add a caption"' : ""}
            spellcheck="true"
            ${getTextFieldStyleAttribute(frameSlide, "info.body")}
            ${readonly}
          >${escapeHtml(bodyValue)}</textarea>`;
    return renderSlideFrame(
      model,
      frameSlide,
      `
        <section
          class="presentation-info-sheet is-layout-${escapeHtml(infoSlide.layout || "bullets")}${systemSlide ? ` is-system-generated is-system-${escapeHtml(infoSlide.systemKind || "slide")}` : ""}"
          style="--presentation-info-color: ${escapeHtml(textColor)}; --presentation-info-accent: ${escapeHtml(accentColor)}; ${escapeHtml(getInfoSizeStyle(infoSlide.fontSize))}"
        >
          ${birthdaySystemSlide ? renderBirthdaySlideLayout(infoSlide) : `${systemSlide ? `<span class="presentation-system-slide-kicker">Team moment</span>` : ""}${infoSlide.canvasOnly ? "" : `${titleMarkup}<span class="presentation-info-rule" aria-hidden="true"></span>${bodyMarkup}`}${renderInfoSlideMedia(model, infoSlide)}`}
        </section>
      `
    );
  }

  return { renderInfoSlide };
}
