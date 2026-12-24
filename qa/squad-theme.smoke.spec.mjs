import { midnatt } from "./helpers/midnatt-colors.mjs";
import { expect, test } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

test.beforeEach(async ({ page }) => {
  await enableSelectablePlatformTheme(page);
});

const injured = "qa-squad-theme-injured";
const available = "qa-squad-theme-available";
const managedGuest = "qa-squad-theme-managed-guest";
const internationalDuty = "qa-squad-theme-international-duty";
const cssRgb = (channels) => `${"rgb"}(${channels.join(", ")})`;

function colorRatio(fg, bg) {
  const luminance = (value) => {
    const channels = value?.match(/[\d.]+/g);
    if (!channels || channels.length < 3) return NaN;
    const scale = value.startsWith("color(srgb ") ? 1 : 255;
    return channels.slice(0, 3).map((v) => Number(v) / scale)
      .map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
      .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
  };
  const values = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  if (!values.every(Number.isFinite)) return 0;
  return (values[0] + .05) / (values[1] + .05);
}

async function expectContrast(locator, surfaceSelector = null, pseudo = null) {
  await expect.poll(async () => {
    const [fg, bg] = await locator.evaluate((node, { surfaceSelector, pseudo }) => {
      const surface = surfaceSelector ? node.closest(surfaceSelector) : node;
      return node.isConnected && surface
        ? [getComputedStyle(node, pseudo).color, getComputedStyle(surface).backgroundColor]
        : [];
    }, { surfaceSelector, pseudo });
    return colorRatio(fg, bg);
  }, { message: "Expected 4.5:1 contrast in the rendered Squad view" }).toBeGreaterThanOrEqual(4.5);
}

async function openSquad(page, mode, width, {
  archivedPlayers = [], archivedAvailability = [], denseHistory = false, priorAvailability = false,
} = {}) {
  await page.setViewportSize({ width, height: 850 });
  await page.emulateMedia({ colorScheme: mode });
  await page.clock.setFixedTime(new Date("2026-09-15T16:00:00Z"));
  await page.addInitScript(({
    injured, available, managedGuest, internationalDuty, archivedPlayers, archivedAvailability, denseHistory, priorAvailability,
  }) => {
    const players = [
      {
        id: injured,
        name: "Contrast QA Injured",
        primaryRole: "CB",
        secondaryRoles: ["LB", "6"],
        idp: { status: "active" },
        coachNotes: "Check in before the next training session.",
        futureData: {
          analysisNotes: "Review first-half positioning.",
          performanceNotes: "Monitor high-speed running.",
          scoutingNotes: "Track build-up decisions.",
          matchData: [{ id: "qa-match" }],
        },
      },
      { id: available, name: "Contrast QA Available", primaryRole: "CB" },
      { id: managedGuest, name: "Status QA Managed", primaryRole: "CB", status: "managed", rosterType: "guest", countsInSquad: false },
      { id: internationalDuty, name: "Status QA International", primaryRole: "CB", status: "national-team" },
    ].map((entry, rosterOrder) => ({
      position: "Defender", rosterType: "squad", countsInSquad: true,
      rosterOrder: rosterOrder + 1, status: "available", ...entry,
    }));
    localStorage.setItem("football-platform-theme-mode-v1", "auto");
    if (priorAvailability || archivedAvailability.length) {
      const trainingDates = new Set([
        ...archivedAvailability.map(({ date }) => date),
        ...(priorAvailability ? ["2025-12-31", "2026-09-10", "2026-09-14"] : []),
      ]);
      localStorage.setItem("football-schedule-v1", JSON.stringify({
        selectedDate: "2026-09-15",
        importVersion: "ncc-2026-numbers-v1",
        events: [...trainingDates].map((date) => ({
          id: `qa-training-${date}`, date, type: "training", title: "Training",
        })),
      }));
    }
    localStorage.setItem("football-player-profiles-v1", JSON.stringify({
      schemaVersion: 3, rosterVersion: "qa-squad-theme", selectedPlayerId: injured,
      players,
      archivedPlayers,
      removedPlayerIds: [],
      changeLog: [{
        id: "qa-squad-profile-history",
        playerId: injured,
        type: "profile-updated",
        summary: "Updated training role",
        actor: "QA Coach",
        createdAt: "2026-09-13T18:00:00Z",
        changes: [{ field: "Primary role", from: "LB", to: "CB" }],
      }, {
        id: "qa-squad-profile-history-roster",
        playerId: injured,
        type: "profile-updated",
        summary: "Updated shirt number",
        actor: "QA Coach",
        createdAt: "2026-09-14T16:00:00Z",
        changes: [{ field: "Number", from: "14", to: "18" }],
      }],
    }));
    localStorage.setItem("football-medical-team-v1", JSON.stringify({
      players: [...players, ...archivedPlayers.map(({ id, name, position }) => ({ id, name, position }))],
      records: [...archivedAvailability, ...(priorAvailability ? [{
        id: "qa-squad-availability-prior-season", playerId: injured, date: "2025-12-31",
        activityType: "training", status: "modified", participation: 75, actualParticipation: 75,
      }] : []), ...Array.from({ length: denseHistory ? 84 : 0 }, (_, index) => ({
        id: `qa-squad-history-dense-${index}`, playerId: injured, date: "2026-09-15",
        activityId: `qa-dense-activity-${index}`, activityType: "training", status: "available",
        participation: 100, createdAt: "2026-09-15T15:30:00Z",
      })), {
        id: "qa-squad-theme-earlier-training", playerId: injured, date: "2026-09-10",
        activityType: "training", status: "available", participation: 100, actualParticipation: 100,
        createdAt: "2026-09-10T16:00:00Z",
      }, {
        id: "qa-squad-theme-training", playerId: injured, date: "2026-09-14",
        activityType: "training", status: "unavailable", participation: 0, actualParticipation: 0,
        createdAt: "2026-09-14T18:00:00Z",
      }, {
        id: "qa-squad-theme-guest-training", playerId: managedGuest, date: "2026-09-14",
        activityType: "training", status: "modified", participation: 75, actualParticipation: 75,
      }],
      selectedDate: "2026-09-15",
      injuryPlans: [{
        id: "qa-squad-theme-plan", playerId: injured, startDate: "2026-09-15", endDate: "2026-09-30",
        duration: 16, durationUnit: "days", status: "unavailable", participation: 0,
        rtpPhase: "medical-restriction", injuryType: "QA plan", createdAt: "2026-09-01T08:00:00Z",
      }, {
        id: "qa-squad-theme-expired-plan", playerId: available, startDate: "2026-08-20", endDate: "2026-09-01",
        duration: 13, durationUnit: "days", status: "unavailable", participation: 0,
        rtpPhase: "medical-restriction", injuryType: "Expired QA plan", createdAt: "2026-08-20T08:00:00Z",
      }],
    }));
  }, { injured, available, managedGuest, internationalDuty, archivedPlayers, archivedAvailability, denseHistory, priorAvailability });
  await page.goto("/?workspace=player-profiles", { waitUntil: "domcontentloaded" });
  const view = page.locator(".platform-player-profiles-view.is-active");
  const search = view.getByRole("searchbox", { name: "Search squad" });
  await expect(view.locator(`[data-player-profile-select="${injured}"]`)).toBeVisible({ timeout: 45_000 });
  await expect(page.locator("body")).toHaveAttribute("data-theme-mode", mode);
  return { view, search };
}

async function openPlatformWorkspace(page, workspace) {
  const navigation = page.getByRole("navigation", { name: "Platform sections" });
  const target = `[data-open-workspace="${workspace}"]`;
  const shortcut = navigation.locator(`button${target}`).filter({ visible: true });
  if (await shortcut.count()) {
    await shortcut.first().click();
  } else {
    await navigation.locator('.platform-nav-more-trigger[aria-label="More sections"]').click();
    await navigation.getByRole("menu", { name: "More platform sections" }).locator(target).click();
  }
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", workspace);
}

async function openSquadArchive(page) {
  await openPlatformWorkspace(page, "staff");
  const archiveView = page.getByRole("group", { name: "Team account views" })
    .getByRole("button", { name: "Archived players", exact: true });
  await archiveView.click();
  await expect(archiveView).toHaveAttribute("aria-pressed", "true");
  const view = page.locator("#teamArchivedPlayersWorkspace");
  await expect(view.locator("#playerProfilesWorkspace")).toBeVisible();
  return view;
}

const wellnessActorId = "3fd78bdf-d76b-420b-ac7a-db043171ce47";
const wellnessTeamId = "e752e3e1-cc9c-4421-88ff-87ffcefcc43e";

async function openSquadStaffProfile(page, role, width, tab = "Medical") {
  const { view } = await openSquad(page, "light", width);
  await page.evaluate(({ role, id }) => {
    const store = window.platformAuthStore;
    const staff = { ...store.getCurrentUser(), id, role, status: "active" };
    window.platformAuthStore = { ...store, getAccessToken: async () => "squad-wellness.fixture" };
    store.writeUsers([staff, ...store.getUsers().filter((user) => user.id !== id)]);
    store.setCurrentUser(id);
  }, { role, id: wellnessActorId });
  await view.locator(`[data-player-profile-select="${injured}"]`).press("Enter");
  const dialog = view.getByRole("dialog", { name: "Contrast QA Injured player profile" });
  await dialog.getByRole("button", { name: tab, exact: true }).click();
  return dialog;
}

