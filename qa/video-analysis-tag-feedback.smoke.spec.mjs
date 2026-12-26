import { expect, test } from "@playwright/test";
import { createDefaultCodingTemplate } from "../src/modules/video-analysis/services/codingTemplateService.js";

const panel = ".video-analysis-template-scroll";
const buildUp = '[data-video-analysis-code-button="subPhase-build-up"]';
const player = '[data-video-analysis-player-tag="p1"]';
const outcome = '[data-video-analysis-outcome-tag="Development"]';
const writes = page => page.evaluate(() => (window.__videoAnalysisRequests || []).filter(r => ["save-clip", "save-tag"].includes(r.action)));
const taggedKinds = page => page.evaluate(async () => (await (await fetch("/api/video-analysis?action=clips")).json()).clips
  .filter(clip => clip.start_ms === 121000).map(clip => clip.metadata?.clipKind));

async function openPlayer(page) {
  await page.addInitScript(() => {
    const matchId = "2a4e615e-f3e7-4fc7-bb70-a02db63c9152";
    const videoId = "26c70a43-5ee1-43f7-9e56-8e1c1be3a725";
    window.__videoAnalysisInitialState = {
      view: "workspace", match: { id: matchId, title: "Seattle 4 July" },
      video: { id: videoId, match_id: matchId },
      videoRef: { durationMs: 625000, displayName: "Seattle 4 July" },
      source: { id: "source-1", match_id: matchId, video_id: videoId, local_video_identifier: "existing-video" },
      draft: { phase: "In Possession", subPhase: "Build Up", outcome: "Neutral", playerId: "p1", unit: "Midfield" },
      codingSession: { activeButtonId: "subPhase-build-up", lastPlayerTagId: "p1", lastUnitTag: "Midfield", lastOutcomeTag: "Development" },
      timeline: { playheadMs: 121000 },
    };
  });
  await page.goto("/qa/video-analysis-browser-smoke.html?tag-feedback=1");
  await expect(page.locator(buildUp)).toBeVisible();
}

