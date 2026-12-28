import { expect, test } from "@playwright/test";
import { idpTrainingExercises } from "../src/modules/idp/idp-training-exercises.mjs";
import { individualTrainingSeed } from "../src/modules/idp/training/library-seed.mjs";
import { applyLibraryChange } from "../src/modules/exercise-library/library-save-protocol.mjs";

const libraryKey = "football-session-exercise-library-v1";

async function mount(page, { focuses = [], canEdit = true, rows = [], catalog = null, library = null, teammate, editLibrary = false } = {}) {
  const profile = { playerId: "p1", playerName: "Test Player", position: "Defender", role: "LB" };
  const players = [profile, teammate].filter(Boolean).map(profile => ({ profile }));
  const interventions = [{ id: "saved", playerId: "p1", rowVersion: 1, title: "Keep my exercise" }];
  const writes = [];
  const reads = [];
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
    if (action === "dashboard") return route.fulfill({ json: { players } });
    if (teammate && new URL(request.url()).searchParams.get("playerId") === teammate.playerId) {
      return route.fulfill({ json: { profile: teammate, focuses: [], interventions: [] } });
    }
    return route.fulfill({ json: { profile, focuses, interventions } });
  });
  if (library) await page.route("**/api/app-state**", route => {
    const request = route.request();
    const params = new URL(request.url()).searchParams;
    reads.push([request.method(), params.get("keys"), params.get("fresh"), request.headers().authorization]);
    return route.fulfill({ json: {
      ok: true, deniedKeys: [], absentKeys: [], entries: { [libraryKey]: JSON.stringify(library) },
    } });
  });
  await page.goto("/__idp-suggestion");
  await page.evaluate(async ({ canEdit, catalog, hasLibrary, editLibrary }) => {
    const idp = await import("/src/modules/idp/index.mjs");
    const root = document.getElementById("idpWorkspace");
    for (const [event, handler] of [["click", idp.handleClick], ["input", idp.handleInput], ["change", idp.handleChange], ["submit", idp.handleSubmit]]) root.addEventListener(event, handler);
    idp.render({ ui: { idpWorkspace: root }, win: window, canEdit: () => canEdit, getGameModelCatalog: () => catalog,
      getAuthToken: () => hasLibrary ? "library-fixture" : "",
      canEditExerciseLibrary: () => editLibrary, currentUser: { id: "coach", role: "coach" }, team: { id: "team" } });
  }, { canEdit, catalog, hasLibrary: Boolean(library), editLibrary });
  await page.locator('[data-idp-player="p1"]').click();
  await page.locator('.idp-profile-menu [data-idp-profile-view="player-board"]').click();
  const trigger = page.getByRole("button", { name: "New exercise", exact: true });
  const modal = page.locator("dialog.idp-new-exercise");
  const editor = page.getByRole("dialog", { name: "IDP Player Board" });
  return { trigger, modal, editor, writes, reads, errors };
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

function teamExercises() {
  const { exercises } = individualTrainingSeed({ now: "2026-12-10T12:00:00Z", actorId: "coach" });
  const keeper = exercises.find(row => row.id === "idp-training-gk-hands-to-line");
  Object.assign(keeper, {
    title: "Gather at Pace", organization: "Serve low through a three-metre gate.",
    principles: "Get both hands behind the ball.", reviewNotes: [{ notes: "Internal review only" }],
  });
  for (const elements of [keeper.tacticalElements, keeper.tacticalFrames[0].elements]) {
    elements.find(marker => marker.type === "blue-player").x = 27;
  }
  return { exercises, keeper, library: [...exercises, { id: "unrelated", title: "Other team exercise" }] };
}

