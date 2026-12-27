import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { createPlayerProfileAgeHelpers } from "../src/modules/squad/player-profile-age-helpers.mjs";
import { createSquadRosterRenderer } from "../src/modules/squad/squad-roster-renderer.mjs";
import { getSquadFacts, renderBioPitch } from "../src/modules/idp/idp-bio-pitch.mjs";

const require = createRequire(import.meta.url);
const squadAges = require("../api/_lib/squad-age-database.js");
const permissionMatrix = require("../src/core/permission-matrix.cjs");

test("Squad age API normalizes only bounded player lookup candidates", () => {
  const candidates = squadAges.normalizeAgeCandidates([
    { profileId: "ncc-2026-kailen-sheridan", name: "Kailen Sheridan", number: "1", position: "Goalkeeper" },
    { profileId: "ncc-2026-kailen-sheridan", name: "Kailen Sheridan", number: "1", position: "Goalkeeper" },
    { profileId: "", name: "" },
  ]);

  expect(candidates).toEqual([
    expect.objectContaining({
      profileId: "ncc-2026-kailen-sheridan",
      name: "Kailen Sheridan",
      sortName: "kailen sheridan",
      number: "1",
    }),
  ]);
});

test("Squad age API maps database birth dates without fabricating missing ages", () => {
  const candidates = squadAges.normalizeAgeCandidates([
    { profileId: "ncc-2026-kailen-sheridan", name: "Kailen Sheridan" },
    { profileId: "ncc-2026-missing", name: "Missing Player" },
  ]);
  const matched = squadAges.matchSquadAgeCandidatesToRows(candidates, [
    {
      id: "11111111-1111-4111-8111-111111111111",
      display_name: "Kailen Sheridan",
      sort_name: "kailen sheridan",
      date_of_birth: "1995-07-16",
      metadata: {},
    },
  ]);

  expect(matched).toEqual([
    expect.objectContaining({
      profileId: "ncc-2026-kailen-sheridan",
      birthDate: "1995-07-16",
      age: "",
      databasePlayerId: "11111111-1111-4111-8111-111111111111",
    }),
  ]);
});

test("Squad age lookup omits missing and zero ages while preserving metadata fallbacks", () => {
  const candidates = squadAges.normalizeAgeCandidates([{ profileId: "p1", name: "Test Player" }]);
  const lookup = (metadata) => squadAges.matchSquadAgeCandidatesToRows(candidates, [
    { id: "row1", display_name: "Test Player", metadata },
  ]);
  for (const age of [undefined, null, "", "  ", 0, "0", "0.5", "unknown"]) {
    expect(lookup({ age })).toEqual([]);
  }
  expect(lookup({ age: "0", playerAge: "23" })).toMatchObject([{ age: "23" }]);
  expect(lookup({ player_age: 24 })).toMatchObject([{ age: "24" }]);
});

test("Squad and IDP display unknown ages without changing saved players or cached values", () => {
  const player = Object.freeze({ id: "p1", name: "Test Player", age: "0" });
  const cache = Object.freeze({ age: "0" });
  const helpers = createPlayerProfileAgeHelpers({ getAgeCacheEntry: () => cache });
  const roster = createSquadRosterRenderer(helpers);
  expect(helpers.normalizePlayerProfileAgeValue("0")).toBe("0");
  expect(roster.renderAgeCell(player)).toContain(">-</span>");
  expect(roster.renderAgeCell({})).toContain(">-</span>");
  expect(roster.renderAgeCell({ age: "23" })).toContain(">23</span>");
  const facts = getSquadFacts({
    ui: { profileView: "player-profile", selectedPlayerId: player.id },
    playerDetail: { profile: { playerId: player.id } },
  }, { getPlayerProfilesState: () => ({ players: [player] }) });
  expect(facts?.age).toBe("");
  expect(renderBioPitch(player, facts)).toContain("<dt>Age</dt><dd>—</dd>");
});

test("Squad age display prefers birth dates and can recover from a zero profile age", () => {
  const asOf = new Date(2026, 4, 1);
  const display = (player, cache) => createPlayerProfileAgeHelpers({
    getAgeCacheEntry: () => cache,
  }).getPlayerProfileDisplayAgeValue(player, asOf);
  expect(display({ age: 0 }, { age: "23" })).toBe("23");
  expect(display({ age: 24 }, { age: "23" })).toBe("24");
  expect(display({ age: 24 }, { birthDate: "2000-05-02" })).toBe("25");
  expect(display({ birthDate: "2000-05-01" }, { age: "0" })).toBe("26");
  expect(display({ birthDate: "2026-05-01" }, null)).toBe("");
});

test("Squad age cache stays local-only while the API route is permission guarded", () => {
  expect(permissionMatrix.apiRouteSecurity["/api/squad-ages"]).toEqual(
    expect.objectContaining({
      moduleId: "player-profiles",
      actions: expect.objectContaining({ POST: "read" }),
      enforcePermission: true,
    })
  );
  expect(permissionMatrix.getModulePermissionContract("player-profiles").storageKeys).not.toContain(
    "football-player-profile-age-cache-v1"
  );
});
