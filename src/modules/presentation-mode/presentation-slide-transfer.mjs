import { nameDuplicate } from "./presentation-slide-names.mjs";
import { getDataObject } from "./presentation-deck-defaults.mjs";
import { normalizeSlideOrder } from "./presentation-deck-normalization.mjs";

const slideScopedFields = [
  "shapes",
  "slideStyles",
  "slideTransitions",
  "textBoxes",
  "textFieldStyles",
  "textOverrides",
  "textOverrideUpdatedAt",
];

function clonePlain(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

function createCopiedSlideId(targetDateValue = "", layout = "slide", existingIds = new Set(), timestamp = Date.now()) {
  const safeLayout = String(layout || "slide").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-") || "slide";
  const safeTimestamp = Math.max(0, Number(timestamp) || Date.now());
  const baseId = `info-${targetDateValue || "date"}-${safeLayout}-${safeTimestamp}`;
  let candidate = baseId;
  let suffix = 2;
  while (existingIds.has(candidate)) {
    candidate = `${baseId}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

export function copyPresentationSlideToDeck({
  sourceDeck = {},
  targetDeck = {},
  sourceSlideId = "",
  targetDateValue = "",
  targetSlideOrder = [],
  timestamp = Date.now(),
} = {}) {
  const safeSourceSlideId = String(sourceSlideId || "").trim();
  const sourceSlides = Array.isArray(sourceDeck.infoSlides) ? sourceDeck.infoSlides : [];
  const sourceSlide = sourceSlides.find((slide) => String(slide?.id || "").trim() === safeSourceSlideId);
  if (!sourceSlide || !safeSourceSlideId) {
    return { copiedSlideId: "", deck: clonePlain(targetDeck) || {} };
  }

  const targetSlides = Array.isArray(targetDeck.infoSlides) ? targetDeck.infoSlides : [];
  const existingIds = new Set(targetSlides.map((slide) => String(slide?.id || "").trim()).filter(Boolean));
  const deck = clonePlain(targetDeck);
  if (!Array.isArray(deck.infoSlides)) deck.infoSlides = [];
  const copiedSlideId = appendCopy(sourceDeck, sourceSlide, deck, existingIds, targetDateValue, timestamp);
  deck.slideOrder = normalizeSlideOrder([
    ...(targetSlideOrder.length ? targetSlideOrder : targetDeck.slideOrder || []),
    copiedSlideId,
  ]);
  return { copiedSlideId, deck };
}

// The destination is a private working copy. Clone the deck once per action,
// and deep-copy each slide's objects so editing a copy cannot affect its source.
function appendCopy(source, slide, destination, used, date, timestamp) {
  const id = createCopiedSlideId(date, slide.layout, used, timestamp);
  used.add(id);
  destination.infoSlides.push({ ...clonePlain(slide), id });
  for (const field of slideScopedFields) {
    const bucket = getDataObject(source[field]);
    if (!Object.hasOwn(bucket, slide.id)) continue;
    destination[field] = getDataObject(destination[field]);
    destination[field][id] = clonePlain(bucket[slide.id]);
  }
  return id;
}

export function duplicatePresentationSlides(deck, order, keys, date) {
  const sources = new Map(deck.infoSlides.map(slide => [slide.id, slide]));
  const ids = order.filter(id => keys.has(id) && sources.has(id));
  if (!ids.length || ids.length !== keys.size) return null;
  const next = clonePlain(deck);
  const used = new Set([...order, ...sources.keys()]);
  const timestamp = Date.now();
  const copies = ids.map(id => {
    const copyId = appendCopy(deck, sources.get(id), next, used, date, timestamp);
    const copy = next.infoSlides.at(-1);
    nameDuplicate(next, copy);
    return copyId;
  });
  next.slideOrder = [...order];
  next.slideOrder.splice(order.indexOf(ids.at(-1)) + 1, 0, ...copies);
  return { deck: next, copies };
}

export function removePresentationSlides(deck, keys) {
  const next = {
    ...deck,
    infoSlides: deck.infoSlides.filter(slide => !keys.has(slide.id)),
    slideOrder: normalizeSlideOrder(deck.slideOrder).filter(id => !keys.has(id)),
  };
  for (const field of slideScopedFields) {
    next[field] = Object.fromEntries(Object.entries(getDataObject(deck[field])).filter(([id]) => !keys.has(id)));
    if (field === "slideTransitions" && !Object.keys(next[field]).length) delete next[field];
  }
  return next;
}
