import { expect, test } from "@playwright/test";

const libraryKey = "football-session-exercise-library-v1";
const plannerKey = "football-session-planner-v3";
const drills = [
  ["Position Specific – Technical & Passing", "In Possession", "Build Up"],
  ["Possession (10v10)", "In Possession", "Creating Phase"],
  ["Defending the box – Recovering against a wide overload and a late runner", "Out of Possession", "Box Defending"],
  ["Swedish Rondo", "In Possession", "Build with GK"],
  ["High press from a goal kick", "Out of Possession", "High Press vs GK"],
  ["Switching play through the midfield three", "In Possession", "Creating Phase"],
  ["Small Sided Games Tournament", "In Possession", "Finishing Phase"],
  ["German Possession", "In Possession", "Creating Phase"],
  ["Back four – Tracking runs in behind", "Out of Possession", "Block Defending"],
  ["Finishing from cutbacks", "In Possession", "Finishing Phase"],
  ["Recovery runs in transition", "Out of Possession", "Box Defending"],
  ["Overlapping fullbacks", "In Possession", "Creating Phase"],
  ["First touch under pressure", "In Possession", "Build Up"],
  ["Pressing triggers in the middle third", "Out of Possession", "High Press"],
  ["Third player combinations", "In Possession", "Build Up"],
  ["11v11 – Building through the first line of pressure against two forwards", "In Possession", "Build with GK"],
].map(([title, phase, subPhase], i) => {
  const tacticalFrames = ["Scan", "Receive"].map((label, step) => ({
    id: `frame-${step}`, label, elements: [
      { id: "grid", type: "dashed-zone", label: "Training area", x: 30, x2: 70, y: 35, y2: 65 },
      { id: "eight", type: "blue-player", playerNumber: "8", x: 39 + step * 6, y: 42 },
      { id: "ten", type: "blue-player", playerNumber: "10", x: 60, y: 57 },
      { id: "six", type: "red-player", playerNumber: "6", x: 52, y: 49 },
      { id: "ball", type: "ball", x: 42 + step * 6, y: 46 },
    ],
  }));
  return {
    id: `drill-${i}`, title, phase, subPhase, minutes: [10, 20, 15][i % 3],
    updatedAt: new Date(Date.UTC(2026, 11, 19 - i, 12)).toISOString(),
    tacticalPitchMode: ["full", "attacking-half", "full-wide"][i % 3],
    tacticalFrames, tacticalActiveFrameId: tacticalFrames[0].id, tacticalElements: tacticalFrames[0].elements,
  };
});

async function browse(page) {
  const records = [...drills, { id: "old", title: "Passing in pairs", archivedAt: "2026-11-08T12:00:00Z" }];
  await page.addInitScript(({ libraryKey, plannerKey, records }) => {
    const date = "2026-12-11";
    localStorage.setItem(libraryKey, JSON.stringify(records));
    localStorage.setItem(plannerKey, JSON.stringify({ selectedDate: date, sessions: {
      [date]: { id: "test", date, title: "Training", selectedBlockId: "block",
        blocks: [{ id: "block", label: "Block 1", title: "Current session exercise" }] },
    } }));
  }, { libraryKey, plannerKey, records });
  await page.goto("/?workspace=session-planner");
  await page.waitForFunction(() => document.body.dataset.appReady === "true");
  await page.evaluate(() => document.querySelector("[data-dashboard-news-dismiss], [data-dashboard-modal-close]")?.click());
  const snapshot = () => page.evaluate(keys => keys.map(key => localStorage.getItem(key)), [libraryKey, plannerKey]);
  const before = await snapshot();
  await page.locator("[data-session-open-library]").first().click();
  return { dialog: page.getByRole("dialog", { name: "Exercise Library", exact: true }), snapshot, before };
}

for (const [width, height] of [[1470, 763], [1024, 768], [768, 1024], [390, 844], [320, 640]]) {
  test(`Exercise Library at ${width}px fits the viewport and keeps all exercises reachable`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    const { dialog, snapshot, before } = await browse(page);
    const rows = dialog.locator("[data-session-library-drag-exercise]");
    await expect(rows).toHaveCount(drills.length);
    await expect(dialog).toBeInViewport({ ratio: .99 });
    await page.screenshot({ path: testInfo.outputPath(`browse-${width}.png`) });
    const overflow = await dialog.evaluate(node => [node, ...node.querySelectorAll(
      ".session-library-controls, .session-library-modal-body, .session-library-modal-grid, .session-library-item"
    )].filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className));
    expect(overflow).toEqual([]);
    const overlaps = await rows.evaluateAll(items => items.filter(row => {
      const { top, bottom } = row.getBoundingClientRect();
      return [...row.children].some(child => {
        const box = child.getBoundingClientRect();
        return box.top < top - 1 || box.bottom > bottom + 1;
      });
    }).map(row => row.dataset.sessionLibraryDragExercise));
    expect(overlaps).toEqual([]);
    const search = dialog.locator("[data-session-library-search]");
    expect(await search.evaluate(input => parseFloat(getComputedStyle(input).paddingInlineStart))).toBeGreaterThan(28);
    if (width === 1470) {
      expect((await dialog.boundingBox()).width).toBeGreaterThan(width * .82);
      await expect(rows.nth(5)).toBeInViewport({ ratio: .9 });
    }

    const last = rows.last();
    for (const name of ["Use", "View", "Edit", "Archive"]) {
      const action = last.getByRole("button", { name, exact: true });
      await action.click({ trial: true });
      await expect(action).toBeInViewport({ ratio: .95 });
    }
    await search.fill("Swedish Rondo");
    await expect(dialog.locator(".session-library-count")).toHaveText("1 exercise");
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("Swedish Rondo");
    await search.clear();
    await expect(dialog.locator(".session-library-count")).toBeEmpty();
    await expect(rows).toHaveCount(drills.length);
    await dialog.locator('[data-session-library-archive-view="archived"]').click();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("Passing in pairs");
    await dialog.locator('[data-session-library-archive-view="active"]').click();
    await expect(rows).toHaveCount(drills.length);
    const lastId = await last.getAttribute("data-session-library-drag-exercise");
    await last.getByRole("button", { name: "Edit", exact: true }).click();
    const editor = page.locator("[data-session-library-edit-dialog]");
    await expect(editor.locator('[data-session-library-edit-field="title"]')).toHaveValue(
      drills.find(row => row.id === lastId).title
    );
    await editor.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(editor).toBeHidden();
    await dialog.locator("[data-session-close-library]").click();
    await expect(dialog).toBeHidden();
    expect(await snapshot()).toEqual(before);
  });
}
