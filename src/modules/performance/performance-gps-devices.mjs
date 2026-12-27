import { decodeSource } from "./performance-intake.mjs";

// FS mapping exchange, not a claim about the supplier's eventual API field names.
export const provider = "statsports";
const validId = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const fields = ["playerId", "deviceId", "athleteId"];
const identifier = (value, limit) =>
  typeof value === "string" && value.length <= limit && validId.test(value) ? value : "";

export function assignmentRows(items, players) {
  if (!Array.isArray(items) || items.length > 500) throw new Error("Choose up to 500 players.");
  const used = fields.map(() => new Set());
  const rows = items.map((row, index) => {
    const { playerId, deviceId, athleteId = "" } = row ?? {};
    const fail = (message) => { throw new Error("Entry " + (index + 1) + " · " + message); };
    if (!players.has(playerId)) fail("Choose a current Squad player.");
    if (!(deviceId === "" && athleteId) && !identifier(deviceId, 64)) fail("Check the device ID.");
    if (athleteId !== "" && !identifier(athleteId, 96)) fail("Check the athlete ID.");
    const values = [playerId, deviceId.toLowerCase(), athleteId.toLowerCase()];
    values.forEach((value, i) => {
      if (!value) return;
      if (used[i].has(value)) fail(["Duplicate Squad player.", "Device assigned twice.", "Athlete ID assigned twice."][i]);
      used[i].add(value);
    });
    return { playerId, deviceId, ...(athleteId ? { athleteId } : {}) };
  });
  return rows.sort((a, b) => a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0);
}

export function parseAssignmentCsv(raw, players, current) {
  if (typeof raw !== "string" || raw.trimStart().startsWith("[")) throw new Error("Use the GPS devices CSV template.");
  const { headers, rows } = decodeSource(raw);
  if (!headers.includes("playerId") || !headers.includes("deviceId") ||
      headers.some(h => !fields.includes(h) && h !== "player"))
    throw new Error("Use the device template with playerId and deviceId. GPS measurements belong in a session export.");
  const merged = new Map(current.map(r => [r.playerId, r]));
  const seen = new Set();
  for (const { playerId, deviceId, athleteId } of rows) {
    if (!players.has(playerId)) throw new Error("Unknown Squad ID. Download a fresh template.");
    if (seen.has(playerId)) throw new Error("Duplicate Squad player in file.");
    seen.add(playerId);
    if (!deviceId && !athleteId) continue;
    const old = merged.get(playerId);
    merged.set(playerId, { playerId, deviceId: deviceId || old?.deviceId || "", athleteId: athleteId || old?.athleteId });
  }
  return assignmentRows([...merged.values()], players);
}

export function deviceTemplate(players, items) {
  const quote = value => {
    const text = String(value ?? "");
    return '"' + (/^[\s\u0000-\u001f]*[=+@-]/.test(text) ? "'" : "") + text.replaceAll('"','""') + '"';
  };
  const byId = new Map(items.map(item => [item.playerId, item]));
  return ["playerId,player,deviceId,athleteId", ...players.map(p => {
    const row = byId.get(p.id);
    return [p.id, p.name, row?.deviceId, row?.athleteId].map(quote).join(",");
  })].join("\r\n") + "\r\n";
}

// Only normalized identifiers for one provider, team and verified Schedule activity.
// A default device alone is never evidence of attendance or historical identity.
export function reviewSessionDevices({ players, defaults, session, observations }) {
  if (!Array.isArray(observations) || !observations.length || observations.length > 500 ||
      observations.some(row => !row || typeof row !== "object" || Array.isArray(row) ||
        Object.keys(row).some(key => !["athleteId","deviceId"].includes(key))))
    throw new Error("Supply 1 to 500 device identity rows.");
  const regular = assignmentRows(defaults, players);
  const confirmed = assignmentRows(session, players);
  const people = new Map(regular.filter(r => r.athleteId).map(r => [r.athleteId, r.playerId]));
  const forSession = new Map(confirmed.filter(r => r.athleteId).map(r => [r.athleteId, r.playerId]));
  const devices = new Map(confirmed.filter(r => r.deviceId).map(r => [r.deviceId, r]));
  const used = new Map();
  const repeated = new Set(), seen = new Set();
  for (const { deviceId, athleteId } of observations) {
    for (const [kind, id] of [["device",deviceId], ["athlete",athleteId]]) {
      if (typeof id !== "string" || !id) continue;
      const key = kind + id.toLowerCase();
      if (seen.has(key)) repeated.add(key);
      seen.add(key);
    }
  }
  const results = observations.map(({ athleteId = "", deviceId = "" }, index) => {
    const hold = reason => ({ index, reason });
    if ((deviceId !== "" && !identifier(deviceId,64)) || (athleteId !== "" && !identifier(athleteId,96)))
      return hold("invalid-id");
    if (repeated.has("device" + deviceId.toLowerCase()) || repeated.has("athlete" + athleteId.toLowerCase()))
      return hold("duplicate");
    const match = devices.get(deviceId);
    const playerId = forSession.get(athleteId) || people.get(athleteId) || match?.playerId;
    if (!playerId) return hold("unmatched");
    const expected = confirmed.find(r => r.playerId === playerId);
    if ((match && match.playerId !== playerId) || (expected?.deviceId && deviceId && expected.deviceId !== deviceId) ||
        (athleteId && (expected?.athleteId || !people.has(athleteId)) && expected?.athleteId !== athleteId) ||
        (people.has(athleteId) && people.get(athleteId) !== playerId)) return hold("conflict");
    if (deviceId && !match && regular.some(r => r.deviceId.toLowerCase() === deviceId.toLowerCase() && r.playerId !== playerId))
      return hold("confirm-swap");
    used.set(playerId, (used.get(playerId) || 0) + 1);
    return { index, playerId };
  });
  return results.map((result, i) =>
    used.get(result.playerId) > 1
      ? { index: i, reason: "duplicate" } : result);
}
