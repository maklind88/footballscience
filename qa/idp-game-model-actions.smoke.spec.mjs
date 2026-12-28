import { expect, test } from "@playwright/test";
import { resolveGameModelAction } from "../src/modules/idp/game-model/action-selection.mjs";

const actionId = "creating-phase-8-use-countermovement-to-find-a-new-passing-line";
const positionId = "CMF-8";
const baselineText = "Keep the receiving cue.\n\nReview this alongside the exercise.";

async function mount(page, { editable = true, occupied = false, failFirst = false } = {}) {
  const profile = { playerId: "p1", playerName: "Test Player", position: "CMF", role: "8", status: "active" };
  const focuses = [{ id: "existing", title: "Receive under pressure", description: baselineText, focusLevel: "main", category: "Technical", ownerId: "coach1", reviewDate: "2026-12-08", status: "Active", rowVersion: 5, metadata: { prior: "retained" } }];
  if (occupied) focuses.push(...["secondary", "personal"].map((focusLevel) => ({ id: focusLevel, title: focusLevel, focusLevel, status: "Active" })));
  const related = {
    goals: [{ id: "goal1", focusId: "existing", title: "See a forward pass" }],
    evidence: [{ id: "obs1", focusId: "existing", note: "Existing observation" }],
    interventions: [{ id: "exercise1", focusId: "existing", title: "Existing exercise" }],
    reviews: [{ id: "review1", focusId: "existing", progressSummary: "Existing review" }],
    clipBank: [{ id: "clip1", clipInstanceId: "clip1", linkedFocusId: "existing", status: "Linked To Focus" }],
  };
  const writes = [];
  await page.route("**/__idp-game-model-test", (route) => route.fulfill({ contentType: "text/html", body: '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/src/modules/idp/idp.css"></head><body style="margin:0"><main id="idpWorkspace"></main></body></html>' }));
  await page.route("**/api/idp**", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") {
      const action = new URL(request.url()).searchParams.get("action");
      return route.fulfill({ json: action === "dashboard" ? { players: [{ profile, focus: focuses[0] }] } : { profile, focuses, ...related } });
    }
    const body = request.postDataJSON();
    writes.push(body);
    if (failFirst && writes.length === 1) return route.fulfill({ status: 409, json: { reason: "Focus changed elsewhere. Reload and try again." } });
    if (body.action === "archive-focus") {
      const index = focuses.findIndex((item) => item.id === body.focus.id);
      expect(index).toBeGreaterThanOrEqual(0);
      const [row] = focuses.splice(index, 1);
      return route.fulfill({ json: { focus: { ...row, status: "Archived" } } });
    }
    const { gameModelActionId, gameModelPositionId, rowVersion, ...changes } = body.focus;
    const editing = body.action === "update-focus";
    const row = editing ? focuses.find((item) => item.id === changes.id) : { id: "new-action-focus", metadata: {} };
    if (editing) expect(Number(rowVersion)).toBe(row.rowVersion);
    else expect(body.action).toBe("create-focus");
    Object.assign(row, changes, { rowVersion: (row.rowVersion || 0) + 1 });
    if (gameModelActionId) row.metadata.game_model_action = resolveGameModelAction(gameModelActionId, gameModelPositionId);
    else if (gameModelActionId === "") delete row.metadata.game_model_action;
    if (!editing) focuses.push(row);
    return route.fulfill({ json: { focus: row } });
  });
  async function boot() {
    await page.goto("/__idp-game-model-test");
    await page.evaluate(async (canEdit) => {
      const module = await import("/src/modules/idp/index.mjs");
      const root = document.querySelector("#idpWorkspace");
      for (const [type, handler] of [["click", module.handleClick], ["change", module.handleChange], ["input", module.handleInput], ["submit", module.handleSubmit]]) root.addEventListener(type, handler);
      module.render({ ui: { idpWorkspace: root }, win: window, canEdit: () => canEdit });
    }, editable);
    await page.locator('[data-idp-player="p1"]').click();
  }
  await boot();
  return { writes, focuses, boot };
}

