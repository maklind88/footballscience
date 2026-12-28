import { expect, test } from "@playwright/test";
import { defaultMedicalPlayers } from "../src/modules/medical/medical-default-roster.mjs";
import { useSessionsCentralFixture } from "./helpers/session-goalkeeper-central-fixture.mjs";

const medicalKey = "football-medical-team-v1";
const date = "2026-12-01";
const otherDate = "2026-12-02";

function goalkeeperMedicalEntries(players, days) {
  const rosterVersion = "qa-gk-requests";
  const roster = players.map((player) => ({
    ...player, primaryRole: player.position, rosterType: "squad", countsInSquad: true, status: "available",
  }));
  return {
    "football-player-profiles-v1": JSON.stringify({
      schemaVersion: 3, rosterVersion, players: roster, removedPlayerIds: defaultMedicalPlayers.map(({ id }) => id),
    }),
    [medicalKey]: JSON.stringify({
      rosterVersion, selectedDate: date, players: roster, injuryPlans: [],
      records: days.flatMap((day) => roster
        .filter((player) => player.participation !== null)
        .map((player) => ({
          id: `availability-${player.id}`, playerId: player.id, date: day,
          participation: player.participation, createdAt: `${day}T08:00:00Z`,
        }))),
    }),
  };
}

test("GK mode saves a separate daily plan and follows the first Team block at its medical cap", async ({ page }) => {
  const teamBlocks = [
    { id: "warm-up", label: "Warm Up", title: "Warm Up", minutes: 10 },
    { id: "build-up", label: "Block 1", title: "Build-up", minutes: 20, objective: "First line" },
    { id: "possession", label: "Block 2", title: "Possession", minutes: 15 },
  ];
  const sessions = {
    [date]: {
      id: `session-${date}`, date, title: "Training", blocks: teamBlocks,
      goalkeeperPlan: { blocks: [], joinBlockId: "build-up" },
    },
    [otherDate]: { id: `session-${otherDate}`, date: otherDate, title: "Training", blocks: [] },
  };
  await page.clock.setFixedTime(new Date(`${date}T16:00:00Z`));
  const server = await useSessionsCentralFixture(page, sessions, goalkeeperMedicalEntries([
    { id: "keeper-available", name: "Available Keeper", position: "GK", participation: 100 },
  ], [date]));
  await page.goto("/?workspace=session-planner");
  await page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isKeyHydrated?.("football-session-planner-v3"));
  const intro = page.getByRole("button", { name: "Close introduction", exact: true });
  if (await intro.isVisible()) await intro.click();

  const root = page.locator("#sessionPlannerWorkspace");
  const teamMode = root.locator('[data-session-training-mode="team"]');
  const goalkeeperMode = root.locator('[data-session-training-mode="gk"]');
  const teamRows = root.locator(".session-exercise-list .session-block-row");
  const goalkeeperRows = root.locator("[data-session-gk-block]");
  const addGoalkeeper = async () => {
    await root.locator("[data-session-gk-add]").click();
    await root.getByRole("menu").getByRole("button", { name: "New exercise", exact: true }).click();
  };
  const form = root.locator("[data-session-gk-form]");
  const currentBlockLabel = form.locator(".session-builder-block-label");
  const exerciseLabels = root.locator("[data-session-gk-block] > span");
  const objective = form.getByRole("textbox", { name: "Objective", exact: true });
  const objectiveText = "Set before the shot.\nRecover into the next action.";
  const field = (name) => form.locator(`[data-session-gk-field="${name}"]`);
  const title = form.locator(".session-builder-identity").getByRole("textbox", { name: "Name", exact: true });
  const timeline = root.getByRole("region", { name: "Team timeline", exact: true });
  const join = timeline.locator('[aria-current="true"]');
  const timing = root.locator("[data-session-gk-timing-summary]");
  const timingValues = timing.locator("dd");
  const planningTime = root.getByRole("group", { name: "Goalkeeper time before joining the team", exact: true });
  const readPlan = () => server.state.sessions[date].goalkeeperPlan;

  await expect(teamRows).toHaveCount(3);
  await expect(root.getByLabel("Total training time")).toContainText("45 min");
  await expect(form).toHaveCount(0);
  await goalkeeperMode.click();
  await expect(root.locator(".session-gk-timing-card > [data-session-review-local]:last-child")).toBeVisible();
  await expect(planningTime).toHaveText("GK —");
  await expect(root.locator(".session-gk-timing-card select")).toHaveCount(0);
  await expect(join).toHaveCount(0);
  await expect(planningTime.locator('span + svg[aria-hidden="true"][focusable="false"]')).toBeVisible();
  await expect(teamRows).toHaveCount(0);
  await expect(goalkeeperRows).toHaveCount(0);
  const builder = root.locator(".session-gk-builder");
  await expect(builder.locator(":scope > .session-empty-state")).toHaveText("Add a block to start building this session.");
  await expect(builder.getByRole("heading")).toHaveCount(0);
  await addGoalkeeper();
  await expect(currentBlockLabel).toHaveText("GK Block 1");
  await expect(exerciseLabels).toHaveText(["GK Block 1"]);
  await expect(title).toBeFocused();
  await expect(field("title")).toHaveCount(1);
  await expect(form.locator(".session-builder-toolbar").getByRole("spinbutton", { name: "Minutes", exact: true })).toBeVisible();
  await expect(title).toHaveAttribute("style", /height:/);
  const oneLineHeight = (await title.boundingBox()).height;
  await title.fill("Footwork and handling before moving into reactive saves, recovery steps and starting positions for the next finishing exercise");
  await expect.poll(async () => (await title.boundingBox()).height).toBeGreaterThan(oneLineHeight);
  await title.fill("Footwork and set");
  await title.press("Enter");
  await expect.poll(() => readPlan()?.blocks[0]?.title).toBe("Footwork and set");
  await expect(goalkeeperRows.locator("[data-session-gk-drill-title]")).toHaveText("Footwork and set");
  await field("minutes").fill("8");
  const labels = ["Objective", "Why", "Organization", "Measure & Material", "Principles & Coaching Points"];
  const exerciseFields = form.locator(".session-builder-fields textarea");
  await expect(exerciseFields).toHaveCount(labels.length);
  for (const [index, label] of labels.entries()) {
    await expect(exerciseFields.nth(index)).toHaveAccessibleName(new RegExp(`^${label}$`, "i"));
  }
  await expect(objective).toHaveValue("");
  await objective.fill(objectiveText);
  await field("setup").fill("Two stations with three reps");
  await field("equipment").fill("Cones and balls");
  const save = form.locator('button[type="submit"]');
  if (await save.isVisible()) await save.click();
  else await field("equipment").blur();

  await expect.poll(readPlan).toMatchObject({
    blocks: [{
      title: "Footwork and set", minutes: 8, objective: objectiveText,
      setup: "Two stations with three reps", equipment: "Cones and balls",
    }],
  });
  const drillId = readPlan().blocks[0].id;
  expect(server.state.sessions[date].blocks).toEqual(teamBlocks);
  await teamMode.click();
  await root.locator('[data-session-block-id="possession"]').click();
  await root.getByRole("button", { name: "Request one more goalkeeper for Possession", exact: true }).click();
  await expect.poll(() => server.state.sessions[date].blocks[2].goalkeeperRequirement)
    .toEqual({ count: 1, inherit: true });
  const revisionAtHandover = server.revision;
  await goalkeeperMode.click();
  await expect(join).toHaveAttribute("data-session-gk-team-row", "possession");
  await expect(planningTime).toHaveText("GK 30 min");
  expect(server.revision).toBe(revisionAtHandover);
  await expect(timeline.getByRole("columnheader")).toHaveText(["Team timeline", "Team", "GK coach"]);
  await expect(timeline.locator(".session-gk-team-offset")).toHaveText(["0–10 min", "10–30 min", "30–45 min"]);
  await expect(timeline.locator("[data-session-gk-with-coach]")).toHaveText(["1", "1", "0"]);
  await expect(timing.locator("dt")).toHaveText(["GK planned", "Join the team"]);
  await expect(timingValues).toHaveText(["8 min", "30 min"]);
  await expect(timing).toContainText("22 min available before joining.");
  expect(readPlan().joinBlockId).toBe("build-up");
  expect(server.state.sessions[date].blocks).toMatchObject(teamBlocks);
  expect(server.state.sessions[otherDate]).toEqual(sessions[otherDate]);

  await root.locator(`[data-session-date="${otherDate}"]`).click();
  await expect(goalkeeperRows).toHaveCount(0);
  await expect(planningTime).toHaveText("GK —");
  await root.locator(`[data-session-date="${date}"]`).click();
  await expect(planningTime).toHaveText("GK 30 min");
  await expect(root.locator(`[data-session-gk-block="${drillId}"]`)).toContainText("Footwork and set");
  await page.reload();
  await page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isKeyHydrated?.("football-session-planner-v3"));
  if (await intro.isVisible()) await intro.click();
  await root.locator(`[data-session-date="${date}"]`).click();
  if (!(await timeline.isVisible())) await goalkeeperMode.click();
  await expect(join).toHaveAttribute("data-session-gk-team-row", "possession");
  await root.locator(`[data-session-gk-block="${drillId}"]`).click();
  await expect(title).toHaveValue("Footwork and set");
  await expect(field("minutes")).toHaveValue("8");
  await expect(objective).toHaveValue(objectiveText);
  await expect(field("setup")).toHaveValue("Two stations with three reps");
  await expect(field("equipment")).toHaveValue("Cones and balls");

  await teamMode.click();
  await expect(teamRows).toHaveCount(3);
  await expect(root.getByLabel("Total training time")).toContainText("45 min");
  await root.locator('[data-session-block-id="build-up"]').click();
  const teamMinutes = root.locator(".session-builder-card").getByRole("spinbutton", { name: "Minutes", exact: true });
  await teamMinutes.fill("25");
  await teamMinutes.press("Tab");
  await expect.poll(() => server.state.sessions[date].blocks[1].minutes).toBe(25);
  await goalkeeperMode.click();
  await expect(timingValues).toHaveText(["8 min", "35 min"]);
  await expect(planningTime).toHaveText("GK 35 min");
  await expect(objective).toHaveValue(objectiveText);
  await objective.fill("");
  await objective.press("Tab");
  await expect.poll(() => readPlan().blocks[0].objective).toBe("");
  await expect(planningTime).toHaveText("GK 35 min");
  await expect(join).toHaveAttribute("data-session-gk-team-row", "possession");

  await teamMode.click();
  await root.locator('[data-session-block-id="possession"]').click();
  await root.getByRole("button", { name: "Move Possession up", exact: true }).click();
  await expect.poll(() => server.state.sessions[date].blocks.map((block) => block.id)).toEqual(["warm-up", "possession", "build-up"]);
  await goalkeeperMode.click();
  await expect(join).toHaveAttribute("data-session-gk-team-row", "possession");
  await expect(timingValues).toHaveText(["8 min", "10 min"]);
  expect(readPlan().blocks.map((block) => block.id)).toEqual([drillId]);
  await addGoalkeeper();
  await expect.poll(() => readPlan().blocks.length).toBe(2);
  const secondDrillId = readPlan().blocks[1].id;
  await expect(currentBlockLabel).toHaveText("GK Block 2");
  await expect(exerciseLabels).toHaveText(["GK Block 1", "GK Block 2"]);
  await root.locator(`[data-session-gk-move="${secondDrillId}"][data-session-gk-direction="-1"]`).click();
  await expect.poll(() => readPlan().blocks.map((block) => block.id)).toEqual([secondDrillId, drillId]);
  await expect(currentBlockLabel).toHaveText("GK Block 1");
  await expect(root.locator(`[data-session-gk-block="${drillId}"] > span`)).toHaveText("GK Block 2");
  await expect(timing).toContainText("8 min past the handover");
  await expect(planningTime).toHaveText("GK 10 min");

  await teamMode.click();
  await root.locator('[data-session-block-id="possession"]').click();
  await root.locator(".session-builder-card").getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("alertdialog", { name: "Delete exercise?" }).getByRole("button", { name: "Delete", exact: true }).click();
  await expect.poll(() => server.state.sessions[date].blocks.map((block) => block.id)).toEqual(["warm-up", "build-up"]);
  await goalkeeperMode.click();
  await expect(timing).toContainText("The handover is set when a Team block requests all available goalkeepers.");
  await expect(join).toHaveCount(0);
  expect(readPlan().joinBlockId).toBe("build-up");
  await expect(planningTime).toHaveText("GK —");
  expect(readPlan().blocks.map((block) => block.id)).toEqual([secondDrillId, drillId]);
  expect(server.writes.every((change) => change.date === date)).toBe(true);
});

