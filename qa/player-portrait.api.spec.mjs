import { expect, test } from "@playwright/test";
import playerApi from "../api/_lib/player-profile.js";
import { createPlayerPortraitReader, portraitSource } from "../src/core/player-portrait.mjs";
import { hashString } from "../src/core/data-safety-hash.mjs";
import { defaultMedicalPlayers } from "../src/modules/medical/medical-default-roster.mjs";
import { createMedicalDisplayHelpers } from "../src/modules/medical/medical-display-helpers.mjs";
import { renderPlayerProfileAvatar } from "../src/modules/squad/player-profile-ui-helpers.mjs";
import { renderBirthdayAvatar } from "../src/modules/home/home-birthdays.mjs";
import { renderLeaderboardAvatar } from "../src/modules/leaderboard/leaderboard-ui-helpers.mjs";
import { renderOverviewPlayerAvatar, renderPlayerHeaderMark } from "../src/modules/idp/idp-view-helpers.mjs";
import { getTacticalPlayerDisplay } from "../src/modules/session-planner/session-planner-tactical-player-identity.mjs";
import { squadPortrait } from "../src/modules/scouting/scouting-lineup.mjs";

const key = "football-player-profiles-v1";
const scope = JSON.stringify(["coach", "org", "club", "first", "admin"]);
const player = Object.freeze({ ...defaultMedicalPlayers[0] });
const current = "/portraits/qa.png";
const raw = photoUrl => JSON.stringify({ players: [{ id: player.id, photoUrl }] });

function fixture() {
  const storage = new Map();
  const state = { scope, info: {} };
  const win = {
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) },
    footballScienceCentralState: { getCachedValueInfo: () => state.info, getReadScope: () => state.scope },
  };
  const read = createPlayerPortraitReader(win);
  return { win, state, storage, read };
}

test("old team sheets are never requested by roster consumers, including saved tactical markers", () => {
  expect(defaultMedicalPlayers.length).toBeGreaterThan(0);
  for (const seed of defaultMedicalPlayers) {
    expect(portraitSource(seed.photoUrl)).toBe("");
    expect(playerApi.projectPlayerProfile({}, seed).imageUrl).toBe("");
  }
  const custom = "https://images.nccourage.com/players/current.jpg";
  expect(playerApi.projectPlayerProfile({ profileImageUrl: custom }, player).imageUrl).toBe(custom);
  expect(playerApi.projectPlayerProfile({}, { photoUrl: custom }).imageUrl).toBe(custom);
  expect(portraitSource(player.photoUrl.replace("%20", " ") + "?v=2")).toBe("");
  expect(portraitSource("https://images.nccourage.com/players/current.jpg")).toBe("https://images.nccourage.com/players/current.jpg");
  const medical = createMedicalDisplayHelpers();
  for (const render of [renderPlayerProfileAvatar, medical.renderMedicalPlayerAvatar, renderBirthdayAvatar,
    renderLeaderboardAvatar, renderOverviewPlayerAvatar, renderPlayerHeaderMark, p => squadPortrait(p, String)]) {
    expect(render(player)).not.toContain("<img");
    expect(render({ ...player, photoUrl: current })).toContain(current);
  }
  const marker = { type: "blue-player", playerDisplay: "photo", playerIdentity: { ...player, squadPlayerId: player.id, initials: "MW" } };
  expect(getTacticalPlayerDisplay(marker)).toMatchObject({ photoUrl: "", label: "MW" });
  expect(marker.playerIdentity.photoUrl).toBe(player.photoUrl);
});

test("only the previous verified scope and exact roster qualify on reload, and a cleared photo wins", async () => {
  const { state, win, storage, read } = fixture();
  storage.set(key, raw(current));
  expect(read({ ...player, photoUrl: current })).toBe("");
  await Promise.resolve();
  state.info = { serverBacked: true, source: "central-hydration", readScope: scope, value: raw(current), durable: true };
  expect(read(player)).toBe(current);
  expect(read({ id: "other", playerId: player.id })).toBe(current);
  state.info = {};
  const warm = createPlayerPortraitReader(win);
  expect(warm(player)).toBe(current);
  expect(storage.get(key)).toBe(raw(current));
  for (const [name, value] of storage) if (name !== key) expect(value).not.toContain(current);
  state.scope = scope.replace("first", "second");
  expect(warm(player)).toBe("");
  state.scope = scope;
  storage.set(key, raw("/unverified.jpg"));
  expect(warm(player)).toBe("");
  await Promise.resolve();
  state.info = { serverBacked: true, source: "central-read-budget", readScope: scope, value: raw(""), durable: false };
  expect(warm({ ...player, photoUrl: current })).toBe("");
  expect(storage.get(key)).toBe(raw("/unverified.jpg"));
  state.scope = scope.replace("coach", "other");
  expect(warm({ ...player, photoUrl: current })).toBe("");
});

test("verified in-memory photos work without local storage and never revive a deleted or ambiguous player", async () => {
  const { win, state, read } = fixture();
  Object.defineProperty(win, "localStorage", { get() { throw new Error("unavailable"); } });
  state.info = { serverBacked: true, readScope: scope, source: "central-read-budget", value: raw(current) };
  expect(read(player)).toBe(current);
  const entry = { ...player, photoUrl: current };
  for (const players of [{ players: [entry, entry] }, { players: [entry], removedPlayerIds: [player.id] }]) {
    await Promise.resolve();
    state.info.value = JSON.stringify(players);
    expect(read(entry)).toBe("");
  }
});

test("only the account's own completed local generation can preview an upload during sync", async () => {
  const { state, read, storage } = fixture();
  const value = raw(current);
  state.info = { source: "local-write", value };
  const entry = { principalScope: scope, hash: hashString(value), size: value.length, pendingCentralSync: true };
  for (const [patch, expected] of [[{}, current], [{ principalScope: "different" }, ""], [{ hash: "changed" }, ""],
    [{ localWritePrepared: true }, ""], [{ deletedAt: "today" }, ""]]) {
    storage.set("football-data-safety-v1", JSON.stringify({ entries: { [key]: { ...entry, ...patch } } }));
    await Promise.resolve();
    expect(read(player)).toBe(expected);
  }
});
