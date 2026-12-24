import { applyLinks, verifiedLinks } from "./performance-source-links.mjs";

// Version 1 · canonical interchange for manual, file and integration inputs.
export const protocols = Object.freeze({
  cmj: ["CMJ", "cm", 120],
  sprint10: ["10 m sprint", "s", 30],
  sprint30: ["30 m sprint", "s", 60],
  strength: ["Strength", "kg", 1000],
  force: ["Peak force", "N", 25000],
  aerobic: ["Aerobic test", "m", 50000],
  asymmetry: ["Asymmetry", "%", 100],
});
const gps = [
  "distanceM",
  "distanceKm",
  "gpsMinutes",
  "hmlM",
  "hsrM",
  "sprintM",
  "maxKmh",
  "maxMs",
  "accelerations",
  "decelerations",
  "zoneSet",
];
export const sources = Object.freeze({
  test: { name: "Physical test", fields: ["test", "protocol", "side", "value", "unit", "trial2", "trial3", "selection"] },
  exposure: { name: "Participation", fields: ["activityId", "minutes"] },
  drill: {
    name: "Drill interval",
    fields: ["activityId", "exerciseId", "blockId", "intervalId", "startSec", "endSec", ...gps],
  },
  gps: { name: "GPS session", fields: ["activityId", ...gps] },
});
export const columns = (kind) => ["date", "playerId", ...sources[kind].fields];
export const staged = (kind) => kind === "gps" || kind === "drill";
export const batchLimit = 500;
const blank = (v) => v == null || v === "";

function text(value, label, limit = 193) {
  if (typeof value !== "string" || !value.trim() || value.length > limit || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error("Check " + label);
  }
  return value.trim();
}

function number(value, label, max, integer = false) {
  const raw = String(value ?? "").trim();
  const n = Number(raw.replace(",", "."));
  if (!/^\d{1,7}(?:[.,]\d{1,6})?$/.test(raw) || n > max || (integer && !Number.isSafeInteger(n)))
    throw new Error("Check " + label);
  return n;
}

function readGPS(row) {
  const metrics = {};
  for (const [key, field, factor, max] of [
    ["distance", "distanceM", 1, 100000],
    ["distance", "distanceKm", 1000, 100000],
    ["gpsMinutes", "gpsMinutes", 1, 1440],
    ["hml", "hmlM", 1, 100000],
    ["hsr", "hsrM", 1, 100000],
    ["sprint", "sprintM", 1, 100000],
    ["maxSpeed", "maxMs", 3.6, 100],
    ["maxSpeed", "maxKmh", 1, 100],
    ["accelerations", "accelerations", 1, 100000],
    ["decelerations", "decelerations", 1, 100000],
  ]) {
    if (blank(row[field])) continue;
    if (Object.hasOwn(metrics, key)) throw new Error("Choose only one unit for " + key);
    metrics[key] = Math.round(number(row[field], field, max / factor, key.endsWith("ations")) * factor * 1000) / 1000;
  }
  if (!Number.isFinite(metrics.distance)) throw new Error("Distance needs a value and a unit");
  if (metrics.gpsMinutes === 0 && metrics.distance > 0) throw new Error("Positive distance with zero GPS time");
  if (metrics.hsr > metrics.distance || metrics.sprint > metrics.distance || metrics.hml > metrics.distance)
    throw new Error("Check distances against total");
  return { metrics, zoneSet: blank(row.zoneSet) ? null : text(row.zoneSet, "zone reference", 80) };
}

export function blockVersion(block) {
  const minutes = Number(block?.minutes);
  const version = block?.updatedAt ?? block?.revision;
  return {
    minutes: Number.isFinite(minutes) && minutes > 0 ? minutes : null,
    revision: typeof version === "string" || Number.isSafeInteger(version) ? String(version).slice(0, 80) : null,
  };
}

