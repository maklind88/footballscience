import { expect, test } from "@playwright/test";
import { goalkeeperPlanLimits } from "../src/modules/session-planner/session-goalkeeper-plan.mjs";
import { libraryKey, useSessionsCentralFixture } from "./helpers/session-goalkeeper-central-fixture.mjs";

const day = "2026-12-01", tomorrow = "2026-12-02";
const team = [
  { id: "warm-up", label: "Warm Up", title: "Activation", minutes: 10 },
  { id: "passing", label: "Block 1", title: "Passing", minutes: 20 },
];
const otherTemplates = [
  { id: "team-template", title: "Team transitions", minutes: 20 },
  { id: "warm-template", exerciseKind: "warm-up", title: "Warm-up jog", minutes: 8, focus: "Mobility", material: "" },
];
const session = (date, goalkeeperPlan) => ({
  id: `session-${date}`, date, title: "Training", blocks: team, goalkeeperPlan,
});
const button = (root, name) => root.getByRole("button", { name, exact: true });

async function openPlanner(page, sessions) {
  await page.clock.setFixedTime(new Date(`${day}T16:00:00Z`));
  const server = await useSessionsCentralFixture(page, sessions, { [libraryKey]: JSON.stringify(otherTemplates) });
  const root = page.locator("#sessionPlannerWorkspace");
  const add = root.locator("[data-session-gk-add]");
  const menu = root.getByRole("menu");
  const dialog = page.getByRole("dialog", { name: "GK Library", exact: true });
  async function open(date) {
    await page.goto("/?workspace=session-planner");
    await page.waitForFunction(() => window.__footballScienceAppReady &&
      window.footballScienceCentralState?.isKeyHydrated?.("football-session-planner-v3"));
    const intro = button(page, "Close introduction");
    if (await intro.isVisible()) await intro.click();
    await root.locator(`[data-session-date="${date}"]`).click();
    await button(root, "GK mode").click();
  }
  async function openLibrary() {
    await add.click();
    await expect(menu.getByRole("button")).toHaveText(["New exercise", "GK Library"]);
    await button(menu, "GK Library").click();
    await expect(dialog).toBeVisible();
    await expect(menu).toHaveCount(0);
  }
  await open(day);
  return { root, server, open, add, menu, dialog, openLibrary };
}

