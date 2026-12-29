import { academyEntry, isGuest, validDate } from "./academy-state.mjs";

const key = value => String(value || "").normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ");
const cellTime = /^([01]\d|2[0-3]):[0-5]\d$/;

function parseHeader(raw) {
  if (!raw) return null;
  if (cellTime.test(raw)) return { time: raw, label: "Training" };
  if (/^(off|match|away|home opener|first team away @ img)$/i.test(raw)) return { time: "", label: raw };
  if (/^(\d{2}:\d{2}|TBD) \(GAME\)$/i.test(raw)) return { time: "", label: raw };
  throw new Error("Use 24-hour training times (HH:mm), OFF, MATCH or empty cells.");
}

function parseDecision(value) {
  if (!value) return null;
  if (/^(x|scheduled)$/i.test(value)) return academyEntry("scheduled");
  if (/^available$/i.test(value)) return academyEntry("available");
  if (/^(not set|unknown)$/i.test(value)) return academyEntry("unknown");
  return academyEntry("unavailable", /^((not )?available|unavailable)$/i.test(value) ? "" : value);
}

function parseTable(text) {
  if (typeof text !== "string" || text.length > 200000) throw new Error("Paste one schedule at a time.");
  const rows = text.replace(/\r\n?/g,"\n").split("\n").filter(row => row.trim())
    .map(row => row.split("\t").map(value => value.trim()));
  const [header, times, ...lines] = rows;
  const dates = header?.slice(1) || [];
  if (key(header?.[0]) !== "player" || key(times?.[0]) !== "training time" || !dates.length || !lines.length) {
    throw new Error("Start with Player and Training time rows followed by the players. Use tabs between columns.");
  }
  if (dates.length > 366 || lines.length > 80 || lines.length * dates.length > 10000 ||
    dates.some((date,i) => !validDate(date) || (i > 0 && dates[i-1] >= date))) {
    throw new Error("Use increasing, unique YYYY-MM-DD dates, up to one year and 80 players.");
  }
  if (rows.some(row => row.length > header.length)) throw new Error("A row has more columns than the date header.");
  const calendar = {};
  for (const [i, date] of dates.entries()) {
    const info = parseHeader(times[i+1]);
    if (info) calendar[date] = info;
  }
  return { dates, calendar, lines };
}

function matchGuest(name, state) {
  const matches = state.players.filter(p => key(p.name) === key(name));
  const archived = state.archivedPlayers?.some(p => key(p.name) === key(name));
  if (archived || matches.length > 1 || (matches.length && !isGuest(matches[0]))) {
    throw new Error("Check " + name + " in Squad Room. Only a unique, active training guest can be linked.");
  }
  if (!matches.length && state.changeLog?.some(c => key(c.playerName) === key(name) &&
      ["player-removed","player-deleted","player-archived","roster-archived"].includes(c.type))) {
    throw new Error("Review the previous profile for " + name + " in Squad Room.");
  }
  return matches[0];
}

function readDates(dates, values, liveDays, existing) {
  const result = {};
  for (const [i,date] of dates.entries()) {
    const value = parseDecision(values[i]);
    if (!value) continue;
    if (value.status === "scheduled" && !liveDays[date]?.training) {
      throw new Error("Schedule has no training on " + date + ". Check the date before importing.");
    }
    const prior = existing?.[date];
    if (prior && (prior.status !== value.status || prior.reason !== value.reason)) {
      throw new Error("Existing availability differs on " + date + ". Review in Week before importing.");
    }
    if (!prior) result[date] = value;
  }
  return result;
}

// The preview never allocates IDs or mutates Squad. Blank cells preserve previous coaching decisions.
export function planAcademyImport(text, state, liveDays) {
  const { dates, calendar, lines } = parseTable(text);
  const names = new Set();
  const rows = lines.map(([name, ...values]) => {
    if (!name || name.length > 100 || /^[=+@-]/.test(name) || names.has(key(name))) {
      throw new Error("Use a unique full name on each player row.");
    }
    names.add(key(name));
    const guest = matchGuest(name, state);
    const existing = guest && state.academy?.members.find(m => m.playerId === guest.id);
    const days = readDates(dates, values, liveDays, existing?.days);
    return { name, playerId: guest?.id || "", days };
  });
  const scheduled = rows.flatMap(r => Object.values(r.days)).filter(d => d.status === "scheduled").length;
  const matched = rows.filter(r => r.playerId).length;
  const message = [
    dates[0] + " – " + dates.at(-1),
    rows.length + " players · " + matched + " matched · " + (rows.length - matched) + " new · " + scheduled + " new scheduled",
    ...rows.map(row => row.name + (row.playerId ? " · Use training guest" : " · New academy profile")),
  ].join("\n");
  return { rows, calendar, first: dates[0], message };
}