test("Team can request the squad's keepers for Warm Up and regular blocks before Medical reports", async ({ page }) => {
  const blocks = [
    { id: "warm-up", label: "Warm Up", title: "Activation", minutes: 10 },
    { id: "finishing", label: "Block 1", title: "Finishing", minutes: 20 },
    { id: "game", label: "Block 2", title: "Game", minutes: 15 },
  ];
  const roster = [
    { id: "keeper-a", name: "Keeper A", position: "GK", participation: null },
    { id: "keeper-b", name: "Keeper B", position: "GK", participation: null },
    { id: "defender", name: "Defender", position: "CB", participation: null },
  ];
  const server = await useSessionsCentralFixture(page, {
    [date]: { id: `session-${date}`, date, title: "Training", blocks },
  }, goalkeeperMedicalEntries(roster, [date]));
  await page.clock.setFixedTime(new Date(`${date}T16:00:00Z`));
  const ready = async () => {
    await page.waitForFunction(() => window.__footballScienceAppReady &&
      window.footballScienceCentralState?.isKeyHydrated?.("football-session-planner-v3"));
    const intro = page.getByRole("button", { name: "Close introduction", exact: true });
    if (await intro.isVisible()) await intro.click();
  };
  await page.goto("/?workspace=session-planner");
  await ready();
  const root = page.locator("#sessionPlannerWorkspace");
  const stepper = root.locator(".session-media-goalkeeper-controls");
  const plus = stepper.getByRole("button", { name: /Request one more/ });
  const minus = stepper.getByRole("button", { name: /Request one fewer/ });
  const requests = () => server.state.sessions[date].blocks.map((item) => item.goalkeeperRequirement?.count);
  for (const block of blocks.slice(0, 2)) {
    await root.locator(`[data-session-block-id="${block.id}"]`).click();
    await expect(stepper).toHaveText("− GK +");
    await expect(plus).toBeEnabled();
    await plus.click();
    await expect(stepper).toHaveText("− GK 1 +");
    await plus.click();
    await expect(stepper).toHaveText("− GK 2 +");
    await expect(plus).toBeDisabled();
    if (block.id === "warm-up") {
      await minus.click();
      await expect(stepper).toHaveText("− GK 1 +");
      await expect(plus).toBeEnabled();
    }
  }
  await expect.poll(requests).toEqual([1, 2, undefined]);
  // The journal can be empty before the browser has applied the final receipt.
  // Wait for this revision to reach both the planner and its reload cache.
  await expect.poll(() => page.evaluate(async day => {
    const key = "football-session-planner-v3";
    const bridge = window.footballScienceCentralState;
    const accepted = JSON.parse(await bridge.getSessionCentralValue());
    const entry = JSON.parse(localStorage.getItem("football-data-safety-v1") || "{}").entries?.[key];
    return {
      count: accepted?.sessions[day]?.blocks[1].goalkeeperRequirement?.count,
      working: Boolean(bridge.getSessionWorkingCopy()),
      journal: Boolean(await bridge.getSessionPendingState()),
      syncing: entry?.pendingCentralSync,
      revision: entry?.serverRevision,
    };
  }, date)).toEqual({ count: 2, working: false, journal: false, syncing: false, revision: server.revision });
  await expect(page.locator("[data-platform-autosave-status]")).toHaveClass(/is-saved/);
  await page.reload();
  await ready();
  await root.getByRole("button", { name: "GK mode", exact: true }).click();
  await expect(root.locator(".session-gk-availability dd")).toHaveText(["Not set", "Not set"]);
  await expect(root.locator("[data-session-gk-team-required]")).toHaveText(["1", "2", "2"]);
  await expect(root.locator("[data-session-gk-team-row] td:first-of-type")).toHaveText(["1", "2", "2"]);
  await expect(root.locator(".session-gk-shortfall")).toHaveCount(0);
  await expect(root.locator("[data-session-gk-with-coach]")).toHaveText(["0", "0", "0"]);
  await expect(root.locator("[data-session-gk-handover-time]")).toHaveText("10 min");
  await expect(root.locator('[data-session-gk-team-row="finishing"] [data-session-gk-team-join-marker]')).toHaveText("Planned join");
  expect(requests()).toEqual([1, 2, undefined]);
});