export function matchingBlock({ activities, blocks }, r) {
  const event = activities.get(r.activityId);
  if (!event || event.date !== r.date || event.type === "match") return null;
  const candidates = blocks.filter((b) => b.date === r.date && b.blockId === r.blockId);
  const [block] = candidates;
  if (candidates.length !== 1 || block.exerciseId !== r.exerciseId) return null;
  // Respect an explicit planner link. A date on its own cannot resolve a double session.
  if (block.linkedActivityId) {
    if (block.linkedActivityId !== r.activityId) return null;
  } else if ([...activities.values()].filter((a) => a.date === r.date && a.type !== "match").length !== 1) return null;
  const version = blockVersion(block);
  if (r.blockVersion && (version.revision !== r.blockVersion.revision || version.minutes !== r.blockVersion.minutes))
    return null;
  return block;
}

function record(kind, raw, scope) {
  const playerId = text(raw.playerId, "Squad ID");
  const date = text(raw.date, "date", 10);
  if (!scope.players.has(playerId)) throw new Error("Player outside selected squad");
  if (!scope.dates.has(date)) throw new Error("Date outside selected week");
  if (date > scope.today) throw new Error("Result in the future");
  const item = { playerId, date };
  if (kind === "test") {
    const test = text(raw.test, "test");
    if (!Object.hasOwn(protocols, test)) throw new Error("Unknown test");
    const [, unit, max] = protocols[test];
    if (raw.unit !== unit) throw new Error("Expected " + unit);
    const protocol = text(raw.protocol, "protocol and device", 80);
    const side = raw.side || "both";
    if (!["both", "left", "right"].includes(side)) throw new Error("Check side");
    if (!blank(raw.trial3) && blank(raw.trial2)) throw new Error("Enter the second trial first");
    const values = [raw.value, ...[raw.trial2, raw.trial3].filter((v) => !blank(v))].map((v) => number(v, "result", max));
    if (values.includes(0) && test !== "asymmetry") throw new Error("Expected a positive result");
    const selection = values.length === 1 ? "single" : raw.selection;
    if (values.length > 1 && !["mean", "best"].includes(selection)) throw new Error("Choose mean or best");
    if (selection === "best" && test === "asymmetry") throw new Error("Use a single result or mean for asymmetry");
    const value =
      selection === "mean"
        ? Math.round((values.reduce((s, v) => s + v, 0) * 1000) / values.length) / 1000
        : test.startsWith("sprint")
          ? Math.min(...values)
          : Math.max(...values);
    return { ...item, test, protocol, side, value, unit, selection, trials: values };
  }
  const activityId = text(raw.activityId, "Schedule ID");
  const event = scope.activities.get(activityId);
  if (!event || event.date !== date) throw new Error("Activity does not match Schedule");
  if (kind === "exposure") return { ...item, activityId, minutes: number(raw.minutes, "actual minutes", 1440) };
  const result = { ...item, activityId, ...readGPS(raw) };
  if (kind === "gps") return result;
  if (event.type === "match") throw new Error("Choose a training session");
  const exerciseId = text(raw.exerciseId, "exercise ID");
  const blockId = text(raw.blockId, "Session Planner block ID");
  const block = matchingBlock(scope, { date, activityId, exerciseId, blockId });
  if (!block) throw new Error("Check the block, exercise and activity link in Session Planner");
  const startSec = number(raw.startSec, "start", 86400, true);
  const endSec = number(raw.endSec, "end", 86400, true);
  if (endSec <= startSec) throw new Error("Check interval endpoints");
  if (result.metrics.gpsMinutes * 60 > endSec - startSec + 1) throw new Error("GPS time exceeds interval");
  const intervalId = blank(raw.intervalId) ? null : text(raw.intervalId, "interval ID", 80);
  return {
    ...result,
    exerciseId,
    blockId,
    ...(intervalId ? { intervalId } : {}),
    startSec,
    endSec,
    blockVersion: blockVersion(block),
  };
}

export const entryIdentity = (r) =>
  JSON.stringify(
    r.test
      ? [r.playerId, r.date, r.test, r.protocol, r.side]
      : [r.playerId, r.date, r.activityId, r.blockId ?? "", ...(r.intervalId ? [r.intervalId] : [])],
  );
export const overlaps = (a, b) =>
  a.playerId === b.playerId && a.activityId === b.activityId && a.startSec < b.endSec && b.startSec < a.endSec;

