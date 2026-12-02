export function formatSessionPlannerMatchDayLabel(value) {
  const label = String(value ?? "").trim();
  if (!label || /^n\/a$/i.test(label)) return "";

  const match = /^(?:match\s*day|md)(?:\s*([+−-])\s*(\d+))?$/i.exec(label);
  if (!match) return `(${label})`;
  const sign = match[1] === "−" ? "-" : match[1] ?? "";
  return `MD${sign}${match[2] ?? ""}`;
}
