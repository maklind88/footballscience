import { expect, test } from "@playwright/test";
import { idpTrainingExercises } from "../src/modules/idp/idp-training-exercises.mjs";

async function mount(page, { focuses = [], canEdit = true, rows = [], catalog = null } = {}) {
  const profile = { playerId: "p1", playerName: "Test Player", position: "Defender", role: "LB" };
  const interventions = [{ id: "saved", playerId: "p1", rowVersion: 1, title: "Keep my exercise" }];
  const writes = [];
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/__idp-suggestion", route => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html><head><link rel="stylesheet" href="/styles.css">
      <link rel="stylesheet" href="/session-planner-overrides.css">
      <link rel="stylesheet" href="/src/modules/session-planner/session-planner-tacticalboard.css">
      <link rel="stylesheet" href="/src/modules/idp/idp.css"></head><body><main id="idpWorkspace"></main></body></html>`,
  }));
  await page.route("**/api/idp**", route => {
    const request = route.request();
    const action = new URL(request.url()).searchParams.get("action");
    if (request.method() !== "GET") {
      const body = request.postDataJSON();
      writes.push(body);
      if (body.action !== "create-intervention") return route.fulfill({ status: 400, json: {} });
      const intervention = { ...body.intervention, id: "new", rowVersion: 1 };
      interventions.unshift(intervention);
      return route.fulfill({ json: { intervention } });
    }
    if (action === "training") return route.fulfill({ json: { ok: true, rows } });
    return route.fulfill({ json: action === "dashboard" ? { players: [{ profile }] } : { profile, focuses, interventions } });
  });
  await page.goto("/__idp-suggestion");
  await page.evaluate(async ({ canEdit, catalog }) => {
    const idp = await import("/src/modules/idp/index.mjs");
    const root = document.getElementById("idpWorkspace");
    for (const [event, handler] of [["click", idp.handleClick], ["input", idp.handleInput], ["change", idp.handleChange], ["submit", idp.handleSubmit]]) root.addEventListener(event, handler);
    idp.render({ ui: { idpWorkspace: root }, win: window, canEdit: () => canEdit, getGameModelCatalog: () => catalog,
      currentUser: { id: "coach", role: "coach" } });
  }, { canEdit, catalog });
  await page.locator('[data-idp-player="p1"]').click();
  await page.locator('.idp-profile-menu [data-idp-profile-view="player-board"]').click();
  const trigger = page.getByRole("button", { name: "New exercise", exact: true });
  const modal = page.locator("dialog.idp-new-exercise");
  const editor = page.getByRole("dialog", { name: "IDP Player Board" });
  return { trigger, modal, editor, writes, errors };
}

const focus = { id: "main", title: "Dribble 1v1", status: "Active", category: "Technical", focusLevel: "main" };
const activeCards = idpTrainingExercises({ focus, role: "LB" });

for (const width of [1470, 390]) {
  test("Manual suggestions work without a focus and stay editable until saved at " + width, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 763 });
    const { trigger, modal, editor, writes, errors } = await mount(page);
    await trigger.click();
    await expect(modal).toContainText("Test Player");
    await modal.screenshot({ path: testInfo.outputPath("choice.png") });
    await modal.getByRole("button", { name: "Suggest an exercise" }).click();
    const search = modal.getByRole("searchbox");
    await search.fill("nonesuch");
    await expect(modal.getByRole("status")).toContainText("No matching skills");
    await search.fill("1v1 pace");
    await modal.getByRole("button", { name: "1v1 Change of Pace" }).click();
    await expect(modal).toContainText(activeCards[0].title);
    await modal.getByRole("button", { name: "Change skill" }).click();
    await search.fill("change of pace with ball");
    await modal.getByRole("button", { name: "1v1 Change of Pace" }).click();
    await modal.getByRole("button", { name: /Less pressure/ }).click();
    const card = activeCards[1];
    await expect(modal).toContainText(card.setup);
    await expect(modal.locator(".idp-start-diagram .session-visual-board")).toBeVisible();
    expect(await modal.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().height <= innerHeight)).toBe(true);
    await modal.screenshot({ path: testInfo.outputPath("suggestion.png") });
    await modal.getByRole("button", { name: "Use suggestion" }).click();
    const title = editor.locator("[data-idp-board-title]");
    await expect(title).toHaveValue(card.title);
    await expect(editor.locator(".session-tactical-cone")).toHaveCount(card.diagram.cones.length);
    await title.fill("Drive into space");
    await editor.getByRole("button", { name: "Close tacticalboard" }).click();
    await page.locator('[data-idp-board-select="saved"]').click();
    await trigger.click();
    await expect(modal).toContainText("Drive into space");
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    const draft = page.locator('[data-idp-board-select="draft-idp-player-board"]');
    await expect(draft).toHaveAttribute("aria-pressed", "false");
    await draft.click();
    await expect(draft).toHaveAttribute("aria-pressed", "true");
    await page.locator("[data-idp-board-open]").click();
    await expect(title).toHaveValue("Drive into space");
    expect(writes).toEqual([]);
    await editor.getByRole("button", { name: "Save exercise" }).click();
    await expect(page.locator('[data-idp-board-select="new"]')).toContainText("Drive into space");
    await expect(draft).toHaveCount(0);
    await expect(page.locator('[data-idp-board-select="saved"]')).toContainText("Keep my exercise");
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ action: "create-intervention", intervention: {
      playerId: "p1", focusId: "", title: "Drive into space", coachingCue: card.cue,
      boardState: { tacticalPitchMode: "full-wide" },
    } });
    expect(writes[0].intervention.objective).toContain(card.setup);
    expect(writes[0].intervention.boardState.tacticalElements.length).toBeGreaterThan(3);
    expect(errors).toEqual([]);
  });
}

test("Focus changes choose matching cards. Cancelling preserves the scheduled exercise", async ({ page }) => {
  const other = { ...focus, id: "support", title: "Passing", focusLevel: "secondary", technicalSkillId: "one-touch-pass" };
  const rows = [{ status: "pending", playerId: "p1", activityId: "day", date: "2027-01-03", stage: "plan",
    focusId: focus.id, focus: focus.title, card: activeCards[0], alternatives: [], canManage: true }];
  const { trigger, modal, editor, writes, errors } = await mount(page, { focuses: [other, focus], rows });
  const scheduled = page.locator(".idp-training-pitch");
  await expect(scheduled).toBeVisible();
  await trigger.click();
  await modal.getByRole("button", { name: "Suggest an exercise" }).click();
  await expect(modal).toContainText(activeCards[0].title);
  await modal.getByRole("button", { name: /Back/ }).click();
  await modal.getByRole("button", { name: "Cancel" }).click();
  await expect(scheduled).toBeVisible();
  await trigger.click();
  await modal.getByRole("button", { name: "Suggest an exercise" }).click();
  await modal.getByRole("combobox").selectOption("support");
  await expect(modal).toContainText(idpTrainingExercises({ focus: other })[0].title);
  await modal.getByRole("button", { name: "Use suggestion" }).click();
  await expect(editor).toBeVisible();
  expect(writes).toEqual([]);
  await editor.getByRole("button", { name: "Save exercise" }).click();
  await expect(page.locator('[data-idp-board-select="new"]')).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ action: "create-intervention", intervention: { focusId: "support" } });
  expect(errors).toEqual([]);
});

test("A Game Model action uses the team's current links, including an empty selection", async ({ page }) => {
  const gameModelAction = { actionId: "custom-action", positionId: "LB", positionLabel: "LB",
    phase: "In Possession", subPhase: "Build Up", title: "Play out", when: "Build up", detail: "Play a forward pass" };
  const current = { ...focus, title: "Link with midfield", gameModelAction };
  const other = { ...focus, id: "other", focusLevel: "secondary", gameModelAction: { ...gameModelAction, actionId: "empty" } };
  const items = [
    { id: "custom-action", kind: "individual-action", positionIds: ["LB"], technicalSkillIds: ["one-touch-pass"] },
    { id: "empty", kind: "individual-action", positionIds: ["LB"], technicalSkillIds: [] },
  ];
  const { trigger, modal, writes } = await mount(page, { focuses: [current, other], catalog: { items } });
  await trigger.click();
  await modal.getByRole("button", { name: "Suggest an exercise" }).click();
  await expect(modal).toContainText(idpTrainingExercises({ skillId: "one-touch-pass" })[0].title);
  await modal.getByRole("combobox").selectOption("other");
  await expect(modal.getByRole("searchbox")).toBeVisible();
  await expect(modal.getByRole("button", { name: "Use suggestion" })).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("A failed catalogue request leaves the blank pitch available", async ({ page }) => {
  await page.route("**/idp-exercise-suggestions.mjs*", route => route.abort());
  const { trigger, modal, editor, writes } = await mount(page);
  await trigger.click();
  await modal.getByRole("button", { name: "Suggest an exercise" }).click();
  await expect(modal.getByRole("alert")).toContainText("Suggestions could not load");
  await modal.getByRole("button", { name: "Start from scratch" }).click();
  await expect(editor).toBeVisible();
  expect(writes).toEqual([]);
});

test("Read-only staff cannot create drafts", async ({ page }) => {
  const { trigger, modal, writes } = await mount(page, { canEdit: false });
  await expect(trigger).toBeDisabled();
  await expect(modal).toHaveCount(0);
  expect(writes).toEqual([]);
});
