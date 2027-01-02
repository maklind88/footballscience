import { defaultEscapeHtml } from "../../core/default-escape-html.mjs";
import { renderTextRuns, textWeights } from "./presentation-text-runs.mjs";
import { slideForDisplay, themeInk } from "./presentation-theme-contrast.mjs";
import { usesInlineText } from "./presentation-motion-text.mjs";
import { createPresentationBlockRenderer } from "./presentation-block-renderer.mjs";
import { createPresentationObjectsRenderer } from "./presentation-objects-renderer.mjs";
import { createPresentationControlsRenderer } from "./presentation-controls-renderer.mjs";
import { createPresentationInfoRenderer } from "./presentation-info-renderer.mjs";
import { createPresentationLineupRenderer } from "./presentation-lineup-renderer.mjs";
import { normalizeFontSize, normalizeHexColor } from "./presentation-style-values.mjs";
import { createPresentationOverviewRenderer } from "./presentation-overview-renderer.mjs";
import { renderDesk } from "./presentation-display-desk.mjs";
import { periodizationPhaseLibrary } from "../periodization/periodization-state.mjs";
import {
  getReadablePresentationTextColor,
  normalizePresentationSlideStyle,
  getPresentationThemeTint,
} from "./presentation-mode-themes.mjs";
import { renderPresentationSetPieceBody } from "./presentation-mode-set-pieces.mjs";
import { renderPresentationLeaderboardBody } from "./presentation-leaderboard-slide.mjs";

function getParticipationTone(participation) {
  if (participation === null || participation === undefined || participation === "") return "unset";
  const value = Number(participation);
  if (!Number.isFinite(value)) return "unset";
  if (value <= 10) return "low";
  if (value <= 25) return "rehab";
  if (value <= 50) return "controlled";
  if (value < 100) return "modified";
  return "full";
}

function getParticipationLabel(participation) {
  if (participation === null || participation === undefined || participation === "") return "Not recommended";
  const value = Number(participation);
  if (!Number.isFinite(value)) return "Not recommended";
  return `${Math.round(value)}%`;
}

function getInitials(name = "") {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return (parts[0]?.[0] || "P") + (parts.length > 1 ? parts[parts.length - 1][0] : "");
}

function removeParticipationPercentText(value = "") {
  const text = String(value || "");
  if (text.includes("/")) {
    return text
      .split("/")
      .map((part) => part.trim())
      .filter((part) => !/^\d+(?:\.\d+)?%\+?$/.test(part))
      .join(" / ");
  }
  return text.replace(/\s*\(\s*\d+(?:\.\d+)?%\+?\s*\)/g, "").trim();
}

