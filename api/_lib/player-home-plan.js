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

function privatePracticeBlocks(session, helpers, budget) {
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

function projectGoalkeeperBlocks(session, sharing, subPhaseChoices) {
  if (!subPhaseChoices || session.playerPlanFieldsVersion !== sharing.playerPlanFieldsVersion) return [];
  return sharing.goalkeeperExercises(session).map(block => ({
    subPhases: terms(block.subPhase, subPhaseChoices, "|"),
    objective: exerciseText(block.objective),
    why: exerciseText(block.why),
    organization: exerciseText(block.setup),
    material: exerciseText(block.equipment),
  })).filter(block => block.subPhases.length || block.objective || block.why || block.organization || block.material);
}

// A shared Team plan never enters the private practice diagram renderer.
// Select each field explicitly so additions to Staff blocks remain private.
function projectTeamPlans(shared, periodization, calendar, sharing, keeperSubPhases) {
  const { periodizationOptionLibrary: options, createPeriodizationStateAdapter } = calendar;
  const { isPeriodizationOffDay } = createPeriodizationStateAdapter();
  const plans = new Map();
  for (const { event, session } of shared) {
    const { date, id } = event;
    const saved = periodization.days[date] === undefined ? {} : periodization.days[date];
    if (!sharing.teamEvent(saved) || (saved.date !== undefined && saved.date !== date) || isPeriodizationOffDay(saved)) continue;
    const allowText = sharing.canShareTeamText(session);
    const blocks = session.blocks.filter(sharing.playerPlanBlockTitle).map(block => ({
      subPhases: terms(block.subPhase, options.subPhases, /[,;|/\n]/),
      objective: allowText ? exerciseText(block.objective) : "",
      why: allowText ? exerciseText(block.why) : "",
      organization: allowText ? exerciseText(block.organization) : "",
      material: allowText ? exerciseText(block.material) : "",
    }));
    if (!blocks.length) continue;
    const goalkeeperBlocks = projectGoalkeeperBlocks(session, sharing, keeperSubPhases);
    plans.set(id, {
      physicalLoad: option(saved.physicalLoad, options.physicalLoad),
      pitchSize: option(saved.pitchSize, options.pitchSize),
      subPhases: terms(saved.subPhases, options.subPhases, "|"),
      blocks,
      ...(goalkeeperBlocks.length ? { goalkeeperBlocks } : {}),
    });
  }
  return plans;
}

function exerciseText(value) {
  if (typeof value !== "string" || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) return "";
  return value.trim().slice(0, 4000);
}

async function loadPrivatePracticeHelpers() {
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

// The separate test account uses a synthetic practice with its own diagrams.
// It never reads team sessions or periodization snapshots.
async function projectPrivatePlan({ event, session, day }) {
  if (event?.test !== true) return null;
  const sharing = await import("../../src/modules/session-planner/session-player-sharing.mjs");
  if (sharing.eligiblePlayerPlanEvent([event], event.date) !== event || !sharing.hasShareableExercises(session)
    || sharing.playerPlanShareFields(session, event.date).sharedActivityId !== event.id || day?.date !== event.date) return null;
  const helpers = { ...await loadPrivatePracticeHelpers(), ...sharing };
  const { createPeriodizationStateAdapter, periodizationOptionLibrary: options } = helpers;
  const adapter = createPeriodizationStateAdapter({
    getAllScheduleEvents: () => [event], getScheduleEventsForDate: date => event.date === date ? [event] : [],
  });
  if (!sharing.teamEvent(day) || adapter.isPeriodizationOffDay(day)) return null;
  const focus = adapter.getPeriodizationDay(event.date, { days: { [event.date]: day } });
  return {
    matchDay: option(focus.matchDay, options.matchDay),
    physicalLoad: option(day.physicalLoad, options.physicalLoad),
    pitchSize: option(day.pitchSize, options.pitchSize),
    phases: terms(focus.matchPhases, options.matchPhases),
    subPhases: terms(focus.subPhases, options.subPhases),
    principles: terms(focus.teamPrinciples, options.teamPrinciples),
    blocks: privatePracticeBlocks(session, helpers, { bytes: 512 * 1024 }),
  };
}

async function readPlayerHomePlans({ week, activities, goalkeeper = false }, { readRecord = readAppStateRecord } = {}) {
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
    const [periodization, calendar, keeper] = await Promise.all([
      snapshot(readRecord, periodizationKey, "days", teamEvent),
      import("../../src/modules/periodization/periodization-state.mjs"),
      goalkeeper === true ? import("../../src/modules/session-planner/session-goalkeeper-focus.mjs") : null,
    ]);
    if (!periodization) return new Map();
    const keeperSubPhases = keeper?.goalkeeperFocusFields.find(field => field.key === "subPhase")?.choices;
    return projectTeamPlans(shared, periodization, calendar, sharing, keeperSubPhases);
  } catch {
    // Schedule and check-ins continue working when plan data is unavailable.
    return new Map();
  }
}

module.exports = { readPlayerHomePlans, projectPrivatePlan };
