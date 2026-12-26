import { expect, test } from "@playwright/test";
import {
  getGoalkeeperPlanningContext, renderGoalkeeperAvailability,
} from "../src/modules/session-planner/session-goalkeeper-availability.mjs";
import { createSessionPlannerMedicalAvailabilitySelectors } from "../src/modules/session-planner/session-planner-medical-availability-selectors.mjs";
import { createSessionPlannerPlayerBoardProfileHelpers } from "../src/modules/session-planner/session-planner-player-board-profile-helpers.mjs";
import { createPlayerProfileHelpers } from "../src/modules/squad/player-profile-helpers.mjs";

const { isPlayerProfileTemporaryActiveOnDate, isTemporaryPlayerProfile } = createPlayerProfileHelpers();
const { getPlayerRoleProfile } = createSessionPlannerPlayerBoardProfileHelpers();
const options = { getRoleProfile: getPlayerRoleProfile, isTemporary: isTemporaryPlayerProfile, includeRoster: true };
const blocks = [{ id: "warm-up", label: "Warm Up", minutes: 12 }];

test("GK sidebar reads Squad's academy training window without promoting planning guests to medically available", () => {
  const guest = {
    id: "academy", name: "Youth Keeper", primaryRole: "GK", rosterType: "academy",
    temporaryFrom: "2026-12-01", temporaryTo: "2026-12-02",
  };
  const selectors = createSessionPlannerMedicalAvailabilitySelectors({
    getSessionPlannerPlayerBoardProfileState: () => ({ players: [
      guest, { ...guest, id: "winger", primaryRole: "RW" }, { ...guest, id: "blocked" },
    ] }),
    isPlayerProfileTemporaryActiveOnDate,
    isTemporaryPlayerProfile,
    buildMedicalPlayerFromPlayerProfile: (player) => player,
    isMedicalPlayerBlockedBySquadAvailability: (player) => player.id === "blocked",
    getMedicalAvailabilityItems: (date) => date === guest.temporaryTo
      ? [{ player: guest, record: { participation: 100 }, participation: 100 }]
      : [],
  });
  const context = (date) => getGoalkeeperPlanningContext(blocks, selectors.getAvailabilityItems(date), options);
  expect(context("2026-11-30").goalkeeperRoster).toEqual([]);
  expect(context(guest.temporaryFrom).goalkeeperRoster).toEqual([
    { name: guest.name, group: "Academy", label: "Planning only", tone: "pending" },
  ]);
  const confirmed = context(guest.temporaryTo);
  expect(confirmed.goalkeeperRoster).toEqual([{ name: guest.name, group: "Academy", label: "100%", tone: "full" }]);
  expect(confirmed.goalkeeperAvailability.get("warm-up")).toEqual({ squadCount: 0, available: 0, unconfirmed: 0 });
  expect(context("2026-12-03").goalkeeperRoster).toEqual([]);
});

test("GK availability exposes only escaped names and participation while preserving Team request limits", () => {
  const items = [100, 50, 0, null].map((participation, index) => ({
    player: { id: String(index), name: `Keeper <${index}>`, position: "GK", coachNotes: "Private comments" },
    participation,
    record: participation === null ? null : { participation, notes: "Clinical details" },
  }));
  const { goalkeeperRoster, goalkeeperAvailability } = getGoalkeeperPlanningContext(blocks, items, options);
  expect(goalkeeperRoster.map(({ label }) => label)).toEqual(["100%", "50%", "0%", "Not set"]);
  expect(goalkeeperAvailability.get("warm-up")).toEqual({ squadCount: 4, available: 2, unconfirmed: 1 });
  const team = getGoalkeeperPlanningContext(blocks, items, { ...options, includeRoster: false });
  expect(team.goalkeeperAvailability).toEqual(goalkeeperAvailability);
  expect(team.goalkeeperRoster).toEqual([]);
  const markup = renderGoalkeeperAvailability(goalkeeperRoster);
  expect(markup).toContain("Keeper &lt;0&gt;");
  expect(markup).not.toMatch(/Private comments|Clinical details|Keeper <0>/);
  expect(renderGoalkeeperAvailability([])).toContain("No goalkeepers listed");
});
