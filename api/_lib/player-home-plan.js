const { readAppStateRecord } = require("./app-state-records-database.js");
const { checkinWeekEnd } = require("./performance-checkins.js");
const { projectPitchBoard } = require("../../apps/player/server/idp-pitch-model.cjs");

const sessionKey = "football-session-planner-v3";
const periodizationKey = "football-periodization-v2";
const dimensions = /^(?:\d{1,3}(?:[.,]\d{1,2})?\s*(?:m|yds?)?|full (?:length|width))\s*[x×]\s*(?:\d{1,3}(?:[.,]\d{1,2})?\s*(?:m|yds?)?|full (?:length|width))$/i;
const object = value => !!value && typeof value === "object" && !Array.isArray(value);

// These are global snapshots. The caller verifies the player's membership in the owning squad first.
async function snapshot(read, key, field, teamEvent) {
  const result = await read(key);
  const entry = result?.entry;
  if (!result?.ok || !entry || entry.removed || entry.key !== key || entry.organizationId !== "global") return null;
  const state = JSON.parse(entry.value);
  return teamEvent(state) && object(state[field]) ? state : null;
}

function positiveInteger(value, max) {
  if (typeof value !== "number" && !(typeof value === "string" && /^\d+$/.test(value))) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 && number <= max ? number : null;
}

function option(value, catalog) {
  const text = typeof value === "string" ? value.trim().toLowerCase() : "";
  return catalog.find(label => text === label.toLowerCase()) || "";
}

function terms(input, catalog, delimiter) {
  const items = Array.isArray(input) ? input : typeof input === "string" ? input.split(delimiter) : [];
  return [...new Set(items.map(item => option(item, catalog)).filter(Boolean))];
}

// Presets use the existing curve/gate storage. Only these fixed drawing codes
// may cross the boundary. Discard free text, supplied preset fields and source IDs.
function playerPreset(item, { tacticalStrokeKind, agilityKind }) {
  const kind = item.type === "curve" ? tacticalStrokeKind(item) : agilityKind(item);
  return ["lofted", "cross", "hurdle", "ladder"].includes(kind) ? kind : null;
}

function playerBoard(block, helpers, budget) {
  const { getReadonlyTacticalView, teamEvent, getDefaultTacticalColor } = helpers;
  if (block.tacticalFrames != null && (!Array.isArray(block.tacticalFrames) || block.tacticalFrames.length > 8 ||
    block.tacticalFrames.some(frame => !teamEvent(frame) || !Array.isArray(frame.elements)))) return null;
  const source = getReadonlyTacticalView(block);
  const frames = source.tacticalFrames.length ? source.tacticalFrames : [{ elements: source.tacticalElements }];
  if (!budget.bytes || frames.some(frame => !Array.isArray(frame.elements) || frame.elements.length > 250)) return null;
  const ids = new Map();
  const tacticalFrames = [];
  for (const frame of frames) {
    const elements = [];
    for (const item of frame.elements) {
      if (!teamEvent(item) || (Array.isArray(item.points) && item.points.length > 200)) return null;
      if (item.type === "text") continue;
      const key = typeof item.id === "string" && item.id ? item.id : item;
      if (!ids.has(key)) ids.set(key, `element-${ids.size + 1}`);
      const number = typeof item.playerNumber === "string" || Number.isInteger(item.playerNumber)
        ? String(item.playerNumber).trim() : "";
      const preset = playerPreset(item, helpers);
      elements.push({
        ...item, id: ids.get(key), label: "", playerNumber: /^\d{1,2}$/.test(number) ? number : null,
        // Compact storage omits the base type's colour when it matches the default.
        color: preset ? item.color || getDefaultTacticalColor(item.type) : item.color,
        preset,
      });
    }
    tacticalFrames.push({ elements });
  }
  if (!tacticalFrames[0].elements.length) return null;
  const board = projectPitchBoard({ tacticalFrames, tacticalPitchMode: source.tacticalPitchMode });
  // Omit incomplete diagrams instead of showing a different drill.
  for (const [index, frame] of board.frames.entries()) {
    const sourceElements = tacticalFrames[index].elements;
    if (frame.elements.length !== sourceElements.length) return null;
    // Keep the shared IDP projection unchanged. Only session plans use preset codes.
    for (const [i, element] of frame.elements.entries()) {
      if (sourceElements[i].preset) element.preset = sourceElements[i].preset;
    }
  }
  const bytes = Buffer.byteLength(JSON.stringify(board));
  if (bytes > budget.bytes) return null;
  budget.bytes -= bytes;
  return board;
}

function playerBlocks(session, helpers, budget) {
  const { playerPlanBlockTitle, getSessionPlannerMedicalBlockRule, periodizationOptionLibrary: options } = helpers;
  const blocks = [];
  let slot = 0;
  for (const block of session.blocks) {
    const rule = getSessionPlannerMedicalBlockRule(block, slot + 1);
    if (rule.blockNumber) slot++;
    const title = playerPlanBlockTitle(block);
    if (!title) continue;
    const size = typeof block.pitchSize === "string" ? block.pitchSize.trim() : "";
    const board = playerBoard(block, helpers, budget);
    blocks.push({
      label: block.id === "game" || block.label === "Game" ? "Game" : rule.label,
      // Use the planner's original slot, including blocks omitted from the player view.
      participationMin: rule.min,
      title,
      minutes: positiveInteger(block.minutes, 1440),
      intensity: positiveInteger(block.intensity, 5),
      pitchSize: size.length <= 48 && dimensions.test(size) ? size : option(size, options.pitchSize),
      phases: terms(block.phase, options.matchPhases, /[,;|/\n]/),
      subPhases: terms(block.subPhase, options.subPhases, /[,;|/\n]/),
      principles: terms(block.principles, options.teamPrinciples, /[|\n]/),
      ...(board ? { board } : {}),
    });
  }
  return blocks;
}

