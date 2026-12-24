import { expect, test } from "@playwright/test";
import { useSessionsCentralFixture } from "./helpers/session-goalkeeper-central-fixture.mjs";

test("GK print shows focus inside each exercise only and keeps legacy drill fields", async ({ page }, testInfo) => {
  const date = "2026-12-11";
  const drill = {
    id: "cross", title: "Cross and save", minutes: 12,
    phase: ["Defending the Area", "Defending the Goal"], subPhase: ["Crossing", "Recoveries"],
    possessionFocus: ["Playing Around", "Playing Over"],
    objective: "Catch high.", why: "Control the rebound.", setup: "Alternate sides.",
    equipment: "6 balls & 2 poles", coachingPoints: "Set early.\nWatch <server> & ball.",
    diagram: { pitch: "box", marks: [{ type: "keeper", x: 50, y: 30 }] },
  };
  const plan = {
    joinBlockId: "", phase: "Defending the Space", principles: "Communicate early.", postSessionNotes: "Private comments",
    blocks: [
      drill, { id: "legacy", title: "Handling", minutes: 8, setup: "In pairs", equipment: "One ball" },
      { id: "notes", title: "Reactions", minutes: 5, setup: "", equipment: "",
        coachingPoints: "React to the next ball.\n".repeat(70) + "Last recovery cue." },
    ],
  };
  await page.clock.setFixedTime(new Date(`${date}T16:00:00Z`));
  const server = await useSessionsCentralFixture(page, {
    [date]: { id: "training", date, title: "Training", blocks: [], goalkeeperPlan: plan },
  });
  await page.goto("/?workspace=session-planner");
  await page.waitForFunction(() => window.__footballScienceAppReady &&
    window.footballScienceCentralState?.isKeyHydrated?.("football-session-planner-v3"));
  const intro = page.getByRole("button", { name: "Close introduction", exact: true });
  if (await intro.isVisible()) await intro.click();
  const root = page.locator("#sessionPlannerWorkspace");
  await root.getByRole("button", { name: "GK mode", exact: true }).click();
  await root.getByRole("button", { name: "Print goalkeeper plan", exact: true }).click();
  const sheet = root.locator(".session-gk-print-document");
  const blocks = sheet.locator(".session-gk-print-block");
  await expect(sheet.locator(".session-gk-print-focus, .session-gk-print-principles")).toHaveCount(0);
  await expect(sheet).not.toContainText(plan.phase);
  await expect(sheet).not.toContainText(plan.principles);
  await expect(blocks.first().locator("dt")).toHaveText([
    "Phase", "Sub Phase", "In-Possession Focus", "Objective", "Why", "Organization", "Measure & Material", "Principles & Coaching Points",
  ]);
  const values = [drill.phase.join(", "), drill.subPhase.join(", "), drill.possessionFocus.join(", "), drill.objective, drill.why,
    drill.setup, drill.equipment, drill.coachingPoints];
  await expect(blocks.first().locator("dd")).toHaveText(values);
  await expect(blocks.first().locator("[data-gk-pitch]")).toBeVisible();
  await expect(blocks.nth(1).locator("dd")).toHaveText(["In pairs", "One ball"]);
  await expect(blocks.last()).toHaveCSS("break-inside", "auto");
  await expect(sheet).not.toContainText(plan.postSessionNotes);
  await page.evaluate(() => { window.print = () => {}; });
  await root.getByRole("button", { name: "Print", exact: true }).click();
  const printed = page.locator("body > [data-session-print-root]");
  await expect(printed.locator(".session-gk-print-block").first().locator("dd")).toHaveText(values);
  await expect(printed).toContainText("Last recovery cue.");
  await expect(printed).not.toContainText(plan.postSessionNotes);
  await page.pdf({ path: testInfo.outputPath("gk-fields.pdf"), preferCSSPageSize: true, printBackground: true });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  expect(server.writes).toEqual([]);
});