async function expectConfirmedThenNeutral(page, selector) {
  const button = page.locator(selector);
  const feedback = button.locator('.video-analysis-tag-feedback[data-feedback-state="confirmed"]');
  await expect(feedback).toHaveCount(1);
  await expect.poll(() => feedback.evaluate(el => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0);
  // A repaint can remove the confirmation between a count and a separate style read.
  await expect.poll(() => feedback.evaluateAll(([el]) => el ? Number(getComputedStyle(el).opacity) : 0)).toBe(0);
  await expect(button).not.toHaveClass(/is-active/);
}

test("a slow save marks the button immediately, ignores another activation and confirms once", async ({ page }, testInfo) => {
  await openPlayer(page);
  await page.evaluate(() => {
    const original = window.fetch;
    const gate = new Promise(resolve => { window.__finishTagSave = resolve; });
    window.__slowTagSaveAttempts = 0;
    window.fetch = async (...args) => {
      if (String(args[0]).includes("action=save-tag")) {
        window.__slowTagSaveAttempts++;
        await gate;
      }
      return original(...args);
    };
  });
  const button = page.locator(buildUp);
  const pending = button.locator('[data-feedback-state="pending"]');
  const confirmed = button.locator('[data-feedback-state="confirmed"]');
  await button.click();
  await expect(pending).toBeVisible();
  await expect(confirmed).toHaveCount(0);
  await page.locator(panel).screenshot({ path: testInfo.outputPath("tag-pending.png") });
  await button.click();
  await expect(pending).toBeVisible();
  expect(await page.evaluate(() => window.__slowTagSaveAttempts)).toBe(1);
  expect(await writes(page)).toHaveLength(0);
  await page.evaluate(() => window.__finishTagSave());
  await expect(confirmed).toBeVisible();
  await page.locator(panel).screenshot({ path: testInfo.outputPath("tag-confirmed.png") });
  await expectConfirmedThenNeutral(page, buildUp);
  await expect(pending).toHaveCount(0);
  expect(await writes(page)).toHaveLength(1);
  expect(await taggedKinds(page)).toEqual(["subPhase", "phase"]);
});

for (const eventType of ["match", "training"]) {
  test(`moment buttons match tag height in ${eventType} panels`, async ({ page }, testInfo) => {
    await page.addInitScript(type => {
      window.__videoAnalysisInitialState = {
        view: "workspace",
        match: { id: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152", eventType: type },
        video: { id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725" },
        players: Array.from({ length: type === "match" ? 27 : 28 }, (_, i) => ({ id: `p${i}`, name: `Player ${i}` })),
      };
    }, eventType);
    await page.goto("/qa/video-analysis-browser-smoke.html?workspace=1");
    const tags = page.locator(panel);
    await expect(tags.locator(buildUp)).toBeVisible();
    const aligned = () => tags.evaluate(el => {
      const reference = el.querySelector(".video-analysis-code-grid button").getBoundingClientRect().height;
      const moments = [...el.querySelectorAll(".video-analysis-moment-tag-row button")];
      return reference > 0 && moments.length === 4 && moments.every(button =>
        Math.abs(button.getBoundingClientRect().height - reference) < 0.5
        && button.scrollHeight <= button.clientHeight + 1 && button.scrollWidth <= button.clientWidth + 1);
    });
    await expect(tags.locator(".fs-player-select.is-training")).toHaveCount(eventType === "training" ? 1 : 0);
    for (const [width, height] of [[1470, 763], [1470, 1100], [390, 760], [320, 760], [1418, 763]]) {
      await page.setViewportSize({ width, height });
      await expect.poll(aligned, { message: `${eventType} at ${width}x${height}` }).toBe(true);
      if (width === 1470) await tags.screenshot({ path: testInfo.outputPath(`${eventType}-${width}-${height}.png`) });
    }
    await page.locator("[data-video-analysis-code-mode]").click();
    await expect(page.locator("[data-video-analysis-fs-player-workstation]")).toHaveClass(/is-code-mode/);
    await expect.poll(aligned, { message: "Code mode" }).toBe(true);
  });
}

for (const width of [1470, 390]) {
  test(`tag panel is unselected before and after a saved tag at ${width}px`, async ({ page }, testInfo) => {
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.setViewportSize({ width, height: 772 });
    await openPlayer(page);
    const moment = page.getByRole("region", { name: "Moment tags" });
    await expect(moment.locator(".video-analysis-code-group__header")).toHaveCount(0);
    await expect(moment).toHaveCSS("border-top-width", "1px");
    await expect(moment).toHaveCSS("border-top-style", "solid");
    await expect.poll(() => page.locator(panel).evaluate(el => {
      const border = name => getComputedStyle(el.querySelector(`[aria-label="${name}"]`)).borderTopColor;
      return el.isConnected && border("Moment tags") === border("Players");
    })).toBe(true);
    await expect(moment.getByRole("button")).toHaveCount(4);
    await expect(moment.locator("kbd")).toHaveText(["M", "U", "1", "2"]);
    const tagWidth = await page.locator(buildUp).evaluate(el => el.getBoundingClientRect().width);
    const momentWidths = await moment.locator(":scope > button").evaluateAll(buttons => buttons.map(el => el.getBoundingClientRect().width));
    expect(momentWidths).toHaveLength(2);
    for (const buttonWidth of momentWidths) expect(Math.abs(buttonWidth - tagWidth)).toBeLessThan(0.5);
    await expect(page.locator(`${panel} .is-active`)).toHaveCount(0);
    expect(await writes(page)).toHaveLength(0);
    await page.locator(buildUp).click();
    await expectConfirmedThenNeutral(page, buildUp);
    const saved = await writes(page);
    expect(saved.map(r => r.action)).toEqual(["save-tag"]);
    expect(await taggedKinds(page)).toEqual(["subPhase", "phase"]);
    expect(saved[0].body.clip).toMatchObject({ startMs: 121000, endMs: 136000, subPhase: "Build Up" });
    await page.locator(buildUp).click();
    await expectConfirmedThenNeutral(page, buildUp);
    expect(await writes(page)).toHaveLength(1);
    await page.locator('[data-video-analysis-panel-mode="edit"]').click();
    await page.keyboard.press("Escape");
    await expect(page.locator(`${panel} .is-active`)).toHaveCount(0);
    await expect(page.locator(`${panel} .video-analysis-tag-feedback`)).toHaveCount(0);
    await page.locator(panel).screenshot({ path: testInfo.outputPath(`tag-panel-${width}.png`) });
    expect(errors).toEqual([]);
  });
}

for (const fails of [false, true]) {
  test(`rapid outcome stays bound to a ${fails ? "failed" : "slow"} sub-phase save`, async ({ page }) => {
    await openPlayer(page);
    await page.evaluate(fails => {
      const original = window.fetch;
      const gate = new Promise(resolve => { window.finishTag = resolve; });
      window.fetch = async (...args) => {
        if (String(args[0]).includes("action=save-tag")) {
          await gate;
          if (fails) return Response.json({ ok: false, reason: "Tag rejected" }, { status: 409 });
        }
        return original(...args);
      };
    }, fails);
    await page.locator(buildUp).click();
    await page.keyboard.press("1");
    await expect(page.locator(".video-analysis-notifications")).toContainText("Saving Build Up · Positive");
    await page.locator(outcome).click();
    await expect(page.locator(".video-analysis-notifications")).toContainText("Saving Build Up · Development");
    expect(await writes(page)).toEqual([]);
    await page.evaluate(() => window.finishTag());
    if (fails) {
      await expect(page.locator(".video-analysis-notifications")).toContainText("Tag rejected");
      await expect(page.locator("[data-feedback-state=pending]")).toHaveCount(0);
      expect(await writes(page)).toEqual([]);
      return;
    }
    await expect(page.locator(".video-analysis-notifications")).toContainText("Build Up · Development saved.");
    const actions = await writes(page);
    expect(actions.map(r => r.action)).toEqual(["save-tag", "save-clip"]);
    expect(actions[1].body.clip).toMatchObject({ expectedRevision: 1, subPhase: "Build Up", outcome: "Development",
      startMs: 121000, metadata: { clipKind: "subPhase" } });
    expect(await taggedKinds(page)).toEqual(["subPhase", "phase"]);
  });
}

test("keyboard coding uses the same temporary confirmation", async ({ page }) => {
  await openPlayer(page);
  await page.locator('[data-video-analysis-panel-mode="edit"]').click();
  await page.locator('[data-video-analysis-template-select-group="Sub-phase"]').click();
  await page.locator('[data-video-analysis-template-select-button="subPhase-build-up"]').click();
  await page.locator('input[data-video-analysis-button-field="subPhase-build-up:hotkey"]').fill("b");
  await expect(page.getByRole("textbox", { name: "Hotkey", exact: true })).toHaveValue("B");
  await page.locator('.video-analysis-template-close').click();
  await page.keyboard.press("b");
  await expectConfirmedThenNeutral(page, buildUp);
  expect(await writes(page)).toHaveLength(1);
  await expect(page.locator(`${panel} .is-active`)).toHaveCount(0);
});

test("a panel binding takes precedence while the moment action gets another displayed key", async ({ page }) => {
  await openPlayer(page);
  await page.locator('[data-video-analysis-panel-mode="edit"]').click();
  await page.locator('[data-video-analysis-template-select-button="subPhase-build-up"]').click();
  await page.getByRole("textbox", { name: "Hotkey", exact: true }).fill("m");
  await page.locator(".video-analysis-template-close").click();
  const mg = page.locator("[data-video-analysis-mg-principles-open]");
  await expect(mg.locator("kbd")).toHaveText("3");
  await page.keyboard.press("m");
  await expect.poll(() => writes(page)).toHaveLength(1);
  await expect(page.getByRole("dialog", { name: "MG Principles" })).toBeHidden();
  await page.keyboard.press("3");
  await expect(page.getByRole("dialog", { name: "MG Principles" })).toBeVisible();
});

test("separate CMD, CTRL and plain keys display in capitals and tag after reload", async ({ page }) => {
  await openPlayer(page);
  await page.locator('[data-video-analysis-panel-mode="edit"]').click();
  const dialog = page.getByRole("dialog", { name: "Tag panel editor" });
  const field = dialog.getByRole("textbox", { name: "Hotkey", exact: true });
  const select = id => dialog.locator(`[data-video-analysis-template-select-button="${id}"]`).click();
  const rows = dialog.locator("[data-video-analysis-template-button-list]");
  const preview = dialog.locator(".video-analysis-builder-preview");
  await select("subPhase-build-up");
  await field.fill("b");
  await expect(field).toHaveValue("B");
  await select("subPhase-high-press");
  await field.press("Meta+b");
  await expect(field).toHaveValue("CMD+B");
  await expect(preview.locator("kbd")).toHaveText("CMD+B");
  await expect(rows.locator('[data-video-analysis-template-select-button="subPhase-high-press"] kbd')).toHaveText("CMD+B");
  await select("subPhase-creating-phase");
  await field.fill("cmd+h");
  await expect(dialog.locator(".video-analysis-hotkey-warning")).toContainText("reserved");
  await field.fill("command + b");
  await expect(dialog.locator(".video-analysis-hotkey-warning")).toContainText("already used by High Press");
  await field.press("Control+b");
  await expect(field).toHaveValue("CTRL+B");
  await expect(dialog.locator(".video-analysis-hotkey-warning")).toHaveCount(0);
  expect(await writes(page)).toEqual([]);

  await dialog.getByRole("button", { name: "Save panel" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Saved");
  const saved = await page.evaluate(() => window.__videoAnalysisRequests.find(r => r.action === "save-coding-template")?.body.template);
  expect(saved.buttons.filter(item => ["Build Up", "High Press", "Creating Phase"].includes(item.label)))
    .toEqual(expect.arrayContaining([
      expect.objectContaining({ label: "Build Up", hotkey: "b" }),
      expect.objectContaining({ label: "High Press", hotkey: "cmd+b" }),
      expect.objectContaining({ label: "Creating Phase", hotkey: "ctrl+b" }),
    ]));
  await page.addInitScript(template => { window.__videoAnalysisSmokeCodingTemplate = template; }, saved);
  await page.reload();
  const highPress = page.locator('[data-video-analysis-code-button="subPhase-high-press"]');
  await expect(highPress.locator("kbd")).toHaveText("CMD+B");
  await expect(highPress).toHaveAttribute("aria-keyshortcuts", "Meta+B");
  await expect(page.locator('[data-video-analysis-code-button="subPhase-creating-phase"] kbd')).toHaveText("CTRL+B");
  for (const [index, key] of ["Meta+b", "Control+b", "b"].entries()) {
    await page.keyboard.press(key);
    await expect.poll(() => writes(page)).toHaveLength(index + 1);
  }
  expect((await writes(page)).map(r => r.body.clip.subPhase)).toEqual(["High Press", "Creating Phase", "Build Up"]);
});

test("players, outcomes, Units and MG launchers return to neutral", async ({ page }) => {
  await openPlayer(page);
  await page.locator(player).click();
  await expectConfirmedThenNeutral(page, player);
  await page.locator(outcome).click();
  await expectConfirmedThenNeutral(page, outcome);
  await page.locator("[data-video-analysis-unit-open]").click();
  await expect(page.locator(".video-analysis-unit-chip.is-active")).toHaveCount(0);
  await page.locator('[data-video-analysis-unit-tag="Midfield"]').click();
  await expectConfirmedThenNeutral(page, "[data-video-analysis-unit-open]");
  await expect(page.locator("[data-video-analysis-unit-open] .video-analysis-code-button__label")).toHaveText("Unit");
  await page.locator("[data-video-analysis-unit-open]").click();
  await expect(page.locator(".video-analysis-unit-chip.is-active")).toHaveCount(0);
  await page.locator('[data-video-analysis-unit-close][aria-label="Close"]').click();
  await expect(page.locator("[data-video-analysis-mg-principles-open] kbd")).toHaveText("M");
  await page.keyboard.press("m");
  await expect(page.locator(".video-analysis-mg-principle-chip.is-active")).toHaveCount(0);
  await page.locator('[data-video-analysis-mg-principle-toggle="drive-past-press"]').first().click();
  await expect(page.locator('[data-video-analysis-mg-principle-toggle="drive-past-press"]').first()).toHaveAttribute("aria-pressed", "true");
  await page.locator("[data-video-analysis-mg-principles-apply]").click();
  await expect(page.locator("[data-video-analysis-mg-principles-open] .video-analysis-code-button__label")).toHaveText("MG Principle");
  await expect(page.locator(`${panel} .is-active`)).toHaveCount(0);
  expect((await writes(page)).map(r => r.body.clip.metadata.clipKind)).toEqual(["player", "player", "unit", "miniGamePrinciple"]);
  expect((await writes(page))[1].body.clip).toMatchObject({ id: expect.any(String), outcome: "Development" });
  await page.locator("[data-video-analysis-mg-principles-open]").click();
  await expect(page.locator(".video-analysis-mg-principle-chip.is-active")).toHaveCount(0);
});

test("tag editor uses a single draggable preview with the code window order and clip timing", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  await openPlayer(page);
  await page.locator('[data-video-analysis-panel-mode="edit"]').click();
  const editor = page.getByRole("dialog", { name: "Tag panel editor" });
  const tiles = editor.locator("[data-video-analysis-template-select-button]");
  await expect(tiles).toHaveCount(13);
  await expect(editor.getByText("Build Up", { exact: true })).toHaveCount(1);
  const positions = await tiles.evaluateAll(buttons => buttons.map(button => {
    const { top, left, bottom } = button.getBoundingClientRect();
    return { top, left, bottom };
  }));
  expect(positions[1].left).toBe(positions[0].left);
  expect(positions[5].top).toBe(positions[0].top);
  const hotkeys = editor.getByRole("region", { name: "Moment hotkeys" });
  expect(Math.max(...positions.map(item => item.bottom))).toBeLessThan((await hotkeys.boundingBox()).y);
  const build = tiles.filter({ hasText: "Build Up" });
  await build.click();
  await editor.getByLabel("Before click (s)").fill("5");
  await editor.getByLabel("After click (s)").fill("10");
  await expect(editor.locator(".video-analysis-clip-window")).toHaveText("15s clip");
  await editor.getByLabel("After click (s)").fill("12");
  await expect(editor.locator(".video-analysis-clip-window")).toHaveText("17s clip");
  await editor.getByRole("button", { name: "Purple", exact: true }).click();
  await editor.screenshot({ path: testInfo.outputPath("tag-editor-timing.png") });
  await build.dragTo(tiles.first());
  await expect(tiles.first()).toContainText("Build Up");
  await expect(build).toHaveAttribute("aria-pressed", "true");
  await expect(editor.getByRole("status")).toHaveText("Unsaved changes");
  expect(await writes(page)).toEqual([]);
});

test("Moment hotkeys are editable, validated and used after a reload", async ({ page }) => {
  await openPlayer(page);
  await page.locator('[data-video-analysis-panel-mode="edit"]').click();
  const editor = page.getByRole("dialog", { name: "Tag panel editor" });
  const fields = editor.getByRole("region", { name: "Moment hotkeys" });
  const mg = fields.getByRole("textbox", { name: "MG Principle" });
  const unit = fields.getByRole("textbox", { name: "Unit" });
  const positive = fields.getByRole("textbox", { name: "Positive" });
  const development = fields.getByRole("textbox", { name: "Development" });
  const save = editor.getByRole("button", { name: "Save panel" });
  await expect(mg).toHaveValue("M");
  await expect(unit).toHaveValue("U");
  await expect(positive).toHaveValue("1");
  await expect(development).toHaveValue("2");

  await editor.locator('[data-video-analysis-template-select-button="subPhase-build-up"]').click();
  await editor.getByRole("textbox", { name: "Hotkey", exact: true }).fill("b");
  await mg.fill("b");
  await expect(mg).toHaveAccessibleDescription(/already used by Build Up/);
  await expect(save).toBeDisabled();
  await mg.fill("cmd+h");
  await expect(mg).toHaveAccessibleDescription(/reserved/);
  await mg.press("Meta+b");
  await expect(mg).toHaveValue("CMD+B");
  await expect(mg).toBeFocused();
  await unit.press("Control+b");
  await expect(unit).toHaveValue("CTRL+B");
  await positive.fill("7");
  await development.fill("7");
  await expect(development).toHaveAccessibleDescription(/already used by Positive/);
  await expect(save).toBeDisabled();
  await development.fill("8");
  await save.click();
  await expect(editor.getByRole("status")).toHaveText("Saved");
  const saved = await page.evaluate(() => window.__videoAnalysisRequests.find(r => r.action === "save-coding-template")?.body.template);
  expect(saved.settings.momentHotkeys).toEqual({ mg: "cmd+b", unit: "ctrl+b", Positive: "7", Development: "8" });

  await page.addInitScript(template => { window.__videoAnalysisSmokeCodingTemplate = template; }, saved);
  await page.reload();
  const moment = page.getByRole("region", { name: "Moment tags" });
  await expect(moment.locator("kbd")).toHaveText(["CMD+B", "CTRL+B", "7", "8"]);
  await page.keyboard.press("m");
  await expect(page.getByRole("dialog", { name: "MG Principles" })).toBeHidden();
  await page.keyboard.press("Meta+b");
  const mgDialog = page.getByRole("dialog", { name: "MG Principles" });
  await expect(mgDialog).toBeVisible();
  await mgDialog.getByRole("button", { name: "Close", exact: true }).click();
  await page.keyboard.press("Control+b");
  await expect(page.locator(".video-analysis-unit-chip").first()).toBeVisible();
  await page.locator('[data-video-analysis-unit-close][aria-label="Close"]').click();

  await page.locator(buildUp).click();
  await expect(page.locator(buildUp).locator('[data-feedback-state="confirmed"]')).toBeVisible();
  for (const [key, label] of [["7", "Positive"], ["8", "Development"]]) {
    await page.keyboard.press(key);
    await expect(page.locator(".video-analysis-notifications")).toContainText(`Clip marked ${label}.`);
  }
  const savedClips = await writes(page);
  expect(savedClips.map(r => r.action)).toEqual(["save-tag", "save-clip", "save-clip"]);
  expect(savedClips.slice(1).map(r => r.body.clip.id)).toEqual([savedClips[1].body.clip.id, savedClips[1].body.clip.id]);
  expect(await taggedKinds(page)).toEqual(["subPhase", "phase"]);
});

for (const width of [1418, 390]) {
  test(`multiple tag panels stay independent and keep the selected panel after reload at ${width}px`, async ({ page }, testInfo) => {
    const standard = { ...createDefaultCodingTemplate(), id: "a31b0175-5b87-4367-a80d-fc6d897ac7b1", title: "FS Standard Tag Panel", isDefault: true };
    standard.buttons.find(button => button.label === "Build Up").hotkey = "b";
    standard.buttons[0].databaseId = "e62a88f1-15b2-4c7c-af9b-d2a77bb26721";
    await page.setViewportSize({ width, height: 780 });
    await page.addInitScript(standard => {
      window.__videoAnalysisSmokeRequest = (url, options) => {
        const storageKey = "smoke-tag-panels";
        const panels = JSON.parse(sessionStorage.getItem(storageKey) || "null") || [standard];
        const action = url.searchParams.get("action");
        if (action === "coding-templates") return Response.json({ ok: true, templates: panels });
        if (action !== "save-coding-template") return null;
        const template = JSON.parse(options.body).template;
        const index = panels.findIndex(panel => panel.id === template.id);
        if (index < 0) panels.push({ ...template, databaseId: template.id });
        else panels[index] = { ...template, databaseId: template.id };
        sessionStorage.setItem(storageKey, JSON.stringify(panels));
        return Response.json({ ok: true, template: panels.find(panel => panel.id === template.id) });
      };
    }, standard);
    await openPlayer(page);
    const openEditor = () => page.locator('[data-video-analysis-panel-mode="edit"]').click();
    await openEditor();
    const editor = page.getByRole("dialog", { name: "Tag panel editor" });
    const name = editor.getByRole("textbox", { name: "Panel name" });
    const save = editor.getByRole("button", { name: "Save panel" });
    const picker = editor.getByRole("combobox", { name: "Tag panel", exact: true });
    const codePicker = page.locator('[data-video-analysis-select-tag-panel="code"]');
    const closeEditor = editor.getByRole("button", { name: "Close panel editor" });
    const tagButtons = editor.getByRole("region", { name: "Tag buttons", exact: true });
    const momentHotkeys = tagButtons.getByRole("region", { name: "Moment hotkeys" });
    await expect(picker).toHaveValue(standard.id);
    await expect(editor.getByRole("region", { name: "Groups", exact: true }).getByRole("region", { name: "Moment hotkeys" })).toHaveCount(0);
    await expect(tagButtons.locator(":scope > :last-child")).toHaveClass("video-analysis-builder-moment-hotkeys");
    await editor.screenshot({ path: testInfo.outputPath("tag-panels-editor.png") });
    await editor.getByRole("button", { name: "New panel", exact: true }).click();
    await expect(name).toBeFocused();
    await expect(editor.getByText("No tag buttons", { exact: true })).toBeVisible();
    for (const [label, key] of [["MG Principle", "M"], ["Unit", "U"], ["Positive", "1"], ["Development", "2"]]) {
      await expect(momentHotkeys.getByRole("textbox", { name: label, exact: true })).toHaveValue(key);
    }
    await name.fill("Training");
    await editor.getByRole("button", { name: "Add button", exact: true }).click();
    await editor.getByRole("textbox", { name: "Button name" }).fill("Counterpress");
    await editor.getByRole("textbox", { name: "Hotkey", exact: true }).fill("k");
    await editor.getByRole("textbox", { name: "MG Principle" }).fill("y");
    await name.fill("FS Standard Tag Panel");
    await expect(name).toHaveAccessibleDescription(/already has this name/);
    await expect(save).toBeDisabled();
    await name.fill("Training");
    await save.click();
    await expect(editor.getByRole("status")).toHaveText("Saved");
    const trainingId = await picker.inputValue();
    expect(trainingId).not.toBe(standard.id);
    await closeEditor.click();
    await expect(codePicker).toHaveValue(trainingId);
    await expect(page.locator(buildUp)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Counterpress/ })).toBeVisible();
    await page.keyboard.press("k");
    await expect.poll(async () => (await writes(page)).at(-1)?.body.clip.codingTemplateId).toBe(trainingId);
    await codePicker.selectOption(standard.id);
    await expect(page.locator(buildUp)).toBeVisible();
    await expect(page.locator("[data-video-analysis-mg-principles-open] kbd")).toHaveText("M");

    await openEditor();
    await editor.getByRole("button", { name: "Duplicate", exact: true }).click();
    await expect(name).toHaveValue("FS Standard Tag Panel copy");
    await name.fill("Opposition");
    await save.click();
    await expect(editor.getByRole("status")).toHaveText("Saved");
    const copyId = await picker.inputValue();
    const panels = await page.evaluate(() => JSON.parse(sessionStorage.getItem("smoke-tag-panels")));
    const copy = panels.find(panel => panel.id === copyId);
    expect(panels[0]).toEqual(standard);
    expect(copy.buttons.map(({ label, hotkey }) => [label, hotkey])).toEqual(standard.buttons.map(({ label, hotkey }) => [label, hotkey]));
    expect(copy.buttons.some(button => button.databaseId)).toBe(false);
    expect(copy.isDefault).toBe(false);
    await name.fill("Unsaved edits");
    await picker.selectOption(trainingId);
    const prompt = page.getByRole("dialog", { name: "Discard unsaved panel changes?" });
    await prompt.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(prompt).toHaveCount(0);
    await expect(name).toHaveValue("Unsaved edits");
    await picker.selectOption(trainingId);
    await prompt.getByRole("button", { name: "Discard changes", exact: true }).click();
    await expect(name).toHaveValue("Training");
    await expect(prompt).toHaveCount(0);
    await editor.getByRole("button", { name: "New panel", exact: true }).click();
    await closeEditor.click();
    await prompt.getByRole("button", { name: "Discard changes", exact: true }).click();
    await expect(editor).toBeHidden();
    await expect(codePicker).toHaveValue(trainingId);
    await page.reload();
    await expect(codePicker).toHaveValue(trainingId);
    await expect(page.locator("[data-video-analysis-mg-principles-open] kbd")).toHaveText("Y");
    await codePicker.selectOption(copyId);
    await expect(page.locator(buildUp)).toBeVisible();
    await expect(codePicker.locator("option")).toHaveText(["FS Standard Tag Panel", "Training", "Opposition"]);
  });
}

test("archive removes only the chosen custom panel and reload keeps the original tags", async ({ page }) => {
  const standard = { ...createDefaultCodingTemplate(), id: "a31b0175-5b87-4367-a80d-fc6d897ac7b1", title: "FS Standard Tag Panel", isDefault: true };
  const accidental = {
    id: "037018d2-8743-4322-b430-186237755a66", databaseId: "037018d2-8743-4322-b430-186237755a66",
    title: "Accidental panel", isDefault: false, settings: { customTagPanel: true }, buttons: [],
  };
  const remaining = { ...accidental, id: "037018d2-8743-4322-b430-186237755a67", databaseId: "037018d2-8743-4322-b430-186237755a67", title: "Training" };
  await page.addInitScript(({ panels, accidentalId }) => {
    window.__videoAnalysisSmokeRequest = (url, options) => {
      const action = url.searchParams.get("action");
      if (action === "coding-templates") {
        return Response.json({ ok: true, templates: panels.filter(panel => panel.id !== sessionStorage.getItem("archived-panel")) });
      }
      if (action === "archive-coding-template") {
        const { templateId } = JSON.parse(options.body);
        if (!window.smokeArchiveReady) return Response.json({ ok: false, reason: "Network unavailable." }, { status: 503 });
        if (templateId !== accidentalId) return Response.json({ ok: false }, { status: 404 });
        sessionStorage.setItem("archived-panel", templateId);
        return Response.json({ ok: true, archivedId: templateId });
      }
      return null;
    };
  }, { panels: [standard, accidental, remaining], accidentalId: accidental.id });
  await openPlayer(page);
  const readClips = () => page.evaluate(async () => (await (await fetch("/api/video-analysis?action=clips")).json()).clips);
  const clips = await readClips();
  expect(clips.length).toBeGreaterThan(0);
  await page.locator('[data-video-analysis-panel-mode="edit"]').click();
  const editor = page.getByRole("dialog", { name: "Tag panel editor" });
  const picker = editor.getByRole("combobox", { name: "Tag panel", exact: true });
  const archive = editor.getByRole("button", { name: "Archive panel", exact: true });
  const prompt = page.getByRole("alertdialog", { name: "Archive tag panel?" });
  const archives = () => page.evaluate(() => window.__videoAnalysisRequests.filter(request => request.action === "archive-coding-template"));
  await expect(archive).toHaveCount(0);
  await picker.selectOption(accidental.id);
  await archive.click();
  await expect(prompt).toContainText("Accidental panel");
  await prompt.getByRole("button", { name: "Cancel" }).click();
  await expect(prompt).toHaveCount(0);
  expect(await archives()).toEqual([]);
  await expect(picker).toHaveValue(accidental.id);

  await archive.click();
  await prompt.getByRole("button", { name: "Archive panel" }).click();
  await expect(editor.getByRole("alert")).toContainText("Network unavailable.");
  await expect(prompt).toHaveCount(0);
  await expect(picker).toHaveValue(accidental.id);
  await page.evaluate(() => { window.smokeArchiveReady = true; });
  await archive.click();
  await prompt.getByRole("button", { name: "Archive panel" }).click();
  await expect(picker).toHaveValue(standard.id);
  await expect(picker.locator("option")).toHaveText(["FS Standard Tag Panel", "Training"]);
  await expect(archive).toHaveCount(0);
  expect((await archives()).at(-1).body.templateId).toBe(accidental.id);
  expect(await writes(page)).toEqual([]);
  expect(await readClips()).toEqual(clips);
  await page.reload();
  const codePicker = page.locator('[data-video-analysis-select-tag-panel="code"]');
  await expect(codePicker).toHaveValue(standard.id);
  await expect(codePicker.locator("option")).toHaveText(["FS Standard Tag Panel", "Training"]);
  await expect(page.locator(buildUp)).toBeVisible();
  expect(await readClips()).toEqual(clips);
});

test("Outcome shortcuts classify the same sub-phase clip without creating another tag", async ({ page }) => {
  await openPlayer(page);
  await expect(page.locator(".video-analysis-outcome-tag-button .video-analysis-code-button__label")).toHaveText(["Pos", "Dev"]);
  await expect(page.getByRole("button", { name: "Mark clip as Positive" })).toHaveAttribute("aria-keyshortcuts", "1");
  await expect(page.getByRole("button", { name: "Mark clip as Development" })).toHaveAttribute("aria-keyshortcuts", "2");
  await page.keyboard.press("1");
  await expect(page.locator(".video-analysis-notifications")).toContainText("Select a clip");
  expect(await writes(page)).toEqual([]);
  await page.locator(buildUp).click();
  await expect(page.locator(buildUp).locator('[data-feedback-state="confirmed"]')).toBeVisible();
  expect(await taggedKinds(page)).toEqual(["subPhase", "phase"]);
  for (const [key, label, revision] of [["1", "Positive", 1], ["2", "Development", 2]]) {
    await page.keyboard.press(key);
    await expect(page.locator(".video-analysis-notifications")).toContainText(`Clip marked ${label}.`);
    const saved = (await writes(page)).at(-1);
    expect(saved.action).toBe("save-clip");
    expect(saved.body.clip).toMatchObject({
      id: expect.any(String), expectedRevision: revision, startMs: 121000, endMs: 136000,
      subPhase: "Build Up", outcome: label, metadata: { clipKind: "subPhase" },
    });
    await expect(page.locator(`[data-video-analysis-seek="${saved.body.clip.id}"]`)).toHaveAttribute("title", new RegExp(`Outcome: ${label}`));
  }
  await page.keyboard.press("2");
  expect(await writes(page)).toHaveLength(3);
  expect(await taggedKinds(page)).toEqual(["subPhase", "phase"]);

  await page.evaluate(() => {
    const original = window.fetch;
    window.fetch = (url, ...args) => String(url).includes("action=save-clip")
      ? Promise.resolve(Response.json({ ok: false, reason: "Clip changed. Reload and try again." }, { status: 409 }))
      : original(url, ...args);
  });
  await page.keyboard.press("1");
  await expect(page.locator(".video-analysis-notifications")).toContainText("Clip changed. Reload and try again.");
  const clip = (await writes(page)).at(-1).body.clip;
  await expect(page.locator(`[data-video-analysis-seek="${clip.id}"]`)).toHaveAttribute("title", /Outcome: Development/);
});

test("failed tag save does not show success or leave an active button", async ({ page }) => {
  await openPlayer(page);
  await page.evaluate(() => {
    const original = window.fetch;
    let failNext = true;
    window.fetch = async (...args) => {
      if (!failNext || !String(args[0]).includes("action=save-tag")) return original(...args);
      failNext = false;
      return Response.json({ ok: false, error: "Save unavailable" }, { status: 503 });
    };
  });
  await page.locator(buildUp).click();
  await expect(page.locator(".video-analysis-notifications")).toContainText("Clip request failed (503)");
  await expect(page.locator(".video-analysis-notifications")).not.toContainText("tagged");
  await expect(page.locator(`${panel} .is-active, ${panel} .video-analysis-tag-feedback`)).toHaveCount(0);
  expect(await writes(page)).toHaveLength(0);
  expect(await taggedKinds(page)).toEqual([]);
  await page.locator(buildUp).click();
  await expectConfirmedThenNeutral(page, buildUp);
  expect(await taggedKinds(page)).toEqual(["subPhase", "phase"]);
});

test("duration coding stays active only until the recording is finished", async ({ page }) => {
  await openPlayer(page);
  await page.locator('[data-video-analysis-panel-mode="edit"]').click();
  await page.locator('[data-video-analysis-template-select-group="Sub-phase"]').click();
  await page.locator('[data-video-analysis-template-select-button="subPhase-build-up"]').click();
  await page.locator('select[data-video-analysis-button-field="subPhase-build-up:buttonBehavior"]').selectOption("toggle_duration");
  await page.locator('.video-analysis-template-close').click();
  await page.locator(buildUp).click();
  await expect(page.locator(buildUp)).toHaveClass(/is-active/);
  expect(await writes(page)).toHaveLength(0);
  await expect(page.locator(`${panel} .video-analysis-tag-feedback`)).toHaveCount(0);
  await page.locator(buildUp).click();
  await expectConfirmedThenNeutral(page, buildUp);
  expect(await writes(page)).toHaveLength(1);
  await expect(page.locator(`${panel} .is-active`)).toHaveCount(0);
});
