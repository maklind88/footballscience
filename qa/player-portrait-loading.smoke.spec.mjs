import { expect, test } from "@playwright/test";
import { installSetPiecesCentralFixture } from "./helpers/set-pieces-central-fixture.mjs";
import { defaultMedicalPlayers } from "../src/modules/medical/medical-default-roster.mjs";

const key = "football-player-profiles-v1";
const player = defaultMedicalPlayers.find(({ id }) => id.endsWith("sheridan"));
const current = "/qa-current-headshot.svg";
const changed = "/qa-new-headshot.svg";
const roster = photoUrl => JSON.stringify({
  schemaVersion: 3, selectedPlayerId: player.id, removedPlayerIds: [],
  players: [{ ...player, photoUrl, number: "44", birthDate: "2000-01-01", coachNotes: "QA preserved" }],
});
test.use({ serviceWorkers: "block" });

async function createFixture(page, baseURL) {
  const obsolete = [];
  const writes = [];
  const origin = new URL(baseURL).origin;
  await page.route("**/*", route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.includes("Roster%20Graphics")) obsolete.push(url.pathname);
    if (url.pathname === current || url.pathname === changed) {
      return route.fulfill({ contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="20"/></svg>' });
    }
    if (url.pathname === "/qa-missing.jpg") return route.fulfill({ status: 404, body: "" });
    return url.origin === origin && req.method() === "GET" && !url.pathname.startsWith("/api/")
      ? route.continue() : route.abort();
  });
  const server = await installSetPiecesCentralFixture(page);
  await page.route("**/api/squad-ages", route => route.fulfill({ json: {
    ok: true, players: [{ profileId: player.id, age: "0" }],
  } }));
  const gate = { raw: roster(current) };
  function pause() {
    gate.reads = 0;
    gate.wait = new Promise(resolve => { gate.release = resolve; });
  }
  pause();
  await page.route("**/api/app-state**", async route => {
    const req = route.request();
    if (req.method() !== "GET") {
      if (req.postData()?.includes(key)) writes.push(req.method());
      return route.fulfill({ json: { ok: true } });
    }
    const keys = new URL(req.url()).searchParams.get("keys")?.split(",") || [key];
    const wants = keys.includes(key);
    if (wants) { gate.reads++; await gate.wait; }
    const meta = { revision: server.revision, organizationId: server.actor.app_metadata.organizationId, moduleId: "player-profiles" };
    return route.fulfill({ json: {
      ok: true, entries: wants ? { [key]: gate.raw } : {}, metadata: wants ? { [key]: meta } : {},
      absentKeys: keys.filter(k => k !== key),
    } });
  });
  const row = page.locator('[data-player-profile-select="' + player.id + '"]');
  const avatar = row.locator(".squad-player-avatar");
  const age = row.locator(".squad-age-cell");
  async function open() {
    await page.goto("/?workspace=player-profiles", { waitUntil: "domcontentloaded" });
    await expect(row).toBeVisible({ timeout: 30000 });
    await expect.poll(() => gate.reads).toBeGreaterThan(0);
  }
  async function finish() {
    gate.release();
    await page.waitForFunction(() => window.footballScienceCentralState?.isHydrated?.());
    await expect.poll(() => page.evaluate(key => localStorage.getItem(key), key)).toBe(gate.raw);
    expect(writes).toEqual([]);
    expect(obsolete).toEqual([]);
  }
  return { open, finish, gate, server, pause, avatar, age, row, obsolete, writes };
}

async function checkLinkedViews(page, expected) {
  const results = await page.evaluate(async ({ player, expected }) => {
    const [home, idp, medical, leaderboard, scouting, board, presentation] = await Promise.all([
      import("/src/modules/home/home-birthdays.mjs"),
      import("/src/modules/idp/idp-view-helpers.mjs"),
      import("/src/modules/medical/medical-display-helpers.mjs"),
      import("/src/modules/leaderboard/leaderboard-ui-helpers.mjs"),
      import("/src/modules/scouting/scouting-lineup.mjs"),
      import("/src/modules/set-pieces-room/board-renderer.mjs"),
      import("/src/modules/presentation-mode/presentation-object-tools.mjs"),
    ]);
    const marker = { id: "slot", kind: "home-player", profileId: player.id, label: "KS", x: 20, y: 20, photoUrl: player.photoUrl };
    const markup = {
      Home: home.renderBirthdayAvatar(player),
      IDP: idp.renderOverviewPlayerAvatar({ ...player, playerId: player.id, id: "idp-record" }),
      Medical: medical.createMedicalDisplayHelpers().renderMedicalPlayerAvatar(player),
      Leaderboard: leaderboard.renderLeaderboardAvatar(player),
      Scouting: scouting.squadPortrait(player, String),
      SetPieces: board.renderSetPieceBoard({ phase: { elements: [marker] } }),
      Presentation: presentation.presentationPlayers({ players: [player] })[0].photoUrl,
    };
    return Object.keys(markup).filter(name => markup[name].includes("Roster%20Graphics") ||
      (expected ? !markup[name].includes(expected) : markup[name].includes("headshot.svg")));
  }, { player, expected });
  expect(results).toEqual([]);
}

test("Squad waits for a verified portrait, reuses only this team's previous read and respects replacements", async ({ page, baseURL }) => {
  const { open, finish, gate, server, pause, avatar, age, row, obsolete, writes } = await createFixture(page, baseURL);
  const image = avatar.locator("img");
  await open();
  await expect(avatar).toHaveText("KS");
  await expect(image).toHaveCount(0);
  await expect(age).toHaveText("-");
  await finish();
  await expect(image).toHaveAttribute("src", current);
  await expect(age).toHaveText(/^[1-9]\d$/);
  await checkLinkedViews(page, current);
  await row.click();
  await expect(page.locator(".squad-profile-modal .squad-profile-avatar img")).toHaveAttribute("src", current);
  await page.locator(".squad-profile-modal-close").click();

  pause();
  server.revision++;
  gate.raw = roster(changed);
  await open();
  await expect(image).toHaveAttribute("src", current);
  await finish();
  await expect(image).toHaveAttribute("src", changed);
  await checkLinkedViews(page, changed);

  pause();
  server.actor.app_metadata.organizationId = "second-team";
  gate.raw = roster("");
  await open();
  await expect(image).toHaveCount(0);
  await expect(avatar).toHaveText("KS");
  await finish();
  await expect(avatar).toHaveText("KS");
  expect(await page.evaluate(key => window.__setPiecesNativeGet.call(localStorage, key), key)).toBe(roster(changed));
  await checkLinkedViews(page, "");
  expect(obsolete).toEqual([]);
  expect(writes).toEqual([]);
});

test("Stored legacy graphics remain unchanged, broken photos show initials and no roster is saved", async ({ page, baseURL }) => {
  const { open, finish, gate, pause, avatar, obsolete, writes } = await createFixture(page, baseURL);
  gate.raw = roster(player.photoUrl);
  await open();
  await finish();
  await expect(avatar).toHaveText("KS");
  await expect(avatar.locator("img")).toHaveCount(0);
  pause();
  gate.raw = roster("/qa-missing.jpg");
  await open();
  const missing = page.waitForResponse("**/qa-missing.jpg");
  await finish();
  await missing;
  await expect(avatar).toHaveText("KS");
  await expect(avatar.locator("img")).toHaveCount(0);
  expect(obsolete).toEqual([]);
  expect(writes).toEqual([]);
});
