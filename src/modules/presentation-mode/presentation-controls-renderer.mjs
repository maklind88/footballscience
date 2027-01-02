import { renderSlideActionsContent } from "./presentation-slide-actions.mjs";
import { renderSlideNavigator } from "./presentation-slide-navigator.mjs";
import { renderThemePanel } from "./presentation-theme-panel.mjs";
import { renderStylePanel } from "./presentation-style-panel.mjs";
import { renderColorPanel } from "./presentation-color-panel.mjs";
import { renderAssetLibrary } from "./presentation-asset-library.mjs";
import { renderPresentationToolIcon as renderToolbarIcon } from "./presentation-toolbar-icons.mjs";
import { formatPresentationDate } from "./presentation-date-picker.mjs";
import { renderMenuHeader, renderInsertGallery } from "./presentation-menu-components.mjs";
import { renderObjectTools } from "./presentation-object-tools.mjs";
import { shapeOptions, symbolOptions } from "./presentation-asset-catalog.mjs";
import { normalizePresentationSlideStyle } from "./presentation-mode-themes.mjs";

export function createPresentationControlsRenderer({ escapeHtml, renderLogo }) {
  function renderThemeControl(slide, model) {
    const style = normalizePresentationSlideStyle(slide.style, { accentColor: slide.accentColor });
    return `
      <details class="presentation-theme-menu" data-presentation-theme-menu>
        <summary class="presentation-tool-button presentation-theme-button presentation-command-icon" aria-label="Open slide theme picker" title="Theme"
          style="--sample-bg: ${escapeHtml(style.backgroundColor)}; --sample-accent: ${escapeHtml(style.accentColor)}; --sample-text: ${escapeHtml(style.textColor)}">
          ${renderToolbarIcon("theme")}<span>Theme</span>
        </summary>
        ${renderThemePanel(style, model)}
      </details>
    `;
  }

  function renderControlBar(model = {}) {
    if (model.viewOnly) return "";
    const slide = model.slides[model.slideIndex] || model.slides[0];
    const readOnlySlide = Boolean(slide?.readOnly);
    return `
      <header class="presentation-control-bar is-organized">
        <div class="presentation-control-brand">
          ${renderLogo(model.brand)}
          <div>
            <strong>Presentation Mode</strong>
            <small>${model.restrictedAccess ? '<span class="presentation-access-lock" role="img" aria-label="Restricted" title="Restricted">' + renderToolbarIcon("lock") + '</span>' : ""}${escapeHtml(model.meetingLabel || "Team Meeting")}</small>
          </div>
        </div>
        <div class="presentation-control-edit-slot">
          ${renderTextToolbar(model)}
        </div>
        <div class="presentation-pass-controls" role="group" aria-label="Slide commands">
          ${readOnlySlide ? "" : renderInsertControl(model)}
          ${readOnlySlide ? "" : renderThemeControl(slide, model)}
          ${renderNewSlideControl()}
          ${renderSlideActions(model, slide)}

        </div>
        <div class="presentation-control-actions" role="group" aria-label="Meeting controls">
          <div class="presentation-date-control">
            <input type="date" hidden value="${escapeHtml(model.dateValue)}" data-presentation-date-input aria-label="Presentation date" />
            <button type="button" class="presentation-date-picker-button" data-presentation-date-picker aria-label="Open calendar" aria-haspopup="dialog" aria-describedby="presentationDateLabel" title="Choose presentation date">
              ${renderToolbarIcon("calendar")}<span id="presentationDateLabel">${escapeHtml(formatPresentationDate(model.dateValue))}</span>
            </button>
          </div>
          <div class="presentation-start-group" role="group" aria-label="Presentation options">
            <button type="button" data-presentation-start title="Present on this screen" aria-label="Start fullscreen">
              ${renderToolbarIcon("present")}<span>Present</span>
            </button>
            <button type="button" data-presentation-display aria-label="Presenter Display" aria-haspopup="dialog" title="Keep notes here and open a separate audience window">
              ${renderToolbarIcon("screens")}<span>2 screens</span>
            </button>
          </div>
          <button type="button" class="presentation-icon-button" data-presentation-close title="Close" aria-label="Close presentation">×</button>
        </div>
      </header>
    `;
  }

  function renderInsertControl(model) {
    return `<details class="presentation-insert-menu" data-presentation-insert-menu>
      <summary class="presentation-tool-button presentation-insert-button presentation-command-icon" aria-label="Insert content" title="Insert content">
        ${renderToolbarIcon("insert")}<span>Insert</span>
      </summary>
      ${renderInsertGallery({ escapeHtml, shared: model.sharedMediaEnabled })}
    </details>`;
  }

  function renderNewSlideControl() {
    return `<button type="button" class="presentation-tool-button presentation-new-slide-button presentation-command-icon" data-presentation-add-info-menu aria-label="Choose new slide layout" title="New slide" aria-haspopup="dialog">
      ${renderToolbarIcon("slideAdd")}<span>New slide</span>
    </button>`;
  }

  function renderToolbarButton(label = "", icon = "tool", attributes = "") {
    return `
      <button type="button" class="presentation-keynote-tool" ${attributes}>
        ${renderToolbarIcon(icon)}
        <span>${escapeHtml(label)}</span>
      </button>
    `;
  }

  function renderToolPopover(label = "", body = "", attributes = "", options = {}) {
    const accessibleLabel = options.ariaLabel || label;
    return `
      <details class="presentation-tool-popover" ${attributes}>
        <summary class="${options.commandLabel ? "presentation-command-icon" : "presentation-keynote-tool"}" title="${escapeHtml(options.title || label)}" aria-label="${escapeHtml(accessibleLabel)}">
          ${renderToolbarIcon(options.icon || "tool")}
          <span>${escapeHtml(options.commandLabel || label)}</span>
        </summary>
        <div class="presentation-tool-popover-panel presentation-menu-panel" role="group" aria-label="${escapeHtml(`${label} tools`)}">
          ${renderMenuHeader(label, escapeHtml)}
          ${body}
        </div>
      </details>
    `;
  }

  function renderSymbolMenu() {
    return renderToolPopover("Symbol", renderAssetLibrary("symbols", {}, escapeHtml),
      "data-presentation-symbol-menu", { icon: "symbol" });
  }

  function renderShapeMenu(model = {}) {
    return renderToolPopover("Shape", renderAssetLibrary("shapes", model, escapeHtml),
      "data-presentation-shape-menu", { icon: "shape" });
  }

  function renderStyleMenu(style = {}) {
    return renderToolPopover("Style", renderStylePanel(style), "data-presentation-style-menu", { icon: "style" });
  }

  function renderColorMenu(style = {}) {
    return renderToolPopover("Color", renderColorPanel(style.backgroundColor), "data-presentation-color-menu", { icon: "color" });
  }

  function renderTextToolbar(model = {}) {
    const slide = model.slides?.[model.slideIndex] || model.slides?.[0] || {};
    if (slide.readOnly) {
      return "";
    }
    const style = normalizePresentationSlideStyle(slide.style, { accentColor: slide.accentColor || model.accentColor });
    return `
      <section class="presentation-editor-strip presentation-text-toolbar" data-presentation-text-toolbar aria-label="Slide editing tools">
        ${renderToolbarButton("Text", "text", "data-presentation-add-text-box title=\"Add text box\" aria-label=\"Add text box\"")}
        ${renderShapeMenu(model)}
        ${renderSymbolMenu()}
        ${renderObjectTools(model, renderToolPopover)}
        ${renderColorMenu(style)}
        ${renderStyleMenu(style)}
        <div class="presentation-history-controls" role="group" aria-label="Edit history">
          ${renderToolbarButton("Undo", "undo", `data-presentation-undo aria-label="Undo" aria-keyshortcuts="Meta+Z Control+Z" title="Undo (⌘Z / Ctrl+Z)" ${model.canUndo ? "" : "disabled"}`)}
          ${renderToolbarButton("Redo", "redo", `data-presentation-redo aria-label="Redo" aria-keyshortcuts="Meta+Shift+Z Control+Shift+Z Control+Y" title="Redo (⇧⌘Z / Ctrl+Shift+Z)" ${model.canRedo ? "" : "disabled"}`)}
        </div>

      </section>
    `;
  }

  function renderSlideActions(model = {}, slide = {}) {
    return renderToolPopover("Slide", renderSlideActionsContent(model, slide, escapeHtml),
      `data-presentation-slide-actions-menu ${slide?.infoSlide?.id && !slide.readOnly ? "data-presentation-send-slide-menu" : ""}`,
      { icon: "more", commandLabel: "More", ariaLabel: "Slide actions", title: "Slide actions" });
  }

  function renderContextMenu(model = {}) {
    const menu = model.contextMenu;
    if (model.presenting || !menu) {
      return "";
    }
    const x = Number.isFinite(Number(menu.x)) ? Number(menu.x) : 24;
    const y = Number.isFinite(Number(menu.y)) ? Number(menu.y) : 24;
    const hasObjectTarget = menu.targetType === "shape" || menu.targetType === "textBox";
    return `
      <div
        class="presentation-context-menu"
        data-presentation-context-menu
        style="--presentation-context-menu-x: ${escapeHtml(x)}px; --presentation-context-menu-y: ${escapeHtml(y)}px;"
        role="menu"
        aria-label="Slide context menu"
      >
        ${hasObjectTarget
          ? `
            <div class="presentation-context-section">
              <button type="button" data-presentation-context-action="duplicate-object" role="menuitem">Duplicate</button>
              <button type="button" data-presentation-context-action="delete-object" role="menuitem">Delete</button>
            </div>
          `
          : `<div class="presentation-context-section presentation-context-slide">
              <button type="button" data-presentation-context-action="rename-slide" role="menuitem">${renderToolbarIcon("rename")}Rename slide</button>
              <button type="button" data-presentation-context-action="slide-actions" role="menuitem" aria-label="Slide actions" title="Slide actions" aria-haspopup="menu">${renderToolbarIcon("more")}</button>
            </div>`}
        <div class="presentation-context-section">
          <strong>Insert</strong>
          <button type="button" data-presentation-context-action="text" role="menuitem">Text</button>
          <button type="button" data-presentation-context-action="image" role="menuitem">Image</button>
          <button type="button" data-presentation-context-action="video" role="menuitem">Video</button>
        </div>
        <div class="presentation-context-section">
          <strong>Shapes</strong>
          <div class="presentation-context-grid">
            ${shapeOptions
              .slice(0, 6)
              .map(
                (shape) => `
                  <button type="button" data-presentation-context-action="shape:${escapeHtml(shape.type)}" role="menuitem" aria-label="${escapeHtml(`Draw ${shape.label}`)}">
                    <span class="presentation-shape-preview is-${escapeHtml(shape.type)}" aria-hidden="true"></span>
                  </button>
                `
              )
              .join("")}
          </div>
        </div>
        <div class="presentation-context-section">
          <strong>Symbols</strong>
          <div class="presentation-context-grid">
            ${symbolOptions
              .slice(0, 12)
              .map(
                (symbol) => `
                  <button type="button" data-presentation-context-action="symbol:${escapeHtml(symbol.value)}" role="menuitem" aria-label="${escapeHtml(`Insert ${symbol.label}`)}">${symbol.value}</button>
                `
              )
              .join("")}
          </div>
        </div>
      </div>
    `;
  }

  function renderFooter(model = {}) {
    if (!model.presenting) return renderSlideNavigator(model, escapeHtml);
    const exitLabel = model.viewOnly ? "Close presentation" : model.dualDisplay ? "End presentation" : "Exit fullscreen";
    return `
      <footer class="presentation-footer-nav">
        ${model.viewOnly ? '<strong>View only</strong>' : model.dualDisplay ? '<strong class="presentation-desk-title">Presenter Display</strong>' : `<button type="button" data-session-switch>${model.presenter ? "Audience" : "Presenter"}</button>`}
        <span data-session-progress></span>
        <button type="button" data-session-replay hidden>Replay</button>
        <div class="presentation-footer-pager">
          <button type="button" class="presentation-nav-button" data-presentation-prev ${model.slideIndex <= 0 ? "disabled" : ""} aria-label="Previous slide" title="Previous slide">&larr;</button>
          <div class="presentation-progress">
            <strong>${escapeHtml(String(model.slideIndex + 1))}</strong>
            <span>/ ${escapeHtml(String(model.slides.length))}</span>
          </div>
          <button type="button" class="presentation-nav-button" data-presentation-next ${model.slideIndex >= model.slides.length - 1 ? "disabled" : ""} aria-label="Next slide" title="Next slide">&rarr;</button>
          <button type="button" class="presentation-icon-button" data-presentation-exit-fullscreen aria-label="${exitLabel}" title="${exitLabel}">×</button>
        </div>
      </footer>
    `;
  }

  return { renderContextMenu, renderControlBar, renderFooter, renderTextToolbar };
}