function projectPlans(shared, periodization, activities, helpers) {
  const { createPeriodizationStateAdapter, periodizationOptionLibrary: options, teamEvent } = helpers;
  const events = activities.filter(teamEvent);
  const adapter = createPeriodizationStateAdapter({
    getAllScheduleEvents: () => events,
    getScheduleEventsForDate: date => events.filter(event => event.date === date),
  });
  const plans = new Map();
  const budget = { bytes: 512 * 1024 };
  for (const { event, session } of shared) {
    const { date, id } = event;
    const saved = periodization.days[date] === undefined ? {} : periodization.days[date];
    if (!teamEvent(saved) || (saved.date !== undefined && saved.date !== date) || adapter.isPeriodizationOffDay(saved)) continue;
    const blocks = playerBlocks(session, helpers, budget);
    if (!blocks.length) continue;
    // Match-day offsets follow Staff's calendar. Do not invent unsaved load or pitch defaults.
    const day = adapter.getPeriodizationDay(date, periodization);
    plans.set(id, {
      matchDay: option(day.matchDay, options.matchDay),
      physicalLoad: option(saved.physicalLoad, options.physicalLoad),
      pitchSize: option(saved.pitchSize, options.pitchSize),
      phases: terms(day.matchPhases, options.matchPhases),
      subPhases: terms(day.subPhases, options.subPhases),
      principles: terms(day.teamPrinciples, options.teamPrinciples),
      blocks,
    });
  }
  return plans;
}

async function loadPlanHelpers() {
  const [calendar, labels, renderer, strokes, agility, tactical] = await Promise.all([
    import("../../src/modules/periodization/periodization-state.mjs"),
    import("../../src/modules/session-planner/session-planner-medical-block-rules.mjs"),
    import("../../src/modules/session-planner/session-planner-readonly-playback-renderer.mjs"),
    import("../../src/modules/session-planner/session-planner-tactical-strokes.mjs"),
    import("../../src/modules/session-planner/session-planner-tactical-agility.mjs"),
    import("../../src/modules/session-planner/session-planner-tactical-helpers.mjs"),
  ]);
  const { getDefaultTacticalColor } = tactical.createSessionPlannerTacticalHelpers();
  return { ...calendar, ...labels, ...renderer, getDefaultTacticalColor,
    tacticalStrokeKind: strokes.tacticalStrokeKind, agilityKind: agility.agilityKind };
}

// Use the same field and diagram projection for a single private plan without
// querying the team's calendar, periodization or training snapshots.
async function projectPrivatePlan({ event, session, day }) {
  const sharing = await import("../../src/modules/session-planner/session-player-sharing.mjs");
  if (sharing.eligiblePlayerPlanEvent([event], event.date) !== event || !sharing.hasShareableExercises(session)
    || sharing.playerPlanShareFields(session, event.date).sharedActivityId !== event.id || day?.date !== event.date) return null;
  const plans = projectPlans([{ event, session }], { days: { [event.date]: day } }, [event],
    { ...await loadPlanHelpers(), ...sharing });
  return plans.get(event.id);
}

async function readPlayerHomePlans({ week, activities }, { readRecord = readAppStateRecord } = {}) {
  if (!checkinWeekEnd(week) || !Array.isArray(activities) || !activities.length) return new Map();
  try {
    const sharing = await import("../../src/modules/session-planner/session-player-sharing.mjs");
    const { eligiblePlayerPlanEvent, teamEvent, hasShareableExercises, playerPlanShareFields } = sharing;
    const start = Date.parse(week);
    const eligible = Array.from({ length: 7 }, (_, i) =>
      eligiblePlayerPlanEvent(activities, new Date(start + i * 86400000).toISOString().slice(0, 10))).filter(Boolean);
    if (!eligible.length) return new Map();
    const planner = await snapshot(readRecord, sessionKey, "sessions", teamEvent);
    if (!planner) return new Map();
    const shared = eligible.map(event => ({ event, session: planner.sessions[event.date] }))
      .filter(({ event, session }) => hasShareableExercises(session) &&
        playerPlanShareFields(session, event.date).sharedActivityId === event.id);
    if (!shared.length) return new Map();
    const [periodization, helpers] = await Promise.all([
      snapshot(readRecord, periodizationKey, "days", teamEvent), loadPlanHelpers(),
    ]);
    if (!periodization) return new Map();
    return projectPlans(shared, periodization, activities, { ...helpers, ...sharing });
  } catch {
    // Schedule and check-ins continue working when plan data is unavailable.
    return new Map();
  }
}

module.exports = { readPlayerHomePlans, projectPrivatePlan };