// Use the real record merge on the same collection the fresh GET reads.
// IDP writes go to their own endpoint and must remain empty during edits.
async function mockTemplateStorage(page, library, allowed = true) {
  const changes = [];
  let revision = 1;
  await page.exposeFunction("saveTeamLibrary", (change, base) => {
    changes.push(change);
    if (base !== revision) return { ok: false, status: 409, currentRevision: revision };
    const result = applyLibraryChange(library, change);
    if (!result.ok) return { ok: false, status: 409, conflicts: result.conflicts, currentRevision: revision };
    library.splice(0, library.length, ...JSON.parse(result.value));
    return { ok: true, metadata: { revision: ++revision }, libraryChange: { id: change.id }, value: result.value };
  });
  await page.exposeFunction("readTeamLibrary", () => ({ value: JSON.stringify(library), revision }));
  await page.evaluate(async ({ allowed, key }) => {
    const { createLibrarySaveBridge } = await import("/src/modules/exercise-library/library-save-bridge.mjs");
    const getScope = () => "scope";
    const bridge = createLibrarySaveBridge({
      win: window, getScope, isDevelopment: () => false, canWrite: () => allowed, getPending: () => null,
      setCached() {}, syncKey: (key, value, options) => window.saveTeamLibrary(options.libraryChange, options.baseRevision),
    });
    window.footballScienceCentralState = {
      getReadScope: getScope, usesLibraryStorage: bridge.handles, canAutoSyncKey: () => allowed,
      getLibrarySaveState: bridge.state, saveLibrary: bridge.save,
      async hydrate({ keys, fresh }) {
        if (!fresh || keys.length !== 1 || keys[0] !== key) return false;
        const { value, revision } = await window.readTeamLibrary();
        await bridge.prepare({ [key]: value }, { [key]: { revision } }, { readKeys: keys });
        return true;
      },
    };
  }, { allowed, key: libraryKey });
  return changes;
}

test("A shared edit updates one template, the personal copy option and another player's suggestion", async ({ page }, testInfo) => {
  const { library, keeper } = teamExercises();
  const teammate = { playerId: "p2", playerName: "Second Player", position: "GK" };
  const { trigger, modal, editor, writes, errors } = await mount(page, { library, teammate, editLibrary: true });
  const changes = await mockTemplateStorage(page, library);
  await trigger.click();
  await modal.getByRole("button", { name: "Individual Technical Training" }).click();
  await expect(modal.locator("[data-template-edit]")).toHaveCount(20);
  await modal.locator(`[data-template-edit="${keeper.id}"]`).click();
  await expect(modal.locator("[name=title]")).toHaveValue(keeper.title);
  await expect(modal.locator("[name=principles]")).toHaveValue(keeper.principles);
  const fields = { title: "Set and secure", minutes: 9, principles: "Hands behind the ball.", organization: "Serve low from six metres." };
  for (const [key, value] of Object.entries(fields)) await modal.locator(`[name=${key}]`).fill(String(value));
  await modal.screenshot({ path: testInfo.outputPath("shared-template.png") });
  await modal.getByRole("button", { name: "Edit drawing" }).click();
  const drawing = page.locator(".session-library-board-host .session-tacticalboard-modal");
  await expect(drawing.locator(".session-tactical-cone")).toHaveCount(2);
  await drawing.locator('[data-session-tactical-tool="cone"]').click();
  await drawing.locator("[data-session-tactical-canvas]").dblclick();
  await expect(drawing.locator(".session-tactical-cone")).toHaveCount(3);
  await drawing.locator("[data-session-close-tacticalboard]").click();
  expect(changes).toEqual([]);
  await modal.getByRole("button", { name: "Save for all players" }).click();
  const template = modal.locator(`[data-template="${keeper.id}"]`);
  await expect(template).toContainText(fields.title);
  expect(changes).toHaveLength(1);
  expect(changes[0].key).toBe(libraryKey);
  expect(changes[0].records).toHaveLength(1);
  const { before, after } = changes[0].records[0];
  expect(before).toEqual(keeper);
  expect(after).toMatchObject({ ...fields, id: keeper.id, tags: keeper.tags, updatedBy: "coach", reviewNotes: keeper.reviewNotes });
  expect(after.versions[0].title).toBe(keeper.title);
  await template.click();
  await expect(editor.locator("[data-idp-board-title]")).toHaveValue(fields.title);
  await expect(editor.locator(".session-tactical-cone")).toHaveCount(3);
  await editor.getByRole("button", { name: "Close tacticalboard" }).click();
  await expect(page.locator('[data-idp-board-select="saved"]')).toContainText("Keep my exercise");
  await page.locator("[data-idp-back-overview]").click();
  await page.locator('[data-idp-player="p2"]').click();
  await page.locator('.idp-profile-menu [data-idp-profile-view="player-board"]').click();
  await trigger.click();
  await expect(modal).toContainText(teammate.playerName);
  await modal.getByRole("button", { name: "Suggest an exercise" }).click();
  await modal.getByRole("searchbox").fill(fields.title);
  await modal.getByRole("button", { name: "Low Catch", exact: true }).click();
  const preview = modal.locator(".idp-start-preview");
  for (const text of [fields.title, fields.organization, fields.principles]) await expect(preview).toContainText(text);
  await expect(preview.locator(".session-tactical-cone")).toHaveCount(3);
  await expect(preview).not.toContainText("Internal review only");
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("The shared editor fits a phone and leaving without saving keeps the original", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 763 });
  const { library, keeper } = teamExercises();
  const { trigger, modal, writes, errors } = await mount(page, { library, editLibrary: true });
  const changes = await mockTemplateStorage(page, library);
  await trigger.click();
  await modal.getByRole("button", { name: "Individual Technical Training" }).click();
  await modal.locator(`[data-template-edit="${keeper.id}"]`).click();
  await expect(modal.getByRole("button", { name: "Save for all players" })).toBeInViewport();
  expect(await modal.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().height <= innerHeight)).toBe(true);
  await modal.screenshot({ path: testInfo.outputPath("shared-template-phone.png") });
  await page.keyboard.press("Escape");
  await expect(modal.locator("[name=title]")).toHaveCount(0);
  expect(changes).toEqual([]);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("Coaches without library write access can use all 20 copies but cannot edit templates", async ({ page }) => {
  const { library } = teamExercises();
  const { trigger, modal, writes } = await mount(page, { library });
  const changes = await mockTemplateStorage(page, library, false);
  await trigger.click();
  await modal.getByRole("button", { name: "Individual Technical Training" }).click();
  await expect(modal.locator("[data-template]")).toHaveCount(20);
  await expect(modal.locator("[data-template-edit]")).toHaveCount(0);
  expect(changes).toEqual([]);
  expect(writes).toEqual([]);
});

