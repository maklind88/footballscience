import assert from "node:assert/strict";
import test from "node:test";
import { createSquadArchiveSeasons } from "../src/modules/squad/squad-archive-seasons.mjs";
import { readSquadArchiveSeasonGps } from "../src/modules/squad/squad-archive-season-gps.mjs";

const winter = { id: "winter", label: "Winter 2025–26", startsOn: "2025-11-03", endsOn: "2026-02-15" };
const autumn = { id: "autumn", label: "Autumn 2026", startsOn: "2026-08-03", endsOn: "2026-11-08" };
const reply = (seasons) => new Response(JSON.stringify({ ok: true, team: { id: "team" }, seasons, homeSeasonId: "autumn" }));

test("Archive season selection is local and the catalogue is read only", async () => {
  const reads = [];
  const changes = [];
  let seasons = [winter, autumn];
  const archive = createSquadArchiveSeasons({
    getScope: () => "staff and team",
    getTeamId: () => "team",
    getAuthToken: async () => "test-token",
    fetchImpl: async (path, options) => {
      reads.push([path, options.method, options.headers.Authorization]);
      return reply(seasons);
    },
    onChange: (selectionChanged) => changes.push(selectionChanged),
  });
  await archive.refresh();
  assert.deepEqual(archive.snapshot(), { status: "ready", seasons: [autumn, winter], selectedId: "" });
  assert.equal(archive.select("unknown"), false);
  assert.equal(archive.select(winter.id), true);
  assert.deepEqual(archive.selected(), winter);
  assert.deepEqual(reads, [["/api/team-seasons", undefined, "Bearer test-token"]]);
  seasons = [autumn];
  await archive.refresh({ force: true });
  assert.equal(archive.snapshot().selectedId, "");
  assert.deepEqual(changes, [false, true]);
});

test("A delayed season response cannot cross the user/team session boundary", async () => {
  let scope = "staff-one and team-one";
  const first = Promise.withResolvers();
  const seen = [];
  let count = 0;
  const archive = createSquadArchiveSeasons({
    getScope: () => scope,
    getTeamId: () => "team",
    getAuthToken: async () => "test-token",
    fetchImpl: () => ++count === 1 ? first.promise : Promise.resolve(reply([autumn])),
    onChange: () => seen.push(archive.snapshot().seasons[0]?.id),
  });
  const oldLoad = archive.refresh();
  await Promise.resolve();
  scope = "staff-two and team-two";
  await archive.refresh();
  first.resolve(reply([winter]));
  assert.equal(await oldLoad, false);
  assert.deepEqual(seen, [autumn.id]);
  assert.deepEqual(archive.snapshot().seasons, [autumn]);
});

test("Season GPS reads bounded, non-overlapping dates and retains measured zero and maximum speed", async () => {
  const calls = [];
  const api = {
    async readArchivedGpsRange(from, through, playerId) {
      calls.push({ from, through, playerId });
      return {
        status: "ready",
        all: calls.length === 1
          ? { activities: 3, metrics: { distance: { average: 1025 }, hsr: { average: 0 }, maxSpeed: { average: 27 } } }
          : { activities: 2, metrics: { distance: { average: 2116 }, maxSpeed: { average: 31 } } },
      };
    },
  };
  const result = await readSquadArchiveSeasonGps(api, { from: "2025-09-01", through: "2026-09-05" }, "player",
    new AbortController().signal);
  assert.deepEqual(calls, [
    { from: "2025-09-01", through: "2026-09-01", playerId: "player" },
    { from: "2026-09-02", through: "2026-09-05", playerId: "player" },
  ]);
  assert.deepEqual(result, { status: "ready", sessions: 5, totals: { distance: 3141, hsr: 0, maxSpeed: 31 } });
});
