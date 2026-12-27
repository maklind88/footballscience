import { expect } from "@playwright/test";
import { openRehabSchedule } from "./medical-rehab-media.mjs";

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
  await click("Copy day");
  await expect(paste).toBeDisabled();
  for (const date of ["07", "09", "10"]) {
    await select(date);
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
  expect(await panel.locator(".rx-day-actions").evaluate(el =>
    el.firstElementChild.offsetTop === el.lastElementChild.offsetTop)).toBe(true);
  await panel.locator(".rx-date").screenshot({ path: testInfo.outputPath("tools.png") });
  expect(api.writes.map(changes => changes.map(x => x.day))).toEqual([["2026-09-11"], ["2026-09-10"], ["2026-09-17"]]);
  const { days } = (await api.player()).data;
  const exercises = date => days.find(x => x.day === date).exercises;
  expect(exercises("2026-09-08")[0].state).toBe("done");
  expect(exercises("2026-09-11")).toMatchObject([{ name: "Step up", state: "planned" }, { name: "Side step" }]);
  expect(exercises("2026-09-10")).toMatchObject([{ name: "Balance" }, { name: "Step up", state: "planned" }]);
  expect(exercises("2026-09-17")).toMatchObject([{ name: "Balance", state: "planned" }]);
}
