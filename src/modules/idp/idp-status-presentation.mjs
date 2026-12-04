export function coachLabel(value = "") {
  return String(value ?? "")
    .replace(/^New Clips To Review$/, "Clips to Review")
    .replace(/\bNeeds Evidence\b/g, "Needs Observation")
    .replace(/\bAdd Evidence\b/g, "Add Observation")
    .replace(/\bAdd evidence\b/g, "Add observation")
    .replace(/\bMarked As Evidence\b/g, "Marked As Observation")
    .replace(/\bHas Evidence\b/g, "Has Observation")
    .replace(/\bFirst Evidence Added\b/g, "First Observation Added")
    .replace(/\bEvidence added\b/g, "Observation added")
    .replace(/\bEvidence queue\b/g, "Observation queue")
    .replace(/\bEvidence summary\b/g, "Observation summary")
    .replace(/\bEvidence type\b/g, "Observation type")
    .replace(/\bEvidence\b/g, "Observations")
    .replace(/\bevidence\b/g, "observations");
}

export function statusTone(status = "") {
  const normalized = String(status).toLowerCase();
  if (normalized === "active" || normalized.includes("track")) return "good";
  if (normalized.includes("no active idp") || normalized.includes("inactive") || normalized.includes("paused")) return "neutral";
  if (normalized.includes("due") || normalized.includes("needs") || normalized.includes("no active focus")) return "warning";
  if (normalized.includes("ready")) return "good";
  if (normalized.includes("new clips")) return "info";
  return "neutral";
}