async function chooseCreatingAction(form, permission) {
  await form.getByText(permission, { exact: true }).click();
  await form.getByRole("combobox", { name: "Sub-Phase", exact: true }).selectOption("creating-phase");
  await expect(form.getByRole("combobox", { name: "Position", exact: true })).toHaveValue(positionId);
  await form.getByRole("button", { name: /action: Use Countermovement/ }).click();
  await expect(form.locator(".idp-gm-summary")).toContainText("Creating Phase · CMF – 8");
}

test("Coach sets one technical target without rewriting the active focus", async ({ page }) => {
  const { writes, focuses } = await mount(page, { occupied: true });
  const edit = page.getByRole("button", { name: "Edit focus: Receive under pressure" });
  await edit.click();
  const form = page.locator("[data-idp-create-focus]");
  const displayed = await form.getByLabel("Focus areas").inputValue();
  const skill = form.locator('select[name="technicalSkillId"]');
  await expect(skill.locator("optgroup")).toHaveCount(19);
  await expect(skill.locator("optgroup option")).toHaveCount(187);
  await expect(skill.locator('optgroup[label="Turning"] option[value="receiving-on-the-half-turn"]')).toHaveCount(1);
  await expect(skill.locator('optgroup[label="Goalkeeping – Distribution"] option[value="side-volley"]')).toHaveCount(1);
  await expect(skill).toHaveValue("");
  await skill.selectOption("receiving-on-the-half-turn");
  await form.getByRole("button", { name: "Save focus", exact: true }).click();
  await expect(form).toHaveCount(0);
  expect(writes).toEqual([{ action: "update-focus", focus: { id: "existing", focusId: "existing", playerId: "p1",
    rowVersion: "5", technicalSkillId: "receiving-on-the-half-turn" } }]);
  await edit.click();
  await expect(skill).toHaveValue("receiving-on-the-half-turn");
  await expect(form.getByLabel("Review date")).toHaveValue("2026-12-08");
  await expect(form.getByLabel("Focus areas")).toHaveValue(displayed);
  expect(focuses[0].description).toBe(baselineText);
});

test("Add focus retains a coach’s draft while selecting a Game Model action", async ({ page }) => {
  const { writes } = await mount(page);
  await page.getByRole("button", { name: "Add focus (Supporting focus)", exact: true }).click();
  const form = page.locator("[data-idp-create-focus]");
  await form.getByLabel("Focus", { exact: true }).fill("Arrive facing the next action");
  await form.getByLabel("Focus areas").fill("Keep my coaching cue.\nUse it on Thursday.");
  await form.getByLabel("Category").selectOption("Technical");
  await form.getByLabel("Review date").fill("2026-12-12");
  await chooseCreatingAction(form, "Use Game Model action");
  expect(writes).toHaveLength(0);
  await expect(form.getByLabel("Focus", { exact: true })).toHaveValue("Arrive facing the next action");
  await expect(form.getByLabel("Focus areas")).toHaveValue("Keep my coaching cue.\nUse it on Thursday.");
  await form.getByRole("button", { name: "Save focus", exact: true }).click();
  await expect(page.locator("#idp-focus-detail-new-action-focus .idp-gm-summary")).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ action: "create-focus", focus: { gameModelActionId: actionId, gameModelPositionId: positionId, category: "Technical", reviewDate: "2026-12-12", focusLevel: "secondary" } });
  await expect(page.locator('[data-idp-mode="card"][data-focus-id="existing"]')).toContainText("Receive under pressure");
});

