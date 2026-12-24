import { expect, test } from "@playwright/test";
import { libraryKey, useSessionsCentralFixture } from "./helpers/session-goalkeeper-central-fixture.mjs";

const date = "2026-12-01";
const team = [{ id: "team", label: "Block 1", title: "Possession", minutes: 20 }];
const focus = {
  joinBlockId: "team", phase: "Defending the Space", subPhase: "Clearances",
  possessionFocus: "Playing Around", principles: "Stay connected", postSessionNotes: "Private reflection",
};
const original = {
  id: "crosses", title: "High balls", minutes: 12, objective: "Read the flight",
  setup: "Two stations", equipment: "Balls and cones",
  diagram: { pitch: "half", marks: [{ type: "keeper", x: 50, y: 12 }] },
};
const details = {
  phase: ["Defending the Goal", "Defending the Area"], subPhase: ["Recoveries", "Crossing"],
  possessionFocus: ["Playing Through", "Playing Over"],
  why: "Protect the six-yard box", coachingPoints: "Call early.\nLand in balance.",
};
const blank = { id: "second", title: "New GK exercise", minutes: 10, setup: "", equipment: "" };

async function planner(page, blocks, templates = []) {
  await page.clock.setFixedTime(new Date(`${date}T16:00:00Z`));
  await page.setViewportSize({ width: 1470, height: 763 });
  const session = { id: "session", date, title: "Training", blocks: team, goalkeeperPlan: { ...focus, blocks } };
  const server = await useSessionsCentralFixture(page, { [date]: session }, { [libraryKey]: JSON.stringify(templates) });
  const root = page.locator("#sessionPlannerWorkspace");
  const form = root.locator("[data-session-gk-form]");
  const open = async () => {
    await page.goto("/?workspace=session-planner");
    await page.waitForFunction(() => window.__footballScienceAppReady &&
      window.footballScienceCentralState?.isKeyHydrated?.("football-session-planner-v3"));
    const intro = page.getByRole("button", { name: "Close introduction", exact: true });
    if (await intro.isVisible()) await intro.click();
    await root.locator(`[data-session-date="${date}"]`).click();
    await root.getByRole("button", { name: "GK mode", exact: true }).click();
  };
  await open();
  return {
    root, form, server, open, plan: () => server.state.sessions[date].goalkeeperPlan,
    field: (key) => form.locator(`[data-session-gk-field="${key}"]`),
    picker: page.getByRole("dialog", { name: "GK Library", exact: true }),
    load: form.locator("[data-session-gk-load]"),
  };
}

