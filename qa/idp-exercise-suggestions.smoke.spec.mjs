import { expect, test } from "@playwright/test";
import { gameModelTechnicalSkills } from "../src/modules/game-model/technical-skills.mjs";
import { trainingStations } from "../src/modules/idp/idp-training-stations.mjs";
import { idpTrainingExercises } from "../src/modules/idp/idp-training-exercises.mjs";
import { individualTrainingSeed } from "../src/modules/idp/training/library-seed.mjs";
import { measuredLayouts } from "../src/modules/idp/training/measured-layouts.mjs";
import { parseTrainingArea } from "../src/modules/tactical-board/training-area.mjs";
import { applyLibraryChange } from "../src/modules/exercise-library/library-save-protocol.mjs";

const libraryKey = "football-session-exercise-library-v1";

// Cross-catalogue drawing and permissions tests intentionally exercise every position.
const allRoles = { role: "ST", secondaryRoles: ["10", "LW", "RW", "8", "6", "LB", "CB", "RB", "GK"] };

async function mount(page, {
  role = "LB", secondaryRoles = [], focuses = [], canEdit = true, rows = [], catalog = null,
  library = [], teammate, editLibrary = false, saved = {},
} = {}) {
  const position = { GK: "Goalkeeper", ST: "Forward", RW: "Forward", LB: "Defender" }[role];
  const profile = { playerId: "p1", playerName: "Test Player", position, role };
  const players = [profile, teammate].filter(Boolean).map(profile => ({ profile }));
  const squad = players.map(({ profile: player }) => ({
    id: player.playerId, name: player.playerName, position: player.position,
    primaryRole: player.role || player.position, secondaryRoles: player === profile ? secondaryRoles : [],
  }));
  const interventions = [{ id: "saved", playerId: "p1", rowVersion: 1, title: "Keep my exercise", ...saved }];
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
      if (body.action === "update-intervention") {
        const patch = body.intervention;
        const current = interventions.find(item => item.id === patch.id && item.playerId === patch.playerId);
        if (!current || current.rowVersion !== patch.rowVersion) return route.fulfill({ status: 409, json: {} });
        Object.assign(current, patch, { rowVersion: current.rowVersion + 1 });
        return route.fulfill({ json: { intervention: current } });
      }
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
  await page.evaluate(async ({ canEdit, catalog, hasLibrary, editLibrary, squad }) => {
    const idp = await import("/src/modules/idp/index.mjs");
    const root = document.getElementById("idpWorkspace");
    for (const [event, handler] of [["click", idp.handleClick], ["input", idp.handleInput], ["change", idp.handleChange], ["submit", idp.handleSubmit]]) root.addEventListener(event, handler);
    idp.render({ ui: { idpWorkspace: root }, win: window, canEdit: () => canEdit, getGameModelCatalog: () => catalog,
      getPlayerProfilesState: () => ({ players: squad }),
      getAuthToken: () => hasLibrary ? "library-fixture" : "",
      canEditExerciseLibrary: () => editLibrary, currentUser: { id: "coach", role: "coach" }, team: { id: "team" } });
  }, { canEdit, catalog, hasLibrary: Boolean(library), editLibrary, squad });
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

const [approach] = idpTrainingExercises({ skillId: "controlled-attacking-approach", role: "ST" });
const practiceInfo = [approach.minutes + " min", approach.area, approach.players, approach.equipment].join(" · ");

for (const width of [1470, 390]) {
  test("Controlled Approach stays compact and editable after saving at " + width, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 763 });
    const { trigger, modal, editor, writes, errors } = await mount(page, { role: "ST" });
    // The full staff shell loads the base IDP rules after the shared board styles.
    await page.addStyleTag({ url: "/src/modules/idp/idp.css" });
    await trigger.click();
    await modal.getByRole("button", { name: "Suggest an exercise" }).click();
    await modal.getByRole("searchbox").fill("Controlled Approach");
    await modal.getByRole("button", { name: "Controlled Approach", exact: true }).click();
    await expect(modal).toContainText(approach.setup);
    await expect(modal.locator(".session-training-area-label")).toBeVisible();
    await modal.getByRole("button", { name: "Use suggestion" }).click();
    await editor.getByRole("button", { name: "Save exercise" }).click();

    const card = page.locator('[data-idp-board-select="new"]');
    const bank = page.locator(".idp-player-board-exercise-bank");
    for (const text of [approach.title, approach.minutes + " min", approach.area, approach.objective]) {
      await expect(card).toContainText(text);
    }
    await expect(card).not.toContainText(approach.setup);
    const preview = page.locator(".idp-player-board-pitch-preview");
    const surface = await measuredSurface(preview, 12, 16);
    await expect(preview.locator(".session-training-area-label")).toBeHidden();
    const pitch = await surface.boundingBox();
    const bounds = await preview.boundingBox();
    expect(pitch.y - bounds.y).toBeGreaterThanOrEqual(0);
    expect(pitch.y - bounds.y).toBeLessThanOrEqual(17);
    await preview.screenshot({ path: testInfo.outputPath("saved-pitch.png") });
    const details = bank.locator("details").filter({ has: page.locator("summary", { hasText: "Practice details" }) });
    await expect(details).not.toHaveAttribute("open");
    await bank.screenshot({ path: testInfo.outputPath("saved-practice.png") });
    await details.locator("summary").click();
    await expect(details).toHaveAttribute("open");
    await expect(details).toContainText(approach.setup);
    await expect(details).toContainText(approach.timing);
    await bank.screenshot({ path: testInfo.outputPath("practice-details.png") });

    const edit = bank.locator('[data-idp-board-edit-details="new"]');
    const form = bank.locator(".idp-exercise-link-details");
    const setup = form.locator("[data-idp-practice-setup]");
    await edit.click();
    await expect(card).toBeHidden();
    await expect(form.locator("[data-idp-board-objective]")).toHaveValue(approach.objective);
    await expect(setup).toHaveValue(approach.setup);
    await expect(form.locator("[data-idp-practice-timing]")).toHaveValue(approach.timing);
    await form.screenshot({ path: testInfo.outputPath("practice-editor.png") });
    expect(await form.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await setup.fill("Discard this setup.");
    await form.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(card).toBeVisible();
    expect(writes).toHaveLength(1);
    await edit.click();
    await expect(setup).toHaveValue(approach.setup);
    await setup.fill("a".repeat(1200));
    await form.locator("[data-idp-board-save]").click();
    await expect(form.getByRole("alert")).toContainText("Shorten the practice");
    expect(writes).toHaveLength(1);
    const revised = "Start 5 m from the gate. Finish at either goal.";
    await setup.fill(revised);
    await form.locator("[data-idp-board-save]").click();
    await expect(card).toBeVisible();
    expect(writes.map(write => write.action)).toEqual(["create-intervention", "update-intervention"]);
    expect(writes[1].intervention).toEqual({
      id: "new", playerId: "p1", rowVersion: 1,
      objective: [approach.objective, approach.minutes + " min · " + approach.area, "Players: " + approach.players,
        "Equipment: " + approach.equipment, "Setup: " + revised, "Timing: " + approach.timing].join("\n"),
    });
    await page.locator('[data-idp-board-select="saved"]').click();
    await edit.click();
    await expect(setup).toHaveValue(revised);
    await expect(form.locator("[data-idp-practice-timing]")).toHaveValue(approach.timing);
    expect(errors).toEqual([]);
  });
}

