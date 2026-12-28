import { expect, test } from "@playwright/test";
import { useSessionsCentralFixture } from "./helpers/session-goalkeeper-central-fixture.mjs";

const date = "2027-11-30";
const tomorrow = "2027-12-01";
const training = { id: "training-1", type: "training", title: "Team training", date, time: "10:30" };
const block = { id: "press", title: "Pressing", label: "Block 1", minutes: 20, postSessionNotes: "Coach only" };

test("Staff shares and withdraws one scheduled team plan via the Sessions journal", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date(date + "T16:00:00Z"));
  const schedule = "football-schedule-v1";
  const goalkeeperPlan = { joinBlockId: "", blocks: [
    { id: "gk-1", title: "High ball", minutes: 12, setup: "Two servers", equipment: "Balls" },
  ] };
  const session = { id: "training-example", date, title: "Training", blocks: [block], goalkeeperPlan };
  const otherSession = { ...session, date: tomorrow, id: "tomorrow" };
  const server = await useSessionsCentralFixture(page, { [date]: session, [tomorrow]: otherSession }, {
    [schedule]: JSON.stringify({ events: [training, { ...training, id: "lift-1", title: "Lift" }] }),
  });
  const open = async () => {
    await page.goto("/?workspace=session-planner");
    await page.waitForFunction(() => window.__footballScienceAppReady &&
      window.footballScienceCentralState?.isKeyHydrated?.("football-session-planner-v3"));
    const intro = page.getByRole("button", { name: "Close introduction", exact: true });
    if (await intro.isVisible()) await intro.click();
  };
  await open();
  const root = page.locator("#sessionPlannerWorkspace");
  const toggle = root.getByRole("switch", { name: "Share Session in Player App", exact: true });
  await expect(toggle).toBeEnabled();
  await expect(toggle).not.toBeChecked();
  await expect(toggle).toHaveAccessibleDescription("Team training · 10:30 · Goalkeeper training for goalkeepers only");
  const details = root.locator("#session-player-sharing-details");
  await expect(details).toHaveCount(0);
  await toggle.click();
  await expect.poll(() => server.state.sessions[date]).toEqual({
    ...session, shareWithPlayers: true, sharedActivityId: training.id, playerPlanFieldsVersion: 3,
  });
  await expect(toggle).toBeChecked();
  await expect(details).toHaveCount(0);
  await root.locator('[data-session-training-mode="gk"]').click();
  await expect(toggle).toHaveCount(0);
  await root.locator('[data-session-training-mode="team"]').click();
  await root.locator(`[data-session-date="${tomorrow}"]`).click();
  await expect(toggle).toBeDisabled();
  await expect(details).toHaveText("Schedule one team training on this date to share the plan.");
  await expect(toggle).not.toBeChecked();
  await root.locator(`[data-session-date="${date}"]`).click();
  await expect(toggle).toBeChecked();
  server.updateSupportingEntry(schedule, JSON.stringify({ events: [{ ...training, id: "replacement-training" }] }));
  await open();
  await expect(toggle).toBeChecked();
  await expect(toggle).toHaveAccessibleDescription(/Sharing paused/);
  await expect(details).toBeVisible();
  await toggle.focus();
  await toggle.press("Space");
  await expect.poll(() => server.state.sessions[date]).toEqual(session);
  await expect(toggle).not.toBeChecked();
  expect(server.state.sessions[tomorrow]).toEqual(otherSession);
  expect(server.writes.map(change => change.date)).toEqual([date, date]);
});