test("Low Catch finds the edited library drill by skill and title, then saves only on request", async ({ page }) => {
  const { library, keeper } = teamExercises();
  const { trigger, modal, editor, writes, reads, errors } = await mount(page, { library });
  await trigger.click();
  await modal.getByRole("button", { name: "Suggest an exercise" }).click();
  const search = modal.getByRole("searchbox");
  const skill = modal.getByRole("button", { name: "Low Catch", exact: true });
  for (const query of ["Low Catch", keeper.title]) {
    await search.fill(query);
    await expect(skill).toBeVisible();
  }
  expect(reads).toEqual([["GET", libraryKey, "1", "Bearer library-fixture"]]);
  await skill.click();
  const preview = modal.locator(".idp-start-preview");
  for (const text of [keeper.title, keeper.organization, keeper.principles]) await expect(preview).toContainText(text);
  await expect(preview).not.toContainText("Internal review only");
  await modal.getByRole("button", { name: "Use suggestion" }).click();
  await expect(editor.locator("[data-idp-board-title]")).toHaveValue(keeper.title);
  await expect(editor.locator(".session-tactical-blue-player")).toHaveAttribute("style", /left:\s*27%/);
  expect(writes).toEqual([]);
  await editor.getByRole("button", { name: "Save exercise" }).click();
  await expect(page.locator('[data-idp-board-select="new"]')).toContainText(keeper.title);
  await expect(page.locator('[data-idp-board-select="saved"]')).toContainText("Keep my exercise");
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ action: "create-intervention", intervention: {
    playerId: "p1", title: keeper.title, coachingCue: keeper.principles,
    objective: expect.stringContaining(keeper.organization),
  } });
  expect(JSON.stringify(writes[0])).not.toContain("Internal review only");
  expect(errors).toEqual([]);
});

test("Individual Technical Training offers the 20 team exercises and opens the full drawing as a draft", async ({ page }) => {
  const { exercises, library, keeper } = teamExercises();
  const { trigger, modal, editor, writes, reads, errors } = await mount(page, { library });
  await trigger.click();
  await modal.getByRole("button", { name: "Individual Technical Training" }).click();
  const templates = modal.locator("button[data-template]");
  await expect(templates).toHaveCount(20);
  const labels = await templates.allTextContents();
  for (const row of exercises) expect(labels.some(text => text.includes(row.title))).toBe(true);
  expect(reads).toEqual([["GET", libraryKey, "1", "Bearer library-fixture"]]);
  await templates.filter({ hasText: keeper.title }).click();
  await expect(editor.locator("[data-idp-board-title]")).toHaveValue(keeper.title);
  await expect(editor.locator(".session-tactical-blue-player")).toHaveAttribute("style", /left:\s*27%/);
  expect(writes).toEqual([]);
  await editor.getByRole("button", { name: "Save exercise" }).click();
  await expect(page.locator('[data-idp-board-select="new"]')).toContainText(keeper.title);
  expect(writes).toHaveLength(1);
  const draft = writes[0].intervention;
  expect(draft.boardState.tacticalElements).toHaveLength(keeper.tacticalElements.length);
  expect(draft.boardState.tacticalPitchMode).toBe("full-wide");
  expect(draft.objective).toContain(keeper.organization);
  expect(draft.coachingCue).toEqual(keeper.principles);
  expect(JSON.stringify(draft)).not.toContain("Internal review only");
  expect(errors).toEqual([]);
});