test("A renamed legacy suggestion with flattened text keeps its original content on a title-only edit", async ({ page }) => {
  const saved = {
    title: "My finishing drill", coachingCue: approach.cue, successCriteria: [approach.measure, approach.outcome],
    objective: [approach.objective, practiceInfo, approach.setup, approach.timing].join(" "),
  };
  const { writes, errors } = await mount(page, { saved });
  await page.locator('[data-idp-board-edit-details="saved"]').click();
  const form = page.locator(".idp-exercise-link-details");
  await expect(form.locator("[data-idp-board-objective]")).toHaveValue(approach.objective);
  await expect(form.locator("[data-idp-practice-setup]")).toHaveValue(approach.setup);
  await form.locator("[data-idp-board-title]").fill("Two exits");
  await form.locator("[data-idp-board-save]").click();
  await expect(page.locator('[data-idp-board-select="saved"]')).toContainText("Two exits");
  expect(writes).toHaveLength(1);
  expect(writes[0].intervention).toEqual({ id: "saved", playerId: "p1", rowVersion: 1, title: "Two exits" });
  expect(errors).toEqual([]);
});

test("Free text stays intact and an out-of-date exercise form cannot overwrite a newer version", async ({ page }) => {
  const objective = "My own 8 min · 12 × 16 m · exercise\n" + "Repeat and reset. ".repeat(52).trim();
  const { writes } = await mount(page, { saved: { title: approach.title, objective } });
  const edit = page.locator('[data-idp-board-edit-details="saved"]');
  await edit.click();
  const form = page.locator(".idp-exercise-link-details");
  await expect(form.locator("[data-idp-board-objective]")).toHaveValue(objective);
  await expect(form.locator("[data-idp-practice-setup]")).toHaveCount(0);
  await form.evaluate(el => el.dataset.idpBoardRowVersion = "0");
  await form.locator("[data-idp-board-save]").click();
  await expect(form.getByRole("alert")).toContainText("Reopen");
  expect(writes).toEqual([]);
  await form.getByRole("button", { name: "Cancel" }).click();
  await edit.click();
  await form.locator("[data-idp-board-objective]").fill(objective + "\nWalk back.");
  await form.locator("[data-idp-board-save]").click();
  await expect(edit).toBeVisible();
  expect(writes[0].intervention).toEqual({ id: "saved", playerId: "p1", rowVersion: 1, objective: objective + "\nWalk back." });
});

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

