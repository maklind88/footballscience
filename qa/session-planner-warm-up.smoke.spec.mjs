import { expect, test } from "@playwright/test";

test("a Warm Up is added ahead of numbered exercises and can be saved, deleted and re-added", async ({ page }) => {
  const date = "2026-12-01";
  await page.clock.setFixedTime(new Date(`${date}T16:00:00Z`));
  await page.addInitScript((date) => {
    const key = "football-session-planner-v3";
    if (localStorage.getItem(key)) return;
    const blocks = ["Passing", "Possession", "Transition", "Game"].map((title, index) => ({
      id: `warm-up-qa-exercise-${index}`, label: `Block ${index + 1}`, title, minutes: 15,
    }));
    localStorage.setItem(key, JSON.stringify({
      selectedDate: date,
      sessions: { [date]: { id: "warm-up-qa-session", date, title: "Training", blocks } },
    }));
  }, date);
  await page.goto("/?workspace=session-planner");

  const root = page.locator("#sessionPlannerWorkspace");
  const exercises = root.getByRole("region", { name: "Exercises", exact: true });
  const labels = exercises.locator(".session-block-button > span");
  const rows = exercises.locator(".session-block-row");
  const add = root.getByRole("button", { name: "Add exercise", exact: true });
  const addWarmUp = root.locator("[data-session-add-warm-up]");
  const total = root.getByLabel("Total training time");

  await expect(labels).toHaveText(["Block 1", "Block 2", "Block 3", "Block 4"]);
  await add.click();
  await addWarmUp.click();
  await expect(rows.first()).toContainText("Warm Up");
  await expect(rows.first()).toHaveAttribute("draggable", "false");
  await expect(rows.first().locator("[data-session-move-block]")).toHaveCount(0);
  const removeWarmUp = rows.first().getByRole("button", { name: "Delete Warm Up", exact: true });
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
  await expect(labels).toHaveText(["Block 1", "Block 2", "Block 3", "Block 4"]);
  await expect(rows.nth(1).locator('[data-session-move-direction="-1"]')).toBeDisabled();
  await expect(total).toContainText("72 min");

  const title = root.locator(".session-builder-title-input");
  await expect(title).toHaveValue("Warm Up");
  await title.fill("Activation");
  await title.press("Tab");
  await expect(rows.first()).toContainText("Activation");

  const warmUpText = root.getByRole("textbox", { name: "Text", exact: true });
  const warmUpInstructions = "Dynamic mobility\nThree short accelerations";
  await expect(warmUpText).toBeVisible();
  await warmUpText.fill(warmUpInstructions);
  await expect(warmUpText).toHaveValue(warmUpInstructions);
  await root.getByRole("button", { name: "Save", exact: true }).click();
  await expect(rows.first()).toContainText("Activation");
  const originalId = await rows.first().locator("[data-session-block-id]").getAttribute("data-session-block-id");

  await page.reload();
  const savedWarmUp = rows.first().locator(".session-block-button");
  await expect(savedWarmUp).toContainText("Activation");
  await savedWarmUp.click();
  await expect(warmUpText).toHaveValue(warmUpInstructions);
  await expect(labels).toHaveText(["Warm Up", "Block 1", "Block 2", "Block 3", "Block 4"]);
  await root.getByRole("button", { name: "Print", exact: true }).click();
  const print = root.getByRole("dialog", { name: "Print session" });
  await expect(print.locator(".session-print-page")).toHaveCount(3);
  await expect(print.locator(".session-print-feature-title > span")).toHaveText([
    "Warm Up · 12 min", "Block 1 · 15 min", "Block 2 · 15 min", "Block 3 · 15 min", "Block 4 · 15 min",
  ]);
  await print.getByRole("button", { name: "Close print preview" }).click();
  await add.click();
  await expect(addWarmUp).toBeDisabled();
  await add.click();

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

  await rows.first().hover();
  await rows.first().getByRole("button", { name: "Delete Activation", exact: true }).click();
  await page.getByRole("alertdialog", { name: "Delete exercise?" }).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(rows).toHaveCount(5);
  await add.click();
  await addWarmUp.click();
  await expect(rows.first().locator("[data-session-block-id]")).not.toHaveAttribute("data-session-block-id", originalId);
  await page.reload();
  await expect(rows.first()).toContainText("Warm Up");
  await expect(labels).toHaveText(["Block 1", "Block 2", "Block 3", "Block 4", "Block 5"]);
});
