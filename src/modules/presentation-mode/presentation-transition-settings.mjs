import { getDataObject } from "./presentation-deck-defaults.mjs";

const effects = new Set(["none", "dissolve", "push-left", "push-right", "wipe", "zoom"]);
const defaults = { effect: "none", duration: 600, trigger: "click", delay: 3000 };

function milliseconds(value, fallback, min, max) {
  if (typeof value === "string" && value.trim()) value = Number(value);
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
}

export function normalizeTransition(value) {
  const settings = getDataObject(value);
  return {
    effect: effects.has(settings.effect) ? settings.effect : defaults.effect,
    duration: milliseconds(settings.duration, defaults.duration, 100, 10000),
    trigger: settings.trigger === "auto" ? "auto" : defaults.trigger,
    delay: milliseconds(settings.delay, defaults.delay, 0, 60000),
  };
}

// Keep existing decks unchanged until a slide uses custom settings. The
// transition belongs to the outgoing slide, independently of its position.
export function transitionFields(values) {
  const entries = Object.entries(getDataObject(values))
    .map(([id, value]) => [id.trim(), normalizeTransition(value)])
    .filter(([id, settings]) => id && Object.keys(defaults).some(key => settings[key] !== defaults[key]));
  return entries.length ? { slideTransitions: Object.fromEntries(entries) } : {};
}

export function withSlideTransition(deck, slideId, value) {
  const id = String(slideId ?? "").trim();
  if (!id) return deck;
  const { slideTransitions, ...rest } = deck;
  return { ...rest, ...transitionFields({ ...slideTransitions, [id]: value }) };
}
