// A drawing belongs to one open editor. Closing and reopening the same exercise
// must never restore a cancelled draft or affect a session block.
const drawings = new WeakMap();
const drawingKeys = ["tacticalFrames", "tacticalActiveFrameId", "tacticalElements", "tacticalPitchMode", "visualImage"];

export function libraryDrawingFields(source) {
  return Object.fromEntries(drawingKeys.filter(key => source?.[key] !== undefined).map(key => [key, source[key]]));
}

export function setLibraryEditDrawing(dialog, patch) {
  const drawing = libraryDrawingFields(patch);
  if (Object.keys(drawing).length) drawings.set(dialog, structuredClone(drawing));
  else drawings.delete(dialog);
}

export function getLibraryEditDrawing(dialog) {
  const drawing = drawings.get(dialog);
  return drawing && structuredClone(drawing);
}