test("Squad Medical shows the selected player's body report with the existing Medical scope", async ({ page }) => {
  const requests = [];
  const lateResponse = Promise.withResolvers();
  const organizationId = "d676ee45-7627-41b3-8976-027aa720beaa";
  await page.route("**/api/platform-identity", (route) => route.fulfill({ json: {
    ok: true,
    schema: "footballscience-platform-identity-scope-v1",
    actor: { id: wellnessActorId, role: "medical", status: "active" },
    scope: {
      organizations: [{ id: organizationId, status: "active" }],
      teams: [{ id: wellnessTeamId, slug: "north-carolina-courage", organizationId, status: "active" }],
      memberships: [{ role: "medical", status: "active", scope: "team", organizationId, teamId: wellnessTeamId }],
    },
  } }));
  await page.route("**/api/performance-load-plan?*", async (route) => {
    const request = route.request();
    const query = Object.fromEntries(new URL(request.url()).searchParams);
    requests.push([request.method(), query]);
    if (query.player === available) {
      await lateResponse.promise;
      return route.fulfill({ json: { ok: true, reports: [] } });
    }
    return route.fulfill({ json: {
      ok: true,
      reports: [
        {
          date: "2026-09-15",
          bodyReport: { version: 1, mapVersion: "athlete-v1", mode: "reported", sensations: [
            { id: "42e41f35-a43b-4f20-a56a-96205382e0b1", region: "left-knee", view: "front", type: "soreness", intensity: 5,
              point: { view: "front", x: 0.62, y: 0.72 }, note: "Private player note" },
            { id: "42e41f35-a43b-4f20-a56a-96205382e0b2", region: "right-calf", view: "back", type: "tightness", intensity: 3 },
          ] },
        },
        { date: "2026-09-14", bodyReport: { version: 1, mapVersion: "athlete-v1", mode: "none", sensations: [] } },
      ],
    } });
  });
  const dialog = await openSquadStaffProfile(page, "medical", 320);
  const card = dialog.getByRole("region", { name: "Player App check-in" });
  await expect(card.getByRole("heading", { name: "Body map" })).toBeVisible();
  await expect(card.getByRole("button", { name: /Left knee, 1 report/i })).toBeVisible();
  await expect(card.getByText("Private player note")).toHaveCount(0);
  const athlete = card.locator(".medical-wellness-heatmap-athlete");
  await expect(athlete).toHaveAttribute("data-variant", "female");
  await expect(athlete).toHaveAttribute("data-renderer", /^(three|software)$/);
  await expect(athlete).toHaveAttribute("data-view", "front");
  await expect(card.locator(".medical-wellness-heatmap-marker").first()).toHaveAttribute("style", /left: 62%/);
  await card.getByRole("button", { name: "Back", exact: true }).click();
  await expect(athlete).toHaveAttribute("data-view", "back");
  await expect(card.getByRole("button", { name: /Right calf, 1 report/i })).toBeVisible();
  await expect.poll(() => dialog.evaluate((modal) => modal.scrollWidth - modal.clientWidth)).toBeLessThanOrEqual(1);
  await card.getByLabel("Body report date").selectOption("2026-09-14");
  await expect(card.getByText("No symptoms reported.")).toBeVisible();
  await dialog.getByRole("button", { name: "Overview", exact: true }).click();
  await expect(card).toHaveCount(0);
  expect(requests).toEqual([["GET", { view: "wellness-body-reports", teamId: wellnessTeamId, player: injured }]]);

  await dialog.getByRole("button", { name: "Close player profile" }).click();
  const nextPlayer = page.locator(`[data-player-profile-select="${available}"]`);
  await nextPlayer.press("Enter");
  const nextDialog = page.getByRole("dialog", { name: "Contrast QA Available player profile" });
  try {
    await nextDialog.getByRole("button", { name: "Medical", exact: true }).click();
    await expect.poll(() => requests[1]?.[1].player).toBe(available);
    await expect(nextDialog.getByText("Loading Player App check-in…", { exact: true })).toBeVisible();
    await nextDialog.getByRole("button", { name: "Close player profile" }).click();
  } finally {
    lateResponse.resolve();
  }
  await expect(nextDialog).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Player App check-in" })).toHaveCount(0);
});

test("Squad shows Player App ratings to authorized Performance staff and skips check-in reads for coaches", async ({ page }) => {
  const requests = [];
  const answers = { sleepQuality: "4 / 5", fatigue: "2 / 5", soreness: "3 / 5", stress: "1 / 5" };
  await page.route("**/api/performance-load-plan?*", (route) => {
    const request = route.request();
    const query = Object.fromEntries(new URL(request.url()).searchParams);
    requests.push([request.method(), query]);
    return route.fulfill({ json: {
      ok: true, week: "2026-09-14", players: [], activities: [], linkedPlayerIds: [], rpe: [],
      wellness: [
        { playerId: injured, date: "2026-09-15", source: "player", ...answers,
          sleepMinutes: 450, wellnessScore: 2.5, seasonAverage: 2.25, seasonCount: 1 },
        { playerId: available, date: "2026-09-15", source: "player", ...answers, sleepQuality: "5 / 5" },
        { playerId: injured, date: "2026-09-16", source: "player", ...answers, sleepQuality: "5 / 5" },
      ],
    } });
  });
  const dialog = await openSquadStaffProfile(page, "performance", 1418);
  const card = dialog.getByRole("region", { name: "Player App check-in" });
  await expect(card.getByText("Submitted for 15 Sept 2026")).toBeVisible();
  await expect(card.getByText("Wellness 2.5 / 5")).toBeVisible();
  await expect(card.getByText(/Season avg\. 2\.25 \/ 5 · \+0\.25 · 1 prior day/)).toBeVisible();
  await expect(card.getByText("Sleep duration 7h 30m")).toBeVisible();
  await expect(card.locator("dd")).toHaveText(["4 / 5Sleep duration 7h 30m", "2 / 5", "3 / 5", "1 / 5"]);
  await expect(card.getByRole("heading", { name: "Body map" })).toHaveCount(0);
  await page.evaluate(() => {
    const store = window.platformAuthStore;
    const current = store.getCurrentUser();
    const coach = { ...current, id: "7c27c4ea-314e-4dca-a06c-ee73be51cc98", role: "coach" };
    store.writeUsers([coach, ...store.getUsers()]);
    store.setCurrentUser(coach.id);
  });
  await expect(card).toBeHidden();
  expect(requests).toEqual([["GET", { view: "checkins", week: "2026-09-14", player: injured }]]);
});

test("Squad Performance shows the selected player's GPS and answered RPE for the chosen week", async ({ page }) => {
  const requests = [];
  await page.route("**/api/performance-load-plan?*", (route) => {
    const query = Object.fromEntries(new URL(route.request().url()).searchParams);
    requests.push([route.request().method(), query]);
    const prior = query.week === "2026-09-07";
    const base = { ok: true, week: query.week };
    if (query.view === "checkins") {
      const activities = [
        { id: "training", date: "2026-09-15", title: "Training session" },
        { id: "match", date: "2026-09-14", title: "Monday match" },
        { id: "future", date: "2026-09-16", title: "Future session" },
      ];
      return route.fulfill({ json: { ...base, players: [], wellness: [], linkedPlayerIds: [], activities, rpe: prior ? [] : [
        { playerId: injured, activityId: "training", date: "2026-09-15", rating: 0 },
        { playerId: available, activityId: "training", date: "2026-09-15", rating: 10 },
        { playerId: injured, activityId: "match", date: "2026-09-14", rating: null },
        { playerId: injured, activityId: "future", date: "2026-09-16", rating: 9 },
        { playerId: injured, activityId: "training", date: "2026-09-14", rating: 8 },
      ] } });
    }
    const records = [
      { kind: "plan", subjectKey: `player:${injured}`, activityId: "training", targets: { distance: 2000 } },
      { kind: "baseline", subjectKey: `player:${available}`, activityId: "", targets: { distance: 8300, hsr: 1200, sprint: 200 } },
      { kind: "baseline", subjectKey: `player:${injured}`, activityId: "", targets: { distance: 4000, hsr: 500, sprint: 0 } },
    ];
    return route.fulfill({ json: { ...base, records, gpsActuals: { status: prior ? "not-connected" : "ready", rows: [
      { playerId: injured, activityId: "training", metrics: { distance: 5200, hsr: 420, sprint: 35, maxSpeed: 28.4, hml: 330 },
        comparable: ["hsr", "sprint"], sessionDurationMinutes: 50 },
      { playerId: injured, activityId: "match", metrics: { distance: 3800, hsr: 200, maxSpeed: 31.2, hml: 140 },
        comparable: [], sessionDurationMinutes: 45 },
      { playerId: available, activityId: "match", metrics: { distance: 27000, hsr: 2100, maxSpeed: 39, hml: 1600 },
        comparable: ["hsr"], sessionDurationMinutes: 90 },
    ] } } });
  });
  const dialog = await openSquadStaffProfile(page, "performance", 320, "Overview");
  expect(requests).toHaveLength(0);
  await dialog.getByRole("button", { name: "Performance", exact: true }).click();
  const card = dialog.getByRole("region", { name: "Player performance data" });
  const gps = card.getByRole("region", { name: "GPS summary" });
  await expect(gps.locator("dd")).toHaveText(["9 km", "420 m", "35 m", "31.2 km/h", "470 m", "95 min"]);
  await expect(gps.getByText(/2 recorded sessions/)).toBeVisible();
  const baseline = card.getByRole("region", { name: "Player baseline" });
  await expect(baseline.getByRole("row", { name: /^Distance / }).getByRole("cell"))
    .toHaveText([/4.5 km\s*2 sessions/, /4 km\s*Saved/, "+0.5 km"]);
  await expect(baseline.getByRole("row", { name: /^HSR / }).getByRole("cell"))
    .toHaveText([/420 m\s*1 session/, /500 m\s*Saved/, "−80 m"]);
  await expect(baseline.getByRole("row", { name: /^Sprint / }).getByRole("cell"))
    .toHaveText([/35 m\s*1 session/, /0 m\s*Saved/, "+35 m"]);
  const rpe = card.getByRole("region", { name: "Session RPE" });
  await expect(rpe.getByRole("listitem")).toHaveCount(1);
  await expect(rpe.getByRole("listitem")).toContainText("Training session");
  await expect(rpe.getByRole("listitem")).toContainText("0 / 10");
  await expect(card.getByRole("link", { name: "Open player check-ins" })).toHaveCount(0);
  await expect.poll(() => dialog.evaluate((modal) => modal.scrollWidth - modal.clientWidth)).toBeLessThanOrEqual(1);

  const date = card.getByLabel("Week of");
  await date.fill("2026-09-10");
  await expect(date).toHaveValue("2026-09-07");
  await expect(gps.getByText("GPS is not connected for this team.")).toBeVisible();
  await expect(baseline.getByRole("row", { name: /^Distance / }).getByRole("cell"))
    .toHaveText(["—", /4 km\s*Saved/, "—"]);
  await expect(rpe.getByText("No RPE responses for this week.")).toBeVisible();
  expect(requests).toHaveLength(4);
  for (const week of ["2026-09-14", "2026-09-07"]) {
    expect(requests).toContainEqual(["GET", { week, goalBasis: "per-player" }]);
    expect(requests).toContainEqual(["GET", { view: "checkins", week, player: injured }]);
  }
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  await expect(card).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await expect(date).toHaveValue("2026-09-07");
  await expect(rpe.getByText("No RPE responses for this week.")).toBeVisible();

  await dialog.getByRole("button", { name: "Overview", exact: true }).click();
  await expect(card).toHaveCount(0);
});

