import { expect, test } from "@playwright/test";

async function expectUprightPitch(pitch) {
  await expect(pitch).toHaveClass(/\bsession-pitch-diagram-mode-full\b/);
  const top = pitch.locator(".session-pitch-goal-top");
  const bottom = pitch.locator(".session-pitch-goal-bottom");
  await expect(top).toBeVisible();
  await expect(bottom).toBeVisible();
  const topBox = await top.boundingBox();
  const bottomBox = await bottom.boundingBox();
  expect(topBox.x + topBox.width / 2).toBeCloseTo(bottomBox.x + bottomBox.width / 2);
  expect(topBox.y + topBox.height).toBeLessThan(bottomBox.y);
}

for (const { width, height } of [
  { width: 1418, height: 763 },
  { width: 1024, height: 600 },
  { width: 390, height: 850 },
]) {
  test(`IDP toolbox, material, drawing and history at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    const profile = { playerId: "p1", playerName: width === 1024 ? "Ashley Alexandra Sanchez Rodriguez" : "Ashley Sanchez" };
    const interventions = [];
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/__idp-tools", (route) => route.fulfill({ contentType: "text/html", body: '<html><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/session-planner-overrides.css"><link rel="stylesheet" href="/src/modules/session-planner/session-planner-tacticalboard.css"><link rel="stylesheet" href="/src/modules/idp/idp.css"></head><body><main id="idpWorkspace"></main></body></html>' }));
    await page.route("**/api/idp**", (route) => {
      const req = route.request();
      if (req.method() === "POST") {
        const body = req.postDataJSON();
        expect(body.action).toBe("create-intervention");
        const intervention = { ...body.intervention, id: "exercise-1", rowVersion: 1 };
        interventions.push(intervention);
        return route.fulfill({ json: { intervention } });
      }
      const dashboard = new URL(req.url()).searchParams.get("action") === "dashboard";
      return route.fulfill({ json: dashboard ? { players: [{ profile }] } : { profile, interventions } });
    });
    await page.goto("/__idp-tools");
    await page.evaluate(async () => {
      const idp = await import("/src/modules/idp/index.mjs");
      const root = document.getElementById("idpWorkspace");
      for (const [event, handler] of [["click", idp.handleClick], ["input", idp.handleInput], ["change", idp.handleChange], ["submit", idp.handleSubmit]]) root.addEventListener(event, handler);
      idp.render({ ui: { idpWorkspace: root }, win: window, canEdit: () => true });
    });
    await page.locator('[data-idp-player="p1"]').click();
    await page.locator('.idp-profile-menu [data-idp-profile-view="player-board"]').click();
    await expectUprightPitch(page.locator(".idp-player-board-pitch-preview .session-pitch-diagram"));
    await page.locator("[data-idp-board-new]").click();
    const modal = page.getByRole("dialog", { name: "IDP Player Board", exact: true });
    const canvas = modal.locator("[data-session-tactical-canvas]");
    await expect(modal).toBeVisible();
    const pitchView = modal.locator("[data-session-tactical-pitch-mode]");
    await expect(pitchView).toBeVisible();
    await expect(pitchView).toHaveValue("full");
    await expectUprightPitch(canvas.locator(".session-pitch-diagram"));
    const settingsMenu = modal.locator("details.idp-board-settings-menu");
    const settingsToggle = settingsMenu.locator(":scope > summary");
    const widthSetting = settingsMenu.locator("label:has([data-session-tactical-width])");
    await expect(settingsToggle).toHaveText("Tool settings");
    if (width === 390) {
      const commandButtons = await modal.getByRole("group", { name: "Board commands" }).boundingBox();
      const pitchSelector = await pitchView.boundingBox();
      expect(commandButtons.x + commandButtons.width).toBeLessThan(pitchSelector.x);
    }
    await expect(settingsMenu).toHaveJSProperty("open", false);
    await settingsToggle.click();
    await expect(settingsMenu.locator("[data-session-tactical-color]")).toBeVisible();
    await expect(widthSetting).toBeHidden();
    await settingsToggle.click();
    for (const [mode, ratio] of [["full", 65 / 105], ["full-wide", 105 / 65]]) {
      await pitchView.selectOption(mode);
      const fit = await canvas.evaluate((surface) => {
        const pitch = surface.getBoundingClientRect();
        const stage = surface.closest("[data-session-tactical-canvas-wrap]").getBoundingClientRect();
        const modal = surface.closest(".idp-board-editor");
        const toolbar = modal.querySelector(".session-tacticalboard-toolbox").getBoundingClientRect();
        return {
          ratio: pitch.width / pitch.height,
          width: pitch.width,
          height: pitch.height,
          pitchTop: pitch.top,
          toolbarBottom: toolbar.bottom,
          toolbarRight: toolbar.right,
          toolbarTop: toolbar.top,
          stageLeft: stage.left,
          stageTop: stage.top,
          stageMidpoint: stage.left + stage.width / 2,
          pitchMidpoint: pitch.left + pitch.width / 2,
          stageWidth: stage.width,
          modalWidth: modal.getBoundingClientRect().width,
          fitsStage: pitch.left >= stage.left - 1 && pitch.right <= stage.right + 1
            && pitch.top >= stage.top - 1 && pitch.bottom <= stage.bottom + 1,
        };
      });
      expect(fit.ratio).toBeCloseTo(ratio, 1);
      expect(fit.fitsStage).toBe(true);
      if (width === 390) {
        expect(fit.toolbarBottom).toBeLessThanOrEqual(fit.pitchTop + 1);
        expect(fit.stageWidth).toBeGreaterThan(fit.modalWidth * .9);
        if (mode === "full-wide") expect(fit.width).toBeGreaterThan(fit.modalWidth * .8);
      } else {
        expect(fit.stageLeft).toBeGreaterThan(fit.toolbarRight);
        expect(fit.stageTop).toBeCloseTo(fit.toolbarTop, 0);
        expect(fit.pitchMidpoint).toBeCloseTo(fit.stageMidpoint, 0);
        expect(fit.modalWidth).toBeGreaterThan(width * .75);
        if (mode === "full") expect(fit.height).toBeGreaterThan(height * (width === 1418 ? .78 : .72));
      }
    }
    await modal.getByRole("tab", { name: "Players", exact: true }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(modal.getByRole("tab", { name: "Equipment", exact: true })).toBeFocused();
    await expect(modal.getByRole("tab", { name: "Equipment", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(modal.getByRole("tabpanel", { name: "Equipment", exact: true }).getByRole("button", { name: "Mini goal", exact: true })).toBeVisible();
    await modal.locator("[data-idp-board-title]").fill("Material and movements");
    let count = 0;
    const place = async (tool, group) => {
      await modal.getByRole("tab", { name: group, exact: true }).click();
      const button = modal.locator(`[data-session-tactical-tool="${tool}"]`);
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true");
      if (group === "Equipment") {
        await expect(button.locator(`[data-idp-equipment-icon="${tool}"]`)).toBeVisible();
      }
      await canvas.scrollIntoViewIfNeeded();
      const box = await canvas.boundingBox();
      await canvas.dblclick({ position: { x: box.width * (.15 + (count % 4) * .2), y: box.height * (.15 + Math.floor(count / 4) * .2) } });
      count++;
      await expect(modal.locator("[data-idp-board-rendered-object-count]")).toHaveAttribute("data-idp-board-rendered-object-count", String(count));
      if (group === "Equipment") {
        await expect(canvas.locator(`.session-tactical-marker [data-idp-equipment-icon="${tool}"]`)).toBeVisible();
      }
      await expect(widthSetting).toHaveJSProperty("hidden", true);
    };
    for (const tool of ["blue-player", "red-player", "neutral-player", "ball", "coach"]) await place(tool, "Players");
    for (const tool of ["cone", "mini-goal", "big-goal", "mannequin", "pole", "gate"]) await place(tool, "Equipment");
    await modal.locator("[data-session-delete-tactical-selected]").click();
    await expect(modal.locator("[data-idp-board-rendered-object-count]")).toHaveAttribute("data-idp-board-rendered-object-count", "10");
    await modal.locator("[data-session-undo-board]").click();
    await expect(modal.locator("[data-idp-board-rendered-object-count]")).toHaveAttribute("data-idp-board-rendered-object-count", "11");
    await modal.getByRole("tab", { name: "Draw", exact: true }).click();
    for (const tool of ["arrow", "pass", "run", "line", "dashed-line", "curve", "freehand", "zone", "dashed-zone", "ellipse"]) {
      await modal.locator(`[data-session-tactical-tool="${tool}"]`).click();
      await expect(widthSetting).toHaveJSProperty("hidden", false);
      if (tool === "arrow") {
        await settingsToggle.click();
        await expect(modal.locator("[data-session-tactical-width]")).toBeVisible();
        await settingsToggle.click();
      }
      await canvas.scrollIntoViewIfNeeded();
      const box = await canvas.boundingBox();
      await page.mouse.move(box.x + box.width * .15, box.y + box.height * .85);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * .6, box.y + box.height * .92, { steps: 8 });
      await page.mouse.up();
      count++;
      await expect(modal.locator("[data-idp-board-rendered-object-count]")).toHaveAttribute("data-idp-board-rendered-object-count", String(count));
      await modal.locator("[data-session-delete-tactical-selected]").click();
      count--;
      await expect(modal.locator("[data-idp-board-rendered-object-count]")).toHaveAttribute("data-idp-board-rendered-object-count", String(count));
    }
    await modal.locator('[data-session-tactical-tool="text"]').click();
    page.once("dialog", (dialog) => dialog.accept("Scan first"));
    await canvas.scrollIntoViewIfNeeded();
    const textBox = await canvas.boundingBox();
    await canvas.dblclick({ position: { x: textBox.width * .5, y: textBox.height * .8 } });
    await expect(modal.locator(".session-tactical-text")).toHaveText("Scan first");
    await modal.locator('[data-session-tactical-tool="remove"]').click();
    await modal.locator(".session-tactical-text").click();
    await expect(modal.locator(".session-tactical-text")).toHaveCount(0);
    await modal.locator("[data-idp-board-select-tool]").click();
    const player = modal.locator(".session-tactical-blue-player");
    await player.click();
    await settingsToggle.click();
    await expect(modal.locator("[data-idp-board-player-number]")).toBeVisible();
    await modal.locator("[data-idp-board-player-number]").fill("14");
    await modal.locator("[data-idp-board-player-number]").press("Tab");
    await expect(player).toContainText("14");
    await settingsToggle.click();
    await canvas.scrollIntoViewIfNeeded();
    const before = await player.boundingBox();
    await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
    await page.mouse.down();
    await page.mouse.move(before.x + before.width / 2 + 20, before.y + before.height / 2 + 15, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await player.boundingBox()).x).toBeGreaterThan(before.x + 5);
    await modal.getByRole("tab", { name: "Equipment", exact: true }).click();
    await modal.locator(".session-tacticalboard-toolbox").scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`toolbox-final-${width}.png`) });
    await page.evaluate(() => document.body.classList.add("is-dark-mode"));
    await expect(modal.locator('[data-session-tactical-tool="cone"]')).toHaveCSS("background-color", "rgb(36, 43, 40)");
    await page.screenshot({ path: testInfo.outputPath(`toolbox-dark-${width}.png`) });
    await pitchView.selectOption("full");
    await modal.locator("[data-idp-board-save]").click();
    await expect(page.locator('[data-idp-board-select="exercise-1"]')).toContainText("Material and movements");
    expect(interventions[0].boardState.tacticalElements).toHaveLength(11);
    expect(interventions[0].boardState.tacticalPitchMode).toBe("full");
    const cone = interventions[0].boardState.tacticalElements.find((item) => item.type === "cone");
    expect(cone.x).toBeCloseTo(35, 0);
    expect(cone.y).toBeCloseTo(35, 0);
    expect(interventions[0].focusId).toBe("");
    await page.locator("[data-idp-board-open]").click();
    await expect(pitchView).toHaveValue("full");
    await expect(page.locator(".session-tactical-cone").last()).toBeVisible();
    const timeline = modal.getByRole("group", { name: "Exercise animation" });
    const nextFrame = timeline.getByRole("button", { name: "Next frame", exact: true });
    for (let frame = 2; frame <= 8; frame++) await nextFrame.click();
    await modal.getByRole("button", { name: "Close tacticalboard" }).click();
    await page.locator("[data-idp-board-open]").click();
    await expect(timeline.locator("output")).toHaveText("Frame 8 / 8");
    for (const control of [
      modal.getByRole("textbox", { name: "Exercise name" }),
      modal.getByRole("button", { name: "Delete exercise" }),
      modal.getByRole("button", { name: "Save exercise" }),
      modal.getByRole("button", { name: "Close tacticalboard" }),
      timeline.getByRole("slider", { name: "Animation position" }),
      timeline.getByRole("combobox", { name: "Go to frame" }),
      nextFrame,
      timeline.getByRole("button", { name: "Reset animation" }),
    ]) {
      await expect(control).toBeInViewport({ ratio: 1 });
    }
    const frames = timeline.getByRole("group", { name: "Frames", exact: true });
    await expect(frames.getByRole("button")).toHaveCount(8);
    await expect(frames.getByRole("button", { name: "Frame 8", exact: true })).toBeInViewport({ ratio: .98 });
    if (width === 1418) {
      await expect(frames.getByRole("button", { name: "Frame 1", exact: true })).toBeInViewport({ ratio: 1 });
    }
    expect(await timeline.evaluate((bar) => bar.scrollWidth - bar.clientWidth)).toBeLessThanOrEqual(1);
    expect(await modal.evaluate((dialog) => dialog.scrollWidth - dialog.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath(`toolbox-timeline-${width}.png`) });
    expect(errors).toEqual([]);
  });
}
