import { playerProfileChangeFieldDefinitions } from "./player-profile-options.mjs";

export function createPlayerProfileChangeHistory({
  createId, getNow, changeLogLimit, getPlayerProfileOption,
}) {
  function normalizePlayerProfileChangeLogEntry(entry = {}) {
    const createdAt = Date.parse(entry.createdAt) ? entry.createdAt : getNow();
    const changes = Array.isArray(entry.changes)
      ? entry.changes.map((change) => ({ field: String(change?.field ?? "").trim(), from: String(change?.from ?? "").trim(), to: String(change?.to ?? "").trim() })).filter((change) => change.field || change.from || change.to)
      : [];
    return {
      id: String(entry.id || createId("squad-change")),
      type: String(entry.type || "profile-updated").trim(),
      playerId: String(entry.playerId ?? "").trim(),
      playerName: String(entry.playerName ?? "").trim(),
      actor: String(entry.actor ?? "Football Science").trim(),
      summary: String(entry.summary ?? "").trim(),
      changes,
      createdAt,
    };
  }

  function normalizePlayerProfileChangeLog(entries = []) {
    const sorted = (Array.isArray(entries) ? entries : []).map(normalizePlayerProfileChangeLogEntry)
      .sort((first, second) => new Date(second.createdAt) - new Date(first.createdAt));
    if (sorted.length <= changeLogLimit) return sorted;
    const retained = new Set(sorted.filter(entry => entry.playerId &&
      (entry.type === "roster-archived" || entry.type === "roster-restored")).map(entry => entry.playerId));
    return sorted.filter((entry, index) => index < changeLogLimit || retained.has(entry.playerId));
  }

  function getNestedPlayerProfileValue(source = {}, path = "") {
    return path.split(".").reduce((value, key) => (value && typeof value === "object" ? value[key] : undefined), source);
  }

  function formatPlayerProfileChangeValue(value, definition = {}) {
    if (Array.isArray(value)) return value.length ? value.join(" / ") : "-";
    if (definition.options) {
      const option = getPlayerProfileOption(definition.options, value, null);
      return option ? option.label : String(value ?? "").trim() || "-";
    }
    return String(value ?? "").trim() || "-";
  }

  function getPlayerProfileChangeDiffs(previousPlayer = {}, nextPlayer = {}) {
    return playerProfileChangeFieldDefinitions.map((definition) => {
      const formattedPrevious = formatPlayerProfileChangeValue(getNestedPlayerProfileValue(previousPlayer, definition.key), definition);
      const formattedNext = formatPlayerProfileChangeValue(getNestedPlayerProfileValue(nextPlayer, definition.key), definition);
      return formattedPrevious === formattedNext ? null : { field: definition.label, from: formattedPrevious, to: formattedNext };
    }).filter(Boolean);
  }

  function formatPlayerProfileChangeTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(date);
  }

  return {
    normalizePlayerProfileChangeLogEntry, normalizePlayerProfileChangeLog, getNestedPlayerProfileValue,
    formatPlayerProfileChangeValue, getPlayerProfileChangeDiffs, formatPlayerProfileChangeTime,
  };
}