test("Edit focus links and reloads on mobile with every priority occupied", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 630 });
  const { writes, focuses, boot } = await mount(page, { occupied: true });
  await expect(page.getByRole("button", { name: "Add focus", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Edit focus: Receive under pressure" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit focus", exact: true });
  const form = dialog.locator("[data-idp-create-focus]");
  const save = dialog.getByRole("button", { name: "Save focus", exact: true });
  const close = dialog.getByRole("button", { name: "Close", exact: true });
  const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
  await expect(dialog.getByRole("heading", { name: "Edit focus" })).toBeFocused();
  const position = await dialog.boundingBox();
  expect(Math.abs(position.x + position.width / 2 - 195)).toBeLessThan(2);
  await expect(save).toBeInViewport({ ratio: 1 });
  await expect(form.getByRole("button", { name: "Archive & add new", exact: true })).toBeInViewport({ ratio: 1 });
  await form.getByText("Link Game Model action", { exact: true }).click();
  await form.getByRole("combobox", { name: "Sub-Phase", exact: true }).selectOption("creating-phase");
  const fields = form.locator(".idp-focus-form-body");
  expect(await fields.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
  await fields.evaluate((node) => { node.scrollTop = node.scrollHeight; });
  await expect(save).toBeInViewport({ ratio: 1 });
  await expect(cancel).toBeInViewport({ ratio: 1 });
  await expect(close).toBeInViewport({ ratio: 1 });
  await expect(form.getByRole("combobox", { name: "Position", exact: true })).toHaveValue(positionId);
  await form.getByRole("button", { name: /action: Use Countermovement/ }).click();
  await expect(form.locator(".idp-gm-summary")).toContainText("Creating Phase · CMF – 8");
  expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await dialog.screenshot({ path: testInfo.outputPath("mobile-edit-focus.png") });
  await save.click();
  await expect(page.locator("#idp-focus-detail-existing .idp-gm-summary")).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0]).toEqual({ action: "update-focus", focus: { id: "existing", focusId: "existing", playerId: "p1", rowVersion: "5", gameModelActionId: actionId, gameModelPositionId: positionId } });
  expect(focuses[0]).toMatchObject({ description: baselineText, ownerId: "coach1", reviewDate: "2026-12-08", metadata: { prior: "retained" } });
  await boot();
  await page.locator('[data-idp-select-focus="existing"]').click();
  const card = page.locator("#idp-focus-detail-existing");
  for (const value of ["When", "Action", "Detail", "See a forward pass", "Existing observation", "Existing exercise"]) await expect(card).toContainText(value);
  await expect(page.locator(".idp-focus-card")).toHaveCount(3);
  await page.getByRole("button", { name: "Edit focus: Receive under pressure" }).click();
  await form.getByRole("button", { name: "Remove action", exact: true }).click();
  await form.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(writes).toHaveLength(1);
  await expect(card.locator(".idp-gm-summary")).toBeVisible();
});

