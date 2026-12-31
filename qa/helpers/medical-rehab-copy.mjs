import { expect } from "@playwright/test";
import { openRehabSchedule } from "./medical-rehab-media.mjs";

export async function verifyRehabSelection(page, testInfo, width) {
  const exercises = ["Step up", "Squat", "Balance", "Side step"].map((name, i) => ({
    id: "exercise-" + i, name, dose: "QA dose", note: "Test only",
  }));
  const { panel, api } = await openRehabSchedule(page, [
    { day: "2026-09-08", exercises },
    { day: "2026-09-09", exercises: [{ id: "existing", name: "Existing", dose: "A" }] },
    { day: "2026-09-13", exercises: [], rest: true },
  ]);
  const day = d => panel.locator(`[data-rx="day:2026-09-${d}"]`);
  const btn = name => panel.getByRole("button", { name, exact: true });
  const rows = panel.locator(".rx-date .rehab-exercise");
  const selected = panel.locator(".rx-date .rx-selected");
  const names = rows.locator(".rehab-movement strong");
  const mod = width === 1470 ? "Meta" : "Control";
  const key = letter => page.keyboard.press(mod + "+" + letter);
  const clipboard = type => page.evaluate(type => {
    const data = new DataTransfer();
    const event = new ClipboardEvent(type, { clipboardData: data, bubbles: true, cancelable: true });
    document.activeElement.dispatchEvent(event);
    return { handled: event.defaultPrevented, text: data.getData("text/plain") };
  }, type);
  await expect(rows).toHaveCount(4);
  await key("a");
  await expect(selected).toHaveCount(4);
  await page.keyboard.press("Escape");
  await expect(selected).toHaveCount(0);
  await names.nth(2).click();
  await rows.first().getByRole("checkbox").click();
  await expect(selected).toHaveCount(2);
  await expect(btn("Copy (2)")).toBeVisible();
  expect(await panel.locator(".rx-day-actions").evaluate(el =>
    el.firstElementChild.offsetTop === el.lastElementChild.offsetTop)).toBe(true);
  await panel.locator(".rx-date").screenshot({ path: testInfo.outputPath("selected.png") });
  expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThan(3);
  if (width >= 820) {
    const grip = btn("Move Step up");
    await rows.last().scrollIntoViewIfNeeded();
    await grip.scrollIntoViewIfNeeded();
    const box = await rows.last().boundingBox();
    await grip.dragTo(rows.last(), { targetPosition: { x: 40, y: box.height - 4 } });
  } else {
    await btn("Move Step up").click();
    await btn("Move down").click();
  }
  await expect(names).toHaveText(["Squat", "Side step", "Step up", "Balance"]);
  await expect(selected).toHaveCount(2);
  await expect(panel.locator(".rx-date[aria-busy]")).toHaveCount(0);
  if (width === 820) expect(await clipboard("copy")).toEqual({ handled: true, text: "Football Science" });
  else if (width > 820) await key("c");
  else await btn("Copy (2)").click();
  await expect(panel.locator(".rx-clipboard")).toContainText("2 selected exercises");
  await day("09").click();
  if (width === 820) expect((await clipboard("paste")).handled).toBe(true);
  else if (width > 820) await key("v");
  else await panel.locator("[data-rx=paste]").click();
  await expect(names).toHaveText(["Existing", "Step up", "Balance"]);
  await expect(panel.locator("[data-rx=paste]")).toBeDisabled();
  await key("v");
  await day("08").click();
  await expect(names).toHaveText(["Squat", "Side step", "Step up", "Balance"]);
  await key("a");
  await expect(selected).toHaveCount(4);
  await key("c");
  await day("10").click();
  await key("v");
  await expect(names).toHaveText(["Squat", "Side step", "Step up", "Balance"]);
  await day("08").click({ modifiers: ["ControlOrMeta"] });
  await expect(day("08")).toHaveClass(/rx-picked/);
  await key("c");
  await expect(panel.locator(".rx-clipboard")).toContainText("4 exercises");
  await day("13").click();
  await key("v");
  await expect(panel.locator("[data-rx=paste]")).toBeDisabled();
  await btn("Next week").click();
  await expect(day("20")).toBeVisible();
  await key("v");
  await expect(rows).toHaveCount(4);
  await rows.first().getByRole("checkbox").click();
  await btn("Edit Squat").click();
  const dose = panel.locator(".rx-dialog [name=dose]");
  await dose.focus();
  await key("a");
  expect((await clipboard("copy")).handled).toBe(false);
  expect((await clipboard("paste")).handled).toBe(false);
  await expect(selected).toHaveCount(1);
  await btn("Cancel").click();
  expect(api.writes.map(([row]) => row.day)).toEqual(["2026-09-08", "2026-09-09", "2026-09-10", "2026-09-20"]);
  const today = (await api.player()).data.days.find(row => row.day === "2026-09-08");
  expect(today.exercises.map(x => x.name)).toEqual(["Squat", "Side step", "Step up", "Balance"]);
}

