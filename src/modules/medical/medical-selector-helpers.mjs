export function defaultCompareMedicalPlayers(first = {}, second = {}) {
  return String(first.name || "").localeCompare(String(second.name || ""));
}

export function defaultFormatDateValue(date) {
  return new Date(date).toISOString().slice(0, 10);
}

export function defaultParseDateValue(dateValue) {
  return new Date(dateValue);
}

export function getMedicalActualParticipation(record = {}, medicalActualParticipationFallback) {
  const sourceRecord = record && typeof record === "object" ? record : {};
  const hasActual = Object.prototype.hasOwnProperty.call(sourceRecord, "actualParticipation");
  if (!record) {
    return null;
  }
  if (hasActual && sourceRecord.actualParticipation === medicalActualParticipationFallback) {
    return null;
  }
  const value = hasActual ? sourceRecord.actualParticipation : sourceRecord.participation;
  const participation = Number(value);
  return Number.isFinite(participation) ? Math.max(0, Math.min(100, Math.round(participation))) : null;
}

export function compareMedicalPositionGroups(first, second, medicalPositionOrder) {
  const positionComparison = (medicalPositionOrder[first.position] ?? 99) - (medicalPositionOrder[second.position] ?? 99);
  return positionComparison || first.position.localeCompare(second.position);
}

export function defaultAddCalendarDays(date, days) {
  const nextDate = new Date(date);
  nextDate.setDate(nextDate.getDate() + Number(days || 0));
  return nextDate;
}

export function normalizeMedicalTimestamp(value) {
  const cleanValue = String(value ?? "").trim().slice(0, 40);
  return Number.isFinite(Date.parse(cleanValue)) ? cleanValue : "";
}