test("Team requests goalkeepers by block and GK mode reads saved defaults and overrides", async ({ page }) => {
  const makeBlocks = () => [
    { id: "warm-up", label: "Warm Up", title: "Activation", minutes: 10 },
    ...Array.from({ length: 4 }, (_, index) => {
      const number = index + 1;
      return { id: `team-${number}`, label: `Block ${number}`, title: `Exercise ${number}`, minutes: 15 };
    }),
  ];
  const sessions = Object.fromEntries([date, otherDate].map((day) => [
    day, { id: `session-${day}`, date: day, title: "Training", blocks: makeBlocks() },
  ]));
  const players = [
    { id: "keeper-full", name: "First Keeper", position: "GK", participation: 100 },
    { id: "keeper-limited", name: "Second Keeper", position: "GK", participation: 50 },
    { id: "keeper-unknown", name: "Third Keeper", position: "GK", participation: null },
    { id: "keeper-out", name: "Fourth Keeper", position: "GK", participation: 0 },
    { id: "regular-defender", name: "Defender", position: "CB", participation: 100 },
  ];
  const server = await useSessionsCentralFixture(page, sessions, goalkeeperMedicalEntries(players, [date, otherDate]));
  await page.clock.setFixedTime(new Date(`${date}T16:00:00Z`));
  await page.setViewportSize({ width: 1418, height: 763 });
  await page.goto("/?workspace=session-planner");
  await page.waitForFunction(() => window.__footballScienceAppReady &&
    window.footballScienceCentralState?.isKeyHydrated?.("football-session-planner-v3"));
  const intro = page.getByRole("button", { name: "Close introduction", exact: true });
  if (await intro.isVisible()) await intro.click();

  const root = page.locator("#sessionPlannerWorkspace");
  const toolbar = root.getByRole("region", { name: "Exercise visual", exact: true }).locator(".session-media-toolbar");
  const stepper = toolbar.locator(".session-media-goalkeeper-controls");
  const button = (id, delta) => stepper.locator(`[data-session-team-gk-count="${id}"][data-session-team-gk-delta="${delta}"]`);
  const block = (id) => root.locator(`[data-session-block-id="${id}"]`);
  const row = (id) => root.locator(".session-block-row").filter({ has: page.locator(`[data-session-block-id="${id}"]`) });
  const count = (id) => row(id).locator("[data-session-team-gk-value]");
  const timeline = (id) => root.locator(`[data-session-gk-team-row="${id}"]`);
  const teamCounts = root.locator("[data-session-gk-team-required]");
  const coachCounts = root.locator("[data-session-gk-with-coach]");
  const requests = () => server.state.sessions[date].blocks
    .map((item) => item.goalkeeperRequirement ?? null);
  const teamMode = root.locator('[data-session-training-mode="team"]');
  const gkMode = root.locator('[data-session-training-mode="gk"]');
  const planningTime = root.getByRole("group", { name: "Goalkeeper time before joining the team", exact: true });

  const exercises = root.getByRole("region", { name: "Exercises", exact: true });
  await expect(exercises).toBeVisible();
  await expect(exercises.locator("[data-session-team-gk-count]")).toHaveCount(0);
  await block("warm-up").click();
  await expect(stepper).toHaveAccessibleName("Goalkeepers requested for Activation");
  await expect(stepper).toHaveText("− GK +");
  await expect(button("warm-up", -1)).toHaveAttribute("aria-disabled", "true");
  await button("warm-up", 1).click();
  await expect(stepper).toHaveText("− GK 1 +");
  await expect(count("warm-up")).toHaveText("GK 1");
  await expect(count("team-1")).toHaveCount(0);
  await button("warm-up", 1).click();
  await expect(button("warm-up", 1)).toBeEnabled();
  await expect(count("team-1")).toHaveText("GK 2");
  await expect.poll(requests).toEqual([{ count: 2, inherit: true }, null, null, null, null]);
  await gkMode.click();
  await expect(teamCounts).toHaveText(["2", "2", "2", "1", "1"]);
  await expect(coachCounts).toHaveText(["0", "0", "0", "0", "0"]);
  await expect(timeline("warm-up")).toHaveAttribute("aria-current", "true");
  await expect(planningTime).toHaveText("GK 0 min");
  await teamMode.click();
  await button("warm-up", -1).click();
  await button("warm-up", -1).click();
  await expect(button("warm-up", -1)).toHaveAttribute("aria-disabled", "true");
  await expect(stepper).toHaveText("− GK +");
  await expect(count("team-1")).toHaveCount(0);
  const warmUpCleared = { count: 0, inherit: false };
  await expect.poll(requests).toEqual([warmUpCleared, null, null, null, null]);
  await expect(count("team-2")).toHaveCount(0);
  await block("team-2").click();
  await expect(stepper).toHaveAccessibleName("Goalkeepers requested for Exercise 2");
  await expect(stepper).toHaveText("− GK +");
  await expect(stepper).toHaveAttribute("title", /Planning limit 4.*2 medically available.*1 medical status not set/);
  await button("team-2", 1).click();
  await expect(stepper).toHaveText("− GK 1 +");
  await expect(count("team-2")).toHaveText("GK 1");
  await expect(count("team-3")).toHaveCount(0);
  await gkMode.click();
  await expect(root.locator("[data-session-team-gk-count]")).toHaveCount(0);
  await expect(planningTime).toHaveText("GK —");
  await expect(timeline("team-2")).not.toHaveAttribute("aria-current");
  await expect(coachCounts).toHaveText(["2", "2", "1", "1", "1"]);
  await expect(root.locator(".session-gk-team-timeline p")).toHaveText("1 unconfirmed goalkeeper excluded.");
  await teamMode.click();
  await expect(stepper).toHaveAccessibleName("Goalkeepers requested for Exercise 2");
  await button("team-2", 1).click();
  await expect(button("team-2", 1)).toBeEnabled();
  await expect(count("team-1")).toHaveCount(0);
  await expect(count("team-3")).toHaveText("GK 1");
  await expect(count("team-4")).toHaveText("GK 1");
  await expect.poll(requests).toEqual([warmUpCleared, null, { count: 2, inherit: true }, null, null]);

  await block("team-3").click();
  await expect(stepper).toHaveAccessibleName("Goalkeepers requested for Exercise 3");
  await expect(button("team-2", -1)).toHaveCount(0);
  await button("team-3", -1).focus();
  await button("team-3", -1).press("Enter");
  await expect(button("team-3", -1)).toBeFocused();
  await expect(count("team-3")).toHaveText("GK 0");
  await expect(count("team-4")).toHaveText("GK 1");
  await expect.poll(requests).toEqual([warmUpCleared, null, { count: 2, inherit: true }, { count: 0, inherit: false }, null]);
  await expect(button("team-3", -1)).toBeFocused();

  await gkMode.click();
  await expect(teamCounts).toHaveText(["0", "0", "2", "0", "1"]);
  await expect(coachCounts).toHaveText(["2", "2", "0", "1", "0"]);
  await expect(timeline("team-2")).toHaveAttribute("aria-current", "true");
  await expect(planningTime).toHaveText("GK 25 min");

  const revisionBeforeMedicalUpdate = server.revision;
  const clearedPlayers = players.map((player) =>
    player.id === "keeper-unknown" ? { ...player, participation: 100 } : player);
  server.updateSupportingEntry(medicalKey, goalkeeperMedicalEntries(clearedPlayers, [date, otherDate])[medicalKey]);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(timeline("team-4")).toHaveAttribute("aria-current", "true");
  await expect(planningTime).toHaveText("GK 55 min");
  await expect(timeline("team-2")).not.toHaveAttribute("aria-current");
  await expect(teamCounts).toHaveText(["0", "0", "2", "0", "2"]);
  await expect(coachCounts).toHaveText(["3", "3", "1", "2", "0"]);
  await expect(root.locator(".session-gk-team-timeline p")).toHaveCount(0);
  expect(server.revision).toBe(revisionBeforeMedicalUpdate);

  await root.locator(`[data-session-date="${otherDate}"]`).click();
  await expect(teamCounts).toHaveText(["0", "0", "0", "0", "0"]);
  await expect(coachCounts).toHaveText(["3", "3", "3", "2", "2"]);

  await page.reload();
  await page.waitForFunction(() => window.__footballScienceAppReady &&
    window.footballScienceCentralState?.isKeyHydrated?.("football-session-planner-v3"));
  if (await intro.isVisible()) await intro.click();
  await root.locator(`[data-session-date="${date}"]`).click();
  if (!(await timeline("team-3").isVisible())) await gkMode.click();
  await expect(teamCounts).toHaveText(["0", "0", "2", "0", "2"]);
  await expect(coachCounts).toHaveText(["3", "3", "1", "2", "0"]);
  await expect(timeline("team-4")).toHaveAttribute("aria-current", "true");
  await teamMode.click();
  await root.getByRole("button", { name: "Add exercise", exact: true }).click();
  await root.locator("[data-session-add-new]").click();
  const lastRow = root.getByRole("region", { name: "Exercises", exact: true }).locator(".session-block-row").last();
  await expect(lastRow).toContainText("Block 5");
  await expect(lastRow.locator("[data-session-team-gk-value]")).toHaveText("GK 2");
  await expect.poll(() => server.state.sessions[date].blocks).toHaveLength(6);
  expect(server.state.sessions[otherDate]).toEqual(sessions[otherDate]);
  expect(server.state.sessions[date]).not.toHaveProperty("goalkeeperPlan");
});

