import { primaryThemes } from "./presentation-club-themes.mjs";
import { escapeLineupHtml as esc } from "./presentation-lineup-board.mjs";
import {
  presentationThemeOptions, getPresentationThemeTint, getPresentationThemeFamily,
  getMatchingPresentationTheme, presentationThemeStyle,
} from "./presentation-mode-themes.mjs";

const fields = [["backgroundColor", "Background"], ["textColor", "Text"], ["accentColor", "Accent"], ["glowColor", "Tint"]];

function sampleStyle(style) {
  return `--sample-bg:${style.backgroundColor};--sample-tint:${getPresentationThemeTint(style)};--sample-text:${style.textColor};--sample-accent:${style.accentColor}`;
}

function preview(style) {
  return `<span class="presentation-theme-sample" data-theme-treatment="${style.treatment || ""}" style="${sampleStyle(style)}" aria-hidden="true">
    <span class="presentation-theme-mini" inert></span>
  </span>`;
}

function themeCard(theme, match, family, group = getPresentationThemeFamily(theme)) {
  return `<button type="button" data-presentation-theme-preset="${theme.value}" data-theme-group="${group}"
    aria-label="Use ${theme.label} theme" aria-pressed="${match?.value === theme.value}" ${group === family ? "" : "hidden"}>
    ${preview(theme)}
    <span class="presentation-theme-caption"><strong>${theme.label}</strong>
      <svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16"><path d="m3 8 3 3 7-7" fill="none" stroke="currentColor" stroke-width="2"/></svg>
    </span>
  </button>`;
}

function colors(style) {
  return `<details class="presentation-theme-custom"><summary>Customize colors</summary>
    <div class="presentation-theme-custom-preview">${preview(style)}</div>
    <div class="presentation-theme-fields">${fields.map(([id, label]) => `<label><span>${label}</span>
      <span class="presentation-theme-color-field">
        <input type="color" data-presentation-style-field="${id}" value="${style[id]}" aria-label="Slide ${label.toLowerCase()} color">
        <input type="text" data-theme-hex="${id}" aria-label="${label} HEX" value="${style[id].toUpperCase()}" maxlength="7" autocomplete="off" spellcheck="false">
      </span></label>`).join("")}
    </div>
    <button type="button" class="presentation-theme-apply" data-theme-apply>Apply colors</button>
  </details>`;
}

export function renderThemePanel(style, model = {}) {
  const match = getMatchingPresentationTheme(style, model.brand);
  const family = "featured";
  const featured = primaryThemes(model.brand);
  const section = (name, treatment) => `<h3 data-theme-group="featured">${name}</h3>
    ${featured.filter(t => t.treatment === treatment).map(t => themeCard(t, match, family, "featured")).join("")}`;
  const slides = model.slides || [];
  const count = slides.filter(slide => !slide.readOnly).length;
  const locked = slides.length - count;
  return `<div class="presentation-theme-popover presentation-menu-panel presentation-theme-library" role="group" aria-label="Slide theme">
    <header class="presentation-menu-header">
      <strong>Theme</strong><span class="presentation-theme-current"><strong>${esc(match?.label || "Custom colors")}</strong></span>
      <button type="button" data-presentation-close-menu aria-label="Close Theme menu">×</button>
    </header>
    <div class="presentation-theme-scope" role="group" aria-label="Apply theme to">
      <button type="button" data-theme-scope="current" aria-pressed="true">This slide</button>
      <button type="button" data-theme-scope="all" aria-pressed="false" aria-label="All slides" ${count < 2 ? "disabled" : ""}>All slides <span>(${count})</span></button>
    </div>
    ${locked ? `<p class="presentation-theme-locked">${locked} locked ${locked === 1 ? "slide" : "slides"} excluded</p>` : ""}
    <p class="presentation-theme-feedback" role="status" data-theme-status></p>
    <div class="presentation-theme-families" role="group" aria-label="Theme appearance">
      <button type="button" data-theme-family="featured" aria-pressed="true">Featured</button>
      <button type="button" data-theme-family="light" aria-pressed="false">
        <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="4"/><path d="M10 1v2m0 14v2M1 10h2m14 0h2M3.6 3.6 5 5m10 10 1.4 1.4m-12.8 0L5 15M15 5l1.4-1.4"/></svg>Light
      </button>
      <button type="button" data-theme-family="dark" aria-pressed="false">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M17.8 11A8 8 0 0 1 9 2.2 8 8 0 1 0 17.8 11Z"/></svg>Dark
      </button>
    </div>
    <div class="presentation-theme-gallery">
      ${section("Club", "club")}
      ${section("Neutral", "neutral")}
      ${presentationThemeOptions.filter(t => t.value !== "custom").map(t => themeCard(t, match, family)).join("")}</div>
    ${colors(style)}
  </div>`;
}

function choose(node, name, value) {
  node.querySelectorAll(`[data-theme-${name}]`).forEach(button =>
    button.setAttribute("aria-pressed", String(button.getAttribute(`data-theme-${name}`) === value)));
}

