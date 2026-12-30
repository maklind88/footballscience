import { expect, test } from "@playwright/test";

async function expectPitchGoals(pitch, mode, ends, landscape = false) {
  await expect(pitch).toHaveClass(new RegExp(`\\bsession-pitch-diagram-mode-${mode}\\b`));
  await expect(pitch.locator(".session-pitch-goal-photo:visible")).toHaveCount(ends.length);
  const board = await pitch.evaluate((node) => node.closest(".session-visual-board").getBoundingClientRect().toJSON());
  const field = await pitch.boundingBox();
  for (const end of ends) {
    const box = await pitch.locator(`.session-pitch-goal-${end}`).boundingBox();
    const mouthSpan = landscape ? box.height : box.width;
    const photoDepth = landscape ? box.width : box.height;
    const fieldSpan = landscape ? field.height : field.width;
    const middle = landscape ? box.y + box.height / 2 : box.x + box.width / 2;
    const fieldMiddle = landscape ? field.y + field.height / 2 : field.x + field.width / 2;
    const after = end === "bottom";
    const postBase = (landscape ? box.x : box.y) + photoDepth * (after ? .12 : .88);
    const goalLine = landscape ? field.x + (after ? field.width : 0) : field.y + (after ? field.height : 0);
    expect(mouthSpan / photoDepth).toBeCloseTo(960 / 575, 2);
    expect(mouthSpan / fieldSpan).toBeCloseTo(.151, 2);
    expect(Math.abs(middle - fieldMiddle)).toBeLessThan(1);
    expect(Math.abs(postBase - goalLine)).toBeLessThan(3);
    expect(box.x).toBeGreaterThanOrEqual(board.left);
    expect(box.y).toBeGreaterThanOrEqual(board.top);
    expect(box.x + box.width).toBeLessThanOrEqual(board.right);
    expect(box.y + box.height).toBeLessThanOrEqual(board.bottom);
  }
}