test("GK mode previews and prints the day's full goalkeeper plan with the Team handover", async ({ page }, testInfo) => {
  const longObjective = Array.from({ length: 75 }, (_, index) => `Coaching cue ${index + 1}. Recover and set before the next ball.`)
    .join("\n").slice(0, 3850) + "\nFinal recovery cue.";
  const server = await useSessionsCentralFixture(page, {
    [date]: {
      id: `session-${date}`, date, title: "Training",
      blocks: [
        { id: "team-activation", label: "Warm Up", title: "Team activation", minutes: 10 },
        { id: "team-finishing", label: "Block 1", title: "Team finishing", minutes: 20, goalkeeperRequirement: { count: 1, inherit: true } },
      ],
      goalkeeperPlan: {
        blocks: [
          { id: "gk-footwork", title: "Footwork & handling", minutes: 8, objective: longObjective, setup: "Two stations", equipment: "Cones and balls" },
          { id: "gk-saves", title: "Reactive saves", minutes: 7, objective: "Read the strike.", setup: "", equipment: "" },
        ],
        joinBlockId: "",
      },
    },
    [otherDate]: { id: `session-${otherDate}`, date: otherDate, title: "Training", blocks: [] },
  }, goalkeeperMedicalEntries([
    { id: "keeper-available", name: "Available Keeper", position: "GK", participation: 100 },
  ], [date]));
  await page.clock.setFixedTime(new Date(`${date}T16:00:00Z`));
  await page.addInitScript(() => {
    window.print = () => { document.body.dataset.printInvoked = "true"; };
  });
  await page.goto("/?workspace=session-planner");
  await page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isKeyHydrated?.("football-session-planner-v3"));
  const intro = page.getByRole("button", { name: "Close introduction", exact: true });
  if (await intro.isVisible()) await intro.click();

  const root = page.locator("#sessionPlannerWorkspace");
  await root.getByRole("button", { name: "GK mode", exact: true }).click();
  const print = root.getByRole("button", { name: "Print goalkeeper plan", exact: true });
  const dialog = root.getByRole("dialog", { name: "Print goalkeeper plan", exact: true });
  const preview = dialog.getByRole("region", { name: "Goalkeeper plan preview", exact: true });
  await expect(print.locator('svg[aria-hidden="true"]')).toBeVisible();
  await print.click();
  await expect(preview.getByRole("heading", { name: "Goalkeeper plan", exact: true })).toBeVisible();
  await expect(preview.locator(".session-gk-print-block h2")).toHaveText(["Footwork & handling", "Reactive saves"]);
  await expect(preview.locator(".session-gk-print-block small")).toHaveText(["GK Block 1", "GK Block 2"]);
  await expect(preview.locator(".session-gk-print-block-head strong")).toHaveText(["8 min", "7 min"]);
  await expect(preview.locator(".session-gk-print-summary dd")).toHaveText(["15 min", "10 min · Team finishing"]);
  await expect(preview.locator("tbody tr").first().locator("td")).toHaveText(["0–10 min", "Team activation", "0", "1"]);
  await expect(preview.locator("tbody tr.is-handover td")).toHaveText(["10–30 min", "Team finishing · Join the team", "1", "0"]);
  await expect(preview.getByText("Two stations", { exact: true })).toBeVisible();
  await expect(preview.getByText("Cones and balls", { exact: true })).toBeVisible();
  await expect(preview.getByText(/Final recovery cue/)).toHaveCSS("white-space", "pre-wrap");
  await expect(preview.locator(".session-gk-print-block").filter({ hasText: "Team activation" })).toHaveCount(0);

  await dialog.getByLabel("Paper", { exact: true }).selectOption("a4");
  await expect(preview.locator("[data-session-print-document]")).toHaveAttribute("data-session-print-paper", "a4");
  await dialog.getByRole("button", { name: "Print", exact: true }).click();
  const printRoot = page.locator("body > [data-session-print-root]");
  await expect(page.locator("body")).toHaveAttribute("data-print-invoked", "true");
  await expect(printRoot.locator(".session-gk-print-block h2")).toHaveText(["Footwork & handling", "Reactive saves"]);
  await expect(printRoot).toContainText("Final recovery cue.");
  await page.pdf({ path: testInfo.outputPath("goalkeeper-plan-a4.pdf"), preferCSSPageSize: true, printBackground: true });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(printRoot).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close print preview" }).click();
  await expect(dialog).toHaveCount(0);

  await root.getByRole("button", { name: "Team mode", exact: true }).click();
  await root.getByRole("button", { name: "Print", exact: true }).click();
  const teamPrint = root.getByRole("dialog", { name: "Print session", exact: true });
  await expect(teamPrint.getByRole("heading", { name: "Coach sheet", exact: true })).toBeVisible();
  await expect(teamPrint.getByText("Footwork & handling", { exact: true })).toHaveCount(0);
  await teamPrint.getByRole("button", { name: "Close print preview" }).click();

  await root.locator(`[data-session-date="${otherDate}"]`).click();
  await root.getByRole("button", { name: "GK mode", exact: true }).click();
  await print.click();
  await expect(preview.getByText("No goalkeeper exercises planned.", { exact: true })).toBeVisible();
  await expect(preview.locator(".session-gk-print-summary dd")).toHaveText(["0 min", "Not scheduled"]);
  expect(server.writes).toEqual([]);
});

