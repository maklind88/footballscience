import { expect, test } from "@playwright/test";

test("a Warm Up is added ahead of numbered exercises and can be saved, deleted and re-added", async ({ page }) => {
  const date = "2026-12-01";
  const legacyDate = "2026-11-30";
  const legacyTacticalFields = { phase: "In Possession", subPhase: "Build Up", principles: "Use the full width." };
  await page.clock.setFixedTime(new Date(`${date}T16:00:00Z`));
  await page.addInitScript(({ date, legacyDate, legacyTacticalFields }) => {
    const key = "football-session-planner-v3";
    if (localStorage.getItem(key)) return;
    const blocks = ["Passing", "Possession", "Transition", "Game"].map((title, index) => ({
      id: `warm-up-qa-exercise-${index}`, label: `Block ${index + 1}`, title, minutes: 15,
    }));
    localStorage.setItem(key, JSON.stringify({
      selectedDate: date,
      sessions: {
        [date]: { id: "warm-up-qa-session", date, title: "Training", blocks },
        [legacyDate]: {
          id: "legacy-warm-up-session", date: legacyDate, title: "Training",
          blocks: [{ id: "legacy-warm-up", label: "Warm Up", title: "Legacy Warm Up", minutes: 12, ...legacyTacticalFields }],
        },
      },
    }));
  }, { date, legacyDate, legacyTacticalFields });
  await page.goto("/?workspace=session-planner");
  await page.waitForFunction(() => window.__footballScienceAppReady && document.body.dataset.appReady === "true");

  const root = page.locator("#sessionPlannerWorkspace");
  const exercises = root.getByRole("region", { name: "Exercises", exact: true });
  const labels = exercises.locator(".session-block-button > span");
  const rows = exercises.locator(".session-block-row");
  const add = root.getByRole("button", { name: "Add exercise", exact: true });
  const addWarmUp = root.locator("[data-session-add-warm-up]");
  const total = root.getByLabel("Total training time");
  const header = root.locator(".session-builder-head");
  const getFieldLayout = async (keys) => {
    const fields = root.locator(".session-builder-fields textarea");
    await root.locator(`.session-builder-fields textarea[data-session-field="${keys[0]}"][style*="height:"]`)
      .waitFor({ state: "attached" });
    return fields.evaluateAll((fields, keys) => keys.map((key) => {
      const field = fields.find((field) => field.dataset.sessionField === key);
      const rect = field.getBoundingClientRect();
      const style = getComputedStyle(field);
      return {
        width: Math.round(rect.width), height: Math.round(rect.height),
        rows: field.rows, padding: style.padding, radius: style.borderRadius, font: style.font,
      };
    }), keys);
  };
  const getToolbarLayout = async () => {
    const toolbar = header.locator(".session-builder-toolbar");
    let layout = [];
    await expect.poll(async () => {
      layout = await toolbar.evaluateAll((toolbars) => {
        if (toolbars.length !== 1) return [];
        const [toolbar] = toolbars;
        const bounds = toolbar.getBoundingClientRect();
        return [...toolbar.querySelectorAll("input, button")].map((control) => {
          const rect = control.getBoundingClientRect();
          return [rect.x - bounds.x, rect.y - bounds.y, rect.width, rect.height].map(Math.round);
        });
      });
      return layout.length === 4 && layout.every(([, , width, height]) => width > 0 && height > 0);
    }, { message: "Wait for the four Sessions toolbar controls to have rendered dimensions" }).toBe(true);
    return layout;
  };

  await expect(labels).toHaveText(["Block 1", "Block 2", "Block 3", "Block 4"]);
  await expect(header.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  const blockToolbarLayout = await getToolbarLayout();
  const fieldKeys = ["objective", "why", "organization", "material"];
  const builderSections = root.locator(".session-builder-fields > * > span:first-child");
  const warmUpSections = ["Objective", "Why", "Organization", "Measure & Material"];
  const exerciseSections = ["Phase", "Sub Phase", ...warmUpSections, "Principles & Coaching Points"];
  await expect(builderSections).toHaveText(exerciseSections);
  const blockFieldLayout = await getFieldLayout(fieldKeys);
  await add.click();
  await addWarmUp.click();
  await expect(rows.first()).toContainText("New Warm Up");
  await expect(rows.first()).toHaveAttribute("draggable", "false");
  await expect(rows.first().locator("[data-session-move-block]")).toHaveCount(0);
  const warmUpCard = rows.first().locator(".session-block-button");
  const exerciseCard = rows.nth(1).locator(".session-block-button");
  const getCardPalette = (card) => card.evaluate((button) => {
    const { backgroundColor, borderTopColor, color } = getComputedStyle(button);
    const textColors = [...button.querySelectorAll("span, strong, small")]
      .map((label) => getComputedStyle(label).color);
    return { backgroundColor, borderTopColor, color, textColors };
  });

  await page.mouse.move(0, 0);
  await expect(warmUpCard).toHaveClass(/is-active/);
  const selectedPalette = await getCardPalette(warmUpCard);
  const unselectedPalette = await getCardPalette(exerciseCard);
  expect(selectedPalette).not.toEqual(unselectedPalette);
  await exerciseCard.click();
  await page.mouse.move(0, 0);
  await expect(exerciseCard).toHaveClass(/is-active/);
  await expect.poll(() => getCardPalette(warmUpCard)).toEqual(unselectedPalette);
  await expect.poll(() => getCardPalette(exerciseCard)).toEqual(selectedPalette);
  await warmUpCard.click();

  const removeWarmUp = rows.first().getByRole("button", { name: "Delete New Warm Up", exact: true });
  await page.mouse.move(0, 0);
  await expect(removeWarmUp).toHaveCSS("opacity", "0");
  await rows.first().hover();
  await expect(removeWarmUp).toHaveCSS("opacity", "1");
  await removeWarmUp.click({ trial: true });
  await page.mouse.move(0, 0);
  await rows.first().locator("[data-session-block-id]").focus();
  await page.keyboard.press("Tab");
  await expect(removeWarmUp).toBeFocused();
  await expect(removeWarmUp).toHaveCSS("opacity", "1");
  await expect(labels).toHaveText(["Warm Up", "Block 1", "Block 2", "Block 3", "Block 4"]);
  await expect(rows.nth(1).locator('[data-session-move-direction="-1"]')).toBeDisabled();
  await expect(total).toContainText("60 min");

  const builder = root.locator(".session-warm-up-builder");
  await expect(builderSections).toHaveText(warmUpSections);
  const exerciseVisual = root.getByRole("region", { name: "Exercise visual", exact: true });
  expect(await exerciseVisual.evaluate((visual) => {
    const preview = visual.querySelector(".session-media-preview").getBoundingClientRect();
    const actions = visual.querySelector(".session-media-actions").getBoundingClientRect();
    return Math.abs(preview.right - actions.right);
  })).toBeLessThan(1);
  await expect(builder.getByText("Post Session Notes", { exact: true })).toBeVisible();
  await expect(header.locator(".session-builder-block-label")).toHaveText("Warm Up");
  const minutes = header.getByRole("spinbutton", { name: "Minutes", exact: true });
  await expect(minutes).toHaveValue("");
  await expect(header.getByRole("button", { name: "Warm Up Library", exact: true }).locator("svg")).toBeVisible();
  await expect(header.getByRole("button", { name: "Delete", exact: true }).locator("svg")).toBeVisible();
  const saveWarmUp = header.getByRole("button", { name: "Save", exact: true });
  await expect(saveWarmUp).toHaveAttribute("title", "Save to Warm Up Library");
  await expect(builder.getByRole("button", { name: "Save as template", exact: true })).toHaveCount(0);
  expect(await getToolbarLayout()).toEqual(blockToolbarLayout);
  expect(await getFieldLayout(fieldKeys)).toEqual(blockFieldLayout);
  const title = header.locator(".session-builder-title-input").and(header.getByRole("textbox", { name: "Name", exact: true }));
  await expect(title).toHaveValue("New Warm Up");
  await page.reload();
  await rows.first().locator(".session-block-button").click();
  await expect(minutes).toHaveValue("");
  await minutes.fill("12");
  await minutes.blur();
  await expect(total).toContainText("72 min");
  await title.fill("Activation");
  await title.press("Tab");
  await expect(rows.first()).toContainText("Activation");

  const warmUpText = builder.getByPlaceholder("Add the focus for this exercise.");
  const objective = builder.getByRole("textbox", { name: "Objective", exact: true });
  const organization = builder.getByRole("textbox", { name: "Organization", exact: true });
  const reflection = builder.getByRole("textbox", { name: "Coach reflection", exact: true });
  const warmUpInstructions = "Dynamic mobility\nThree short accelerations";
  await expect(warmUpText).toBeVisible();
  await warmUpText.fill(warmUpInstructions);
  await expect(warmUpText).toHaveValue(warmUpInstructions);
  const equipment = builder.getByRole("textbox", { name: "Measure & Material", exact: true });
  await equipment.fill("Six cones");
  await objective.fill("Prepare to accelerate");
  await organization.fill("Two lanes of four");
  await builder.getByText("Post Session Notes", { exact: true }).click();
  await reflection.fill("Increase the first rest interval.");
  await saveWarmUp.click();
  await expect(rows.first()).toContainText("Activation");
  const originalId = await rows.first().locator("[data-session-block-id]").getAttribute("data-session-block-id");

  await page.reload();
  const savedWarmUp = rows.first().locator(".session-block-button");
  await expect(savedWarmUp).toContainText("Activation");
  await savedWarmUp.click();
  await expect(warmUpText).toHaveValue(warmUpInstructions);
  await expect(equipment).toHaveValue("Six cones");
  await expect(objective).toHaveValue("Prepare to accelerate");
  await expect(organization).toHaveValue("Two lanes of four");
  await builder.getByText("Post Session Notes", { exact: true }).click();
  await expect(reflection).toHaveValue("Increase the first rest interval.");
  await expect(labels).toHaveText(["Warm Up", "Block 1", "Block 2", "Block 3", "Block 4"]);
  await root.getByRole("button", { name: "Print", exact: true }).click();
  const print = root.getByRole("dialog", { name: "Print session" });
  await expect(print.locator(".session-print-page")).toHaveCount(3);
  await expect(print.locator(".session-print-feature-title > span")).toHaveText([
    "Warm Up · 12 min", "Block 1 · 15 min", "Block 2 · 15 min", "Block 3 · 15 min", "Block 4 · 15 min",
  ]);
  const warmUpPrint = print.locator(".session-print-feature-block").first();
  await expect(warmUpPrint).toContainText("Activation");
  await expect(warmUpPrint).toContainText("Set-up");
  await expect(warmUpPrint).toContainText("Dynamic mobility");
  await expect(warmUpPrint).toContainText("Equipment");
  await expect(warmUpPrint).toContainText("Six cones");
  await expect(warmUpPrint).not.toContainText("Phase not set");
  await print.getByRole("button", { name: "Close print preview" }).click();
  await add.click();
  await expect(addWarmUp).toBeDisabled();
  await expect(addWarmUp.getByText("Added", { exact: true })).toBeVisible();
  await add.click();

  await root.locator('[data-session-date="2026-12-02"]').click();
  await add.click();
  await addWarmUp.click();
  await expect(title).toHaveValue("New Warm Up");
  await expect(minutes).toHaveValue("");
  await add.click();
  await root.getByRole("menu").getByRole("button", { name: /Warm Up Library/ }).click();
  const warmUpLibrary = root.getByRole("dialog", { name: "Warm Up Library" });
  const search = warmUpLibrary.getByRole("searchbox", { name: "Search warm-ups" });
  await expect(warmUpLibrary.locator(".session-library-search svg")).toBeVisible();
  await expect(warmUpLibrary.getByText("Search", { exact: true })).toHaveCount(0);
  await expect(warmUpLibrary.getByRole("button", { name: "Reset search settings" })).toHaveCount(0);
  await search.fill("no matching template");
  await expect(warmUpLibrary.getByText("No warm-up templates found.")).toBeVisible();
  await search.clear();
  await expect(warmUpLibrary.getByText("Activation", { exact: true })).toBeVisible();
  await warmUpLibrary.getByRole("button", { name: "Use", exact: true }).click();
  await expect(title).toHaveValue("Activation");
  await expect(minutes).toHaveValue("12");
  await expect(warmUpText).toHaveValue(warmUpInstructions);
  await expect(equipment).toHaveValue("Six cones");
  await expect(objective).toHaveValue("Prepare to accelerate");
  await expect(organization).toHaveValue("Two lanes of four");
  await builder.getByText("Post Session Notes", { exact: true }).click();
  await expect(reflection).toHaveValue("");
  await warmUpText.fill("Adjustments for Wednesday");
  await warmUpText.blur();
  await builder.getByRole("button", { name: "Warm Up Library", exact: true }).click();
  await expect(warmUpLibrary.getByText("Dynamic mobility", { exact: false })).toBeVisible();
  await expect(warmUpLibrary.getByText("Adjustments for Wednesday", { exact: false })).toHaveCount(0);
  await warmUpLibrary.getByRole("button", { name: "Close library" }).click();

  await title.fill("Wednesday activation");
  await saveWarmUp.click();
  await header.getByRole("button", { name: "Warm Up Library", exact: true }).click();
  await expect(warmUpLibrary.getByText("Wednesday activation", { exact: true })).toBeVisible();
  await expect(warmUpLibrary.getByText("Adjustments for Wednesday", { exact: true })).toBeVisible();
  await expect(warmUpLibrary.getByText("Activation", { exact: true })).toBeVisible();
  await expect(warmUpLibrary.getByText("Dynamic mobility", { exact: false })).toBeVisible();
  await warmUpLibrary.getByRole("button", { name: "Close library" }).click();

  await root.locator('[data-session-date="2026-12-01"]').click();

  const passing = exercises.getByRole("button", { name: /Block 1 Passing/ });
  await passing.click();
  await expect(warmUpText).toHaveCount(0);
  await expect(root.getByPlaceholder("Add the focus for this exercise.")).toBeVisible();
  await exercises.getByRole("button", { name: "Move Passing down", exact: true }).click();
  await expect(rows.first()).toContainText("Activation");
  await expect(rows.nth(1)).toContainText(/Block 1\s+Possession/);
  await expect(rows.nth(2)).toContainText(/Block 2\s+Passing/);

  await add.click();
  await root.locator("[data-session-add-new]").click();
  await expect(rows.last()).toContainText("Block 5");

  await rows.first().locator(".session-block-button").click();
  await builder.locator(".session-builder-head").getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("alertdialog", { name: "Delete warm up?" }).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(rows).toHaveCount(5);
  await add.click();
  await addWarmUp.click();
  await expect(rows.first().locator("[data-session-block-id]")).not.toHaveAttribute("data-session-block-id", originalId);
  await page.reload();
  await expect(rows.first()).toContainText("New Warm Up");
  await expect(labels).toHaveText(["Warm Up", "Block 1", "Block 2", "Block 3", "Block 4", "Block 5"]);
  await rows.first().locator(".session-block-button").click();
  await expect(minutes).toHaveValue("");

  await page.setViewportSize({ width: 390, height: 844 });
  await rows.nth(1).locator(".session-block-button").click();
  const mobileBlockToolbarLayout = await getToolbarLayout();
  const mobileBlockFieldLayout = await getFieldLayout(fieldKeys);
  await expect(builderSections).toHaveText(exerciseSections);
  await rows.first().locator(".session-block-button").click();
  await expect(header.locator(".session-builder-block-label")).toHaveText("Warm Up");
  await expect(builderSections).toHaveText(warmUpSections);
  expect(await getToolbarLayout()).toEqual(mobileBlockToolbarLayout);
  expect(await getFieldLayout(fieldKeys)).toEqual(mobileBlockFieldLayout);

  await root.locator(`[data-session-date="${legacyDate}"]`).click();
  await expect(title).toHaveValue("Legacy Warm Up");
  await expect(minutes).toHaveValue("12");
  await expect(builderSections).toHaveText(warmUpSections);
  await objective.fill("Progressive movement");
  await saveWarmUp.click();
  const updatedLegacyWarmUp = await page.evaluate((legacyDate) =>
    JSON.parse(localStorage.getItem("football-session-planner-v3")).sessions[legacyDate].blocks[0], legacyDate);
  expect(updatedLegacyWarmUp).toMatchObject({ ...legacyTacticalFields, objective: "Progressive movement" });
});