for (const { width, height } of [
  { width: 1418, height: 763 },
  { width: 1024, height: 600 },
  { width: 390, height: 850 },
]) {
  const mobile = width < 860;

  async function openBlankBoard(page) {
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
    await expectPitchGoals(page.locator(".idp-player-board-pitch-preview .session-pitch-diagram"), "full", ["top", "bottom"]);
    await page.locator("[data-idp-board-new]").click();
    await page.getByRole("button", { name: "Start from scratch", exact: true }).click();
    const modal = page.getByRole("dialog", { name: "IDP Player Board", exact: true });
    const canvas = modal.locator("[data-session-tactical-canvas]");
    await expect(modal).toBeVisible();
    const pitchView = modal.locator("[data-session-tactical-pitch-mode]");
    await expect(pitchView).toBeVisible();
    await expect(pitchView).toHaveValue(mobile ? "full" : "full-wide");
    const settingsMenu = modal.locator("details.idp-board-settings-menu");
    const settingsToggle = settingsMenu.locator(":scope > summary");
    return { modal, canvas, pitchView, settingsMenu, settingsToggle, interventions, errors };
  }

  test(`IDP toolbox, material, drawing and history at ${width}px`, async ({ page }, testInfo) => {
    const { modal, canvas, pitchView, settingsMenu, settingsToggle, interventions, errors } = await openBlankBoard(page);
    const widthSetting = settingsMenu.locator("label:has([data-session-tactical-width])");
    await expect(settingsToggle).toHaveText("Tool settings");
    if (mobile) {
      const commandButtons = await modal.getByRole("group", { name: "Board commands" }).boundingBox();
      const pitchSelector = await pitchView.boundingBox();
      expect(commandButtons.x + commandButtons.width).toBeLessThan(pitchSelector.x);
    } else {
      await expect(modal.getByRole("tab")).toHaveCount(0);
      for (const group of ["players", "equipment", "draw"]) {
        await expect(modal.locator(`[data-idp-board-tool-panel="${group}"]`)).toBeVisible();
      }
      await page.screenshot({ path: testInfo.outputPath(`toolbox-wide-${width}.png`) });
      if (height > 720) {
        await page.setViewportSize({ width: 1280, height: 720 });
        await expect(modal.locator(".idp-drawing-hint")).toBeInViewport({ ratio: 1 });
        await expect(modal.locator("[data-idp-board-snap]")).toBeInViewport({ ratio: 1 });
        await page.setViewportSize({ width, height });
      }
    }
    await expect(settingsMenu).toHaveJSProperty("open", false);
    await settingsToggle.click();
    await expect(settingsMenu.locator("[data-session-tactical-color]")).toBeVisible();
    await expect(widthSetting).toBeHidden();
    await settingsToggle.click();
    for (const [mode, ratio, ends] of [
      ["full", 65 / 105, ["top", "bottom"]],
      ["full-wide", 105 / 65, ["top", "bottom"]],
      ["attacking-half", 65 / 52.5, ["top"]],
      ["defending-half", 65 / 52.5, ["bottom"]],
      ["goalkeeper", 65 / 33, ["top"]],
    ]) {
      await pitchView.selectOption(mode);
      await expectPitchGoals(canvas.locator(".session-pitch-diagram"), mode, ends, mode === "full-wide");
      const fit = await canvas.evaluate((surface) => {
        const pitch = surface.getBoundingClientRect();
        const board = surface.closest(".session-visual-board").getBoundingClientRect();
        const stage = surface.closest("[data-session-tactical-canvas-wrap]").getBoundingClientRect();
        const modal = surface.closest(".idp-board-editor");
        const toolbar = modal.querySelector(".session-tacticalboard-toolbox").getBoundingClientRect();
        return {
          ratio: pitch.width / pitch.height,
          width: pitch.width,
          boardHeight: board.height,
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
      if (mobile) {
        expect(fit.toolbarBottom).toBeLessThanOrEqual(fit.pitchTop + 1);
        expect(fit.stageWidth).toBeGreaterThan(fit.modalWidth * .9);
        if (mode === "full-wide") expect(fit.width).toBeGreaterThan(fit.modalWidth * .8);
      } else {
        expect(fit.stageLeft).toBeGreaterThan(fit.toolbarRight);
        expect(fit.stageTop).toBeCloseTo(fit.toolbarTop, 0);
        expect(fit.pitchMidpoint).toBeCloseTo(fit.stageMidpoint, 0);
        expect(fit.modalWidth).toBeGreaterThan(width * .75);
        if (mode === "full-wide") expect(fit.width).toBeGreaterThan(width * (width === 1418 ? .60 : .56));
        if (mode === "full") expect(fit.boardHeight).toBeGreaterThan(height * (width === 1418 ? .78 : .72));
      }
    }
    await page.screenshot({ path: testInfo.outputPath(`goalkeeper-box-${width}.png`) });
    await pitchView.selectOption("full-wide");
    if (mobile) {
      await modal.getByRole("tab", { name: "Players", exact: true }).focus();
      await page.keyboard.press("ArrowRight");
      await expect(modal.getByRole("tab", { name: "Equipment", exact: true })).toBeFocused();
      await expect(modal.getByRole("tab", { name: "Equipment", exact: true })).toHaveAttribute("aria-selected", "true");
    }
    await expect(modal.locator('[data-idp-board-tool-panel="equipment"]').getByRole("button", { name: "Mini goal", exact: true })).toBeVisible();
    await modal.locator("[data-idp-board-title]").fill("Material and movements");
    let count = 0;
    const place = async (tool, group) => {
      if (mobile) await modal.getByRole("tab", { name: group, exact: true }).click();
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
    if (mobile) await modal.getByRole("tab", { name: "Draw", exact: true }).click();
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
    if (mobile) await modal.getByRole("tab", { name: "Equipment", exact: true }).click();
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
    await expect(timeline.locator("output")).toHaveText("Frame 8 / 8");
    await expect(timeline.getByRole("slider", { name: "Animation position" })).toHaveValue("1");
    await expect(nextFrame).toBeDisabled();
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
      timeline.getByRole("button", { name: "Frame options" }),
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
    const options = timeline.getByRole("button", { name: "Frame options" });
    await options.click();
    await expect(timeline.getByRole("button", { name: "Reset animation" })).toBeInViewport({ ratio: 1 });
    await options.press("Escape");
    await expect(timeline.getByRole("button", { name: "Reset animation" })).toBeHidden();
    expect(errors).toEqual([]);
  });

  test(`IDP saves movement presets and applies the pen settings before drawing at ${width}px`, async ({ page }, testInfo) => {
    const { modal, canvas, settingsMenu, settingsToggle, interventions, errors } = await openBlankBoard(page);
    await modal.locator("[data-idp-board-title]").fill("Movement patterns");
    if (mobile) await modal.getByRole("tab", { name: "Draw", exact: true }).click();
    const draw = modal.locator('[data-idp-board-tool-panel="draw"]');
    // All presets must round-trip through IDP's existing arrow, curve and line types.
    const presets = [
      ["dribble", { type: "arrow", label: "Dribble arrow" }],
      ["shot", { type: "arrow", label: "Shot arrow" }],
      ["lofted", { type: "curve", label: "Lofted pass", lineStyle: "dashed" }],
      ["cross", { type: "curve", label: "Cross" }],
      ["measure", { type: "line", label: "Distance measure" }],
      ["line", { type: "line", color: "#f97316", lineWidth: 2.25, lineStyle: "dotted" }],
    ];
    for (const [index, [tool]] of presets.entries()) {
      const button = draw.locator(`[data-session-tactical-tool="${tool}"]`);
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true");
      if (tool === "line") {
        await settingsToggle.click();
        await settingsMenu.locator('[data-session-tactical-color-choice="#f97316"]').click();
        await settingsMenu.locator("[data-session-tactical-width]").fill("2.25");
        await settingsMenu.locator("[data-session-tactical-style]").selectOption("dotted");
        await settingsToggle.click();
      }
      const box = await canvas.boundingBox();
      const y = box.y + box.height * (.11 + index * .15);
      await page.mouse.move(box.x + box.width * .2, y);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * .7, y, { steps: 5 });
      await page.mouse.up();
      await expect(modal.locator("[data-idp-board-rendered-object-count]")).toHaveAttribute("data-idp-board-rendered-object-count", String(index + 1));
    }
    await page.screenshot({ path: testInfo.outputPath(`toolbox-movements-${width}.png`) });
    await modal.locator("[data-idp-board-save]").click();
    await expect(page.locator('[data-idp-board-select="exercise-1"]')).toContainText("Movement patterns");
    const { tacticalElements, tacticalFrames, tacticalPitchMode } = interventions[0].boardState;
    expect(tacticalPitchMode).toBe(mobile ? "full" : "full-wide");
    expect(tacticalElements).toMatchObject(presets.map(([, expected]) => expected));
    expect(tacticalFrames[0].elements).toEqual(tacticalElements);
    await page.locator("[data-idp-board-open]").click();
    await expect(canvas.locator(".session-tactical-measurement.is-distance")).toBeVisible();
    expect(errors).toEqual([]);
  });
}
