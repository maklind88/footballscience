import { getClipStartMs, playerLaneLabels, tagLaneLabels } from "../timeline/timeline.selectors.js";
import { videoAnalysisPhases } from "../constants/phases.js";
import { videoAnalysisSubPhases } from "../constants/subPhases.js";

const text = (item, name) => item.querySelector(`:scope > ${name}`)?.textContent.trim() || "";
const normalize = value => String(value || "").normalize("NFC").trim().toLowerCase();
const key = (start, end, code, players) => JSON.stringify([start, end, normalize(code), players.map(normalize).sort()]);

export const maxXmlBytes = 5 * 1024 * 1024;

function classify(code, field) {
  const name = normalize(code).replace(/\s+/g, " ");
  if (field === "subPhase") {
    const alias = name === "build up with gk" ? "build with gk" : /^throw[ -]ins?$/.test(name) ? "throw-ins" : name;
    const subPhase = videoAnalysisSubPhases.find(label => normalize(label) === alias);
    if (subPhase) return { code: subPhase, kind: "subPhase" };
  }
  const phase = field !== "tags" && videoAnalysisPhases.find(label => normalize(label) === name);
  return phase ? { code: phase, kind: "phase" } : { code, kind: "tag" };
}

export function parseEventXml(xml, win) {
  if (!xml || xml.length > maxXmlBytes || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("Choose a plain event XML file up to 5 MB.");
  const doc = new win.DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("Invalid XML.");
  const instances = doc.querySelectorAll("ALL_INSTANCES > instance");
  if (!instances.length) throw new Error("No Sportscode instances found.");
  if (instances.length > 10000) throw new Error("Preview supports up to 10,000 events.");
  const groups = new Set();
  const rows = Array.from(instances, item => {
    const labels = new Map();
    for (const label of item.querySelectorAll(":scope > label")) {
      const group = text(label, "group") || "Label";
      const value = text(label, "text");
      if (!value) continue;
      groups.add(group);
      if (groups.size > 200) throw new Error("Too many label groups.");
      if (!labels.has(group)) labels.set(group, new Set());
      labels.get(group).add(value);
    }
    return { code: text(item, "code"), start: text(item, "start"), end: text(item, "end"), labels };
  });
  return { rows, groups: [...groups] };
}

function asMs(value, scale) {
  if (!/^\d+(?:\.\d+)?$/.test(value)) return NaN;
  return Math.round(Number(value) * scale);
}

export function previewEventRows(rows, state, { field, group, scale }) {
  const known = new Set();
  for (const clip of state.clips || []) {
    const source = clip.video_id || clip.videoId;
    if (source && source !== state.video?.id) continue;
    const labels = clip.metadata?.sportscodePlayers;
    const players = group ? (Array.isArray(labels) ? labels : playerLaneLabels(clip)) : [];
    const original = clip.metadata?.sportscodeEvent;
    if (original) known.add(key(original.start, original.end, original.code, players));
    const codes = tagLaneLabels(clip);
    if (field === "phase") codes.push(clip.phase);
    if (field === "subPhase" && clip.metadata?.clipKind !== "tag") codes.push(clip.sub_phase || clip.subPhase);
    for (const code of codes) known.add(key(getClipStartMs(clip),Number(clip.endMs ?? clip.end_ms),code,players));
  }
  const limit = Number(state.video?.duration_ms || state.video?.durationMs || state.videoRef?.durationMs);
  const events = [], issues = [];
  let duplicates = 0;
  rows.forEach((row, index) => {
    const start = asMs(row.start, scale), end = asMs(row.end, scale);
    const players = [...(row.labels.get(group) || [])];
    const { code, kind } = classify(row.code, field);
    const issue = !code ? "Missing code"
      : code.length > 80 ? "Code exceeds 80 characters"
      : players.join(", ").length > 3990 ? "Player labels too long"
      : !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end <= start || end > 2147483647 ? "Invalid time range"
      : limit > 0 && end > limit ? "Outside video" : "";
    if (issue) { issues.push({ row: index+1, issue }); return; }
    const id = key(start,end,code,players);
    if (known.has(id) || (code !== row.code && known.has(key(start, end, row.code, players)))) {
      duplicates++;
      return;
    }
    known.add(id);
    events.push({ row: index+1, start, end, code: row.code, matchedCode: code, kind, players });
  });
  return { events, issues, duplicates };
}