function filter(node, family) {
  choose(node, "family", family);
  node.querySelectorAll("[data-theme-group]").forEach(button => { button.hidden = button.dataset.themeGroup !== family; });
}

function readColors(node, report) {
  const value = { theme: "custom" };
  for (const [id] of fields) {
    const input = node.querySelector(`[data-theme-hex="${id}"]`);
    let hex = input.value.trim().replace(/^#/, "");
    if (/^[a-f\d]{3}$/i.test(hex)) hex = hex.split("").map(c => c + c).join("");
    if (!/^[a-f\d]{6}$/i.test(hex)) {
      if (report) {
        input.setAttribute("aria-invalid", "true");
        input.focus();
        node.querySelector("[data-theme-status]").setAttribute("data-error", "");
        node.querySelector("[data-theme-status]").textContent = "Enter a HEX color, for example #2563EB.";
      }
      return;
    }
    input.removeAttribute("aria-invalid");
    value[id] = "#" + hex.toLowerCase();
    node.querySelector(`[data-presentation-style-field="${id}"]`).value = value[id];
  }
  return value;
}

export function createThemePanel({ getRoot, getStyle, applyTheme }) {
  function apply(node, value, focus) {
    if (!value) return;
    const scope = node.querySelector('[data-theme-scope][aria-pressed="true"]').dataset.themeScope;
    const family = node.querySelector('[data-theme-family][aria-pressed="true"]').dataset.themeFamily;
    const customOpen = node.querySelector(".presentation-theme-custom").open;
    const scroll = node.scrollTop;
    let result;
    try { result = applyTheme(value, scope); }
    catch { result = { error: "Theme could not be saved. Try again." }; }
    const next = getRoot()?.querySelector(".presentation-theme-library");
    if (!next) return;
    next.closest("[data-presentation-theme-menu]").open = true;
    filter(next, family);
    if (!result.error) setScope(next, scope);
    next.querySelector(".presentation-theme-custom").open = customOpen;
    const status = next.querySelector("[data-theme-status]");
    status.toggleAttribute("data-error", Boolean(result.error));
    const messages = [];
    if (result.error) messages.push(result.error);
    else {
      if (scope === "all") messages.push(`Applied to ${result.count} slides.`);
      if (typeof value !== "string" && result.style.textColor.toLowerCase() !== value.textColor.toLowerCase()) {
        messages.push("Text color adjusted to stay readable against the background.");
      }
    }
    status.textContent = messages.join(" ");
    next.scrollTop = messages.length ? 0 : scroll;
    next.querySelector(focus)?.focus({ preventScroll: true });
  }

  function resetScope(event) {
    const menu = event.currentTarget;
    if (menu.open) return;
    menu.removeEventListener("toggle", resetScope);
    setScope(menu.querySelector(".presentation-theme-library"), "current");
  }

  function setScope(node, scope) {
    choose(node, "scope", scope);
    node.querySelector("[data-theme-status]").textContent = "";
    // Never leave a whole-deck write armed for a later visit.
    const menu = node.closest("[data-presentation-theme-menu]");
    if (scope === "all") menu.addEventListener("toggle", resetScope);
  }

  function handle(event) {
    const node = event.target.closest(".presentation-theme-library");
    if (!node) return false;
    const target = event.target;
    if (event.type === "click") {
      const button = target.closest("button");
      if (button?.hasAttribute("data-theme-family")) filter(node, button.dataset.themeFamily);
      else if (button?.hasAttribute("data-theme-scope")) setScope(node, button.dataset.themeScope);
      else if (button?.hasAttribute("data-presentation-theme-preset")) {
        const id = button.dataset.presentationThemePreset;
        apply(node, id, `[data-presentation-theme-preset="${id}"]`);
      } else if (button?.hasAttribute("data-theme-apply")) apply(node, readColors(node, true), "[data-theme-apply]");
      else if (button?.hasAttribute("data-presentation-close-menu")) return false;
    }
    if (event.type === "input" && target.matches('[data-theme-hex],input[type="color"]')) {
      node.querySelector("[data-theme-status]").textContent = "";
      if (target.type === "color") node.querySelector(`[data-theme-hex="${target.dataset.presentationStyleField}"]`).value = target.value.toUpperCase();
      const value = readColors(node, false);
      if (value) {
        const sample = node.querySelector(".presentation-theme-custom-preview .presentation-theme-sample");
        sample.style.cssText = sampleStyle(presentationThemeStyle(value, getStyle()));
        sample.dispatchEvent(new CustomEvent("presentation-color-preview", { bubbles: true, detail: value }));
      }
    }
    // Let the user finish all four colors before changing a whole meeting.
    if (event.type === "change" && target.type === "color" && node.querySelector('[data-theme-scope="current"][aria-pressed="true"]')) {
      apply(node, readColors(node, true), `[data-presentation-style-field="${target.dataset.presentationStyleField}"]`);
    }
    if (event.type === "keydown") {
      if (event.key !== "Enter" || !target.matches("[data-theme-hex]")) return false;
      event.preventDefault();
      apply(node, readColors(node, true), `[data-theme-hex="${target.dataset.themeHex}"]`);
    }
    return true;
  }
  return { handle };
}
