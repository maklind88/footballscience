import test from "node:test";
import assert from "node:assert/strict";
import { getArchivedPlayerSeasonRange, selectArchivedPlayersForSeason } from "../src/modules/squad/squad-archive-season-membership.mjs";

const summer = { id: "s1", label: "2025/26", startsOn: "2025-08-01", endsOn: "2026-06-30" };
const later = { id: "s2", label: "Fall 2026", startsOn: "2026-08-01", endsOn: "2026-12-31" };
const today = "2027-01-02";
const formerPlayer = {
  id: "former-1", name: "Player Name", createdAt: "2025-06-15T12:00:00Z",
  archivedAt: "2026-10-15T12:00:00Z", archiveVersion: 1,
};

test("a season retains its inclusive dates, including across years, until archive day in team time", () => {
  const player = { ...formerPlayer, archivedAt: "2026-09-15T02:00:00Z" };
  assert.deepEqual(getArchivedPlayerSeasonRange(player, summer, today), {
    from: "2025-08-01", through: "2026-06-30",
  });
  assert.deepEqual(getArchivedPlayerSeasonRange(player, later, today), {
    from: "2026-08-01", through: "2026-09-14",
  });
  assert.deepEqual(getArchivedPlayerSeasonRange(player, later, "2026-08-01"), {
    from: "2026-08-01", through: "2026-08-01",
  });
  assert.equal(getArchivedPlayerSeasonRange(player, { ...later, startsOn: "2026-09-15" }, today), null);
  assert.equal(getArchivedPlayerSeasonRange(player, { ...later, startsOn: "2026-02-29" }, today), null);
});

test("the list includes every season overlapping membership, not just the archive year", () => {
  const playerWhoJoinedLater = { ...formerPlayer, id: "former-2", createdAt: "2026-09-17T12:00:00Z" };
  const archiveDateOnly = { id: "former-3", name: "Archive date only", archivedAt: "2026-10-15T12:00:00Z" };
  const players = [formerPlayer, playerWhoJoinedLater, archiveDateOnly];
  assert.deepEqual(selectArchivedPlayersForSeason(players, summer, { today }), [formerPlayer]);
  assert.deepEqual(selectArchivedPlayersForSeason(players, later, { today }), [formerPlayer, playerWhoJoinedLater]);
  assert.deepEqual(selectArchivedPlayersForSeason(players, null, { today }), players);
});

test("historical dated evidence survives later profile imports and must match the exact player ID", () => {
  const player = { ...formerPlayer, createdAt: "2026-09-17T12:00:00Z" };
  const records = [
    { playerId: "other-player", playerName: player.name, date: "2026-06-30" },
    { playerId: player.id, date: "2026-06-29", deletedAt: "2026-07-01T12:00:00Z" },
    { playerId: player.id, date: "2026-06-28", archivedAt: "2026-07-01T12:00:00Z" },
    { playerId: player.id, date: "2026-07-01" },
  ];
  assert.deepEqual(selectArchivedPlayersForSeason([player], summer, { records, today }), []);
  assert.deepEqual(selectArchivedPlayersForSeason([player], summer, {
    records: [...records, { playerId: player.id, date: "2026-06-30" }], today,
  }), [player]);
  assert.deepEqual(selectArchivedPlayersForSeason([player], summer, {
    changeLog: [{
      playerId: player.id, type: "player-added", createdAt: "2025-08-01T12:00:00Z",
      changes: [{ field: "Roster type", from: "-", to: "Squad player" }],
    }], today,
  }), [player]);
});

test("an archived player only matches seasons with evidence on an actual membership stretch", () => {
  const player = { ...formerPlayer, archiveVersion: 3 };
  const changeLog = [
    { playerId: player.id, type: "roster-archived", createdAt: "2025-10-15T12:00:00Z" },
    { playerId: player.id, type: "roster-restored", createdAt: "2026-09-15T12:00:00Z" },
    { playerId: player.id, type: "roster-archived", createdAt: player.archivedAt },
  ];
  const gap = { id: "gap", label: "Spring 2026", startsOn: "2026-01-01", endsOn: "2026-03-31" };
  const records = [{ playerId: player.id, date: "2026-03-31" }];
  assert.deepEqual(selectArchivedPlayersForSeason([player], summer, { changeLog, today }), [player]);
  assert.deepEqual(selectArchivedPlayersForSeason([player], later, { changeLog, today }), [player]);
  assert.deepEqual(selectArchivedPlayersForSeason([player], gap, { changeLog, records, today }), []);
  assert.deepEqual(selectArchivedPlayersForSeason([player], summer, { changeLog: changeLog.slice(1), today }), []);
});

test("a known roster promotion does not turn the earlier guest period into squad membership", () => {
  const changeLog = [
    {
      playerId: formerPlayer.id, type: "player-added", createdAt: formerPlayer.createdAt,
      changes: [{ field: "Roster type", from: "-", to: "Academy training" }],
    },
    {
      playerId: formerPlayer.id, type: "profile-updated", createdAt: "2026-09-01T12:00:00Z",
      changes: [{ field: "Roster type", from: "Academy training", to: "Squad player" }],
    },
  ];
  const records = [{ playerId: formerPlayer.id, date: "2026-03-31" }];
  assert.deepEqual(selectArchivedPlayersForSeason([formerPlayer], summer, { changeLog, records, today }), []);
  assert.deepEqual(selectArchivedPlayersForSeason([formerPlayer], later, { changeLog, today }), [formerPlayer]);
});
