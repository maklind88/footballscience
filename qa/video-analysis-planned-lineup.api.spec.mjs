import { test, expect } from "@playwright/test";
import { createWorkspaceModuleRuntimeController } from "../src/core/workspace-module-runtime-controller.mjs";
import { resolvePlannedStartingXi } from "../src/modules/video-analysis/services/plannedStartingXi.mjs";
import { plannedLineupForVideo } from "../src/modules/video-analysis/services/matchLineup.js";
import { setupFor, playerSelection } from "../src/modules/video-analysis/services/trainingSession.js";
import { matchSetupForSave } from "../src/modules/video-analysis/services/matchPeriods.js";

const date = "2026-05-31";
const event = { id: "game", date, type: "match" };
const players = Array.from({ length: 28 }, (_, i) => ({ id: "p" + i }));
const slots = ["gk", "lb", "lcb", "rcb", "rb", "lcm", "cm", "rcm", "lw", "st", "rw"];
const lineup = Object.fromEntries(slots.map((slot, i) => [slot, players[i].id]));
const deck = { infoSlides: [{ layout: "starting-xi", formation: "4-3-3", lineup }] };
const source = { date, eventId: event.id, schedule: { events: [event] }, profiles: { players },
  presentationState: { meetingDecks: { technical: { "2026-05-30": deck } } } };
const state = { players, canEdit: true, video: { id: "v" },
  match: { id: "m", match_date: date, event_type: "match", metadata: { scheduleEventId: event.id } } };

test("Planned starters use the right fixture, not another match's squad or an ambiguous day", () => {
  expect(resolvePlannedStartingXi(source)).toEqual(Object.values(lineup));
  expect(resolvePlannedStartingXi({ ...source, eventId: "elsewhere" })).toEqual([]);
  expect(resolvePlannedStartingXi({ ...source, eventId: "", schedule: { events: [event, { ...event, id: "cup" }] } })).toEqual([]);
  expect(resolvePlannedStartingXi({ ...source, presentationState: {
    decks: { [date]: { ...deck, matchEventId: "other" } },
  } })).toEqual([]);
  expect(resolvePlannedStartingXi({ ...source, presentationState: {
    decks: { [date]: { infoSlides: [{ layout: "match-squad", matchSquadPlayerIds: Object.values(lineup) }] } },
  } })).toEqual([]);
  expect(resolvePlannedStartingXi({ ...source, profiles: { archivedPlayers: [players[0]] } })).toEqual(Object.values(lineup).slice(1));
});

test("timing-only saves allow the planned XI; even a partial manual lineup takes precedence on reopen", () => {
  const plannedLineup = plannedLineupForVideo(state, { getStartingXi: () => Object.values(lineup) });
  const reopen = fields => ({
    ...state, plannedLineup,
    video: { id: "v", metadata: { matchSetup: { revision: 2, halvesConfigured: true, exercises: [], ...fields } } },
  });
  expect(playerSelection(reopen({})).bib).toBe("Starting XI");
  expect(setupFor({ ...reopen({}), plannedLineup: null }).groups).toEqual([]);
  const groups = [{ playerId: "p18", bib: "Starting XI" }];
  expect(setupFor(reopen({ groups })).groups).toEqual(groups);
  expect(playerSelection(reopen({ groups })).bib).toBe("");
});

test("only staff in the current scope can preview a lineup; timing writes do not save it", () => {
  let user = { id: "coach", teamId: "club" };
  let editable = true;
  const context = createWorkspaceModuleRuntimeController({
    getCurrentUser: () => user, canEditVideoAnalysis: () => editable,
    getStartingXiForVideo: (date, eventId) => resolvePlannedStartingXi({ ...source, date, eventId }),
  }).getVideoAnalysisContext();
  const plannedLineup = plannedLineupForVideo(state, context);
  const match = { ...state, plannedLineup };
  expect(playerSelection(match)).toMatchObject({ bib: "Starting XI", ids: [], multi: false });
  expect(matchSetupForSave(setupFor(match)).groups).toEqual([]);
  expect(setupFor({ ...match, video: { id: "other" } }).groups).toEqual([]);
  expect(setupFor({ ...match, canEdit: false }).groups).toEqual([]);
  expect(plannedLineupForVideo({ ...match, match: { ...state.match, event_type: "training" } }, context)).toBeNull();
  expect(plannedLineupForVideo({ ...state, players: players.slice(1) }, context)).toBeNull();
  editable = false;
  expect(plannedLineupForVideo(state, context)).toBeNull();
  editable = true;
  user.teamId = "another";
  expect(plannedLineupForVideo(state, context)).toBeNull();
});