test("A coach can archive a focus without a replacement and cannot delete it from the editor", async ({ page }) => {
  const { writes } = await mount(page);
  await page.getByRole("button", { name: "Edit focus: Receive under pressure" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit focus", exact: true });
  await dialog.getByText("More actions", { exact: true }).click();
  await expect(dialog.getByRole("button", { name: /delete/i, includeHidden: true })).toHaveCount(0);
  await expect(dialog.locator('select[name="status"] option[value="Archived"]')).toHaveCount(0);
  await dialog.getByRole("button", { name: "Archive focus", exact: true }).click();
  const confirmation = page.getByRole("dialog", { name: "Archive focus?", exact: true });
  await expect(confirmation).toContainText("reactivate it from History");
  expect(writes).toEqual([]);
  await confirmation.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add focus (Main focus)", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(writes).toEqual([{ action: "archive-focus", focus: { id: "existing", playerId: "p1", rowVersion: 5 } }]);
});

test("Edit focus confirms archive before opening a blank replacement at the same priority", async ({ page }, testInfo) => {
  const { writes } = await mount(page);
  const edit = page.getByRole("button", { name: "Edit focus: Receive under pressure" });
  await edit.click();
  const dialog = page.getByRole("dialog", { name: "Edit focus", exact: true });
  const close = dialog.getByRole("button", { name: "Close", exact: true });
  const save = dialog.getByRole("button", { name: "Save focus", exact: true });
  const focusInput = dialog.getByRole("textbox", { name: "Focus", exact: true });
  const archive = dialog.getByRole("button", { name: "Archive & add new", exact: true });
  await expect(dialog.getByRole("heading", { name: "Edit focus" })).toBeFocused();
  await expect(archive).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole("button", { name: "Delete focus", exact: true })).toBeHidden();
  const box = await dialog.boundingBox();
  const focusBox = await focusInput.boundingBox();
  const notesBox = await dialog.getByLabel("Focus areas").boundingBox();
  const priorityBox = await dialog.getByLabel("Priority").boundingBox();
  expect(Math.abs(box.x + box.width / 2 - page.viewportSize().width / 2)).toBeLessThan(2);
  expect(focusBox.y + focusBox.height).toBeLessThan(notesBox.y);
  expect(notesBox.y + notesBox.height).toBeLessThan(priorityBox.y);
  expect(focusBox.width).toBeCloseTo(notesBox.width);
  expect(focusBox.width).toBeGreaterThan(priorityBox.width * 2);
  await testInfo.attach("desktop-edit-focus.png", { body: await dialog.screenshot(), contentType: "image/png" });
  await page.keyboard.press("Shift+Tab");
  await expect(save).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await focusInput.fill("Unsaved coaching cue");
  await archive.click();
  const confirmation = page.getByRole("dialog", { name: "Archive main focus?", exact: true });
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(archive).toBeFocused();
  await expect(focusInput).toHaveValue("Unsaved coaching cue");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(edit).toBeFocused();
  expect(writes).toEqual([]);

  await edit.click();
  await archive.click();
  await confirmation.getByRole("button", { name: "Archive & add new", exact: true }).click();
  const replacement = page.getByRole("dialog", { name: "Add main focus", exact: true });
  await expect(replacement.getByLabel("Priority")).toHaveValue("main");
  await expect(replacement.getByLabel("Focus", { exact: true })).toHaveValue("");
  await expect(replacement.getByLabel("Focus areas")).toHaveValue("");
  expect(writes).toEqual([{ action: "archive-focus", focus: { id: "existing", playerId: "p1", rowVersion: 5 } }]);
  await replacement.getByRole("button", { name: "Cancel", exact: true }).click();
  const addMain = page.getByRole("button", { name: "Add focus (Main focus)", exact: true });
  await expect(addMain).toBeFocused();
  await expect(edit).toHaveCount(0);
  await addMain.click();
  await replacement.getByLabel("Focus", { exact: true }).fill("Find a forward pass");
  await replacement.getByRole("button", { name: "Save focus", exact: true }).click();
  await expect(page.locator('[data-idp-focus-slot="main"]')).toContainText("Find a forward pass");
  expect(writes[1]).toMatchObject({ action: "create-focus", focus: { title: "Find a forward pass", focusLevel: "main", playerId: "p1" } });
});

test("a stale edit retains the coach’s draft and selected action", async ({ page }) => {
  const { writes } = await mount(page, { failFirst: true });
  await page.getByRole("button", { name: "Edit focus: Receive under pressure" }).click();
  const form = page.locator("[data-idp-create-focus]");
  await form.getByLabel("Focus areas").fill("My updated instruction");
  await chooseCreatingAction(form, "Link Game Model action");
  await form.getByRole("button", { name: "Save focus", exact: true }).click();
  await expect(form.getByRole("alert")).toContainText("Focus changed elsewhere");
  await expect(form.getByLabel("Focus areas")).toHaveValue("My updated instruction");
  await expect(form.locator(".idp-gm-summary")).toContainText("Countermovement");
  expect(writes).toHaveLength(1);
});

test("read-only IDP shows focus cards without editing or picking an action", async ({ page }) => {
  await mount(page, { editable: false });
  await expect(page.locator('[data-idp-select-focus="existing"]')).toBeVisible();
  await expect(page.locator("[data-idp-edit-focus], [data-idp-game-model]")).toHaveCount(0);
});