test("A failed library read cannot substitute defaults for staff edits", async ({ page }) => {
  const { trigger, modal, writes, errors } = await mount(page);
  await page.route("**/api/app-state**", route => route.fulfill({ status: 503, json: { ok: false } }));
  await trigger.click();
  await modal.getByRole("button", { name: "Individual Technical Training" }).click();
  await expect(modal.getByRole("alert")).toContainText(/unavailable/i);
  await expect(modal.locator("[data-template]")).toHaveCount(0);
  await modal.getByRole("button", { name: "Suggest an exercise" }).click();
  await expect(modal).toContainText(/suggestions could not load|library unavailable/i);
  await expect(modal.locator("[data-skill]")).toHaveCount(0);
  await expect(modal.locator("[data-use]")).not.toBeVisible();
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("Read-only staff cannot create drafts", async ({ page }) => {
  const { trigger, modal, writes } = await mount(page, { canEdit: false });
  await expect(trigger).toBeDisabled();
  await expect(modal).toHaveCount(0);
  expect(writes).toEqual([]);
});

function teamExercises() {
  const { exercises } = individualTrainingSeed({ now: "2026-12-10T12:00:00Z", actorId: "coach", importedOnly: true });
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

for (const withTen of [false, true]) {
  test("Player Board limits both paths to a striker" + (withTen ? " and secondary 10" : " alone"), async ({ page }) => {
    const { library, keeper } = teamExercises();
    const { trigger, modal, writes, errors } = await mount(page, {
      role: "ST", secondaryRoles: withTen ? ["10"] : [], library,
      focuses: [{ ...focus, title: "Low Catch", technicalSkillId: "low-catch" }],
    });
    // Compute the expected sets from Game Model links, independently of the picker.
    const positions = withTen ? ["9", "CMF-10"] : ["9"];
    const skills = gameModelTechnicalSkills.filter(skill => skill.positionIds.length
      ? positions.some(position => skill.positionIds.includes(position)) : skill.core).map(skill => skill.id).sort();
    const templates = trainingStations.filter(station => Object.keys(station.skills).some(id => skills.includes(id)))
      .map(station => "idp-training-" + station.id).sort();
    expect(templates).toHaveLength(withTen ? 58 : 52);
    await trigger.click();
    await expect(modal.locator("header p")).toHaveText("Test Player · ST (9)" + (withTen ? " · 10" : ""));
    await modal.getByRole("button", { name: "Individual Technical Training" }).click();
    const list = modal.locator("[data-template]");
    const count = modal.locator("[data-template-count]");
    const search = modal.getByRole("searchbox");
    await expect(list).toHaveCount(templates.length);
    expect(await list.evaluateAll(rows => rows.map(row => row.dataset.template).sort())).toEqual(templates);
    await expect(count).toContainText(templates.length + " shared exercises");
    for (const term of [keeper.title, "Low Catch"]) {
      await search.fill(term);
      await expect(list).toHaveCount(0);
    }
    await search.fill("Curl the Pass into Zone 3");
    await expect(list).toHaveCount(withTen ? 1 : 0);
    if (withTen) await expect(list).toHaveAttribute("data-template", "idp-training-curl-zone-three");
    await search.clear();
    await expect(list).toHaveCount(templates.length);
    await modal.getByRole("button", { name: "‹ Back", exact: true }).click();
    await modal.getByRole("button", { name: "Suggest an exercise" }).click();
    // Even a saved focus with an explicit keeper link must not bypass the position scope.
    await expect(search).toBeVisible();
    await expect(modal.locator(".idp-start-preview")).toHaveCount(0);
    const options = modal.locator("[data-skill]");
    expect(await options.evaluateAll(rows => rows.map(row => row.dataset.skill).sort())).toEqual(skills);
    await search.fill("Low Catch");
    await expect(options).toHaveCount(0);
    await search.fill("Curled Pass");
    const curved = modal.locator('[data-skill="curled-pass"]');
    await expect(curved).toHaveCount(withTen ? 1 : 0);
    if (withTen) await curved.click();
    else {
      await search.fill("Controlled Approach");
      await modal.locator('[data-skill="controlled-attacking-approach"]').click();
    }
    const preview = modal.locator(".idp-start-preview");
    await expect(preview).toContainText(withTen ? "Curl the Pass into Zone 3" : approach.title);
    await expect(preview.locator(".session-tactical-blue-player")).toHaveText(withTen ? "10" : "9");
    expect(writes).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test("A secondary role exercise stays compact after copying and editing a personal copy", async ({ page }, testInfo) => {
  const library = individualTrainingSeed().exercises;
  const row = library.find(item => item.id === "idp-training-curl-zone-three");
  const { trigger, modal, editor, writes, errors } = await mount(page, { role: "ST", secondaryRoles: ["10"], library });
  await trigger.click();
  await modal.getByRole("button", { name: "Individual Technical Training" }).click();
  await modal.getByRole("searchbox").fill("Curled Pass");
  await modal.locator(`[data-template="${row.id}"]`).click();
  await expect(editor.locator("[data-idp-board-title]")).toHaveValue(row.title);
  expect(writes).toEqual([]);
  await editor.getByRole("button", { name: "Save exercise" }).click();
  const card = page.locator('[data-idp-board-select="new"]');
  const bank = page.locator(".idp-player-board-exercise-bank");
  await expect(card).toContainText(row.objective);
  await expect(card).toContainText(row.minutes + " min");
  const setup = row.organization.split("\n")[1];
  await expect(card).not.toContainText(setup);
  await bank.locator(".idp-practice-details summary").click();
  await expect(bank.locator(".idp-practice-details")).toContainText(setup);
  await bank.screenshot({ path: testInfo.outputPath("secondary-copy.png") });
  await bank.locator('[data-idp-board-edit-details="new"]').click();
  const form = bank.locator(".idp-exercise-link-details");
  await expect(form.locator("[data-idp-board-objective]")).toHaveValue(row.objective);
  await expect(form.locator("[data-idp-practice-setup]")).toHaveValue(row.organization);
  await form.locator("[data-idp-board-title]").fill("Curved delivery");
  await form.locator("[data-idp-board-save]").click();
  await expect(card).toContainText("Curved delivery");
  expect(writes).toHaveLength(2);
  expect(writes[1].intervention).toEqual({ id: "new", rowVersion: 1, playerId: "p1", title: "Curved delivery" });
  expect(errors).toEqual([]);
});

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

async function measuredSurface(container, x, y) {
  const board = container.locator(`.session-visual-board-training[data-training-width="${x}"][data-training-height="${y}"]`);
  const surface = board.locator(":scope > .session-visual-board-surface");
  await expect(surface).toBeVisible();
  // Check the playable area itself, without labels, controls or the space outside the lines.
  await expect.poll(async () => {
    const box = await surface.boundingBox();
    return box && box.height > 0 ? Math.abs(box.width - box.height * x / y) : Infinity;
  }).toBeLessThan(2);
  return surface;
}

test("The 20 imported templates display the right scale, including the goal mouth and a tall corner area", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  const { exercises: library } = individualTrainingSeed({ importedOnly: true });
  expect(library).toHaveLength(20);
  const { trigger, modal, writes, errors } = await mount(page, { ...allRoles, library, editLibrary: true });
  const changes = await mockTemplateStorage(page, library);
  await trigger.click();
  await modal.getByRole("button", { name: "Individual Technical Training" }).click();
  for (const [id, { x, y, goals }] of Object.entries(measuredLayouts)) {
    await modal.locator(`[data-template-edit="idp-training-${id}"]`).click();
    const surface = await measuredSurface(modal, x, y);
    const mouths = surface.locator(".session-training-goal");
    await expect(mouths).toHaveCount(goals.length);
    if (goals.length) {
      const pitch = await surface.boundingBox();
      const mouth = await mouths.first().boundingBox();
      const size = ["drop-and-connect", "close-shot-line"].includes(id) ? 1.8 : 7.32;
      expect(Math.abs(mouth.height - size * pitch.height / y), id).toBeLessThan(1);
    }
    if (id === "corner-flight") {
      await modal.getByRole("button", { name: "Edit drawing" }).click();
      const drawing = page.locator(".session-library-board-host .session-tacticalboard-modal");
      await measuredSurface(drawing, x, y);
      await expect(drawing.locator("[data-training-area-label]")).toContainText("20 × 40 m");
      await expect(drawing.locator("[data-session-tactical-pitch-mode]")).toHaveCount(0);
      await drawing.screenshot({ path: testInfo.outputPath("corner.png") });
      await drawing.locator("[data-session-close-tacticalboard]").click();
    }
    await modal.locator("[data-template-cancel]").click();
  }
  expect(changes).toEqual([]);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("All 54 additional shared templates open at their metric scale without writing defaults", async ({ page }) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  const { exercises: library } = individualTrainingSeed({ importedOnly: true });
  const imported = new Set(library.map(row => row.id));
  const added = individualTrainingSeed().exercises.filter(row => !imported.has(row.id));
  expect(added).toHaveLength(54);
  const { trigger, modal, writes, errors } = await mount(page, { ...allRoles, library, editLibrary: true });
  const changes = await mockTemplateStorage(page, library);
  await trigger.click();
  await modal.getByRole("button", { name: "Individual Technical Training" }).click();
  await expect(modal.locator("[data-template-edit]")).toHaveCount(74);
  for (const row of added) {
    const area = parseTrainingArea(row.pitchSize);
    expect(area, row.id).toBeDefined();
    await modal.locator(`[data-template-edit="${row.id}"]`).click();
    await expect(modal.getByLabel("Exercise name")).toHaveValue(row.title);
    await expect(modal.getByLabel("Area", { exact: true })).toHaveValue(row.pitchSize);
    const pitch = await measuredSurface(modal, area.x, area.y);
    const goals = row.tacticalElements.filter(el => el.type === "mini-goal" || el.type === "big-goal");
    const mouths = pitch.locator(".session-training-goal");
    await expect(mouths).toHaveCount(goals.length);
    if (goals.length) {
      const box = await pitch.boundingBox();
      const size = goals[0].type === "mini-goal" ? 1.8 : 7.32;
      expect(Math.abs((await mouths.first().boundingBox()).height - size * box.height / area.y), row.id).toBeLessThan(1);
    }
    await modal.locator("[data-template-cancel]").click();
  }
  expect(library).toHaveLength(20);
  expect(changes).toEqual([]);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("A measured template keeps its drawing when resized and saves the new dimensions in a player copy", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  const { exercises: library } = individualTrainingSeed();
  const { trigger, modal, editor, writes, errors } = await mount(page, { role: "GK", library, editLibrary: true });
  const changes = await mockTemplateStorage(page, library);
  const id = "idp-training-gk-hands-to-line";
  const title = "Take the Ball Cleanly";
  await trigger.click();
  await modal.getByRole("button", { name: "Individual Technical Training" }).click();
  await expect(modal.locator("[data-template-edit]")).toHaveCount(27);
  await modal.locator(`[data-template-edit="${id}"]`).click();
  await expect(modal.getByLabel("Exercise name")).toHaveValue(title);
  const area = modal.getByLabel("Area", { exact: true });
  await expect(area).toHaveValue("8 × 5 m");
  const preview = modal.locator(".idp-template-pitch");
  const original = await measuredSurface(preview, 8, 5);
  const markers = surface => surface.locator(".session-tactical-marker").evaluateAll(items =>
    items.map(el => [parseFloat(el.style.left), parseFloat(el.style.top)]));
  const positions = await markers(original);
  // A 3 m gate at the keeper's end, with the coach 7 m away.
  expect(positions).toEqual(expect.arrayContaining([[93.75, 50], [6.25, 50], [93.75, 20], [93.75, 80]]));
  await modal.screenshot({ path: testInfo.outputPath("measured-template.png") });
  await area.fill("7 m to goal");
  await expect(modal.getByRole("button", { name: "Edit drawing" })).toBeDisabled();
  await modal.getByRole("button", { name: "Save for all players" }).click();
  expect(changes).toEqual([]);
  await area.fill("12 × 6 m");
  await area.blur();
  const resized = await measuredSurface(preview, 12, 6);
  expect(await markers(resized)).toEqual(positions);
  await modal.getByRole("button", { name: "Edit drawing" }).click();
  const drawing = page.locator(".session-library-board-host .session-tacticalboard-modal");
  await measuredSurface(drawing, 12, 6);
  await drawing.locator("[data-session-close-tacticalboard]").click();
  await modal.getByRole("button", { name: "Save for all players" }).click();
  const template = modal.locator(`[data-template="${id}"]`);
  await expect(template).toContainText(title);
  expect(changes).toHaveLength(1);
  expect(changes[0].records).toMatchObject([{ id, after: { pitchSize: "12 × 6 m" } }]);
  expect(writes).toEqual([]);
  await template.click();
  const draft = await measuredSurface(editor, 12, 6);
  expect(await markers(draft)).toEqual(positions);
  await expect(editor.locator('[data-idp-board-tool-panel="draw"]')).toBeVisible();
  await editor.getByRole("button", { name: "Measure", exact: true }).click();
  const box = await draft.boundingBox();
  await page.mouse.move(box.x + box.width * .25, box.y + box.height * .2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .75, box.y + box.height * .2, { steps: 10 });
  await page.mouse.up();
  await expect(draft.locator(".session-tactical-measurement.is-distance")).toHaveText("6 m");
  await editor.screenshot({ path: testInfo.outputPath("measured-player-copy.png") });
  await editor.getByRole("button", { name: "Save exercise" }).click();
  await expect(page.locator('[data-idp-board-select="new"]')).toContainText(title);
  await expect(page.locator(".idp-player-board-pitch-preview .session-tactical-measurement.is-distance")).toHaveText("6 m");
  expect(writes).toMatchObject([{ action: "create-intervention", intervention: {
    playerId: "p1", title, boardState: { trainingArea: { x: 12, y: 6 } },
  } }]);
  expect(errors).toEqual([]);
});

test("A shared edit updates one template, the personal copy option and another player's suggestion", async ({ page }, testInfo) => {
  const { library, keeper } = teamExercises();
  const teammate = { playerId: "p2", playerName: "Second Player", position: "GK" };
  const { trigger, modal, editor, writes, errors } = await mount(page, { role: "GK", library, teammate, editLibrary: true });
  const changes = await mockTemplateStorage(page, library);
  await trigger.click();
  await modal.getByRole("button", { name: "Individual Technical Training" }).click();
  await expect(modal.locator("[data-template-edit]")).toHaveCount(27);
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

test("First save of Outside Turn creates one shared record and another player gets the new area and skill cue", async ({ page }) => {
  const { library } = teamExercises();
  const original = structuredClone(library);
  const teammate = { playerId: "p2", playerName: "Second Player", position: "RW" };
  const { trigger, modal, writes, errors } = await mount(page, { role: "RW", library, teammate, editLibrary: true });
  const changes = await mockTemplateStorage(page, library);
  const id = "idp-training-outside-turn";
  const title = "Turn Outside and Accelerate";
  const cue = "Hook the ball past the cone. Accelerate on the next step.";
  await trigger.click();
  await modal.getByRole("button", { name: "Individual Technical Training" }).click();
  await modal.getByRole("searchbox").fill("Outside Turn");
  await modal.locator(`[data-template-edit="${id}"]`).click();
  const points = name => modal.locator(".idp-template-skill").filter({ hasText: name }).getByLabel("Coaching points");
  const otherCue = await points("Outside-Foot Carrying").inputValue();
  await measuredSurface(modal, 14, 6);
  await modal.getByLabel("Exercise name").fill(title);
  await modal.getByLabel("Area", { exact: true }).fill("16 × 8 m");
  await points("Outside Turn").fill(cue);
  await measuredSurface(modal, 16, 8);
  await modal.getByRole("button", { name: "Save for all players" }).click();
  await expect(modal.locator(`[data-template="${id}"]`)).toContainText(title);
  await expect(modal.locator("[data-template]")).toHaveCount(59);
  expect(changes).toHaveLength(1);
  expect(changes[0].records).toMatchObject([{ id, before: null, after: { id, title, pitchSize: "16 × 8 m" } }]);
  expect(library.filter(row => row.id !== id)).toEqual(original);
  expect(library.filter(row => row.id === id)).toHaveLength(1);
  await modal.getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator('[data-idp-board-select="saved"]')).toContainText("Keep my exercise");
  await page.locator("[data-idp-back-overview]").click();
  await page.locator('[data-idp-player="p2"]').click();
  await page.locator('.idp-profile-menu [data-idp-profile-view="player-board"]').click();
  await trigger.click();
  await expect(modal).toContainText(teammate.playerName);
  await modal.getByRole("button", { name: "Suggest an exercise" }).click();
  await modal.getByRole("searchbox").fill(title);
  await modal.getByRole("button", { name: "Outside Turn", exact: true }).click();
  const preview = modal.locator(".idp-start-preview");
  await expect(preview).toContainText(title);
  await expect(preview).toContainText(cue);
  await measuredSurface(preview, 16, 8);
  await modal.getByRole("button", { name: /Less pressure/ }).click();
  await expect(preview).toContainText(cue);
  await measuredSurface(preview, 16, 8);
  await modal.getByRole("button", { name: "Change skill" }).click();
  await modal.getByRole("button", { name: "Outside-Foot Carrying", exact: true }).click();
  await expect(preview).toContainText(title);
  await measuredSurface(preview, 16, 8);
  await expect(preview).not.toContainText(cue);
  const cues = await preview.locator("li").allTextContents();
  expect(cues.join(" ")).toBe(otherCue);
  expect(changes).toHaveLength(1);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("The shared editor fits a phone and leaving without saving keeps the original", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 763 });
  const { library, keeper } = teamExercises();
  const { trigger, modal, writes, errors } = await mount(page, { role: "GK", library, editLibrary: true });
  const changes = await mockTemplateStorage(page, library);
  await trigger.click();
  await modal.getByRole("button", { name: "Individual Technical Training" }).click();
  await modal.locator(`[data-template-edit="${keeper.id}"]`).click();
  await expect(modal.getByRole("button", { name: "Save for all players" })).toBeInViewport();
  expect(await modal.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().height <= innerHeight)).toBe(true);
  await modal.screenshot({ path: testInfo.outputPath("shared-template-phone.png") });
  await measuredSurface(modal, 8, 5);
  await modal.getByRole("button", { name: "Edit drawing" }).click();
  const drawing = page.locator(".session-library-board-host .session-tacticalboard-modal");
  await measuredSurface(drawing, 8, 5);
  await page.screenshot({ path: testInfo.outputPath("mobile-area.png") });
  await drawing.locator("[data-session-close-tacticalboard]").click();
  await page.keyboard.press("Escape");
  await expect(modal.locator("[name=title]")).toHaveCount(0);
  expect(changes).toEqual([]);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("Coaches without library write access can use all 74 copies but cannot edit templates", async ({ page }) => {
  const { library } = teamExercises();
  const { trigger, modal, writes } = await mount(page, { ...allRoles, library });
  const changes = await mockTemplateStorage(page, library, false);
  await trigger.click();
  await modal.getByRole("button", { name: "Individual Technical Training" }).click();
  await expect(modal.locator("[data-template]")).toHaveCount(74);
  await expect(modal.locator("[data-template-edit]")).toHaveCount(0);
  expect(changes).toEqual([]);
  expect(writes).toEqual([]);
});

test("Low Catch finds the edited library drill by skill and title, then saves only on request", async ({ page }) => {
  const { library, keeper } = teamExercises();
  const { trigger, modal, editor, writes, reads, errors } = await mount(page, { role: "GK", library });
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
  await measuredSurface(preview, 8, 5);
  await expect(preview).not.toContainText("Internal review only");
  await modal.getByRole("button", { name: "Use suggestion" }).click();
  await expect(editor.locator("[data-idp-board-title]")).toHaveValue(keeper.title);
  await measuredSurface(editor, 8, 5);
  await expect(editor.locator(".session-tactical-blue-player")).toHaveAttribute("style", /left:\s*27%/);
  expect(writes).toEqual([]);
  await editor.getByRole("button", { name: "Save exercise" }).click();
  await expect(page.locator('[data-idp-board-select="new"]')).toContainText(keeper.title);
  await expect(page.locator('[data-idp-board-select="saved"]')).toContainText("Keep my exercise");
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ action: "create-intervention", intervention: {
    playerId: "p1", title: keeper.title, coachingCue: keeper.principles,
    boardState: { trainingArea: { x: 8, y: 5 } },
    objective: expect.stringContaining(keeper.organization),
  } });
  expect(JSON.stringify(writes[0])).not.toContain("Internal review only");
  expect(errors).toEqual([]);
});

test("Individual Technical Training offers all 74 team exercises and opens the full drawing as a draft", async ({ page }) => {
  const { exercises, library, keeper } = teamExercises();
  const { trigger, modal, editor, writes, reads, errors } = await mount(page, { ...allRoles, library });
  await trigger.click();
  await modal.getByRole("button", { name: "Individual Technical Training" }).click();
  const templates = modal.locator("button[data-template]");
  await expect(templates).toHaveCount(74);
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
  const { trigger, modal, writes, errors } = await mount(page, { role: "GK", library });
  await trigger.click();
  await modal.getByRole("button", { name: "Individual Technical Training" }).click();
  await expect(modal.locator("button[data-template]")).toHaveCount(26);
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
  const { trigger, modal, writes, errors } = await mount(page, { role: "GK", library, editLibrary: true });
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
  const { trigger, modal, writes, errors } = await mount(page, { role: "GK", library, editLibrary: true });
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