test("GK exercise focus and diagrams survive reload and print separately from session reflections", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1418, height: 756 });
  await page.clock.setFixedTime(new Date(`${date}T16:00:00Z`));
  const team = [{ id: "team", label: "Block 1", title: "Possession", minutes: 20 }];
  const blocks = ["Reaction saves", "Passing"].map((title, i) => ({
    id: `keeper-${i}`, title, objective: "Set before the shot", setup: "Two stations", minutes: 10, equipment: "Cones",
  }));
  const server = await useSessionsCentralFixture(page, {
    [date]: { date, title: "Training", blocks: team, goalkeeperPlan: { blocks, joinBlockId: "" } },
    [otherDate]: { date: otherDate, title: "Training", blocks: [] },
  }, goalkeeperMedicalEntries([
    { id: "full-keeper", name: "First Keeper", position: "GK", participation: 100 },
    { id: "out-keeper", name: "Second Keeper", position: "GK", participation: 0 },
  ], [date]));
  const plan = () => server.state.sessions[date].goalkeeperPlan;
  const root = page.locator("#sessionPlannerWorkspace");
  const notes = root.locator('[data-session-gk-plan-field="postSessionNotes"]');
  const form = root.locator("[data-session-gk-form]");
  const focus = (key) => form.locator(`[data-session-gk-multiselect="${key}"]`);
  const coaching = form.locator('[data-session-gk-field="coachingPoints"]');
  const choose = async (index, key, value) => {
    const menu = focus(key);
    await menu.locator("summary").click();
    await menu.getByRole("checkbox", { name: value, exact: true }).check();
    await expect.poll(() => plan().blocks[index][key]).toEqual([value]);
    await menu.locator("summary").click();
    await expect(menu.locator("summary")).toContainText(value);
  };
  const edit = root.getByRole("button", { name: "Edit diagram", exact: true });
  const dialog = page.locator("dialog.session-gk-design");
  const pitch = dialog.locator("[data-gk-pitch]");
  const action = (name) => dialog.getByRole("button", { name, exact: true });
  const open = async () => {
    await page.goto("/?workspace=session-planner");
    await page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isKeyHydrated?.("football-session-planner-v3"));
    const intro = page.getByRole("button", { name: "Close introduction", exact: true });
    if (await intro.isVisible()) await intro.click();
    await root.locator(`[data-session-date="${date}"]`).click();
    await root.locator('[data-session-training-mode="gk"]').click();
  };
  await open();
  const roster = root.locator(".session-gk-availability dl > div");
  await expect(roster.filter({ hasText: "First Keeper" }).locator("dd")).toHaveText("100%");
  await expect(roster.filter({ hasText: "Second Keeper" }).locator("dd")).toHaveText("0%");
  const sessionFocus = root.locator(".session-gk-focus, [data-session-gk-plan-field]:not([data-session-gk-plan-field='postSessionNotes'])");
  await expect(sessionFocus).toHaveCount(0);
  await expect(root.locator(".session-gk-builder")).not.toContainText("Session focus");
  const topics = { phase: "Defending the Goal", subPhase: "1v1: Block/Spread/Smother", possessionFocus: "Playing Through" };
  for (const [key, value] of Object.entries(topics)) await choose(0, key, value);
  const coachingPoints = "Stay balanced.\nRecover early.";
  await coaching.fill(coachingPoints);
  await coaching.blur();
  await expect.poll(() => plan().blocks[0].coachingPoints).toBe(coachingPoints);
  const notesSummary = root.locator(".session-gk-notes summary");
  await notesSummary.click();
  // Switching exercises redraws the planner, just as a delayed save acknowledgement can.
  const secondExercise = root.locator('[data-session-gk-block="keeper-1"]');
  await secondExercise.click();
  await expect(secondExercise).toHaveAttribute("aria-pressed", "true");
  for (const key of Object.keys(topics)) await expect(focus(key).locator("input:checked")).toHaveCount(0);
  await expect(coaching).toHaveValue("");
  await expect(notes).toBeVisible();
  await choose(1, "possessionFocus", "Playing Around");
  await root.locator('[data-session-gk-block="keeper-0"]').click();
  await expect(secondExercise).toHaveAttribute("aria-pressed", "false");
  await expect(focus("possessionFocus").locator("summary")).toContainText(topics.possessionFocus);
  await notes.fill("Internal reflections");
  await notes.blur();
  await expect.poll(plan).toEqual({
    joinBlockId: "", postSessionNotes: "Internal reflections",
    blocks: [
      { ...blocks[0], phase: [topics.phase], subPhase: [topics.subPhase], possessionFocus: [topics.possessionFocus], coachingPoints },
      { ...blocks[1], possessionFocus: ["Playing Around"] },
    ],
  });
  await notesSummary.click();
  await edit.click();
  await expect(pitch).toHaveAttribute("data-gk-pitch", "box");
  await action("Green grass").click();
  await expect(pitch.locator("image, path")).toHaveCount(0);
  await action("Half pitch").click();
  await expect(pitch).toHaveAttribute("data-gk-pitch", "half");
  await action("18-yard box").click();
  const bounds = await pitch.boundingBox();
  const put = async (x, y) => pitch.click({ position: { x: x * bounds.width, y: y * bounds.height } });
  await put(.5, .29);
  await action("Server").click();
  await put(.15, .55);
  for (const [number, x] of [["9", .5], ["7", .78], ["11", .27]]) {
    await action("Player").click();
    await dialog.getByLabel("Position number").selectOption(number);
    await put(x, .72);
  }
  await action("Ball").click();
  await put(.23, .54);
  await action("Cone").click();
  await put(.38, .43);
  await put(.62, .43);
  await action("Erase").click();
  await put(.62, .43);
  await expect(pitch.locator("[data-gk-mark-index]")).toHaveCount(7);
  await action("Undo").click();
  await expect(pitch.locator("[data-gk-mark-index]")).toHaveCount(8);
  const move = async (x, y) => page.mouse.move(bounds.x + bounds.width * x, bounds.y + bounds.height * y);
  await action("Keeper").click();
  await move(.5, .29);
  await page.mouse.down();
  await move(.5, .32);
  await page.mouse.up();
  await action("Arrow").click();
  await move(.27, .53);
  await page.mouse.down();
  await move(.44, .36);
  await page.mouse.up();
  await expect(pitch.locator("[data-gk-mark-index]")).toHaveCount(9);
  await page.screenshot({ path: testInfo.outputPath("gk-design.png") });
  await action("Save diagram").click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => plan().blocks[0].diagram?.marks.length).toBe(9);
  expect(plan().blocks[0].diagram.marks[0].y).toBeCloseTo(32, 0);
  expect(plan().blocks[0].diagram.marks.at(-1).type).toBe("arrow");
  await root.locator('[data-session-gk-block="keeper-1"]').click();
  await expect(root.locator(".session-gk-visual text")).toHaveCount(0);
  await expect(focus("possessionFocus").locator("summary")).toContainText("Playing Around");
  await expect(focus("phase").locator("input:checked")).toHaveCount(0);
  await expect(notes).toBeHidden();
  await notesSummary.click();
  await expect(notes).toBeVisible();
  await expect(notes).toHaveValue("Internal reflections");
  await root.locator(`[data-session-date="${otherDate}"]`).click();
  await expect(root.locator(".session-gk-builder .session-empty-state")).toBeVisible();
  await expect(sessionFocus).toHaveCount(0);
  await expect(root.locator("[data-session-gk-multiselect]")).toHaveCount(0);
  await expect(notes).toHaveValue("");
  await expect(notes).toBeHidden();
  await open();
  await expect(root.locator(".session-gk-visual text")).toHaveText(["GK", "S", "9", "7", "11"]);
  await expect(notes).toHaveValue("Internal reflections");
  await expect(coaching).toHaveValue(coachingPoints);
  for (const [key, value] of Object.entries(topics)) await expect(focus(key).locator("summary")).toContainText(value);
  const previewDiagram = root.getByRole("button", { name: "Preview diagram", exact: true });
  await expect(previewDiagram.locator("svg")).toBeVisible();
  await expect(edit.locator("svg")).toBeVisible();
  await expect(sessionFocus).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("gk-plan.png") });
  const beforePreview = server.revision;
  await previewDiagram.click();
  await expect(pitch.locator("text")).toHaveText(["GK", "S", "9", "7", "11"]);
  await expect(dialog.getByRole("button")).toHaveCount(1);
  await action("Close").click();
  await expect(previewDiagram).toBeFocused();
  expect(server.revision).toBe(beforePreview);
  await root.getByRole("button", { name: "Print goalkeeper plan" }).click();
  const sheet = root.locator(".session-gk-print-document");
  await expect(sheet.locator("[data-gk-pitch] text")).toHaveText(["GK", "S", "9", "7", "11"]);
  const exercises = sheet.locator(".session-gk-print-block");
  for (const value of [...Object.values(topics), "Stay balanced."]) {
    await expect(exercises.first()).toContainText(value);
    await expect(exercises.nth(1)).not.toContainText(value);
  }
  await expect(exercises.nth(1)).toContainText("Playing Around");
  await expect(sheet).not.toContainText("Internal reflections");
  await expect(sheet).not.toContainText("First Keeper");
  await page.evaluate(() => { window.print = () => {}; });
  await root.getByRole("button", { name: "Print", exact: true }).click();
  const printed = page.locator("body > [data-session-print-root]");
  await expect(printed.locator("[data-gk-pitch] text")).toHaveText(["GK", "S", "9", "7", "11"]);
  await expect(printed.locator(".session-gk-print-block")).toContainText(["Playing Through", "Playing Around"]);
  await expect(printed).not.toContainText("Internal reflections");
  await page.pdf({ path: testInfo.outputPath("gk-sheet.pdf"), preferCSSPageSize: true, printBackground: true });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await root.getByRole("button", { name: "Close print preview" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await edit.click();
  await action("Half pitch").click();
  await expect(pitch.locator("text")).toHaveCount(5);
  await page.screenshot({ path: testInfo.outputPath("gk-mobile.png") });
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await action("Cancel").click();
  await expect(root.locator(".session-gk-visual [data-gk-pitch]")).toHaveAttribute("data-gk-pitch", "box");
  expect(server.state.sessions[date].blocks).toEqual(team);
  expect(plan().blocks[1]).not.toHaveProperty("diagram");
});