test("GK drill choices and coaching notes round-trip through the toolbar without changing session focus", async ({ page }) => {
  const { root, form, server, open, plan, field, picker, load } = await planner(page, [original, blank]);
  const choices = (key) => form.locator(`[data-session-gk-multiselect="${key}"]`);
  const save = form.getByRole("button", { name: "Save to GK Library", exact: true });
  await expect(load).toHaveAccessibleName("GK Library");
  await expect(form.locator('[data-session-gk-load] + button[type="submit"]')).toHaveText("Save");
  const phase = await choices("phase").boundingBox();
  const subPhase = await choices("subPhase").boundingBox();
  expect(Math.abs(phase.y - subPhase.y)).toBeLessThan(2);
  expect(Math.abs(phase.width - subPhase.width)).toBeLessThan(2);
  expect(phase.x + phase.width).toBeLessThanOrEqual(subPhase.x);
  await expect(field("setup")).toHaveValue(original.setup);
  await expect(field("equipment")).toHaveValue(original.equipment);
  const possession = await choices("possessionFocus").boundingBox();
  expect(possession.y).toBeGreaterThan(phase.y + phase.height);
  expect(Math.abs(possession.width - (subPhase.x + subPhase.width - phase.x))).toBeLessThan(2);
  for (const key of ["phase", "subPhase", "possessionFocus"]) {
    const menu = choices(key);
    await menu.locator("summary").click();
    for (const name of details[key]) {
      await menu.getByRole("checkbox", { name, exact: true }).check();
      await expect.poll(() => plan().blocks[0][key]).toContain(name);
      await expect(menu).toHaveAttribute("open", "");
    }
    await menu.locator("summary").click();
  }
  await field("why").fill(details.why);
  await field("coachingPoints").fill(details.coachingPoints);
  await save.click();
  const edited = { ...original, ...details };
  await expect.poll(plan).toEqual({ ...focus, blocks: [edited, blank] });
  await expect.poll(server.library).toMatchObject([{ exerciseKind: "goalkeeper", ...details, diagram: original.diagram }]);
  expect(server.library()[0]).not.toHaveProperty("postSessionNotes");
  expect(server.library()[0]).not.toHaveProperty("principles");

  await open();
  await expect(field("coachingPoints")).toHaveValue(details.coachingPoints);
  await root.locator('[data-session-gk-block="second"]').click();
  await expect(field("why")).toHaveValue("");
  await load.click();
  await picker.getByRole("searchbox").fill("Playing Over");
  await picker.locator("[data-gk-use-template]").click();
  await expect(picker).toBeHidden();
  await expect.poll(plan).toEqual({ ...focus, blocks: [edited, { ...edited, id: blank.id }] });
  await expect(form).toHaveAttribute("data-session-gk-id", blank.id);
  await expect(field("why")).toHaveValue(details.why);
  await expect(root.locator('.session-gk-visual [data-gk-pitch="half"] [data-gk-marks] > g')).toHaveCount(1);
  for (const key of ["phase", "subPhase", "possessionFocus"]) {
    for (const topic of details[key]) await expect(choices(key).locator("summary")).toContainText(topic);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await form.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await choices("phase").locator("summary").click();
  await choices("phase").getByRole("button", { name: "Clear selection" }).click();
  await page.keyboard.press("Escape");
  await expect(choices("phase").locator("summary")).toBeFocused();
  await expect(choices("phase").locator("summary")).toHaveText(/Select Phase/);
  await expect.poll(() => plan().blocks[1].phase).toEqual([]);
  expect(plan().blocks[1].subPhase).toEqual(details.subPhase);
  expect(plan().blocks[0]).toEqual(edited);
  expect(server.library()[0].phase).toEqual(details.phase);
  expect(server.state.sessions[date].blocks).toEqual(team);
  expect(server.libraryWrites).toHaveLength(1);
});

test("loading an older GK template requires confirmation and clears only the replaced drill's extra fields", async ({ page }) => {
  const legacy = { title: "Footwork", minutes: 8, setup: "Pairs", equipment: "Ladders" };
  const edited = { ...original, ...details };
  const { server, picker, load, plan, field, open } = await planner(page, [edited, blank], [
    { id: "legacy", exerciseKind: "goalkeeper", ...legacy },
  ]);
  const choose = async () => {
    await load.click();
    await picker.locator("[data-gk-use-template]").click();
    await expect(picker).toContainText(original.title);
    await expect(picker).toContainText(legacy.title);
  };
  await choose();
  await picker.getByRole("button", { name: "Cancel", exact: true }).click();
  if (await picker.isVisible()) await page.keyboard.press("Escape");
  await expect(field("title")).toHaveValue(original.title);
  expect(server.writes).toHaveLength(0);
  await choose();
  await picker.getByRole("button", { name: "Replace", exact: true }).click();
  await expect(picker).toBeHidden();
  await expect.poll(plan).toMatchObject({ ...focus, blocks: [{
    ...legacy, id: original.id, phase: [], subPhase: [], possessionFocus: [], objective: "", why: "", coachingPoints: "",
    diagram: { marks: [] },
  }, blank] });
  await open();
  await expect(field("title")).toHaveValue(legacy.title);
  await expect(field("setup")).toHaveValue(legacy.setup);
  await expect(field("equipment")).toHaveValue(legacy.equipment);
  for (const key of ["objective", "why", "coachingPoints"]) await expect(field(key)).toHaveValue("");
  expect(server.libraryWrites).toHaveLength(0);
});

test("an old plan can fill only missing focus on the current exercise without copying private notes", async ({ page }) => {
  const first = { ...original, phase: details.phase, coachingPoints: details.coachingPoints };
  const { form, server, plan, open } = await planner(page, [first, blank]);
  await expect(form.locator("[data-session-gk-multiselect=possessionFocus] summary")).toContainText("Select In-Possession Focus");
  expect(server.writes).toEqual([]);
  await form.getByRole("button", { name: "Fill empty fields from saved focus" }).click();
  const filled = { ...first, subPhase: [focus.subPhase], possessionFocus: [focus.possessionFocus] };
  await expect.poll(plan).toEqual({ ...focus, blocks: [filled, blank] });
  await open();
  await expect(form.locator("[data-session-gk-multiselect=possessionFocus] summary")).toContainText(focus.possessionFocus);
  await expect(form.locator("[data-session-gk-use-previous]")).toHaveCount(0);
  expect(server.libraryWrites).toEqual([]);
});