export async function verifyRehabCopy(page, testInfo) {
  const { panel, api } = await openRehabSchedule(page, [
    { day: "2026-09-08", exercises: [
      { id: "first", name: "Step up", dose: "QA dose", note: "Test only", response: { state: "done" } },
      { id: "second", name: "Side step", dose: "Test only" },
    ] },
    { day: "2026-09-09", exercises: [], rest: true },
    { day: "2026-09-10", exercises: [{ id: "third", name: "Balance", dose: "Test only" }] },
  ]);
  const click = name => panel.getByRole("button", { name, exact: true }).click();
  const select = date => panel.locator(`[data-rx="day:2026-09-${date}"]`).click();
  const paste = panel.locator("[data-rx=paste]");
  await expect(panel.locator(".rx-day-actions button:visible")).toHaveText(["Add exercise"]);
  await panel.locator('[data-rx="day:2026-09-08"]').click({ modifiers: ["ControlOrMeta"] });
  await expect(panel.locator(".rx-day-actions button:visible")).toHaveText(["Add exercise"]);
  await page.keyboard.press("ControlOrMeta+c");
  await expect(paste).toBeDisabled();
  for (const date of ["07", "09", "10"]) {
    await select(date);
    await expect(panel.getByRole("button", { name: "Copy day", exact: true })).toHaveCount(0);
    await expect(paste).toBeDisabled();
  }
  await select("11");
  await expect(paste).toBeEnabled();
  expect(api.writes).toHaveLength(0);
  await click("Paste to Fri 11 Sept");
  await expect(panel.locator(".rx-date .rehab-exercise")).toHaveCount(2);
  await expect(panel.locator(".rx-date")).not.toContainText("Done");
  await expect(paste).toBeDisabled();
  await select("08");
  await click("Copy Step up");
  await select("10");
  await click("Paste to Thu 10 Sept");
  await expect(panel.locator(".rx-date")).toContainText("Step up");
  await expect(panel.locator(".rx-date")).toContainText("Balance");
  await expect(paste).toBeDisabled();
  await click("Copy Balance");
  await click("Next week");
  await expect(paste).toBeEnabled();
  await click("Paste to Thu 17 Sept");
  await expect(panel.locator(".rx-date .rehab-exercise")).toHaveCount(1);
  await expect(panel.locator(".rx-date")).toContainText("Balance");
  await click("Previous week");
  await select("08");
  await expect(panel.locator(".rx-date")).toContainText("Done");
  expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThan(3);
  const second = panel.locator(".rx-date .rehab-exercise").nth(1);
  expect(await second.evaluate(el => {
    const dose = el.querySelector(".rehab-volume").getBoundingClientRect();
    const tools = el.querySelector(".rehab-row-tools").getBoundingClientRect();
    return dose.right <= tools.left && tools.right <= el.getBoundingClientRect().right;
  })).toBe(true);
  await panel.locator(".rx-week").scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("copied.png") });
  await click("Clear copy");
  await expect(paste).toHaveCount(0);
  await expect(panel.locator(".rx-day-actions button:visible")).toHaveText(["Add exercise"]);
  await panel.locator(".rx-date").screenshot({ path: testInfo.outputPath("tools.png") });
  expect(api.writes.map(changes => changes.map(x => x.day))).toEqual([["2026-09-11"], ["2026-09-10"], ["2026-09-17"]]);
  const { days } = (await api.player()).data;
  const exercises = date => days.find(x => x.day === date).exercises;
  expect(exercises("2026-09-08")[0].state).toBe("done");
  expect(exercises("2026-09-11")).toMatchObject([{ name: "Step up", state: "planned" }, { name: "Side step" }]);
  expect(exercises("2026-09-10")).toMatchObject([{ name: "Balance" }, { name: "Step up", state: "planned" }]);
  expect(exercises("2026-09-17")).toMatchObject([{ name: "Balance", state: "planned" }]);
}
