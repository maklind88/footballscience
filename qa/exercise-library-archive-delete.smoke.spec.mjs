import { expect, test } from "@playwright/test";

const libraryKey = "football-session-exercise-library-v1";
const plannerKey = "football-session-planner-v3";
const read = (page, key) => page.evaluate(storageKey => localStorage.getItem(storageKey), key);
const archivedAt = "2026-11-08T12:00:00.000Z";
const archivedDrill = { id: "old", title: "Deny the inside pass", minutes: 11, archivedAt };
const drills = [
  { id: "current", title: archivedDrill.title, minutes: 20 },
  archivedDrill,
  { id: "keep", title: "Passing in pairs", minutes: 10, archivedAt },
];

async function openLibrary(page) {
  await page.goto("/?workspace=session-planner");
  await page.waitForFunction(() => document.body.dataset.appReady === "true");
  await page.evaluate(() => document.querySelector("[data-dashboard-news-dismiss], [data-dashboard-modal-close]")?.click());
  await page.locator("[data-session-open-library]").first().click();
}

for (const [width, height] of [[1470, 763], [390, 844]]) {
  test(`Archive at ${width}px confirms deletion of just the selected exercise and keeps Restore working`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(({ libraryKey, plannerKey, drills }) => {
      if (localStorage.getItem(plannerKey)) return;
      const date = "2026-12-11";
      const block = {
        id: "block", label: "Block 1", title: "Session copy", libraryExerciseId: "old",
        minutes: 15, tacticalElements: [{ id: "ball", type: "ball", x: 22, y: 35 }],
      };
      localStorage.setItem(libraryKey, JSON.stringify(drills));
      localStorage.setItem(plannerKey, JSON.stringify({ selectedDate: date, sessions: {
        [date]: { id: "session", date, title: "Training", selectedBlockId: block.id, blocks: [block] },
      } }));
    }, { libraryKey, plannerKey, drills });
    await openLibrary(page);
    const originalPlan = await read(page, plannerKey);
    const before = await read(page, libraryKey);
    const picker = page.getByRole("dialog", { name: "Exercise Library", exact: true });
    const row = id => picker.locator(`[data-session-library-drag-exercise="${id}"]`);
    const archive = picker.getByRole("tab", { name: /^Archive/ });
    const active = picker.getByRole("tab", { name: /^Active/ });
    await expect(row("current")).toContainText("20 min");
    await expect(picker.locator("[data-session-delete-archived-exercise]")).toHaveCount(0);
    await archive.click();

    const actions = row("old").locator(".session-library-actions");
    const remove = actions.locator('[data-session-delete-archived-exercise="old"]');
    await expect(remove).toHaveAccessibleName("Delete");
    await remove.scrollIntoViewIfNeeded();
    await expect(remove).toBeInViewport({ ratio: .99 });
    const buttons = actions.getByRole("button");
    await expect(buttons).toHaveCount(3);
    for (const [i, name] of ["View", "Restore", "Delete"].entries()) {
      await expect(buttons.nth(i)).toHaveAccessibleName(name);
    }
    const positions = await buttons.evaluateAll(elements => elements.map(el => el.getBoundingClientRect().toJSON()));
    expect(positions[2].left).toBeGreaterThanOrEqual(positions[1].right);
    expect(Math.abs(positions[2].top - positions[1].top)).toBeLessThan(2);
    expect(await row("old").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath(`archive-${width}.png`) });

    const confirmation = page.getByRole("alertdialog");
    await remove.click();
    await expect(confirmation).toContainText(archivedDrill.title);
    await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(confirmation).toBeHidden();
    await expect(remove).toBeVisible();
    expect(await read(page, libraryKey)).toBe(before);

    await remove.click();
    await confirmation.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(confirmation).toBeHidden();
    await expect(row("old")).toHaveCount(0);
    await expect(archive).toHaveAccessibleName("Archive 1");
    await expect(row("keep")).toContainText("Passing in pairs");
    expect(await read(page, plannerKey)).toBe(originalPlan);

    await openLibrary(page);
    await expect(active).toHaveAccessibleName("Active 1");
    await expect(row("current")).toContainText("20 min");
    await expect(row("old")).toHaveCount(0);
    await archive.click();
    await expect(archive).toHaveAccessibleName("Archive 1");
    await expect(row("old")).toHaveCount(0);
    await row("keep").getByRole("button", { name: "Restore", exact: true }).click();
    await expect(archive).toHaveAccessibleName("Archive 0");
    await active.click();
    await expect(row("keep")).toContainText("Passing in pairs");
    await expect(row("current")).toContainText(archivedDrill.title);
    await expect(picker.locator("[data-session-delete-archived-exercise]")).toHaveCount(0);
    expect(await read(page, plannerKey)).toBe(originalPlan);
  });
}
