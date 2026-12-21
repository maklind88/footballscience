export const list = (value = []) => {
  if (Array.isArray(value)) return value.filter(Boolean);
  return String(value || "")
    .split("|")
    .map((item) => item.trim())
    .filter(Boolean);
};

export const sentence = (items = []) => {
  const clean = list(items);
  if (clean.length <= 1) return clean[0] || "";
  return `${clean.slice(0, -1).join(", ")} and ${clean.at(-1)}`;
};

export const includesAny = (text = "", fragments = []) => fragments.some((fragment) => text.includes(fragment));

export const normalizeArray = (value = []) =>
  (Array.isArray(value) ? value : [value]).map((item) => String(item ?? "").trim()).filter(Boolean);
