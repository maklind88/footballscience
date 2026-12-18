import { getClipStartMs, getClipEndMs, playerLaneLabels, tagLaneLabels } from "../timeline/timeline.selectors.js";

const text = (item, name) => item.querySelector(`:scope > ${name}`)?.textContent.trim() || "";
const normalize = value => String(value || "").normalize("NFC").trim().toLowerCase();
const key = (start, end, code, players) => JSON.stringify([start, end, normalize(code), players.map(normalize).sort()]);

export const maxXmlBytes = 5 * 1024 * 1024;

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
    const codes = field === "tags" ? tagLaneLabels(clip)
      : field === "phase" ? [clip.phase] : [clip.sub_phase || clip.subPhase];
    for (const code of codes) known.add(key(getClipStartMs(clip),getClipEndMs(clip),code,group ? playerLaneLabels(clip) : []));
  }
  const limit = Number(state.video?.duration_ms || state.video?.durationMs || state.videoRef?.durationMs);
  const events = [], issues = [];
  let duplicates = 0;
  rows.forEach((row, index) => {
    const start = asMs(row.start, scale), end = asMs(row.end, scale);
    const players = [...(row.labels.get(group) || [])];
    const code = row.code;
    const issue = !code ? "Missing code"
      : !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end <= start ? "Invalid time range"
      : limit > 0 && end > limit ? "Outside video" : "";
    if (issue) { issues.push({ row: index+1, issue }); return; }
    const id = key(start,end,code,players);
    if (known.has(id)) { duplicates++; return; }
    known.add(id);
    events.push({ start, end, code, players });
  });
  return { events, issues, duplicates };
}