export function createPresentationModeRenderer(options = {}) {
  const escapeHtml = typeof options.escapeHtml === "function" ? options.escapeHtml : defaultEscapeHtml;
  const renderExerciseVisual =
    typeof options.renderExerciseVisual === "function" ? options.renderExerciseVisual : () => "";
  const resizeDirections = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

  function renderResizeHandles(kind = "text-box", id = "", slideId = "") {
    const dataAttribute = kind === "shape"
      ? "data-presentation-resize-shape"
      : kind === "text-field"
        ? "data-presentation-resize-text-field"
        : "data-presentation-resize-text-box";
    const className =
      kind === "shape"
        ? "presentation-object-resize-handle presentation-shape-resize-handle"
        : kind === "text-field"
          ? "presentation-object-resize-handle presentation-text-field-resize-handle"
        : "presentation-object-resize-handle presentation-text-box-resize-handle";
    return resizeDirections
      .map(
        (direction) =>
          `<span class="${className} is-${escapeHtml(direction)}" ${dataAttribute}="${escapeHtml(id)}" data-presentation-resize-axis="${escapeHtml(direction)}" data-presentation-slide-id="${escapeHtml(slideId)}" contenteditable="false" aria-hidden="true"></span>`
      )
      .join("");
  }

  function renderLogo(brand = {}, variant = "corner") {
    const logoUrl = String(brand.logoUrl || brand.fallbackLogoUrl || "").trim();
    const label = String(brand.teamName || "Football Science").trim();
    if (logoUrl) {
      return `
        <span class="presentation-logo presentation-logo-${escapeHtml(variant)}">
          <img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(`${label} logo`)}" />
        </span>
      `;
    }
    return `
      <span class="presentation-logo presentation-logo-${escapeHtml(variant)} is-initials" aria-label="${escapeHtml(`${label} logo`)}">
        <strong>${escapeHtml(String(label).slice(0, 3).toUpperCase())}</strong>
      </span>
    `;
  }

  function getSlideText(slide = {}, field = "", fallback = "") {
    const key = String(field || "").trim();
    const overrides = slide.textOverrides && typeof slide.textOverrides === "object" ? slide.textOverrides : {};
    const value = Object.prototype.hasOwnProperty.call(overrides, key) ? String(overrides[key] ?? "") : String(fallback ?? "");
    if (key === "block.label" || /^players\.[^.]+\..+\.meta$/.test(key)) {
      return removeParticipationPercentText(value);
    }
    return value;
  }

  function getStableTextKey(value = "", fallback = "item") {
    return (
      String(value || fallback)
        .trim()
        .replace(/[^a-z0-9_-]+/gi, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 72) || fallback
    );
  }

  function isActiveTextField(model = {}, slide = {}, field = "") {
    const target = model.activeTextTarget;
    return Boolean(!model.presenting && target?.slideId === slide.id && target.field === field);
  }

  function getActiveTextAttribute(model = {}, slide = {}, field = "") {
    return isActiveTextField(model, slide, field) ? `data-presentation-active-text="true"` : "";
  }

  function getEditableAttributes(model = {}, slide = {}, field = "", options = {}) {
    if (model.presenting || slide.readOnly || !slide.id || !field) {
      return slide.id && field ? `data-presentation-motion-field="${escapeHtml(field)}"` : "";
    }
    return [
      `data-presentation-motion-field="${escapeHtml(field)}"`,
      `data-presentation-slide-id="${escapeHtml(slide.id)}"`,
      `data-presentation-text-field="${escapeHtml(field)}"`,
      getActiveTextAttribute(model, slide, field),
      options.multiline ? `data-presentation-text-multiline="true"` : "",
      `contenteditable="true"`,
      `spellcheck="true"`,
      `role="textbox"`,
      options.multiline ? `aria-multiline="true"` : "",
      options.label ? `aria-label="${escapeHtml(options.label)}"` : "",
    ]
      .filter(Boolean)
      .join(" ");
  }

  function getTextFieldStyle(slide = {}, field = "") {
    const styles = slide.textFieldStyles && typeof slide.textFieldStyles === "object" ? slide.textFieldStyles : {};
    return styles[String(field || "").trim()] || {};
  }

  function getTextFieldStyleAttribute(slide = {}, field = "", fallback = {}, extraStyle = "") {
    const slideStyle = normalizePresentationSlideStyle(slide.style, {
      accentColor: slide.accentColor,
      textColor: fallback.textColor,
    });
    const style = { ...fallback, ...getTextFieldStyle(slide, field) };
    const declarations = [];
    if (extraStyle) {
      declarations.push(String(extraStyle).replace(/;+$/g, ""));
    }
    if (textWeights.includes(style.fontWeight)) declarations.push("font-weight: " + style.fontWeight);
    if (["left", "center", "right"].includes(style.textAlign)) declarations.push("text-align: " + style.textAlign);
    if (style.fontSize) {
      const size = Number(normalizeFontSize(style.fontSize));
      const unitSize = slide.precisionCanvas && field.startsWith("textbox.")
        ? `calc(100cqw * ${size} / 1280)` : `${Number((size / 16).toFixed(3))}rem`;
      declarations.push(`--presentation-editable-font-size: ${unitSize}`);
      declarations.push(
        field === "info.title" || field === "info.body"
          ? "font-size: var(--presentation-editable-font-size)"
          : "font-size: min(var(--presentation-editable-font-size), var(--presentation-editable-fit-size, var(--presentation-editable-font-size)))"
      );
    }
    // Theme-adapted colors already account for any panel behind the text.
    const themedLabel = ["club", "neutral"].includes(slideStyle.treatment) &&
      ["cover.dateLabel", "footer.teamName", "footer.dateLabel"].includes(field);
    if (style.textColor || (slideStyle.textColor && !themedLabel)) {
      declarations.push(
        `color: ${style.textColorExplicit ? normalizeHexColor(style.textColor, slideStyle.textColor) : getReadablePresentationTextColor(slideStyle.backgroundColor, style.textColor || slideStyle.textColor)}`
      );
    }
    const offsetX = Number(style.offsetX);
    const offsetY = Number(style.offsetY);
    if (Number.isFinite(offsetX) || Number.isFinite(offsetY)) {
      declarations.push(
        `transform: translate3d(calc(var(--presentation-slide-width, 1px) * ${Number.isFinite(offsetX) ? offsetX / 100 : 0}), calc(var(--presentation-slide-height, 1px) * ${Number.isFinite(offsetY) ? offsetY / 100 : 0}), 0)`
      );
    }
    if (style.width) {
      declarations.push(usesInlineText(style) ? "display: inline-block" : "display: inline-flex");
      declarations.push("align-items: center");
      declarations.push(`width: calc(var(--presentation-slide-width, 1px) * ${Number(style.width) / 100})`);
      declarations.push("max-width: calc(var(--presentation-slide-width, 1px) * .94)");
    }
    if (style.height) {
      declarations.push(`min-height: calc(var(--presentation-slide-height, 1px) * ${Number(style.height) / 100})`);
    }
    return declarations.length ? `style="${escapeHtml(`${declarations.join("; ")};`)}"` : "";
  }

  function mergeAttributes(...attributes) {
    return attributes.filter(Boolean).join(" ");
  }

  function renderTextFieldControls(model = {}, slide = {}, field = "", options = {}) {
    if (model.presenting || slide.readOnly || options.objectFrame === false || !slide.id || !field) {
      return "";
    }
    const safeField = escapeHtml(field);
    const safeSlideId = escapeHtml(slide.id || "");
    return [
      `<span class="presentation-text-field-edge-handle is-top" data-presentation-drag-text-field="${safeField}" data-presentation-slide-id="${safeSlideId}" contenteditable="false" aria-hidden="true"></span>`,
      `<span class="presentation-text-field-edge-handle is-right" data-presentation-drag-text-field="${safeField}" data-presentation-slide-id="${safeSlideId}" contenteditable="false" aria-hidden="true"></span>`,
      `<span class="presentation-text-field-edge-handle is-bottom" data-presentation-drag-text-field="${safeField}" data-presentation-slide-id="${safeSlideId}" contenteditable="false" aria-hidden="true"></span>`,
      `<span class="presentation-text-field-edge-handle is-left" data-presentation-drag-text-field="${safeField}" data-presentation-slide-id="${safeSlideId}" contenteditable="false" aria-hidden="true"></span>`,
      renderResizeHandles("text-field", field, slide.id),
    ].join("");
  }

  function renderEditableElement(model = {}, slide = {}, field = "", fallback = "", tagName = "span", attributes = "", options = {}) {
    const editableAttributes = getEditableAttributes(model, slide, field, options);
    const value = getSlideText(slide, field, fallback);
    const styleAttribute = getTextFieldStyleAttribute(slide, field, options.style || {}, options.extraStyle || "");
    const objectAttributes = !model.presenting && !slide.readOnly && options.objectFrame !== false
      ? `data-presentation-text-object="${escapeHtml(field)}"`
      : "";
    const mergedAttributes = mergeAttributes(attributes, styleAttribute, objectAttributes, editableAttributes);
    const text = renderTextRuns(value, getTextFieldStyle(slide, field), escapeHtml);
    return `<${tagName}${mergedAttributes ? ` ${mergedAttributes}` : ""}>${text}${renderTextFieldControls(model, slide, field, options)}</${tagName}>`;
  }

  function renderEditableTextArea(model = {}, slide = {}, field = "", fallback = "", attributes = "", options = {}) {
    const raw = getSlideText(slide, field, fallback).replace(/\r\n?/g, "\n");
    const value = field.startsWith("textbox.") ? raw : raw.trim();
    if (!value && !options.keepEmpty) {
      return "";
    }
    const editableAttributes = getEditableAttributes(model, slide, field, { ...options, multiline: true });
    const styleAttribute = getTextFieldStyleAttribute(slide, field, options.style || {}, options.extraStyle || "");
    const objectAttributes = !model.presenting && !slide.readOnly && options.objectFrame !== false
      ? `data-presentation-text-object="${escapeHtml(field)}"`
      : "";
    const mergedAttributes = mergeAttributes(attributes, styleAttribute, objectAttributes, editableAttributes);
    const text = renderTextRuns(value, getTextFieldStyle(slide, field), escapeHtml);
    return `<div${mergedAttributes ? ` ${mergedAttributes}` : ""}>${text}${renderTextFieldControls(model, slide, field, options)}</div>`;
  }

  const { renderContextMenu, renderControlBar, renderFooter, renderTextToolbar } =
    createPresentationControlsRenderer({ escapeHtml, renderLogo });

  const { renderSlideShapes, renderSlideTextBoxes } = createPresentationObjectsRenderer({
    escapeHtml, getTextFieldStyle, renderEditableTextArea, renderResizeHandles,
  });

  function renderSlideFrame(model = {}, slide = {}, body = "") {
    const style = normalizePresentationSlideStyle(slide.style, { accentColor: slide.accentColor || model.accentColor });
    const ink = themeInk(style);
    const dateLabel = slide.dateLabel || model.dateLabel;
    const primary = ["club", "neutral"].includes(style.treatment);
    const titleFirst = slide.type === "cover" && style.titleFirst;
    const footerPlaced = ["footer.teamName", "footer.dateLabel"].some(key => {
      const field = slide.textFieldStyles?.[key];
      return field && (field.offsetX || field.offsetY || field.width || field.height || field.motion?.length);
    });
    const number = primary && slide.type !== "cover" && !footerPlaced
      ? String(model.pageNumber || (model.slideIndex || 0) + 1).padStart(2, "0") : "";
    const duplicateDate = titleFirst && !slide.textFieldStyles?.["footer.dateLabel"] &&
      (slide.textOverrides?.["footer.dateLabel"] ?? dateLabel) === (slide.textOverrides?.["cover.dateLabel"] ?? model.dateLabel);
    return `
      <section
        class="presentation-slide presentation-slide-${escapeHtml(slide.type || "blank")} is-theme-${escapeHtml(style.theme)}${slide.precisionCanvas ? " is-precision-canvas" : ""}${slide.systemKind ? ` is-system-${escapeHtml(slide.systemKind)}` : ""}"
        data-presentation-slide-id="${escapeHtml(slide.id)}"
        ${style.treatment ? `data-theme-treatment="${style.treatment}"` : ""}
        ${primary ? 'data-primary-theme' : ""} ${titleFirst ? 'data-title-first' : ""}
        ${ink.tone ? `data-theme-tone="${ink.tone}"` : ""}
        style="--presentation-accent: ${escapeHtml(style.accentColor)}; --presentation-slide-bg: ${escapeHtml(style.backgroundColor)}; --presentation-slide-glow: ${escapeHtml(style.glowColor)}; --presentation-slide-tint: ${getPresentationThemeTint(style)}; --presentation-slide-text: ${escapeHtml(style.textColor)}; ${ink.variables}"
        aria-label="${escapeHtml(slide.label || "Presentation slide")}"
      >
        ${slide.type === "cover" ? "" : `<div class="presentation-corner-logo">${renderLogo(model.brand)}</div>`}
        <main class="presentation-slide-body">${body}</main>
        ${renderSlideShapes(model, slide)}
        ${renderSlideTextBoxes(model, slide)}
        <footer class="presentation-slide-footer"${number ? ` data-page="${escapeHtml(number)}"` : ""}>
          ${renderEditableElement(model, slide, "footer.teamName", model.teamName, "span", "", { label: "Footer team name" })}
          ${duplicateDate ? "" : renderEditableElement(model, slide, "footer.dateLabel", dateLabel, "strong", "", { label: "Footer date" })}
        </footer>
      </section>
    `;
  }

  function renderCoverSlide(model = {}, slide = {}) {
    const coverSlide = slide.id ? slide : model.slides?.find((item) => item.type === "cover") || {};
    const frameSlide = {
      id: coverSlide.id || "cover",
      type: "cover",
      label: "Cover",
      accentColor: coverSlide.accentColor || model.accentColor,
      style: coverSlide.style,
      shapes: coverSlide.shapes,
      textBoxes: coverSlide.textBoxes,
      textFieldStyles: coverSlide.textFieldStyles,
      textOverrides: coverSlide.textOverrides,
    };
    return renderSlideFrame(
      model,
      frameSlide,
      `
        <div class="presentation-cover-mark">
          ${renderLogo(model.brand, "hero")}
        </div>
        <div class="presentation-cover-copy">
          ${renderEditableElement(model, frameSlide, "cover.title", model.sessionTitle, "h1", "", { label: "Cover title" })}
          ${renderEditableElement(model, frameSlide, "cover.dateLabel", model.dateLabel, "p", "", { label: "Cover date" })}
        </div>
      `
    );
  }

  const { renderInfoSlide } = createPresentationInfoRenderer({
    escapeHtml, getActiveTextAttribute, getTextFieldStyleAttribute, renderSlideFrame, resizeDirections,
  });

  function renderLeaderboardSlide(model = {}, slide = {}) {
    const infoSlide = slide.infoSlide || {};
    const frameSlide = {
      ...slide,
      type: "leaderboard",
      accentColor: slide.accentColor || infoSlide.accentColor || "#22c55e",
    };
    return renderSlideFrame(
      model,
      frameSlide,
      renderPresentationLeaderboardBody({
        escapeHtml,
        model,
        slide: frameSlide,
        renderEditableElement,
      })
    );
  }

  const { renderLineupSlide, renderMatchSquadSlide } = createPresentationLineupRenderer({
    escapeHtml, getInitials, renderEditableElement, renderSlideFrame,
  });

  function renderSetPieceSlide(model = {}, slide = {}) {
    const frameSlide = {
      ...slide,
      type: "set-piece",
      accentColor: slide.accentColor || "#22c55e",
    };
    return renderSlideFrame(
      model,
      frameSlide,
      renderPresentationSetPieceBody(model, slide, escapeHtml)
    );
  }

  function normalizePhaseLabel(value = "") {
    return String(value || "").trim().toLowerCase();
  }

  function getPhaseLibraryEntryForSubPhase(subPhase = "") {
    const normalizedSubPhase = normalizePhaseLabel(subPhase);
    if (!normalizedSubPhase) {
      return null;
    }
    return Object.entries(periodizationPhaseLibrary).find(([phase, subPhases]) => {
      if (normalizePhaseLabel(phase) === normalizedSubPhase) {
        return true;
      }
      return subPhases.some((item) => normalizePhaseLabel(item) === normalizedSubPhase);
    }) || null;
  }

  const { renderOverviewSlide } = createPresentationOverviewRenderer({
    escapeHtml, renderSlideFrame, renderEditableElement, renderEditableTextArea,
    getSlideText, getStableTextKey, getInitials, getParticipationLabel, getParticipationTone,
    normalizePhaseLabel, getPhaseLibraryEntryForSubPhase,
  });

  const { renderBlockSlide } = createPresentationBlockRenderer({
    escapeHtml, getParticipationTone, getPhaseLibraryEntryForSubPhase, getSlideText, getStableTextKey,
    normalizePhaseLabel, renderEditableElement, renderEditableTextArea, renderExerciseVisual, renderSlideFrame,
  });

  // Direct layout previews and active slides must treat manual colors alike.
  function themed(draw, defaultType) {
    return (model = {}, slide = {}) => {
      const source = defaultType && !slide.id ? model.slides?.find(item => item.type === defaultType) || slide : slide;
      return draw(model, slideForDisplay(source));
    };
  }
  const layouts = new Map([
    ["cover", themed(renderCoverSlide, "cover")],
    ["info", themed(renderInfoSlide)],
    ["leaderboard", themed(renderLeaderboardSlide)],
    ["match-squad", themed(renderMatchSquadSlide)],
    ["lineup", themed(renderLineupSlide)],
    ["set-piece", themed(renderSetPieceSlide)],
    ["overview", themed(renderOverviewSlide, "overview")],
    ["block", themed(renderBlockSlide)],
  ]);
  const emptyFrame = themed(renderSlideFrame);

  function renderActiveSlide(model = {}) {
    const slide = model.slides[model.slideIndex] || model.slides[0];
    if (!slide) return "";
    const draw = layouts.get(slide.type) || emptyFrame;
    return draw(model, slide);
  }

  function render(model = {}) {
    return `
      <section class="presentation-mode-shell${model.presenting ? " is-presenting" : ""}${model.presenter ? " is-presenter" : ""}${model.dualDisplay ? " is-dual-display" : ""}${model.textToolbarOpen ? " is-text-toolbar-open" : ""}${model.shapeDrawTool ? " is-shape-tool-active" : ""}" data-presentation-mode-shell>
        ${renderControlBar(model)}
        <div class="presentation-stage" data-presentation-stage>
          ${renderActiveSlide(model)}
        </div>
        ${model.dualDisplay ? renderDesk() : model.presenter ? '<aside class="presentation-coach-notes" data-coach-notes></aside>' : ""}
        ${renderContextMenu(model)}
        ${renderFooter(model)}
      </section>
    `;
  }

  return {
    render,
    renderActiveSlide,
    renderBlockSlide: layouts.get("block"),
    renderExerciseVisual,
    renderFooter,
    renderControlBar,
    renderCoverSlide: layouts.get("cover"),
    renderInfoSlide: layouts.get("info"),
    renderLeaderboardSlide: layouts.get("leaderboard"),
    renderLineupSlide: layouts.get("lineup"),
    renderMatchSquadSlide: layouts.get("match-squad"),
    renderOverviewSlide: layouts.get("overview"),
    renderSetPieceSlide: layouts.get("set-piece"),
    renderTextToolbar,
  };
}