test("Squad Performance allows GPS and skips individual RPE requests for a coach", async ({ page }) => {
  const requests = [];
  await page.route("**/api/performance-load-plan?*", (route) => {
    const query = Object.fromEntries(new URL(route.request().url()).searchParams);
    requests.push(query);
    if (query.view === "gps-player-baseline") {
      return route.fulfill({ json: { ok: true, week: query.week, playerId: query.player,
        gpsBaseline: { status: "ready", from: "2026-08-17", through: "2026-09-13", minimumSessions: 3, metrics: {} },
      } });
    }
    const records = [{ kind: "baseline", subjectKey: "team", activityId: "", targets: { distance: 5200 } }];
    return route.fulfill({ json: { ok: true, week: query.week, records, gpsActuals: { status: "ready", rows: [] } } });
  });
  const dialog = await openSquadStaffProfile(page, "coach", 1418, "Performance");
  const card = dialog.getByRole("region", { name: "Player performance data" });
  await expect(card.getByText("No linked GPS data for this week.")).toBeVisible();
  await expect(card.getByRole("region", { name: "Player baseline" }).getByText("0 sessions found")).toHaveCount(3);
  await expect(card.getByRole("region", { name: "Session RPE" })).toBeHidden();
  expect(requests).toEqual([
    { week: "2026-09-14", goalBasis: "per-player" },
    { view: "gps-player-baseline", week: "2026-09-14", player: injured },
  ]);
});

test("Squad Performance uses GPS history for missing metrics and retries the selected historical week", async ({ page }) => {
  const historyQueries = [];
  await page.route("**/api/performance-load-plan?*", (route) => {
    const query = Object.fromEntries(new URL(route.request().url()).searchParams);
    const base = { ok: true, week: query.week };
    const previous = query.week === "2026-09-07";
    if (query.view === "checkins") return route.fulfill({
      json: { ...base, players: [], wellness: [], linkedPlayerIds: [], activities: [], rpe: [] },
    });
    if (query.view === "gps-player-baseline") {
      historyQueries.push(query);
      if (previous && historyQueries.length === 2) return route.fulfill({ status: 503, json: { ok: false } });
      return route.fulfill({ json: { ...base, playerId: query.player, gpsBaseline: {
        status: "ready", minimumSessions: 3,
        from: previous ? "2026-08-10" : "2026-08-17", through: previous ? "2026-09-06" : "2026-09-13",
        metrics: { distance: { count: 5, average: previous ? 3000 : 4000 },
          hsr: { count: 2, average: null }, sprint: { count: 7, average: 70 } },
      } } });
    }
    return route.fulfill({ json: { ...base,
      records: [{ kind: "baseline", subjectKey: `player:${injured}`, activityId: "", targets: { sprint: 0 } }],
      gpsActuals: { status: "ready", rows: [
        { playerId: injured, activityId: "training", metrics: { distance: 5000, hsr: 300, sprint: 30 }, comparable: ["hsr", "sprint"] },
      ] },
    } });
  });

  const dialog = await openSquadStaffProfile(page, "performance", 320, "Performance");
  const baseline = dialog.getByRole("region", { name: "Player baseline" });
  const distance = baseline.getByRole("row", { name: /^Distance / });
  const sprint = baseline.getByRole("row", { name: /^Sprint / });
  await expect(distance.getByRole("cell")).toHaveText([/5 km\s*1 session/, /4 km\s*GPS history · 5 sessions/, "+1 km"]);
  await expect(baseline.getByRole("row", { name: /^HSR / }).getByRole("cell")).toHaveText([/300 m\s*1 session/, /—\s*2 sessions found/, "—"]);
  await expect(sprint.getByRole("cell")).toHaveText([/30 m\s*1 session/, /0 m\s*Saved/, "+30 m"]);
  await expect(baseline.getByText(/17 Aug – 13 Sept 2026/)).toBeVisible();
  await expect.poll(() => dialog.evaluate((modal) => modal.scrollWidth - modal.clientWidth)).toBeLessThanOrEqual(1);

  await dialog.getByLabel("Week of").fill("2026-09-10");
  await expect(baseline.getByText("GPS history could not be loaded.")).toBeVisible();
  await expect(sprint.getByText("Saved")).toBeVisible();
  await expect(dialog.getByRole("region", { name: "GPS summary" }).getByText("5 km")).toBeVisible();
  await expect(dialog.getByText("No RPE responses for this week.")).toBeVisible();
  await baseline.getByRole("button", { name: "Try again" }).click();
  await expect(distance.getByRole("cell")).toHaveText([/5 km\s*1 session/, /3 km\s*GPS history · 5 sessions/, "+2 km"]);
  await expect(baseline.getByText(/10 Aug – 6 Sept 2026/)).toBeVisible();
  expect(historyQueries).toEqual(["2026-09-14", "2026-09-07", "2026-09-07"].map((week) =>
    ({ view: "gps-player-baseline", week, player: injured })));
});

test("Squad shows Player Development status and opens the matching player's Clip Bank", async ({ page }) => {
  const playerName = "Contrast QA Injured";
  const profile = { player_id: injured, player_name: playerName, status: "active" };
  const focus = { id: "qa-current-focus", player_id: injured, title: "Receive under pressure", status: "Active" };
  const dashboard = [
    { profile, focus, overallStatus: "New Clips To Review", newClipCount: 1 },
    {
      profile: { player_id: available, player_name: "Contrast QA Available", status: "active" },
      focus: { ...focus, player_id: available },
      overallStatus: "Needs Evidence",
    },
  ];
  await page.route("**/api/idp?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get("action") === "dashboard") return route.fulfill({ json: { players: dashboard } });
    if (query.get("action") === "player" && query.get("playerId") === injured) {
      return route.fulfill({ json: {
        profile, focuses: [focus],
        clipBank: [{
          id: "qa-status-clip", playerId: injured, videoTitle: "Squad status training clip", status: "New",
          eventType: "training", matchDate: "2026-09-14", startMs: 3000, endMs: 9000,
        }],
      } });
    }
    return route.fulfill({ json: {} });
  });

  const { view, search } = await openSquad(page, "light", 1418);
  const cell = (id) => view.locator(`[data-player-profile-select="${id}"] .squad-table-idp`);
  await expect(cell(available)).toHaveText("Needs Observation");
  await search.fill(playerName);
  await expect(cell(available)).toHaveCount(0);
  const shortcut = cell(injured).getByRole("link", { name: `Clips to Review for ${playerName}. Open Clip Bank.` });
  await expect(shortcut).toBeVisible();
  await expect(shortcut).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await view.locator(`[data-player-profile-select="${injured}"]`).press("Tab");
  await expect(shortcut).toBeFocused();
  await expect(shortcut).toHaveCSS("outline-style", "solid");
  await shortcut.press("Enter");

  const idpView = page.locator('[data-workspace-view="idp"].is-active');
  await expect(idpView.getByRole("heading", { name: playerName, exact: true })).toBeVisible();
  const clipBank = idpView.getByRole("button", { name: "Clip Bank", exact: true });
  await expect(clipBank).toHaveAttribute("aria-pressed", "true");
  await expect(clipBank).toBeFocused();
  // Training rows show the date and time. The original video title is searchable.
  const clip = idpView.getByRole("button", { name: "Play clip: Training, 2026-09-14, 0:03", exact: true });
  await expect(clip).toBeVisible();
  await expect(clip).toHaveAttribute("data-idp-clip-play", "qa-status-clip");
  await idpView.getByRole("searchbox", { name: "Search clips" }).fill("Squad status training clip");
  await expect(idpView.getByText("1 of 1 clip", { exact: true })).toBeVisible();
  await expect(clip).toBeVisible();
});