test("GK add menu only creates a block after New exercise or Use", async ({ page }) => {
  const { root, server, add, menu, dialog, openLibrary } = await openPlanner(page, {
    [day]: session(day, { joinBlockId: "", blocks: [] }),
  });
  await add.click();
  await expect(button(menu, "New exercise")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(button(menu, "GK Library")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(add).toBeFocused();
  await expect(menu).toHaveCount(0);
  await add.click();
  await root.locator(".session-gk-builder .session-empty-state").click();
  await expect(menu).toHaveCount(0);
  await expect(add).toHaveAttribute("aria-expanded", "false");
  await openLibrary();
  await expect(dialog.locator("[data-gk-use-template]")).toHaveCount(0);
  await dialog.getByRole("button", { name: /close/i }).click();
  await expect(dialog).toBeHidden();
  await openLibrary();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(root.locator("[data-session-gk-block]")).toHaveCount(0);
  expect(server.writes).toEqual([]);
  expect(server.libraryWrites).toEqual([]);

  await add.click();
  await button(menu, "New exercise").click();
  await expect(menu).toHaveCount(0);
  await expect(root.locator('[data-session-gk-field="title"]')).toBeFocused();
  await expect.poll(() => server.state.sessions[day].goalkeeperPlan.blocks).toMatchObject([
    { title: "New GK exercise", minutes: 10, setup: "", equipment: "" },
  ]);
  const title = root.locator('[data-session-gk-field="title"]');
  await title.fill("Distribution");
  await title.press("Enter");
  await expect.poll(() => server.state.sessions[day].goalkeeperPlan.blocks[0].title).toBe("Distribution");
  expect(server.state.sessions[day].blocks).toEqual(team);
  expect(server.libraryWrites).toEqual([]);
});

test("a GK template survives reload and adds an independent diagram and exercise to another day", async ({ page }, testInfo) => {
  const content = {
    title: "Crossing & recovery", minutes: 13, objective: "Read the flight.\nRecover quickly.",
    setup: "Two stations", equipment: "Balls and cones",
    diagram: { pitch: "half", marks: [
      { type: "keeper", x: 50, y: 22 },
      { type: "pass", x: 18, y: 43, x2: 48, y2: 27, color: "white", size: 2 },
    ] },
  };
  const original = { id: "source", ...content };
  const existing = { id: "previous", title: "Handling", minutes: 6, setup: "", equipment: "" };
  const sourcePlan = { joinBlockId: "passing", phase: "Defending the Area", postSessionNotes: "Private notes", blocks: [original] };
  const targetPlan = { joinBlockId: "", phase: "Defending the Goal", principles: "Stay balanced", blocks: [existing] };
  const { root, server, open, openLibrary, dialog } = await openPlanner(page, {
    [day]: session(day, sourcePlan), [tomorrow]: session(tomorrow, targetPlan),
  });
  const form = root.locator("[data-session-gk-form]");
  await button(form, "Save to GK Library").click();
  await expect.poll(() => server.libraryWrites.length).toBe(1);
  const library = server.library();
  expect(library).toHaveLength(3);
  expect(library).toEqual(expect.arrayContaining(otherTemplates));
  const template = library.find((record) => record.exerciseKind === "goalkeeper");
  expect(template).toMatchObject(content);
  expect(template.id).not.toBe(original.id);
  for (const field of ["phase", "principles", "postSessionNotes", "joinBlockId"]) expect(template).not.toHaveProperty(field);

  await open(tomorrow);
  await openLibrary();
  const use = dialog.locator("[data-gk-use-template]");
  await expect(use).toHaveCount(1);
  await expect(dialog).toContainText(content.title);
  for (const exercise of otherTemplates) await expect(dialog).not.toContainText(exercise.title);
  const search = dialog.getByRole("searchbox", { name: "Search GK exercises" });
  await search.fill("unrelated");
  await expect(use).toHaveCount(0);
  await search.fill("RECOVERY");
  await expect(use).toHaveText("Use");
  await page.screenshot({ path: testInfo.outputPath("gk-library.png") });
  await dialog.getByRole("button", { name: /Preview diagram/ }).click();
  await expect(page.locator("dialog.session-gk-design [data-gk-pitch=half]")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  expect(server.writes).toHaveLength(0);
  await use.click();
  await expect(dialog).toBeHidden();
  const target = () => server.state.sessions[tomorrow].goalkeeperPlan;
  await expect.poll(() => target().blocks.length).toBe(2);
  const added = target().blocks[1];
  expect(added.id).toBeTruthy();
  expect([template.id, original.id, existing.id]).not.toContain(added.id);
  expect(target()).toEqual({ ...targetPlan, blocks: [existing, { id: added.id, ...content }] });
  await expect(root.locator('.session-gk-visual [data-gk-pitch="half"] [data-gk-marks] > g')).toHaveCount(2);
  const title = form.locator('[data-session-gk-field="title"]');
  await expect(title).toHaveValue(content.title);
  await title.fill("For Wednesday only");
  await title.blur();
  await expect.poll(() => target().blocks[1].title).toBe("For Wednesday only");
  expect(server.state.sessions[tomorrow].blocks).toEqual(team);
  expect(server.state.sessions[day].goalkeeperPlan).toEqual(sourcePlan);
  expect(server.library()).toEqual(library);
  expect(server.libraryWrites).toHaveLength(1);
});

test("GK template saves skip duplicates and preserve a changed version as a separate exercise", async ({ page }) => {
  const block = { id: "one", title: "Handling", minutes: 8, setup: "Two keepers", equipment: "Balls" };
  const { root, server, openLibrary, dialog } = await openPlanner(page, {
    [day]: session(day, { joinBlockId: "", blocks: [block] }),
  });
  const save = button(root, "Save to GK Library");
  await save.click();
  await expect.poll(() => server.libraryWrites.length).toBe(1);
  await expect(save).toBeEnabled();
  await save.click();
  await root.locator('[data-session-gk-field="minutes"]').fill("14");
  await save.click();
  await expect.poll(() => server.libraryWrites.length).toBe(2);
  await expect(save).toBeEnabled();
  await save.click();
  await openLibrary();
  await expect(dialog.locator("h3")).toHaveCount(2);
  const saved = server.library().filter((item) => item.exerciseKind === "goalkeeper");
  expect(saved).toMatchObject([{ title: "Handling", minutes: 8 }, { title: "Handling (2)", minutes: 14 }]);
  expect(server.libraryWrites).toHaveLength(2);
});

test("a full GK plan cannot add either kind of exercise", async ({ page }) => {
  const blocks = Array.from({ length: goalkeeperPlanLimits.blocks }, (_, index) => ({
    id: `gk-${index}`, title: `Exercise ${index + 1}`, setup: "", minutes: 2, equipment: "",
  }));
  const { add, server } = await openPlanner(page, { [day]: session(day, { joinBlockId: "", blocks }) });
  await expect(add).toBeDisabled();
  expect(server.writes).toEqual([]);
});
