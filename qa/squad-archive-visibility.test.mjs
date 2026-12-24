import assert from "node:assert/strict";
import test from "node:test";
import { createArchivedPlayerVisibility } from "../src/modules/squad/archived-player-visibility.mjs";
import { createIdpStore } from "../src/modules/idp/idp-state.mjs";
import { createIdpActions } from "../src/modules/idp/idp-actions.mjs";
import { visibleTransferPlans } from "../transfer-room-runtime.js";
import { activateTransferRoomScenario } from "../transfer-room-state.js";
import { visibleAnalysisState } from "../src/modules/video-analysis/services/squadVisibility.mjs";
import { createPlayerProfileChangeHistory } from "../src/modules/squad/player-profile-change-history.mjs";
import { renderLeaderboardActivity } from "../src/modules/leaderboard/leaderboard-components.mjs";
import { getLeaderboardRankedStandings } from "../src/modules/leaderboard/leaderboard-selectors.mjs";
import { createSquadImportPlanner } from "../src/modules/squad/squad-import-planner.mjs";
import { noticeRows } from "../src/modules/home/home-notice-rows.mjs";

const player = { id: "p", name: "Former Player", number: "7", medicalPlayerId: "med-p" };
const other = { id: "q", name: "Current Player", number: "7" };
const archived = { archivedPlayers: [player], players: [other] };
const active = { archivedPlayers: [], players: [other, player] };

test("match linked and legacy records without conflating shirt numbers or namesakes", () => {
  const hidden = createArchivedPlayerVisibility(archived);
  for (const hit of ["p", "med-p", { profileId: "p" }, { player_id: "p" }, { name: " Former  PLAYER " }]) assert.ok(hidden(hit));
  for (const miss of ["q", "7", undefined, { name: player.name, number: "14" }, { id: "q", name: player.name }]) assert.ok(!hidden(miss));
  const sameName = createArchivedPlayerVisibility({ ...archived, players: [{ ...other, name: player.name }] });
  assert.ok(!sameName({ name: player.name }));
  assert.ok(sameName(player));
  assert.ok(!createArchivedPlayerVisibility(active)(player));
});

test("a cached IDP detail, late responses, deep links and extra database profiles cannot reopen an archive", async () => {
  let squad = active;
  const profile = { playerId: player.id, playerName: player.name };
  const store = createIdpStore();
  let reads = 0;
  let resolve;
  const api = {
    loadDashboard: async () => ({ players: [{ profile }] }),
    loadPlayer: async () => { reads++; return new Promise(done => { resolve = done; }); },
  };
  const actions = createIdpActions({ store, api, context: { getPlayerProfilesState: () => squad } });
  actions.syncRoster();
  await actions.loadDashboard();
  const pending = actions.selectPlayer(player.id);
  squad = archived;
  actions.syncRoster();
  resolve({ profile });
  await pending;
  await actions.loadDashboard();
  await actions.selectPlayer(player.id);
  assert.equal(reads, 1);
  assert.equal(store.getState().playerDetail, null);
  assert.deepEqual(store.getState().dashboardPlayers.map(item => item.profile.playerId), ["q"]);
  squad = active;
  assert.ok(actions.syncRoster());
  await actions.loadDashboard();
  assert.equal(store.getState().dashboardPlayers.length, 2);
});

test("hidden point history, saved salaries, plans and video tags return with their original records", () => {
  const award = { playerId: "p", playerName: player.name, points: 8 };
  const data = { roster: active.players, standings: [award], events: [{ id: "e", awards: [award] }] };
  const context = { getPlayerProfilesState: () => archived };
  assert.equal(getLeaderboardRankedStandings(data, context).length, 0);
  assert.ok(!renderLeaderboardActivity(data, context).includes(player.name));
  context.getPlayerProfilesState = () => active;
  assert.ok(renderLeaderboardActivity(data, context).includes(player.name));
  assert.equal(getLeaderboardRankedStandings(data, context)[0].points, 8);
  const squadPlans = { p: { playerId: "p", salary: 800 }, q: { playerId: "q" } };
  const state = { squadPlans, scenarios: [{ squadPlans }], auditEvents: [award] };
  const display = visibleTransferPlans(state, archived);
  assert.deepEqual(Object.keys(display.squadPlans), ["q"]);
  assert.ok(!display.scenarios[0].squadPlans.p && !display.auditEvents.length);
  assert.equal(visibleTransferPlans(state, active).squadPlans.p.salary, 800);
  const old = { id: "old", squadPlans: { p: { salary: 250 }, q: { salary: 500 } }, targetPlans: {} };
  const plans = { ...state, settings: {}, scenarios: [old] };
  activateTransferRoomScenario(plans, "old", createArchivedPlayerVisibility(archived));
  assert.equal(plans.squadPlans.p.salary, 800);
  assert.equal(plans.squadPlans.q.salary, 500);
  assert.equal(old.squadPlans.p.salary, 250);
  const clips = [{ id: "c", players: [{ player_id: "p", player_label: player.name }, other],
    labels: [{ label_type: "player", label_value: "p", label_text: player.name }] }];
  const video = { clips, presentation: { sourceClips: clips }, clipLibrary: { browse: { clips } } };
  assert.ok(!JSON.stringify(visibleAnalysisState(video, createArchivedPlayerVisibility(archived))).includes(player.name));
  assert.deepEqual(visibleAnalysisState(video, null).clips[0].players.length, 2);
  assert.equal(video.clips[0].labels.length, 1);
});

test("archived history outlives the rolling log and an import cannot re-create the same ID", () => {
  const { normalizePlayerProfileChangeLog } = createPlayerProfileChangeHistory({ changeLogLimit: 1 });
  const log = ["profile-updated", "roster-archived", "roster-restored", "profile-updated"].map((type, i) =>
    ({ id: "log" + i, type, playerId: i === 3 ? "q" : "p", createdAt: "2026-10-0" + (i + 1) }));
  assert.equal(normalizePlayerProfileChangeLog(log).length, 4);
  const planner = createSquadImportPlanner({ getPlayers: () => archived.players, getArchiveFilter: () => createArchivedPlayerVisibility(archived) });
  const plan = planner.buildPlayerProfileImportPlan({ players: [player] });
  assert.equal(plan.canApply, false);
  assert.equal(plan.skippedCount, 1);
  assert.ok(!JSON.stringify(plan).includes(player.name));
});

test("cached Home reflections cannot link to a former player and restore without changing the original notice", () => {
  const feed = { role: "admin", notices: [{ date: "2026-12-10", kind: "reflections", revision: "a".repeat(64), count: 1, playerIds: ["p"] }] };
  const api = { getWorkspaces: () => ["home", "idp", "player-profiles"].map(id => ({ id })),
    getPlayers: () => active.players, getArchivedPlayers: () => archived.archivedPlayers };
  assert.deepEqual(noticeRows(feed, api), []);
  assert.equal(noticeRows(feed, { ...api, getArchivedPlayers: () => [] })[0].playerId, "p");
});