test("Squad IDP attention links open the matching player's form without saving", async ({ page }) => {
  const targets = [
    { id: injured, name: "Contrast QA Injured", status: "Needs Evidence", label: "Needs Observation", form: "Add observation" },
    { id: available, name: "Contrast QA Available", status: "Review Due", label: "Review Due", form: "Complete review" },
    { id: internationalDuty, name: "Status QA International", status: "No Active Focus", label: "No Active Focus", form: "Add development focus" },
  ];
  const guest = { id: managedGuest, name: "Status QA Managed", status: "On Track" };
  const fixtures = new Map([...targets, guest].map(({ id, name, status }) => {
    const profile = { player_id: id, player_name: name, status: "active" };
    const archived = status === "No Active Focus";
    const focus = { id: `focus-${id}`, player_id: id, title: `Focus for ${name}`, status: archived ? "Archived" : "Active" };
    return [id, { dashboard: { profile, focus: archived ? null : focus, overallStatus: status }, detail: { profile, focuses: [focus] } }];
  }));
  const writes = [];
  await page.route("**/api/idp**", (route) => {
    const request = route.request();
    if (request.method() !== "GET") {
      writes.push(request.method());
      return route.fulfill({ status: 400, json: {} });
    }
    const params = new URL(request.url()).searchParams;
    if (params.get("action") === "dashboard") {
      return route.fulfill({ json: { players: Array.from(fixtures.values(), (fixture) => fixture.dashboard) } });
    }
    const fixture = params.get("action") === "player" ? fixtures.get(params.get("playerId")) : null;
    return route.fulfill({ json: fixture?.detail || {} });
  });

  const { view } = await openSquad(page, "light", 1418);
  const idp = page.locator('[data-workspace-view="idp"].is-active');
  const cell = (id) => view.locator(`[data-player-profile-select="${id}"] .squad-table-idp`);
  await view.getByRole("button", { name: "Show 1", exact: true }).click();
  await expect(cell(guest.id)).toHaveText("On Track");
  await expect(cell(guest.id).getByRole("link")).toHaveCount(0);
  await expect(cell(guest.id).getByText("On Track", { exact: true })).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  for (const [index, { id, name, label, form }] of targets.entries()) {
    if (index) await page.goto("/?workspace=player-profiles");
    const shortcut = cell(id).getByRole("link", { name: `${label} for ${name}. Open Player Development.` });
    await shortcut.click();
    const dialog = idp.getByRole("dialog", { name: form, exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(name, { exact: true })).toBeVisible();
    if (form === "Add development focus") await expect(dialog.locator('input[name="title"]')).toHaveValue("");
    else await expect(dialog.locator(".idp-form-focus-title")).toContainText(`Focus for ${name}`);
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(idp.getByRole("heading", { name, exact: true })).toBeVisible();
    await expect(idp.getByRole("button", { name: "IDP", exact: true })).toBeFocused();
  }

  const formerReview = fixtures.get(available);
  formerReview.dashboard.overallStatus = "On Track";
  await page.goto(`/?workspace=idp&idpPlayer=${available}&idpAttention=Review+Due`);
  await expect(idp.getByRole("heading", { name: formerReview.detail.profile.player_name, exact: true })).toBeVisible();
  await expect(idp.getByRole("button", { name: "IDP", exact: true })).toBeFocused();
  await expect(idp.getByRole("dialog")).toHaveCount(0);

  await page.route("**/__idp-attention-viewer?*", (route) => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><main id="idpWorkspace"></main>',
  }));
  await page.goto(`/__idp-attention-viewer?workspace=idp&idpPlayer=${injured}&idpAttention=Needs+Evidence`);
  await page.evaluate(async () => {
    const { render } = await import("/src/modules/idp/index.mjs");
    render({ ui: { idpWorkspace: document.getElementById("idpWorkspace") }, win: window, canEdit: () => false });
  });
  await expect(page.getByRole("button", { name: "IDP", exact: true })).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("Squad keeps IDP shortcuts hidden when Player Development access is refused", async ({ page }) => {
  await page.route("**/api/idp?action=dashboard", (route) => route.fulfill({
    status: 403,
    json: { reason: "Access denied." },
  }));
  const denied = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/idp" && response.status() === 403);
  const { view } = await openSquad(page, "light", 390);
  await denied;
  const row = view.locator(`[data-player-profile-select="${injured}"]`);
  await expect(row.locator('[data-squad-idp-status=""]')).toBeVisible();
  await expect(view.locator("[data-squad-idp-link]")).toHaveCount(0);
});

test("Squad uses one availability column for the selected dates on desktop and mobile", async ({ page }) => {
  const { view } = await openSquad(page, "light", 1418);
  const squad = view.locator('[data-squad-roster-section="squad"]');
  const headers = squad.getByRole("columnheader");
  const playerRow = (id) => view.locator(`[data-player-profile-select="${id}"]`);
  const playerAvailability = (id) => playerRow(id).locator(".squad-table-availability .squad-availability-cell");
  const recorded = playerAvailability(injured);
  const missing = playerAvailability(available);
  const guest = playerAvailability(managedGuest);
  const periodControl = view.locator("[data-squad-availability-trigger]");
  const periodHeading = periodControl.getByText("Availability", { exact: true });
  const periodLabel = periodControl.locator("[data-squad-availability-summary]");
  const periodPopover = view.locator("[data-squad-availability-popover]");
  const periodForm = periodPopover.locator("[data-squad-availability-form]");
  const startDate = periodForm.locator('[name="startDate"]');
  const endDate = periodForm.locator('[name="endDate"]');
  const apply = periodForm.getByRole("button", { name: "Apply", exact: true });

  const availabilityHeader = squad.getByRole("columnheader", { name: "Availability", exact: true });
  await expect(headers).toHaveCount(6);
  await expect(availabilityHeader.locator("[data-squad-availability-trigger]")).toBeVisible();
  await expect(view.locator(".squad-command-tools [data-squad-availability-trigger]")).toHaveCount(0);
  await expect(squad.locator("[data-squad-availability-form]")).toHaveCount(0);
  await expect(periodLabel).toHaveText("Season");
  await expect(recorded).toHaveAttribute("title", "50% - 2 trainings");
  await view.getByRole("button", { name: "Show 1", exact: true }).click();
  await expect(periodControl).toHaveCount(1);
  const rowOffset = () => page.evaluate(() => {
    const section = document.querySelector('[data-squad-roster-section="squad"]');
    const row = section?.querySelector(".squad-player-row");
    return row ? row.getBoundingClientRect().top - section.getBoundingClientRect().top : null;
  });
  const closedRowOffset = await rowOffset();

  await periodHeading.click();
  await expect(periodPopover).toBeVisible();
  await expect.poll(rowOffset).toBeCloseTo(closedRowOffset, 0);
  await page.keyboard.press("Escape");
  await expect(periodPopover).toBeHidden();
  await expect(periodControl).toBeFocused();

  await periodControl.press("Enter");
  await startDate.fill("2026-09-15");
  await endDate.fill("2026-09-14");
  await apply.click();
  await expect(periodForm.getByRole("alert")).toContainText("with the start on or before the end");
  await expect(periodPopover).toBeVisible();
  await expect(periodLabel).toHaveText("Season");

  await startDate.fill("2025-09-10");
  await apply.click();
  await expect(periodPopover).toBeHidden();
  await expect(periodControl).toBeFocused();
  await expect(periodLabel).toHaveText(/10 Sept? 2025 – 14 Sept? 2026/);
  await expect(recorded).toHaveAttribute("title", "50% - 2 trainings");
  await expect(guest).toHaveAttribute("title", "75% - 1 training");

  await expect(periodControl).toHaveAttribute("title", /10 Sept? 2025 – 14 Sept? 2026/);
  for (const [width, maxFraction] of [[1418, .20], [1180, .22]]) {
    await page.setViewportSize({ width, height: 754 });
    const desktopGeometry = await recorded.evaluate((metric) => {
      const table = metric.closest("table");
      const header = table.querySelector(".squad-availability-heading-cell");
      const column = header.getBoundingClientRect();
      const control = header.querySelector("[data-squad-availability-trigger]");
      const button = control.getBoundingClientRect();
      const heading = control.querySelector(".squad-availability-heading-label").getBoundingClientRect();
      const period = control.querySelector("[data-squad-availability-summary]");
      const track = metric.querySelector(".squad-availability-track").getBoundingClientRect();
      return {
        fraction: column.width / table.getBoundingClientRect().width,
        buttonFillsColumn: Math.abs(button.width - column.width) <= 2,
        periodFits: heading.bottom <= period.getBoundingClientRect().top && period.scrollWidth <= period.clientWidth + 1,
        trackRightGap: column.right - track.right,
      };
    });
    expect(desktopGeometry.fraction).toBeLessThanOrEqual(maxFraction);
    expect(desktopGeometry.buttonFillsColumn).toBe(true);
    expect(desktopGeometry.periodFits).toBe(true);
    expect(desktopGeometry.trackRightGap).toBeGreaterThanOrEqual(0);
    expect(desktopGeometry.trackRightGap).toBeLessThanOrEqual(16);
  }

  await page.setViewportSize({ width: 320, height: 850 });
  await expect(periodControl).toBeVisible();
  const mobileControl = await periodControl.boundingBox();
  const mobileTable = await squad.locator(".squad-table").boundingBox();
  expect(mobileControl.height).toBeGreaterThanOrEqual(44);
  expect(mobileControl.width).toBeGreaterThanOrEqual(mobileTable.width - 4);
  await expect(playerRow(injured).locator("td.squad-table-availability")).toHaveAttribute("data-label", "Availability");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  const mobileClosedRowOffset = await rowOffset();
  await periodControl.click();
  await expect(periodPopover).toBeVisible();
  await expect.poll(rowOffset).toBeCloseTo(mobileClosedRowOffset, 0);
  const mobilePopover = await periodPopover.boundingBox();
  expect(mobilePopover.x).toBeGreaterThanOrEqual(0);
  expect(mobilePopover.x + mobilePopover.width).toBeLessThanOrEqual(321);
  await expect(startDate).toHaveValue("2025-09-10");
  await expect(endDate).toHaveValue("2026-09-14");
  await startDate.fill("2026-09-14");
  await apply.click();
  await expect(periodLabel).toHaveText(/14 Sept? 2026/);
  await expect(recorded).toHaveAttribute("title", "0% - 1 training");
  await expect(recorded.locator("small")).toHaveText("1 training");
  await expect(missing.locator("small")).toHaveText("No training data");
  await expect(missing.locator("strong")).toHaveText("-");
  await expect(missing.locator(".squad-availability-track")).toHaveCount(0);
  await expect(recorded.locator(".squad-availability-track")).toBeVisible();
  await expect(guest).toHaveAttribute("title", "75% - 1 training");
  await expect(playerRow(injured).locator(".squad-return-date")).toContainText("Expected back");

  await periodControl.click();
  await periodForm.locator("[data-squad-availability-recent]").click();
  await expect(periodPopover).toBeHidden();
  await expect(periodLabel).toHaveText(/2 Sept? – 15 Sept? 2026/);
  await expect(recorded).toHaveAttribute("title", "50% - 2 trainings");

  await periodControl.click();
  await periodForm.locator("[data-squad-availability-reset]").click();
  await expect(periodPopover).toBeHidden();
  await expect(periodLabel).toHaveText("Season");
  await expect(recorded).toHaveAttribute("title", "50% - 2 trainings");
});

test("Squad Room uses the same search and group filter for Squad and Training guests", async ({ page }) => {
  const { view, search } = await openSquad(page, "light", 390);
  const row = (id) => view.locator(`[data-player-profile-select="${id}"]`);
  const tools = view.locator(".squad-list-tools");
  const roleFilter = tools.getByRole("combobox", { name: "Filter by role group" });
  const guestSection = view.locator('[data-squad-roster-section="temporary"]');
  const guestToggle = guestSection.getByRole("button", { name: "Show 1", exact: true });
  await expect(tools.getByRole("combobox")).toHaveCount(1);
  await expect(roleFilter).toHaveValue("all");
  await expect(roleFilter.locator("option:checked")).toHaveText("All");
  await expect(guestToggle).toHaveAttribute("aria-expanded", "false");
  await guestToggle.click();

  await search.fill("QA");
  await expect(row(injured)).toBeVisible();
  await expect(row(available)).toBeVisible();
  await expect(row(internationalDuty)).toBeVisible();
  await expect(row(managedGuest)).toBeVisible();
  await expect(row(injured).locator(".squad-return-date")).toContainText("Expected back");
  await expect(row(managedGuest)).toContainText("Managed load");

  await roleFilter.focus();
  await roleFilter.selectOption("forward");
  await expect(roleFilter).toBeFocused();
  await expect(row(injured)).toHaveCount(0);
  await expect(guestSection).toHaveCount(0);
  await expect(view.getByText("No players found. Adjust the search or filters.")).toBeVisible();
  await expect(search).toHaveValue("QA");

  await roleFilter.selectOption("defender");
  await expect(row(injured)).toBeVisible();
  await expect(row(managedGuest)).toBeVisible();

  await search.fill("Status QA Managed");
  await expect(row(managedGuest)).toBeVisible();
  await expect(row(injured)).toHaveCount(0);
  await expect(roleFilter).toHaveValue("defender");

  await search.clear();
  await roleFilter.selectOption("all");
  await expect(row(available)).toBeVisible();
  await expect(row(internationalDuty)).toBeVisible();
});

test("IDP follows a roster archive and restore from a second tab without reopening the workspace", async ({ page }) => {
  await openSquad(page, "light", 1418);
  await openPlatformWorkspace(page, "idp");
  const rows = page.locator('[data-workspace-view="idp"].is-active .idp-overview-row');
  const row = rows.filter({ hasText: "Contrast QA Injured" });
  await expect(row).toBeVisible();
  const original = await page.evaluate(() => localStorage.getItem("football-player-profiles-v1"));
  const snapshot = JSON.parse(original);
  const profile = snapshot.players.find(player => player.id === injured);
  const updateRoster = value => page.evaluate(newValue => {
    const key = "football-player-profiles-v1";
    const oldValue = localStorage.getItem(key);
    localStorage.setItem(key, newValue);
    window.dispatchEvent(new StorageEvent("storage", { key, oldValue, newValue, storageArea: localStorage }));
  }, value);
  await updateRoster(JSON.stringify({ ...snapshot, players: snapshot.players.filter(p => p.id !== injured),
    archivedPlayers: [{ ...profile, archivedAt: "2026-09-15T16:00:00.000Z", archiveVersion: 1 }] }));
  await expect(row).toHaveCount(0);
  await expect(rows.filter({ hasText: "Contrast QA Available" })).toBeVisible();
  await updateRoster(original);
  await expect(row).toBeVisible();
});

test("Team lists a player archived from Squad Room and restores the player with their history", async ({ page }) => {
  // IDP keeps the original plan even while the player is away.
  const dashboard = [
    { player_id: injured, player_name: "Contrast QA Injured" },
    { player_id: available, player_name: "Contrast QA Available" },
  ].map(profile => ({ profile: { ...profile, status: "active" }, overallStatus: "On Track" }));
  await page.route("**/api/idp**", route => route.fulfill({ json: { players: dashboard } }));
  const idp = page.locator('[data-workspace-view="idp"].is-active .idp-overview-row');
  const formerRow = idp.filter({ hasText: "Contrast QA Injured" });
  const { view: squad } = await openSquad(page, "light", 390);
  const squadRow = (id) => squad.locator(`[data-player-profile-select="${id}"]`);
  const profile = page.getByRole("dialog", { name: "Contrast QA Injured player profile" });
  const archivePlayer = profile.getByRole("button", { name: "Archive player", exact: true });
  const historyTab = profile.getByRole("button", { name: "History", exact: true });
  const overviewTab = profile.getByRole("button", { name: "Overview", exact: true });
  const confirmation = page.locator("[data-platform-confirm-layer].is-open");

  await expect(squad.getByRole("button", { name: "Archive", exact: true })).toHaveCount(0);
  const emptyArchive = await openSquadArchive(page);
  await expect(emptyArchive.getByText("No archived players to show.")).toBeVisible();
  await openPlatformWorkspace(page, "player-profiles");
  await squadRow(injured).press("Enter");
  await expect(archivePlayer).toHaveCount(0);
  await expect(profile.getByRole("region", { name: "Squad membership" })).toHaveCount(0);
  await historyTab.click();
  const removePlayer = profile.getByRole("button", { name: "Remove player", exact: true });
  const [archiveBox, removeBox] = await Promise.all([archivePlayer.boundingBox(), removePlayer.boundingBox()]);
  expect(archiveBox.x + archiveBox.width).toBeLessThanOrEqual(removeBox.x);
  expect(archiveBox.y).toBeLessThan(removeBox.y + removeBox.height);
  expect(removeBox.y).toBeLessThan(archiveBox.y + archiveBox.height);
  await archivePlayer.click();
  await expect(confirmation.getByRole("heading", { name: "Archive player?" })).toBeVisible();
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(archivePlayer).toBeFocused();
  await expect(squadRow(injured)).toBeAttached();

  await archivePlayer.click();
  await confirmation.getByRole("button", { name: "Archive player", exact: true }).click();
  await expect(profile).toBeHidden();
  await expect(squadRow(injured)).toHaveCount(0);
  await expect(squadRow(available)).toBeVisible();
  await expect(squad.locator("#squadRosterPanel")).toBeFocused();

  await openPlatformWorkspace(page, "idp");
  await expect(idp.filter({ hasText: "Contrast QA Available" })).toBeVisible();
  await expect(formerRow).toHaveCount(0);
  const archive = await openSquadArchive(page);
  const archivedRow = (id) => archive.locator(`[data-player-profile-select="${id}"]`);
  const archivedDate = archivedRow(injured).locator("time");
  await expect(archivedDate).toBeVisible();
  await expect(archivedDate).toHaveAttribute("datetime", "2026-09-15T16:00:00.000Z");
  await expect(archivedRow(available)).toHaveCount(0);
  await expect(archive.locator('[data-squad-roster-section="temporary"]')).toHaveCount(0);
  const search = archive.getByRole("searchbox", { name: "Search archived players" });
  await search.fill("No matching player");
  await expect(archivedRow(injured)).toHaveCount(0);
  await search.fill("Contrast QA Injured");
  const roleFilter = archive.getByRole("combobox", { name: "Filter by role group" });
  await roleFilter.selectOption("forward");
  await expect(archivedRow(injured)).toHaveCount(0);
  await roleFilter.selectOption("defender");
  await archivedRow(injured).press("Enter");
  await expect(profile.getByText("Archived", { exact: true })).toBeVisible();
  await overviewTab.click();
  await expect(profile.getByLabel("Name", { exact: true })).toBeDisabled();
  await expect(profile.locator("#playerProfileEditForm")).toHaveCount(0);
  await expect(profile.getByRole("button", { name: "Restore player", exact: true })).toHaveCount(0);
  await historyTab.click();
  await expect(profile.getByText("Updated training role", { exact: true })).toBeVisible();
  await expect(profile.getByText("Contrast QA Injured archived", { exact: true })).toBeVisible();
  await expect(profile.getByRole("button", { name: "Remove player", exact: true })).toHaveCount(0);
  await profile.getByRole("button", { name: "Notes", exact: true }).click();
  await expect(profile.getByLabel("Coach notes")).toHaveValue("Check in before the next training session.");
  await expect(profile.getByLabel("Coach notes")).toBeDisabled();

  await historyTab.click();
  await profile.getByRole("button", { name: "Restore player", exact: true }).click();
  await confirmation.getByRole("button", { name: "Restore player", exact: true }).click();
  await expect(profile).toBeHidden();
  await expect(archivedRow(injured)).toHaveCount(0);
  await expect(archive.locator("#squadRosterPanel")).toBeFocused();
  await openPlatformWorkspace(page, "idp");
  await expect(formerRow).toBeVisible();
  await openPlatformWorkspace(page, "player-profiles");
  await expect(archive.locator("#playerProfilesWorkspace")).toHaveCount(0);
  await squadRow(injured).press("Enter");
  await overviewTab.click();
  await expect(profile.getByLabel("Name", { exact: true })).toBeEnabled();
  await historyTab.click();
  await expect(profile.getByText("Contrast QA Injured restored to the squad", { exact: true })).toBeVisible();
  await expect(profile.getByRole("button", { name: "Remove player", exact: true })).toHaveCount(0);
  await expect(archivePlayer).toBeVisible();
});

test("Team archive combines configured season, role and search and shows the player's season statistics", async ({ page }) => {
  const spring = { id: "f24a4fb8-26aa-4b8b-b42c-992c68d582a3", label: "Winter Cup 2025–26", startsOn: "2025-11-15", endsOn: "2026-03-01" };
  const autumn = { id: "dd3c5140-fcd8-472a-8c62-ddba07232517", label: "Autumn 2026", startsOn: "2026-08-01", endsOn: "2026-12-31" };
  const earlyDefender = { id: "qa-archived-early-defender", name: "Archive Maya Rojas", primaryRole: "CB", position: "Defender",
    createdAt: "2025-09-01T14:00:00Z", archivedAt: "2026-07-01T14:00:00Z" };
  const earlyForward = { id: "qa-archived-early-forward", name: "Archive Sofia Wells", primaryRole: "ST", position: "Forward",
    createdAt: "2025-12-02T14:00:00Z", archivedAt: "2026-06-15T14:00:00Z" };
  const lateDefender = { id: "qa-archived-late-defender", name: "Archive Iris Rojas", primaryRole: "CB", position: "Defender",
    createdAt: "2026-07-15T14:00:00Z", archivedAt: "2026-09-10T14:00:00Z" };
  const archivedPlayers = [earlyDefender, earlyForward, lateDefender]
    .map((player) => ({ archiveVersion: 1, countsInSquad: true, rosterType: "squad", ...player }));
  const seasonMethods = [];
  const statQueries = [];
  await page.route("**/api/team-seasons", (route) => {
    seasonMethods.push(route.request().method());
    return route.fulfill({ json: {
      ok: true, team: { id: wellnessTeamId, name: "North Carolina Courage" },
      seasons: [autumn, spring], homeSeasonId: autumn.id,
    } });
  });
  await page.route("**/api/performance-load-plan?*", (route) => {
    const query = Object.fromEntries(new URL(route.request().url()).searchParams);
    statQueries.push(query);
    if (query.view === "archived-gps-range") {
      const totals = { distance: 12000, hsr: 600, sprint: 90 };
      const metrics = Object.fromEntries(Object.entries(totals).map(([key, average]) => [key, { average, players: 1 }]));
      return route.fulfill({ json: {
        ok: true, playerId: query.player, from: query.from, through: query.through,
        gpsRange: { status: "ready", all: { activities: 3, metrics } },
      } });
    }
    if (query.view === "archived-week") {
      return route.fulfill({ json: {
        ok: true, week: query.week, canEdit: false, planningSources: { playerIds: [query.player] },
        records: [{ kind: "baseline", subjectKey: `player:${query.player}`, activityId: "", targets: { distance: 4000, hsr: 200, sprint: 30 } }],
        gpsActuals: { status: "ready", rows: [] },
      } });
    }
    return route.fulfill({ json: {
      ok: true, week: query.week, players: [], activities: [], linkedPlayerIds: [], rpe: [], wellness: [],
    } });
  });
  const archivedAvailability = [
    { date: "2025-11-14", status: "available", actualParticipation: 100 },
    { date: "2025-12-31", status: "modified", actualParticipation: 75 },
    { date: "2026-03-02", status: "unavailable", actualParticipation: 0 },
  ].map((entry) => ({
    id: `qa-archive-medical-${entry.date}`, playerId: earlyDefender.id, activityType: "training",
    activityId: `qa-training-${entry.date}`, participation: entry.actualParticipation, ...entry,
  }));
  const { view: squad, search: squadSearch } = await openSquad(page, "light", 390, { archivedPlayers, archivedAvailability });
  await page.evaluate(() => {
    window.platformAuthStore = { ...window.platformAuthStore, getAccessToken: async () => "squad-archive-seasons.fixture" };
  });
  await expect(squad.getByRole("button", { name: "Archive", exact: true })).toHaveCount(0);
  await expect(squad.getByRole("combobox", { name: "Filter by season" })).toHaveCount(0);
  await expect(squad.locator(`[data-player-profile-select="${lateDefender.id}"]`)).toHaveCount(0);
  await squadSearch.fill("Contrast QA Available");
  const view = await openSquadArchive(page);
  const season = view.getByRole("combobox", { name: "Filter by season" });
  const row = (id) => view.locator(`[data-player-profile-select="${id}"]`);
  await expect(season).toBeEnabled();
  await expect(season).toHaveValue("");
  await expect(row(lateDefender.id)).toBeVisible();

  await season.focus();
  await season.selectOption(spring.id);
  await expect(season).toBeFocused();
  await expect(row(earlyDefender.id)).toBeVisible();
  await expect(row(earlyForward.id)).toBeVisible();
  await expect(row(lateDefender.id)).toHaveCount(0);

  const roleFilter = view.getByRole("combobox", { name: "Filter by role group" });
  await roleFilter.selectOption("defender");
  await expect(season).toHaveValue(spring.id);
  await expect(row(earlyForward.id)).toHaveCount(0);
  const search = view.getByRole("searchbox", { name: "Search archived players" });
  await search.fill("Iris");
  await expect(row(earlyDefender.id)).toHaveCount(0);
  await expect(row(lateDefender.id)).toHaveCount(0);
  await search.fill("Rojas");
  await row(earlyDefender.id).press("Enter");
  const profile = view.getByRole("dialog", { name: "Archive Maya Rojas player profile" });
  await expect(profile.locator("[data-squad-profile-season]")).toContainText(spring.label);
  await profile.getByRole("button", { name: "Performance", exact: true }).click();
  const metrics = profile.getByRole("region", { name: "Season GPS summary" });
  await expect(metrics.locator("dd")).toHaveText(["12 km", "600 m", "90 m", "—", "—", "—"]);
  await expect(metrics.getByText(/3 sessions with GPS/)).toBeVisible();
  const week = profile.getByLabel("Week of");
  await expect(week).toHaveAttribute("min", spring.startsOn);
  await expect(week).toHaveAttribute("max", spring.endsOn);
  await week.fill(spring.startsOn);
  await expect.poll(() => statQueries).toContainEqual({
    view: "archived-week", player: earlyDefender.id, week: "2025-11-10", from: spring.startsOn, through: spring.endsOn,
  });
  expect(statQueries.filter(({ view }) => view === "archived-gps-range")).toEqual([{
    view: "archived-gps-range", player: earlyDefender.id, from: spring.startsOn, through: spring.endsOn,
  }]);
  await profile.getByRole("button", { name: "Medical", exact: true }).click();
  const availability = profile.locator("[data-squad-training-history]");
  await expect(availability.getByLabel("Training availability period")).toBeHidden();
  await expect(availability.locator("[data-squad-training-result]")).toContainText("75%");
  await expect(availability.getByText("1 training day with data")).toBeVisible();
  await profile.getByRole("button", { name: /close/i }).click();
  await season.selectOption(autumn.id);
  await expect(row(earlyDefender.id)).toHaveCount(0);
  await expect(row(lateDefender.id)).toBeVisible();
  expect(seasonMethods.length).toBeGreaterThan(0);
  expect(seasonMethods.every((method) => method === "GET")).toBe(true);

  await page.getByRole("group", { name: "Team account views" })
    .getByRole("button", { name: "Staff accounts", exact: true }).click();
  await expect(view).toBeHidden();
  await expect(view.locator("#playerProfilesWorkspace")).toHaveCount(0);
  await openPlatformWorkspace(page, "player-profiles");
  await expect(squadSearch).toHaveValue("Contrast QA Available");
  await expect(squad.locator(`[data-player-profile-select="${available}"]`)).toBeVisible();
});

test("Squad History combines saved IDP and Player App events and loads older activity", async ({ page }) => {
  const makeEvent = (id, source, kind, title, createdAt) => ({ id, source, kind, title, createdAt });
  const requested = [];
  await page.route((url) => url.searchParams.get("action") === "player-history", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const playerId = params.get("playerId");
    requested.push(playerId);
    if (playerId !== injured) return route.fulfill({ json: { ok: true, events: [] } });
    if (params.get("cursor") === "idp-older") return route.fulfill({ json: { ok: true, events: [
      makeEvent("old-focus", "idp", "focus.archived", "Focus archived", "2026-08-01T16:00:00Z"),
    ] } });
    return route.fulfill({ json: { ok: true, nextCursor: "idp-older", events: [
      makeEvent("focus-1", "idp", "focus.created", "Focus created", "2026-09-15T15:00:00Z"),
      makeEvent("feedback-1", "player-app", "feedback.submitted", "Player App feedback submitted", "2026-09-15T12:00:00Z"),
    ] } });
  });
  await page.route((url) => url.searchParams.get("action") === "player-clip-history", (route) => {
    const playerId = new URL(route.request().url()).searchParams.get("recipientId");
    return route.fulfill({ json: { ok: true, events: playerId === injured ? [
      makeEvent("clip-1", "player-app", "video.shared", "Clip shared in Player App", "2026-09-15T14:00:00Z"),
    ] : [] } });
  });
  await page.route((url) => url.searchParams.get("view") === "player-history", (route) => {
    const playerId = new URL(route.request().url()).searchParams.get("playerId");
    return route.fulfill({ json: { ok: true, events: playerId === injured ? [{
      ...makeEvent("wellness-1", "player-app", "wellness", "Wellness submitted", "2026-09-15T13:00:00Z"),
      privateNote: "Sensitive test data",
    }] : [] } });
  });
  const { view } = await openSquad(page, "light", 390, { denseHistory: true });
  await page.evaluate(() => { window.platformAuthStore.getAccessToken = async () => "qa-history-token"; });
  await view.locator(`[data-player-profile-select="${injured}"]`).press("Enter");
  const dialog = view.getByRole("dialog", { name: "Contrast QA Injured player profile" });
  expect(requested).toEqual([]);
  await dialog.getByRole("button", { name: "History", exact: true }).click();
  const history = dialog.locator(".squad-profile-history");
  const filters = history.getByRole("group", { name: "Filter history by source" });
  await expect(history.locator('[data-squad-history-event]:visible')).toHaveCount(80);
  await expect(history.getByText("Focus created", { exact: true })).toBeHidden();
  await expect(history).not.toContainText("Sensitive test data");
  await filters.getByRole("button", { name: "IDP", exact: true }).click();
  await expect(history.getByText("Focus created", { exact: true })).toBeVisible();
  await expect(history.getByText("Clip shared in Player App", { exact: true })).toBeHidden();
  await history.getByRole("button", { name: "Load older activity" }).click();
  await expect(history.getByText("Focus archived", { exact: true })).toBeVisible();
  await expect(filters.getByRole("button", { name: "IDP", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(history.getByRole("button", { name: "Load older activity" })).toBeHidden();
  await filters.getByRole("button", { name: "Player App", exact: true }).click();
  await expect(history.locator('[data-squad-history-source="player-app"]:visible .squad-history-event-copy > strong')).toHaveText([
    "Clip shared in Player App", "Wellness submitted", "Player App feedback submitted",
  ]);
  await expect(history.getByText("Focus archived", { exact: true })).toBeHidden();
  await filters.getByRole("button", { name: "All activity", exact: true }).click();
  await expect(history.getByText("Updated training role", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Close player profile" }).click();
  await view.locator(`[data-player-profile-select="${available}"]`).press("Enter");
  const nextDialog = view.getByRole("dialog", { name: "Contrast QA Available player profile" });
  await nextDialog.getByRole("button", { name: "History", exact: true }).click();
  await expect.poll(() => requested.includes(available)).toBe(true);
  await expect(nextDialog.getByText("Wellness submitted", { exact: true })).toHaveCount(0);
});

for (const [width, mode] of [[1418, "light"], [320, "dark"]]) {
  test(`Squad Medical shows player training availability by season and date at ${width}px`, async ({ page }, testInfo) => {
    const { view } = await openSquad(page, mode, width, { priorAvailability: true });
    await view.locator(`[data-player-profile-select="${injured}"]`).press("Enter");
    const dialog = view.getByRole("dialog", { name: "Contrast QA Injured player profile" });
    const medicalTab = dialog.getByRole("button", { name: "Medical", exact: true });
    await medicalTab.click();
    const card = dialog.locator("[data-squad-training-history]");
    const period = card.getByRole("combobox", { name: "Training availability period" });
    const result = card.getByRole("status");
    const today = dialog.locator(".squad-medical-current strong");
    const currentStatus = await today.innerText();
    await expect(period).toHaveValue("2026");
    await expect(result).toContainText("50%");
    await expect(result).toContainText("2 training days with data");
    await expect(card.getByRole("list", { name: "Monthly breakdown" })).toContainText(/Sept? 2026/);

    await expect(period.getByRole("option", { name: "2025 season" })).toHaveCount(1);
    await period.selectOption("2025");
    await expect(result).toContainText("75%");
    await expect(result).toContainText("1 training day with data");
    await expect(card.getByRole("list", { name: "Monthly breakdown" })).toContainText("Dec 2025");

    await period.selectOption("custom");
    const start = card.getByLabel("From", { exact: true });
    const end = card.getByLabel("To", { exact: true });
    const apply = card.getByRole("button", { name: "Apply dates" });
    await expect(start).toBeFocused();
    await start.fill("2026-09-14");
    await end.fill("2026-09-13");
    await apply.click();
    await expect(card.getByRole("alert")).toContainText("on or before");
    await end.fill("2026-09-14");
    await apply.press("Enter");
    await expect(result).toContainText("0%");
    await expect(result).toContainText("1 training day with data");
    await expect(card.getByRole("list", { name: "Daily breakdown" })).toContainText(/14 Sept?/);
    await expect(today).toHaveText(currentStatus);
    await expect(view.locator("[data-squad-availability-summary]")).toHaveText("Season");
    await expect.poll(() => dialog.evaluate((modal) => modal.scrollWidth - modal.clientWidth)).toBeLessThanOrEqual(1);
    await dialog.screenshot({ path: testInfo.outputPath("availability-date-range.png"), animations: "disabled" });

    await start.fill("2026-09-11");
    await end.fill("2026-09-13");
    await apply.click();
    await expect(result).toContainText("No training data in this period");
    await expect(period).toBeVisible();
    await expect(card.getByRole("list")).toHaveCount(0);

    await start.fill("2025-12-31");
    await end.fill("2026-09-10");
    await apply.click();
    await expect(result).toContainText("88%");
    await expect(result).toContainText("2 training days with data");
    await dialog.getByRole("button", { name: "Overview", exact: true }).click();
    await medicalTab.click();
    await expect(period).toHaveValue("custom");
    await expect(result).toContainText("88%");
  });
}

for (const [width, mode] of [[1440, "light"], [390, "dark"]]) {
  test(`Squad profile presents each tab and keeps keyboard focus at ${width}px in ${mode}`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const { view } = await openSquad(page, mode, width);
    const player = view.locator(`[data-player-profile-select="${injured}"]`);
    const dialog = view.getByRole("dialog", { name: "Contrast QA Injured player profile" });
    const close = dialog.getByRole("button", { name: "Close player profile" });
    const tabs = dialog.locator(".squad-profile-tabs");
    const tab = (key) => tabs.locator(`[data-player-profile-tab="${key}"]`);

    await player.press("Enter");
    await expect(close).toBeFocused();
    await expect(tabs.getByRole("button")).toHaveText(["Overview", "Medical", "Performance", "Notes", "History"]);
    await expect(tabs.locator('button svg[aria-hidden="true"]')).toHaveCount(5);
    await expect.poll(() => tabs.evaluate((nav, narrow) => {
      const navBounds = nav.getBoundingClientRect();
      const icons = Array.from(nav.querySelectorAll("button svg"), (icon) => icon.getBoundingClientRect());
      const buttons = Array.from(nav.querySelectorAll("button"), (button) => button.getBoundingClientRect());
      return {
        allIconsCompact: icons.every(({ width, height }) => width > 0 && width <= 24 && height > 0 && height <= 24),
        allTabsFit: nav.scrollWidth <= nav.clientWidth + 1 && buttons.every(({ left, right, top, bottom }) =>
          left >= navBounds.left - 1 && right <= navBounds.right + 1 && top >= navBounds.top - 1 && bottom <= navBounds.bottom + 1
        ),
        touchTargets: !narrow || buttons.every(({ width, height }) => width >= 44 && height >= 44),
      };
    }, width < 760)).toEqual({ allIconsCompact: true, allTabsFit: true, touchTargets: true });

    async function checkPanel(key, title) {
      await expect(tabs.locator('[aria-current="true"]')).toHaveCount(1);
      await expect(tab(key)).toHaveAttribute("aria-current", "true");
      await expect(dialog.locator(".squad-player-workbench")).toHaveAttribute("data-active-tab", key);
      const heading = dialog.getByRole("heading", { name: title, exact: true });
      await expect(heading).toHaveCount(1);
      await expect(heading).toBeVisible();
      await expect.poll(() => dialog.evaluate((modal) => modal.scrollWidth - modal.clientWidth)).toBeLessThanOrEqual(1);
      if (key !== "history") await expect(dialog.locator("[data-player-profile-remove]")).toHaveCount(0);
    }

    async function openPanel(key, title) {
      await tab(key).press("Enter");
      await checkPanel(key, title);
      await expect(tab(key)).toBeFocused();
    }

    async function capturePanel(key) {
      if (width === 1440 || ["overview", "medical", "notes", "history", "history-expanded"].includes(key)) {
        await dialog.screenshot({ path: testInfo.outputPath(`profile-${key}.png`), animations: "disabled" });
      }
    }

    const overviewName = dialog.getByRole("textbox", { name: "Name", exact: true });
    await checkPanel("overview", "Profile settings");
    await expect(overviewName).toHaveValue("Contrast QA Injured");
    await expect(dialog.getByRole("combobox", { name: "Primary role" })).toHaveValue("CB");
    await expect(dialog.locator('input[name="secondaryRoles"][value="LB"]')).toBeChecked();
    const idpStatus = dialog.getByRole("combobox", { name: "IDP status", exact: true });
    await expect(idpStatus).toBeVisible();
    await expect(idpStatus).toHaveValue("active");
    await capturePanel("overview");

    await openPanel("medical", "Medical Snapshot");
    await expect(overviewName).toBeHidden();
    await expect(idpStatus).toHaveCount(0);
    const medical = dialog.locator(".squad-medical-snapshot");
    await expect(medical.getByText("Current availability", { exact: true })).toBeVisible();
    await expect(medical.getByRole("heading", { name: "Plan and recommendations" })).toBeVisible();
    await expect(medical.getByText("Expected return", { exact: true })).toBeVisible();
    await expect(medical.getByRole("heading", { name: "Training availability" })).toBeVisible();
    await expect(dialog.locator("#playerProfileEditForm")).toBeHidden();
    await capturePanel("medical");

    await openPanel("performance", "Performance notes");
    const records = dialog.locator(".squad-performance-records");
    await expect(records.getByRole("heading", { name: "Match / Load / Analysis" })).toBeVisible();
    const matchRecords = records.locator("dl > div").filter({ hasText: "Match records" }).locator("dd");
    await expect(matchRecords).toHaveText("1");
    await expect(dialog.getByRole("textbox", { name: "Performance notes" })).toHaveValue("Monitor high-speed running.");
    await expect(dialog.getByRole("textbox", { name: "Scouting / analysis notes" })).toHaveValue("Track build-up decisions.");
    const plan = dialog.getByRole("link", { name: "Open performance plan" });
    await expect(plan).toHaveAttribute("href", `?workspace=performance-room&performancePlayer=${injured}`);
    await capturePanel("performance");

    await openPanel("notes", "Staff notes");
    await expect(dialog.getByRole("textbox", { name: "Coach notes" })).toHaveValue("Check in before the next training session.");
    const analysisNotes = dialog.getByRole("textbox", { name: "Analysis notes", exact: true });
    await expect(analysisNotes).toHaveValue("Review first-half positioning.");
    await expect(dialog.getByRole("textbox", { name: "Performance notes" })).toBeHidden();
    await capturePanel("notes");
    await analysisNotes.press("Tab");
    await expect(close).toBeFocused();

    await openPanel("history", "Player Work History");
    const history = dialog.getByRole("list", { name: "History for Contrast QA Injured" });
    const visibleDays = history.locator("[data-squad-history-day]:visible");
    const dayKeys = () => visibleDays.evaluateAll((days) => days.map((day) => day.querySelector("h3 time")?.dateTime));
    const event = (source) => history.locator(`[data-squad-history-source="${source}"]`);
    const roleEdit = event("squad").filter({ hasText: "Updated training role" });
    const disclosure = roleEdit.locator("details");
    const summary = disclosure.locator("summary");
    const body = disclosure.locator(".squad-history-details");
    const filter = (source) => dialog.locator(`button[data-squad-history-filter="${source}"]`);
    const allDays = ["2026-09-14", "2026-09-13", "2026-09-10", "2026-09-01"];
    await expect.poll(dayKeys).toEqual(allDays);
    const latestEntries = visibleDays.first().locator("summary");
    await expect(latestEntries).toHaveText([/Medical recommendation/, /Updated shirt number/]);
    await expect(roleEdit).toHaveCSS("display", "grid");
    await expect(summary).toContainText(/Squad Room/);
    await expect(summary).toContainText(/QA Coach/);
    await expect(disclosure).toHaveJSProperty("open", false);
    await expect(body).toBeHidden();
    await expect(filter("all")).toHaveAttribute("aria-pressed", "true");
    await expect(dialog.locator("#playerProfileEditForm")).toBeHidden();
    await capturePanel("history");

    await summary.press("Enter");
    await expect(disclosure).toHaveJSProperty("open", true);
    await expect(body).toBeVisible();
    await expect(body).toContainText(/Primary role/);
    await expect(summary).toHaveCSS("outline-style", "solid");
    await expect(summary).toHaveCSS("outline-width", "2px");
    await expect.poll(() => dialog.evaluate((modal) => modal.scrollWidth - modal.clientWidth)).toBeLessThanOrEqual(1);
    await capturePanel("history-expanded");
    await summary.press("Space");
    await expect(disclosure).toHaveJSProperty("open", false);
    await expect(summary).toBeFocused();

    await filter("squad").press("Enter");
    await expect(filter("squad")).toHaveAttribute("aria-pressed", "true");
    await expect(filter("all")).toHaveAttribute("aria-pressed", "false");
    await expect(filter("squad")).toBeFocused();
    await expect.poll(dayKeys).toEqual(["2026-09-14", "2026-09-13"]);
    await expect(history.locator('[data-squad-history-source="medical"]:visible')).toHaveCount(0);

    await filter("medical").press("Enter");
    await expect(filter("medical")).toHaveAttribute("aria-pressed", "true");
    await expect(filter("squad")).toHaveAttribute("aria-pressed", "false");
    await expect.poll(dayKeys).toEqual(["2026-09-14", "2026-09-10", "2026-09-01"]);
    await expect(history.locator('[data-squad-history-source="squad"]:visible')).toHaveCount(0);

    await filter("all").press("Enter");
    await expect(filter("all")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(dayKeys).toEqual(allDays);

    const lastSummary = history.locator("summary:visible").last();
    const archive = dialog.getByRole("button", { name: "Archive player", exact: true });
    const remove = dialog.getByRole("button", { name: "Remove player", exact: true });
    await lastSummary.press("Tab");
    await expect(archive).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(remove).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(remove).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(archive).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(lastSummary).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(player).toBeFocused();
  });
}

for (const width of [1440, 1024, 390, 320]) {
  for (const mode of ["light", "dark"]) {
    test(`Squad theme keeps controls readable and return dates contained at ${width}px in ${mode}`, async ({ page }, testInfo) => {
      test.setTimeout(90_000);
      const dark = mode === "dark";
      const mobile = width <= 820;
      const { view, search } = await openSquad(page, mode, width);
      const heading = view.locator(".squad-command-title h1");
      const topline = view.locator(".squad-command-bar");
      const toolbar = view.getByRole("group", { name: "Squad list controls" });
      const add = view.getByRole("button", { name: "Add player", exact: true });
      const panel = cssRgb(dark ? midnatt.panel : [255, 255, 255]);
      const focus = cssRgb(dark ? midnatt.action : [0, 102, 204]);
      await expect(topline).toHaveCSS("background-color", cssRgb(dark ? midnatt.page : [245, 245, 247]));
      await expectContrast(heading, ".squad-command-bar");
      await expect(toolbar).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(toolbar.getByText("Role", { exact: true })).toBeVisible();
      await expect(toolbar.getByRole("button", { name: "Archive", exact: true })).toHaveCount(0);
      const [searchBox, toolbarBox] = await Promise.all([search.boundingBox(), toolbar.boundingBox()]);
      expect(mobile ? searchBox.height : searchBox.width).toBeGreaterThanOrEqual(mobile ? 44 : 300);
      if (!mobile) expect(searchBox.width).toBeLessThan(toolbarBox.width * .6);
      await expectContrast(search, null, "::placeholder");
      const searchIcon = view.locator(".squad-search-icon");
      await expect(searchIcon).toBeVisible();
      await expect(searchIcon).toHaveAttribute("aria-hidden", "true");
      await expect.poll(async () => {
        const sample = await searchIcon.evaluate((icon) => {
          const input = icon.parentElement?.querySelector("input");
          if (!icon.isConnected || !input) return null;
          const inputStyle = getComputedStyle(input);
          const textStart = input.getBoundingClientRect().left + parseFloat(inputStyle.paddingLeft);
          return {
            foreground: getComputedStyle(icon).color,
            background: inputStyle.backgroundColor,
            clearsText: icon.getBoundingClientRect().right < textStart,
          };
        });
        return sample && {
          hasContrast: colorRatio(sample.foreground, sample.background) >= 3,
          clearsText: sample.clearsText,
        };
      }).toEqual({ hasContrast: true, clearsText: true });
      await expectContrast(add);
      if (!mobile) {
        // Availability hydration can replace the roster between locating headers and reading their styles.
        await expect(async () => {
          const headerColors = await view.locator('[data-squad-roster-section="squad"] .squad-table th:visible').evaluateAll((headers) => headers.map((header) => {
            const { color, backgroundColor } = getComputedStyle(header);
            return [color, backgroundColor];
          }));
          expect(headerColors).toHaveLength(6);
          expect(Math.min(...headerColors.map(([fg, bg]) => colorRatio(fg, bg)))).toBeGreaterThanOrEqual(4.5);
        }).toPass({ timeout: 10_000 });
      }
      const day = view.locator(`[data-player-profile-select="${injured}"]`);
      const badge = day.locator(".squad-return-date");
      const correct = view.locator(`[data-player-profile-select="${available}"] .squad-status-pill`);
      await expect(badge).toContainText("Expected back");
      await expect(day.locator(".squad-status-pill")).toHaveText("Injured");
      await expect(correct).toHaveText("Available");
      await expectContrast(day.locator(".squad-status-pill"), ".squad-player-row");
      await expectContrast(badge, ".squad-player-row");
      const bounds = await badge.evaluate((badge) => {
        const box = badge.getBoundingClientRect();
        const cell = badge.closest("td").getBoundingClientRect();
        const next = badge.closest("tr").querySelector(".squad-table-idp").getBoundingClientRect();
        return { contained: box.left >= cell.left - 1 && box.right <= cell.right + 1,
          idpRight: box.right <= next.left + 1, idpBelow: box.bottom <= next.top + 1 };
      });
      expect(bounds.contained).toBe(true);
      expect(mobile ? bounds.idpBelow : bounds.idpRight).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

      await search.press("Tab");
      const roleFilter = view.getByLabel("Filter by role group");
      await expect(roleFilter).toBeFocused();
      await expect(roleFilter).toHaveCSS("outline-color", focus);
      await expect(roleFilter).toHaveCSS("outline-style", "solid");
      await expect(roleFilter).toHaveCSS("box-shadow", "none");
      await add.hover();
      if (dark) await expect(add).toHaveCSS("box-shadow", "none");
      await search.fill("Contrast QA");
      await expect(view.locator(".squad-table tbody .squad-player-row")).toHaveCount(2);
      await page.screenshot({ path: testInfo.outputPath("roster.png"), animations: "disabled" });

      await day.press("Enter");
      const dialog = view.locator(".squad-profile-modal[role=dialog]");
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveCSS("background-color", panel);
      const activeTab = dialog.locator(".squad-profile-tabs [aria-current=true]");
      await expect(activeTab).toHaveText("Overview");
      await expect(activeTab).toHaveCSS("background-color", cssRgb(dark ? midnatt.selected : [234, 244, 255]));
      await expectContrast(activeTab);
      const primaryRole = dialog.getByRole("combobox", { name: "Primary role", exact: true });
      await expect(primaryRole).toHaveCSS("height", await dialog.getByLabel("Position", { exact: true }).evaluate(
        (control) => getComputedStyle(control).height,
      ));
      const roleField = dialog.locator(".squad-secondary-role-field");
      const roleLegend = roleField.locator("legend");
      await expectContrast(roleLegend, ".squad-editor-section");
      const roleTrigger = roleField.getByRole("button", { name: "Secondary roles", exact: true });
      const roleMenu = dialog.locator("[data-squad-secondary-role-menu]");
      await expect(roleTrigger).toContainText(/LB.*6/);
      await expect(roleMenu).toBeHidden();
      const primaryBounds = await primaryRole.boundingBox();
      const secondaryBounds = await roleTrigger.boundingBox();
      expect(secondaryBounds.x).toBeGreaterThan(primaryBounds.x + primaryBounds.width);
      expect(Math.abs(secondaryBounds.y - primaryBounds.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(secondaryBounds.width - primaryBounds.width)).toBeLessThanOrEqual(1);
      const collapsedHeight = (await roleField.boundingBox()).height;
      expect(collapsedHeight).toBeLessThanOrEqual(72);

      await primaryRole.press("Tab");
      await expect(roleTrigger).toBeFocused();
      await roleTrigger.press("Enter");
      await expect(roleMenu).toBeVisible();
      expect((await roleMenu.boundingBox()).width).toBeGreaterThan(secondaryBounds.width);
      expect((await roleField.boundingBox()).height).toBeCloseTo(collapsedHeight, 0);
      const selectedRole = roleMenu.locator(".squad-secondary-role-option > input:checked + .squad-secondary-role-chip").first();
      await expect(selectedRole).toHaveText("LB");
      await expectContrast(selectedRole);
      for (const group of ["Goalkeeper", "Defenders", "Midfielders", "Forwards"]) {
        await expect(roleMenu.getByText(group, { exact: true })).toBeVisible();
      }
      const roleInputs = roleMenu.locator('input[type="checkbox"][name="secondaryRoles"]');
      expect(await roleInputs.evaluateAll((inputs) => inputs.map((input) => input.value)))
        .toEqual(["GK", "LB", "CB", "RB", "LWB", "RWB", "6", "8", "10", "LW", "RW", "ST"]);
      await expect(roleMenu.locator('input[name="secondaryRoles"][value="CB"]')).toBeDisabled();
      if (mobile) {
        const menuBounds = await roleMenu.boundingBox();
        expect(menuBounds.x).toBeGreaterThanOrEqual(0);
        expect(menuBounds.x + menuBounds.width).toBeLessThanOrEqual(width + 1);
        expect(menuBounds.y).toBeGreaterThanOrEqual(0);
        expect(menuBounds.y + menuBounds.height).toBeLessThanOrEqual(851);
        expect(await roleMenu.evaluate((menu) => menu.scrollWidth - menu.clientWidth)).toBeLessThanOrEqual(1);
      }
      if (width === 1440 || width === 390) {
        await page.screenshot({ path: testInfo.outputPath("profile-secondary-roles.png"), animations: "disabled" });
      }
      await page.keyboard.press("Escape");
      await expect(dialog).toBeVisible();
      await expect(roleMenu).toBeHidden();
      await expect(roleTrigger).toBeFocused();
      if (dark) await expect(dialog.locator(".squad-profile-modal-close")).toHaveCSS("box-shadow", "none");
      if (width === 1440 || width === 390) {
        await page.screenshot({ path: testInfo.outputPath("profile.png"), animations: "disabled" });
      }
      await dialog.locator(".squad-profile-modal-close").click();
      await expect(dialog).toBeHidden();
    });
  }
}
