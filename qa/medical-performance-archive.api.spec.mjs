import { expect, test } from "@playwright/test";
import { createMedicalRuntimeService } from "../src/modules/medical/medical-runtime-service.mjs";
import * as medicalOptions from "../src/modules/medical/medical-options.mjs";
import { projectMedicalForDisplay, projectMedicalInbox } from "../src/modules/medical/medical-squad-visibility.mjs";
import { createPerformancePlatformAdapter } from "../src/modules/performance/performance-platform-adapter.mjs";
import { createGpsHistory, renderGpsHistory } from "../src/modules/performance/performance-gps-history.mjs";
import { createArchivedPlayerVisibility } from "../src/modules/squad/archived-player-visibility.mjs";

const day = "2026-10-05";
const active = { id: "current", name: "Current Profile", number: "1" };
const former = { id: "former", name: "Previous Profile", number: "8" };
const archived = { players: [active], archivedPlayers: [{ ...former, archivedAt: day }] };
const restored = { players: [active, former], archivedPlayers: [] };

function createFixture() {
  return {
    selectedDate: day, selectedPlayerId: former.id, rosterVersion: "test",
    players: [active, former].map(player => ({ ...player })),
    records: [active, former].map(player => ({ id: player.id + "-record", playerId: player.id,
      date: day, participation: 50, status: "controlled", createdAt: day })),
    injuryPlans: [active, former].map(player => ({ id: player.id + "-plan", playerId: player.id,
      startDate: day, endDate: "2026-10-12", reviewDate: day, participation: 25, injuryType: "Test" })),
  };
}

test("Medical active views and selection hide archived profiles without changing a clinical save or archive lookups", () => {
  let squad = archived;
  const state = createFixture();
  const writes = [];
  const medical = createMedicalRuntimeService({
    ...medicalOptions,
    getMedicalState: () => state, getPlayerProfilesState: () => squad,
    formatDateValue: date => date.toISOString().slice(0, 10),
    formatScheduleDateValue: date => date.toISOString().slice(0, 10),
    parseDateValue: value => new Date(value), parseScheduleDateValue: value => new Date(value),
    addCalendarDays: (date, days) => new Date(date.getTime() + days * 86400000),
    isMedicalDateValue: value => /^\d{4}-\d{2}-\d{2}$/.test(value),
    canEditMedicalTeam: () => true, getCurrentPlatformUser: () => ({ id: "staff" }),
    medicalTeamStorageKey: "medical", win: { localStorage: { getItem: () => null,
      setItem: (key, content) => { if (key === "medical") writes.push(JSON.parse(content)); } } },
  });
  const { facade } = medical;
  const ids = () => facade.getActiveMedicalPlayers().map(player => player.id).sort();
  const names = () => [...new Set(facade.getMedicalHistoryEvents().map(event => event.player.name))].sort();
  expect(ids()).toEqual([active.id]);
  expect(facade.getSelectedMedicalPlayer()).toBeNull();
  expect(names()).toEqual([active.name]);
  expect(facade.getMedicalReviewAlerts(day).map(alert => alert.player.id)).toEqual([active.id]);
  expect(facade.getMedicalActiveCaseItems(day).map(item => item.player.id)).toEqual([active.id]);
  expect(facade.getMedicalSeasonSummary(day).plans.map(plan => plan.playerId)).toEqual([active.id]);
  expect(facade.getMedicalRiskSignals(day).map(signal => signal.player.id)).toEqual([active.id]);
  expect(facade.getMedicalPlayerRecords(former.id)).toEqual([state.records[1]]);
  expect(facade.getMedicalPlayerInjuryPlans(former.id)).toEqual([state.injuryPlans[1]]);
  expect(writes).toEqual([]);
  medical.stateService.writeMedicalState();
  expect(writes).toHaveLength(1);
  expect(writes[0].records).toEqual(createFixture().records);
  expect(writes[0].injuryPlans).toEqual(createFixture().injuryPlans);
  squad = restored;
  expect(ids()).toEqual([active.id, former.id]);
  expect(names()).toEqual([active.name, former.name]);
  expect(facade.getMedicalReviewAlerts(day)).toHaveLength(2);
  expect(facade.getSelectedMedicalPlayer()?.id).toBe(former.id);
  expect(writes).toHaveLength(1);
});

test("Legacy Medical IDs, wellness inbox queues and recovery previews follow Squad without modifying originals", () => {
  const state = createFixture();
  state.players[1].id = state.records[1].playerId = state.injuryPlans[1].playerId = state.selectedPlayerId = "legacy";
  state.dataSafety = { lastClinicalChangeSummary: former.name + " updated" };
  const original = structuredClone(state);
  const queue = state.players.map(player => ({ playerId: player.id, playerName: player.name }));
  const filter = createArchivedPlayerVisibility(archived);
  expect(projectMedicalInbox({ queue }, filter).queue).toEqual([queue[0]]);
  const preview = JSON.stringify(projectMedicalForDisplay(state, filter));
  expect(preview).not.toContain(former.name);
  expect(preview).not.toContain("legacy");
  expect(state).toEqual(original);
  expect(projectMedicalForDisplay(state, createArchivedPlayerVisibility(restored))).toEqual(original);
  expect(queue).toHaveLength(2);
});

test("GPS history rechecks cached workbook rows and selected player against current Squad on every render", async () => {
  let squad = restored;
  const adapter = createPerformancePlatformAdapter({ getSquad: () => squad, canRead: id => id === "player-profiles" });
  const source = () => adapter.read(day);
  const rows = [active, former, { name: "Unmatched player" }].map(({ name }) =>
    ({ date: day, player: name, type: "training", metrics: { distance: 1000 } }));
  let requests = 0;
  const history = createGpsHistory(async () => { requests++; return { status: "ready", rows }; }, () => {});
  const view = () => history.getWeek(day, source().isArchived);
  expect(view().status).toBe("loading");
  await Promise.resolve();
  history.selectPlayer(former.name);
  expect(view().player).toBe(former.name);
  squad = archived;
  expect(source().players.map(({ id }) => id)).toEqual([active.id]);
  expect(view().player).toBe("");
  expect(view().rows).toEqual([rows[0], rows[2]]);
  expect(renderGpsHistory(view(), String)).not.toContain(former.name);
  squad = restored;
  expect(view().rows).toHaveLength(3);
  expect(requests).toBe(1);
});
