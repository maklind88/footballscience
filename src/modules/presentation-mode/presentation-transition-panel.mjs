import { escapeLineupHtml as esc } from "./presentation-lineup-board.mjs";
import { bindSeconds } from "./presentation-motion-controls.mjs";
import { normalizeTransition } from "./presentation-transition-settings.mjs";

const effects = [
  ["none", "None"], ["dissolve", "Dissolve"], ["wipe", "Wipe"],
  ["push-left", "Push left"], ["push-right", "Push right"], ["zoom", "Zoom"],
];
const starts = [["click", "On click"], ["auto", "Automatically"]];

// Blue is the current slide and green is the next one in each thumbnail.
const first = '<rect width="64" height="36" rx="4" fill="#a8cff6"/><path d="M9 14h46M9 22h37" stroke="#224665" stroke-width="4"/>';
const next = '<rect width="64" height="36" rx="4" fill="#93ebbd"/><circle cx="22" cy="16" r="6" fill="#2b8269"/><path d="m25 29 15-18 16 18" fill="#215b50"/>';
function thumbnail(effect) {
  if (effect === "none") return first;
  if (effect === "dissolve") return `<g transform="scale(.84)" opacity=".58">${first}</g>
    <g transform="translate(10 6) scale(.84)" opacity=".78">${next}</g>`;
  if (effect === "wipe") return `${first}<svg width="36" height="36" overflow="hidden">${next}</svg>
    <path d="M36 0v36" stroke="#fff" stroke-width="2.5"/>`;
  if (effect === "zoom") return `<g opacity=".6">${first}</g>
    <g transform="translate(12 7) scale(.625)">${next}</g>
    <path d="M11 6h6m-6 0v6m42 12v6h-6M11 6l7 7m35 17-7-7" stroke="#fff" stroke-width="2" fill="none"/>`;
  const left = effect === "push-left";
  return `<g transform="translate(-${left ? 35 : 31} 0)">${left ? first : next}</g>
    <g transform="translate(${left ? 31 : 35} 0)">${left ? next : first}</g>
    <circle cx="32" cy="18" r="10" fill="#132732"/>
    <path d="M38 18H26m5-5-5 5 5 5" transform="rotate(${left ? 0 : 180} 32 18)" fill="none" stroke="#fff" stroke-width="2"/>`;
}

function seconds(field, label, value, disabled) {
  return `<label class="presentation-transition-seconds">
    <span>${label}</span><span class="presentation-transition-time">
      <input type="text" inputmode="decimal" autocomplete="off" data-transition-${field}
        aria-label="Transition ${field} in seconds" value="${value / 1000}" ${disabled ? "disabled" : ""}>
      <span aria-hidden="true">s</span>
    </span>
  </label>`;
}

export function renderTransitionPanel({ settings, nextLabel, batch = false }) {
  const value = normalizeTransition(settings);
  const target = nextLabel ? esc(nextLabel) : "End of presentation";
  return `<section class="presentation-transition-panel" aria-label="Slide transition">
    ${batch ? "" : `<div class="presentation-transition-destination">
      <span>Next slide</span><strong title="${target}">${target}</strong>
    </div>`}
    <div class="presentation-transition-effects" role="group" aria-label="Transition effect">
      ${effects.map(([id, label]) => `<button type="button" data-transition-effect="${id}" aria-pressed="${value.effect === id}">
        <svg viewBox="0 0 64 36" aria-hidden="true">${thumbnail(id)}</svg>${label}
      </button>`).join("")}
    </div>
    ${seconds("duration", "Duration", value.duration, value.effect === "none")}
    <div class="presentation-transition-start" role="group" aria-label="Advance to next slide">
      ${starts.map(([id, label]) => `<button type="button" data-transition-trigger="${id}" aria-pressed="${value.trigger === id}">${label}</button>`).join("")}
    </div>
    ${seconds("delay", "Delay", value.delay, value.trigger !== "auto")}
    <div data-transition-error role="alert"></div>
    ${batch ? "" : `<button type="button" data-transition-preview ${nextLabel ? "" : "disabled"}>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2l10 6-10 6Z"/></svg>Preview transition
    </button>
    <button type="button" data-transition-all aria-haspopup="dialog">Apply to all slides…</button>`}
  </section>`;
}

export function bindTransitionPanel(panel, { settings, save, preview }) {
  let current = normalizeTransition(settings);
  const duration = panel.querySelector("[data-transition-duration]");
  const delay = panel.querySelector("[data-transition-delay]");
  const error = panel.querySelector("[data-transition-error]");
  function update(field, value) {
    if (current[field] === value) return true;
    const nextValue = normalizeTransition({ ...current, [field]: value });
    if (!save(nextValue)) {
      error.textContent = "Transition not saved. Reopen Animate and try again.";
      return false;
    }
    current = nextValue;
    error.textContent = "";
    duration.disabled = current.effect === "none";
    delay.disabled = current.trigger !== "auto";
    return true;
  }
  function bindChoice(field, key) {
    const choices = panel.querySelectorAll(`[data-transition-${field}]`);
    for (const button of choices) {
      button.onclick = () => {
        if (!update(field, button.dataset[key])) return;
        for (const option of choices) option.setAttribute("aria-pressed", String(option === button));
      };
    }
  }
  bindChoice("effect", "transitionEffect");
  bindChoice("trigger", "transitionTrigger");
  bindSeconds(duration, 100, ms => update("duration", ms), 10000);
  bindSeconds(delay, 0, ms => update("delay", ms));
  if (preview) panel.querySelector("[data-transition-preview]").onclick = () => preview(current);
}