test("GK timeline matches the coach sheet and stays readable on smaller screens", async ({ page }, testInfo) => {
  const blocks = [
    { id: "warm-up", label: "Warm Up", title: "Activation", minutes: 10 },
    { id: "one", label: "Block 1", title: "Build-up", minutes: 15, goalkeeperRequirement: { count: 1, inherit: false } },
    { id: "two", label: "Block 2", title: "Possession", minutes: 15, goalkeeperRequirement: { count: 2, inherit: false } },
    { id: "three", label: "Block 3", title: "Finishing", minutes: 20, goalkeeperRequirement: { count: 3, inherit: true } },
  ];
  const roster = ["Keeper A", "Keeper B", "Keeper C"].map((name, i) => ({
    name, id: `keeper-${i}`, position: "GK", participation: 100,
  }));
  const drill = { id: "keeper-cross", title: "Crossing", minutes: 20,
    objective: "Decide whether to catch or punch.", setup: "Alternate deliveries from both sides.",
    equipment: "Balls and cones", diagram: { pitch: "box", marks: [
      { type: "keeper", x: 50, y: 32 }, { type: "server", x: 10, y: 51 },
      { type: "ball", x: 16, y: 48 }, { type: "arrow", x: 20, y: 48, x2: 55, y2: 41 },
      { type: "player", number: "9", x: 59, y: 60 }, { type: "player", number: "11", x: 36, y: 63 },
      { type: "cone", x: 10, y: 73 }, { type: "cone", x: 90, y: 73 },
    ] } };
  const server = await useSessionsCentralFixture(page, {
    [date]: { date, title: "Training", blocks, goalkeeperPlan: {
      blocks: [drill, { id: "keeper-pass", title: "Distribution", minutes: 15, objective: "Play through the first line.", setup: "", equipment: "Balls" }],
      joinBlockId: "", phase: "Defending the Area", subPhase: "Crossing", possessionFocus: "Playing Through",
      principles: "Read the flight of the ball. Communicate early.",
    } },
  }, goalkeeperMedicalEntries(roster, [date]));
  await page.clock.setFixedTime(new Date(`${date}T16:00:00Z`));
  await page.setViewportSize({ width: 1418, height: 756 });
  await page.goto("/?workspace=session-planner");
  await page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isKeyHydrated?.("football-session-planner-v3"));
  const intro = page.getByRole("button", { name: "Close introduction", exact: true });
  if (await intro.isVisible()) await intro.click();
  const root = page.locator("#sessionPlannerWorkspace");
  await root.locator('[data-session-training-mode="gk"]').click();
  const timeline = root.locator(".session-gk-team-timeline");
  await expect(timeline.locator(".session-gk-team-offset")).toHaveText(["0–10 min", "10–25 min", "25–40 min", "40–60 min"]);
  await expect(timeline.locator("[data-session-gk-team-required]")).toHaveText(["0", "1", "2", "3"]);
  await expect(timeline.locator("[data-session-gk-with-coach]")).toHaveText(["3", "2", "1", "0"]);
  await expect(timeline.locator("[aria-current=true]")).toContainText("Finishing");
  await expect(root.locator("[data-session-gk-handover-time]")).toHaveText("40 min");
  const assertTimelineAlignment = async () => {
    const layout = await timeline.evaluate((section) => {
      const title = section.querySelector("tbody th");
      const cols = [...section.querySelectorAll("thead th")].map((th) => th.getBoundingClientRect().width);
      return { inset: parseFloat(getComputedStyle(title).paddingLeft), cols };
    });
    expect(layout.inset).toBeGreaterThanOrEqual(16);
    expect(layout.cols[0]).toBeGreaterThan(layout.cols[1] * 2);
    expect(Math.abs(layout.cols[1] - layout.cols[2])).toBeLessThan(1);
  };
  await assertTimelineAlignment();
  await expect(timeline.locator("[aria-current=true] [data-session-gk-with-coach]")).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: testInfo.outputPath("timeline.png"), fullPage: true });
  await root.getByRole("button", { name: "Print goalkeeper plan" }).click();
  const sheet = root.locator(".session-gk-print-document");
  await expect(sheet.locator("tbody td:last-child")).toHaveText(["3", "2", "1", "0"]);
  await expect(sheet.locator(".is-handover")).toContainText("40–60 min");
  await page.evaluate(() => { window.print = () => {}; });
  // The print root is prepared on the next animation frame, after clicking Print.
  const printed = page.locator("body > [data-session-print-root] .session-gk-print-document");
  await root.getByRole("button", { name: "Print", exact: true }).click();
  await expect(printed.locator(".is-handover")).toContainText("40–60 min");
  await page.pdf({ path: testInfo.outputPath("timeline.pdf"), preferCSSPageSize: true, printBackground: true });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(printed).toHaveCount(0);
  await root.getByLabel("Paper", { exact: true }).selectOption("a4");
  await expect(sheet).toHaveAttribute("data-session-print-paper", "a4");
  await root.getByRole("button", { name: "Print", exact: true }).click();
  await expect(printed).toHaveAttribute("data-session-print-paper", "a4");
  await expect(printed.locator(".session-gk-print-span")).toHaveCount(blocks.length);
  await page.pdf({ path: testInfo.outputPath("timeline-a4.pdf"), preferCSSPageSize: true, printBackground: true });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await root.getByRole("button", { name: "Close print preview" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(root.locator(".session-gk-focus")).toHaveCount(0);
  for (const selector of [".session-gk-builder", "[data-session-gk-form]", ".session-gk-timing-card", ".session-gk-team-timeline"]) {
    expect(await root.locator(selector).evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  }
  await assertTimelineAlignment();
  await timeline.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
  await page.screenshot({ path: testInfo.outputPath("timeline-mobile.png") });
  expect(server.writes).toEqual([]);
});

test("GK timeline and print show requested counts before Medical reports without exposing private details", async ({ page }, testInfo) => {
  const day = "2026-12-11";
  const roster = ["Keeper A", "Keeper B", "Keeper C"].map((name, i) => ({
    name, id: `keeper-${i}`, position: "GK", participation: null,
  }));
  const blocks = [
    { id: "warm-up", label: "Warm Up", title: "Warm Up", minutes: 10 },
    { id: "one", label: "Block 1", title: "Position Specific - Technical & Passing", minutes: 15 },
    { id: "two", label: "Block 2", title: "Possession (10v10)", minutes: 15, goalkeeperRequirement: { count: 1, inherit: false } },
    { id: "three", label: "Block 3", title: "Big Sided Games", minutes: 25, goalkeeperRequirement: { count: 2, inherit: false } },
    { id: "four", label: "Block 4", title: "Mid Sized Games", minutes: 25, goalkeeperRequirement: { count: 3, inherit: false } },
  ];
  const goalkeeperPlan = {
    postSessionNotes: "Private reflection",
    blocks: [{ id: "crossing", title: "Crossing", minutes: 10, objective: "Read the flight of the ball.",
      setup: "Cross from both sides.", equipment: "Balls and cones" }],
  };
  const server = await useSessionsCentralFixture(page, {
    [day]: { date: day, title: "Training", blocks, goalkeeperPlan },
  }, goalkeeperMedicalEntries(roster, [day]));
  server.state.selectedDate = day;
  await page.clock.setFixedTime(new Date(`${day}T16:00:00Z`));
  await page.setViewportSize({ width: 1418, height: 900 });
  await page.goto("/?workspace=session-planner");
  await page.waitForFunction(() => window.__footballScienceAppReady && window.footballScienceCentralState?.isKeyHydrated?.("football-session-planner-v3"));
  const intro = page.getByRole("button", { name: "Close introduction", exact: true });
  if (await intro.isVisible()) await intro.click();
  const root = page.locator("#sessionPlannerWorkspace");
  await root.getByRole("button", { name: "GK mode", exact: true }).click();
  await expect(root.locator(".session-gk-availability dd")).toHaveText(["Not set", "Not set", "Not set"]);
  const requested = ["0", "0", "1", "2", "3"];
  await expect(root.locator("[data-session-gk-team-row] td:first-of-type")).toHaveText(requested);
  await expect(root.getByRole("group", { name: "Goalkeeper time before joining the team" })).toHaveText("GK 65 min");
  await expect(root.locator("[data-session-gk-timing-summary] dd")).toHaveText(["10 min", "65 min"]);
  await expect(root.locator("[data-session-gk-timing-summary]")).toContainText("55 min available before joining.");
  await expect(root.locator('[data-session-gk-team-row][aria-current="true"]')).toHaveAttribute("data-session-gk-team-row", "four");
  await expect(root.locator("[data-session-gk-team-join-marker]")).toHaveText("Planned join");
  await root.getByRole("button", { name: "Print goalkeeper plan" }).click();
  const dialog = root.getByRole("dialog", { name: "Print goalkeeper plan" });
  const sheet = dialog.locator(".session-gk-print-document");
  await expect(sheet.locator(".session-gk-print-summary dd")).toHaveText(["10 min", "65 min · Mid Sized Games"]);
  await expect(sheet.locator("[data-gk-pitch]")).toHaveCount(0);
  await expect(sheet.locator(".is-handover td")).toHaveText(["65–90 min", "Mid Sized Games · Planned join", "3", "0"]);
  await expect(sheet.locator("tbody td:first-child")).toHaveText(["0–10 min", "10–25 min", "25–40 min", "40–65 min", "65–90 min"]);
  await expect(sheet.locator(".session-gk-print-count")).toHaveText(requested);
  await expect(sheet.locator(".session-gk-print-short")).toHaveCount(0);
  await expect(sheet.locator(".session-gk-print-scale span")).toHaveText(["0′", "45′", "90′"]);
  await expect(sheet).toContainText("3 unconfirmed goalkeepers excluded from availability.");
  await expect(sheet.locator("tbody td:last-child")).toHaveText(["0", "0", "0", "0", "0"]);
  await expect(sheet).not.toContainText(/Keeper [ABC]\b|Private reflection/);
  const checkLayout = async () => {
    for (const area of [dialog.locator(".session-print-preview-scroll"), sheet]) {
      expect(await area.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    }
    const numbers = await sheet.locator(".session-gk-print-count > :first-child").evaluateAll((cells) =>
      cells.map((cell) => cell.getBoundingClientRect().left));
    expect(Math.max(...numbers) - Math.min(...numbers)).toBeLessThan(1);
    const bars = await sheet.locator("tbody td:first-child .session-gk-print-track").evaluateAll((tracks) =>
      tracks.map((track) => {
        const rail = track.getBoundingClientRect();
        const bar = track.querySelector(".session-gk-print-span").getBoundingClientRect();
        return { width: rail.width, offset: bar.left - rail.left, length: bar.width };
      }));
    expect(bars).toHaveLength(blocks.length);
    let start = 0;
    bars.forEach(({ width, offset, length }, i) => {
      expect(length).toBeGreaterThan(0);
      expect(Math.abs(offset - width * start / 90)).toBeLessThan(2);
      expect(Math.abs(length - width * blocks[i].minutes / 90)).toBeLessThan(2);
      start += blocks[i].minutes;
    });
  };
  await checkLayout();
  await sheet.screenshot({ path: testInfo.outputPath("shortage.png") });
  await page.evaluate(() => { window.print = () => {}; });
  for (const paper of ["letter", "a4"]) {
    await dialog.getByLabel("Paper", { exact: true }).selectOption(paper);
    await expect(sheet).toHaveAttribute("data-session-print-paper", paper);
    await dialog.getByRole("button", { name: "Print", exact: true }).click();
    const printed = page.locator("body > [data-session-print-root]");
    await expect(printed.locator(".session-gk-print-span")).toHaveCount(blocks.length);
    await expect(printed.locator(".session-gk-print-count")).toHaveText(requested);
    await expect(printed.locator(".is-handover")).toContainText("65–90 min");
    await expect(printed).not.toContainText(/Keeper [ABC]\b|Private reflection/);
    await page.pdf({ path: testInfo.outputPath(`shortage-${paper}.pdf`), preferCSSPageSize: true, printBackground: true });
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await checkLayout();
  expect(server.writes).toEqual([]);
});
