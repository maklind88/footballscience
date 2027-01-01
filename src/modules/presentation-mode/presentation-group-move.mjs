import { markInfoSlideFieldsUpdatedAt } from "./presentation-deck-defaults.mjs";
import { imagePositionLimits } from "./presentation-image-bounds.mjs";
import { normalizeInfoMediaOffset } from "./presentation-style-values.mjs";

// Intersect the permitted translations once. Clamping each object separately
// would compress the group as soon as its first member reached an edge.
function limits(items, media) {
  let left = -100, right = 100, top = -100, bottom = 100;
  for (const box of items) {
    const bounds = box.kind === "image" ? imagePositionLimits(box.width, box.height)
      : { left: 0, top: 0, right: 100 - box.width, bottom: 100 - box.height };
    left = Math.max(left, bounds.left - box.x);
    top = Math.max(top, bounds.top - box.y);
    right = Math.min(right, bounds.right - box.x);
    bottom = Math.min(bottom, bounds.bottom - box.y);
  }
  // A layout's media panel uses a signed offset rather than an absolute position.
  function bound(delta, offset, low, high) {
    if (!media) return Math.max(low, Math.min(high, delta));
    // Offsets persist to two decimals. Use that same delta for every member.
    const rounded = Math.max(Math.ceil(low * 100), Math.min(Math.floor(high * 100), Math.round(delta * 100)));
    return normalizeInfoMediaOffset(offset + rounded / 100) - offset;
  }
  return (x, y) => ({
    x: bound(x, media?.mediaOffsetX, left, right),
    y: bound(y, media?.mediaOffsetY, top, bottom),
  });
}

export function createGroupMove({ targets, canvas, deck }) {
  const slideId = targets[0].slideId;
  const ids = kind => new Set(targets.filter(t => t.kind === kind).map(t => t.id));
  const boxes = ids("textBox"), shapes = ids("shape");
  const media = targets.some(t => t.kind === "media") && deck.infoSlides.find(item => item.id === slideId);
  const items = [
    ...(deck.textBoxes[slideId] || []).filter(item => boxes.has(item.id)),
    ...(deck.shapes[slideId] || []).filter(item => shapes.has(item.id)),
  ];
  const { width, height } = canvas.getBoundingClientRect();
  const elements = [...canvas.querySelectorAll(".is-marquee-selected")].map(el => ({ el, translate: el.style.translate }));
  if (!width || !height || elements.length !== targets.length || items.length + Number(Boolean(media)) !== targets.length) return null;
  const clamp = limits(items, media);
  let delta = null;

  function preview(dx, dy) {
    delta = clamp(dx / width * 100, dy / height * 100);
    const shift = `${delta.x * width / 100}px ${delta.y * height / 100}px`;
    canvas.classList.add("is-moving-selection");
    for (const { el } of elements) el.style.translate = shift;
  }

  function restore() {
    canvas.classList.remove("is-moving-selection");
    for (const { el, translate } of elements) el.style.translate = translate;
  }

  function apply(current) {
    const move = (map, set) => set.size ? {
      ...map, [slideId]: map[slideId].map(item => set.has(item.id)
        ? { ...item, x: item.x + delta.x, y: item.y + delta.y } : item),
    } : map;
    const moved = {
      ...current,
      textBoxes: move(current.textBoxes, boxes),
      shapes: move(current.shapes, shapes),
    };
    if (media) {
      const offsets = {};
      if (delta.x) offsets.mediaOffsetX = normalizeInfoMediaOffset(media.mediaOffsetX + delta.x);
      if (delta.y) offsets.mediaOffsetY = normalizeInfoMediaOffset(media.mediaOffsetY + delta.y);
      moved.infoSlides = current.infoSlides.map(item => item.id === slideId
        ? markInfoSlideFieldsUpdatedAt({ ...item, ...offsets }, Object.keys(offsets)) : item);
    }
    return moved;
  }
  return { preview, restore, apply, get started() { return Boolean(delta); }, get changed() { return Boolean(delta?.x || delta?.y); } };
}