function delimited(input) {
  const first = input.split(/\r?\n/, 1)[0];
  const sep = first.includes("\t") ? "\t" : first.includes(";") ? ";" : ",";
  const lines = [];
  let cell = "",
    row = [],
    quoted = false,
    closed = false;
  for (let i = 0; i <= input.length; i++) {
    const c = input[i] ?? "\n";
    if (quoted) {
      if (c === '"' && input[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
        closed = true;
      } else cell += c;
    } else if (c === sep || c === "\n" || c === "\r") {
      row.push(cell.trim());
      if (row.length > 30) throw new Error("Too many columns");
      cell = "";
      closed = false;
      if (c !== sep) {
        if (row.some(Boolean)) lines.push(row);
        row = [];
        if (lines.length > batchLimit + 1) throw new Error("Split this file into smaller batches");
      }
    } else if (closed || (cell && c === '"')) throw new Error("Invalid quotes");
    else if (c === '"') quoted = true;
    else cell += c;
  }
  if (quoted) throw new Error("Unclosed quote");
  const [headers = [], ...rows] = lines;
  if (new Set(headers).size !== headers.length) throw new Error("Repeated column");
  return rows.map((values) => {
    if (values.length !== headers.length) throw new Error("Column count differs from header");
    return Object.fromEntries(headers.map((name, index) => [name, values[index]]));
  });
}

export function decodeSource(raw) {
  if (typeof raw !== "string" || !raw.trim() || raw.includes("\0") || new TextEncoder().encode(raw).length > 160000) {
    throw new Error("Choose a non-empty UTF-8 source up to 160 kB");
  }
  const input = raw.replace(/^\uFEFF/, "");
  const rows = input.trimStart().startsWith("[") ? JSON.parse(input) : delimited(input);
  if (!Array.isArray(rows) || !rows.length || rows.length > batchLimit) throw new Error("Supply 1 to 500 rows");
  if (rows.some((r) => !r || typeof r !== "object" || Array.isArray(r))) throw new Error("Expected row objects");
  const headers = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  if (headers.length > 30) throw new Error("Too many columns");
  headers.forEach((h) => text(h, "header", 100));
  return { headers, rows };
}

export function inspectBatch(kind, raw, scope, mapping = {}, saved = [], links = []) {
  if (!Object.hasOwn(sources, kind)) throw new Error("Unknown record type");
  const { headers, rows } = decodeSource(raw);
  if (
    !mapping ||
    typeof mapping !== "object" ||
    Array.isArray(mapping) ||
    Object.keys(mapping).some((h) => !headers.includes(h))
  ) {
    throw new Error("Invalid field mapping");
  }
  const field = (name) => (Object.hasOwn(mapping, name) ? mapping[name] : name);
  const allowed = columns(kind);
  if (headers.some((h) => !allowed.includes(field(h)))) throw new Error("Check column names and units");
  if (new Set(headers.map(field)).size !== headers.length) throw new Error("Two columns use the same field");
  const lookup = verifiedLinks(kind, rows, mapping, scope, links);
  const seen = new Map(),
    issues = [],
    items = [];
  rows.forEach((row, index) => {
    try {
      const mapped = Object.entries(row).map(([k, v]) => [field(k), v]);
      if (mapped.some(([, v]) => v != null && !["string", "number"].includes(typeof v)))
        throw new Error("Check field values");
      const item = record(kind, applyLinks(Object.fromEntries(mapped), lookup), scope);
      const key = entryIdentity(item);
      if (seen.has(key)) throw new Error("Duplicate of row " + seen.get(key));
      if (kind === "drill" && items.some((r) => overlaps(r, item))) throw new Error("Overlapping intervals");
      seen.set(key, index + 1);
      items.push({ ...item, row: index + 1 });
    } catch (error) {
      issues.push({ row: index + 1, message: error.message });
    }
  });
  if (kind === "drill") {
    const unchanged = saved.filter((r) => !seen.has(entryIdentity(r)));
    for (const item of items)
      if (unchanged.some((r) => overlaps(r, item))) issues.push({ row: item.row, message: "Overlaps a saved interval" });
  }
  return { items, issues, count: rows.length };
}
