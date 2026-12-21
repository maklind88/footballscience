export function getClosest(target, selector) {
  return target?.closest?.(selector) || null;
}

export function noop() {}

export function isTextEditingField(field) {
  if (!field) return false;
  if (field.tagName === "TEXTAREA") return true;
  if (field.tagName !== "INPUT") return false;
  return !new Set(["checkbox", "color", "date", "file", "number", "radio", "range", "time"]).has(
    String(field.type || "text").toLowerCase()
  );
}
