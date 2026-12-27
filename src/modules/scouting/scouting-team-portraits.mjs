import { availability, pages } from "./scouting-team-portrait-index.mjs";

const mask = atob(availability);
const requests = new Map();

// The suffix is only a routing hint. Compare the complete identity in its
// page, including the source row and the two country fields, before use.
function address(id) {
  const offset = Number(/--(\d+)$/.exec(id)?.[1]) - 1;
  if (!(offset >= 0 && offset < mask.length * 8)) return null;
  if (!(mask.charCodeAt(offset >> 3) & (1 << (offset % 8)))) return null;
  const page = pages[Math.floor(offset / 128)];
  return page ? { page, offset } : null;
}

export function teamPortraitLookup(record, id) {
  if (!address(id) || !record[2] || record[2] !== record[3] || /courage/i.test(record[2])) return null;
  return { lookup: JSON.stringify([id, record[1], record[2], record[4], record[5],
    String(record[7] || ""), record[10] || "", record[11] || ""]) };
}

async function fetchPage(page) {
  const response = await fetch("/assets/scouting/portraits/teams/index/" + page + ".json", {
    mode: "same-origin", cache: "force-cache",
  });
  if (!response.ok) throw new Error("Portrait index unavailable");
  return response.json();
}

function readPage(page) {
  if (!requests.has(page)) {
    // Reuse simultaneous lookups and bound memory on long browsing sessions.
    if (requests.size >= 24) requests.delete(requests.keys().next().value);
    const pending = fetchPage(page).catch(() => {
      if (requests.get(page) === pending) requests.delete(page);
      return null;
    });
    requests.set(page, pending);
  }
  return requests.get(page);
}

export async function resolveTeamPortrait(lookup, load = readPage) {
  try {
    const fields = JSON.parse(lookup);
    const slot = address(fields[0]);
    if (!slot) return null;
    const catalog = await load(slot.page);
    const entry = catalog?.[slot.offset];
    if (!Array.isArray(entry) || JSON.stringify(entry[0]) !== lookup) return null;
    const [, token, provider, source] = entry;
    if (!/^[0-9a-f]{20}$/.test(token) || !provider || new URL(source).protocol !== "https:") return null;
    return { file: "teams/" + token + ".webp", provider, source };
  } catch {
    return null;
  }
}