test("Archived exercises are unavailable through templates and skill search", async ({ page }) => {
  const { library, keeper } = teamExercises();
  keeper.archivedAt = "2026-12-11T12:00:00Z";
  const { trigger, modal, writes, errors } = await mount(page, { library });
  await trigger.click();
  await modal.getByRole("button", { name: "Individual Technical Training" }).click();
  await expect(modal.locator("button[data-template]")).toHaveCount(19);
  await expect(modal).not.toContainText(keeper.title);
  await modal.getByRole("button", { name: "Cancel" }).click();
  await trigger.click();
  await modal.getByRole("button", { name: "Suggest an exercise" }).click();
  await modal.getByRole("searchbox").fill("Low Catch");
  await expect(modal.locator('[data-skill="low-catch"]:enabled')).toHaveCount(0);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("A coach can change one skill cue without losing another skill or creating a player copy", async ({ page }, testInfo) => {
  const library = individualTrainingSeed().exercises;
  const { trigger, modal, writes, errors } = await mount(page, { library, editLibrary: true });
  const changes = await mockTemplateStorage(page, library);
  const id = "idp-training-gk-hands-to-line";
  const before = library.find(row => row.id === id);
  await trigger.click();
  await modal.getByRole("button", { name: "Individual Technical Training" }).click();
  await modal.getByRole("searchbox").fill("Low Catch");
  const edit = modal.locator(`[data-template-edit="${id}"]`);
  await expect(edit).toBeVisible();
  await modal.screenshot({ path: testInfo.outputPath("template-list.png") });
  await edit.click();
  await expect(modal.locator(".idp-template-skill")).toHaveCount(4);
  await modal.screenshot({ path: testInfo.outputPath("structured.png") });
  const low = modal.locator(".idp-template-skill").filter({ hasText: "Low Catch" });
  const cue = low.getByLabel("Coaching points");
  await cue.fill("Keep your hands behind the ball.");
  await page.keyboard.press("Escape");
  await page.locator("[data-platform-confirm-cancel].is-secondary").click();
  await expect(cue).toHaveValue("Keep your hands behind the ball.");
  await modal.getByRole("button", { name: "Save for all players" }).click();
  await expect(edit).toBeVisible();
  await expect(modal.getByRole("searchbox")).toHaveValue("Low Catch");
  expect(changes).toHaveLength(1);
  const after = library.find(row => row.id === id);
  expect(after.principles).toBe(before.principles.replace(/^Low Catch · .+$/m, "Low Catch · Keep your hands behind the ball."));
  expect(after.organization).toBe(before.organization);
  await edit.click();
  await expect(cue).toHaveValue("Keep your hands behind the ball.");
  await cue.fill("This change should be discarded.");
  await modal.locator("[data-template-cancel]").click();
  await page.locator("[data-platform-confirm-ok]").click();
  await expect(edit).toBeVisible();
  expect(changes).toHaveLength(1);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("A newer shared template is never overwritten and the coach can still read the unsaved edit", async ({ page }) => {
  const { library, keeper } = teamExercises();
  const { trigger, modal, writes, errors } = await mount(page, { library, editLibrary: true });
  const changes = await mockTemplateStorage(page, library);
  await trigger.click();
  await modal.getByRole("button", { name: "Individual Technical Training" }).click();
  await modal.locator(`[data-template-edit="${keeper.id}"]`).click();
  await modal.getByLabel("Exercise name").fill("Retain this draft");
  keeper.title = "Another coach updated the team exercise";
  await modal.getByRole("button", { name: "Save for all players" }).click();
  await expect(modal.getByRole("alert")).toContainText("Another coach changed this template");
  await expect(modal.getByLabel("Exercise name")).toHaveValue("Retain this draft");
  expect(changes).toEqual([]);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});
