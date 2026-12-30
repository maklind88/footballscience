import { expect, test } from "@playwright/test";

const profile = { playerId: "p1", playerName: "Test Spelare" };
const frames = [20, 50, 80].map((x, index) => ({
  id: "step-" + (index + 1),
  label: "Frame " + (index + 1),
  elements: [
    { id: "runner", type: "blue-player", x, y: 55 },
    { id: "ball", type: "ball", x: x + 4, y: 51 },
  ],
}));
const exercise = {
  id: "exercise-1", playerId: profile.playerId, title: "Drive diagonally", status: "active", rowVersion: 1,
  boardState: {
    tacticalPitchMode: "full", tacticalFrames: frames,
    tacticalActiveFrameId: frames[2].id, tacticalElements: frames[2].elements,
  },
};

async function openBoard(page) {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/__idp-timeline", route => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html><head>
      <link rel="stylesheet" href="/styles.css">
      <link rel="stylesheet" href="/session-planner-overrides.css">
      <link rel="stylesheet" href="/src/modules/session-planner/session-planner-tacticalboard.css">
      <link rel="stylesheet" href="/src/modules/idp/idp.css">
    </head><body><main id="idpWorkspace"></main></body></html>`,
  }));
  await page.route("**/api/idp**", route => {
    const req = route.request();
    const action = new URL(req.url()).searchParams.get("action");
    if (req.method() !== "GET") {
      errors.push("Unexpected write before Save exercise");
      return route.fulfill({ status: 400, json: { ok: false } });
    }
    if (action === "dashboard") return route.fulfill({ json: { players: [{ profile }] } });
    return route.fulfill({ json: { profile, interventions: [exercise] } });
  });
  await page.goto("/__idp-timeline");
  await page.evaluate(async () => {
    const idp = await import("/src/modules/idp/index.mjs");
    const root = document.getElementById("idpWorkspace");
    root.addEventListener("click", idp.handleClick);
    root.addEventListener("input", idp.handleInput);
    root.addEventListener("change", idp.handleChange);
    idp.render({ ui: { idpWorkspace: root }, win: window, canEdit: () => true });
  });
  await page.locator('[data-idp-player="p1"]').click();
  await page.locator('.idp-profile-menu [data-idp-profile-view="player-board"]').click();
  await page.locator(".idp-player-board-actions").getByRole("button", { name: "Edit", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "IDP Player Board", exact: true });
  const bar = modal.getByRole("group", { name: "Exercise animation" });
  await expect(bar).toBeVisible();
  return {
    modal, bar, errors, buttons: bar.locator("[data-session-tactical-frame]"),
    slider: bar.locator("[data-session-tactical-playhead]"),
    play: bar.locator('[data-session-tactical-playback="play"]'),
    source: modal.locator(".session-visual-board-editor"),
    preview: modal.locator(".session-tactical-playback-surface"),
  };
}

function runnerX(board) {
  return board.locator('[data-session-tactical-element-id="runner"]').evaluate(node => {
    const field = node.closest(".session-visual-board-surface").getBoundingClientRect();
    const rect = node.getBoundingClientRect();
    return (rect.x + rect.width / 2 - field.x) / field.width * 100;
  });
}

async function checkBounds(bar) {
  await expect(bar).toBeInViewport({ ratio: .99 });
  const overflow = await bar.evaluate(strip => {
    const rect = strip.getBoundingClientRect();
    return [...strip.querySelectorAll("input,select,button,output")].filter(control => {
      const box = control.getBoundingClientRect();
      return box.width > 1 && box.height > 1 && (box.left < rect.left - 1 || box.right > rect.right + 1
        || box.top < rect.top - 1 || box.bottom > rect.bottom + 1);
    }).map(control => control.getAttribute("aria-label") || control.textContent);
  });
  expect(overflow).toEqual([]);
}

test("IDP zoom positions a compact portrait drill without changing the drawing coordinates", async ({ page }) => {
  await page.setViewportSize({ width: 1470, height: 767 });
  const { modal, source, errors } = await openBoard(page);
  const field = source.locator("[data-session-tactical-canvas]");
  const zoom = modal.getByRole("group", { name: "Pitch zoom" });
  const runner = source.locator('[data-session-tactical-element-id="runner"]');
  await expect(zoom.locator("output")).toHaveText("200%");
  await expect(runner).toBeInViewport({ ratio: .99 });
  const enlarged = await field.boundingBox();
  expect(enlarged.width).toBeGreaterThan(640);
  await zoom.getByRole("button", { name: "Fit whole pitch" }).click();
  await expect(field).toBeInViewport({ ratio: .99 });
  const fitted = await field.boundingBox();
  expect(enlarged.width / fitted.width).toBeCloseTo(2, 1);
  await zoom.getByRole("button", { name: "Zoom in" }).click();
  await expect(zoom.locator("output")).toHaveText("125%");
  await modal.locator('[data-session-tactical-tool="cone"]').click();
  const pitch = await field.boundingBox();
  await page.mouse.dblclick(pitch.x + pitch.width * .35, pitch.y + pitch.height * .4);
  const cone = source.locator(".session-tactical-cone");
  await expect(cone).toBeVisible();
  await zoom.getByRole("button", { name: "Zoom out" }).click();
  const mark = await cone.boundingBox();
  expect((mark.x + mark.width / 2 - fitted.x) / fitted.width).toBeCloseTo(.35, 2);
  expect((mark.y + mark.height / 2 - fitted.y) / fitted.height).toBeCloseTo(.4, 2);
  const snap = modal.locator("[data-idp-board-snap]");
  await snap.click();
  await expect(snap).toHaveAttribute("aria-pressed", "true");
  await modal.locator('[data-session-tactical-tool="red-player"]').click();
  await page.mouse.dblclick(fitted.x + fitted.width * .591, fitted.y + fitted.height * .491);
  const player = await source.locator(".session-tactical-red-player").boundingBox();
  expect((player.x + player.width / 2 - fitted.x) / fitted.width).toBeCloseTo(.60, 2);
  expect((player.y + player.height / 2 - fitted.y) / fitted.height).toBeCloseTo(.50, 2);
  await expect.poll(() => runnerX(source)).toBeCloseTo(80, 1);
  expect(errors).toEqual([]);
});

for (const [width, height] of [[1470, 767], [390, 844]]) {
  test(`IDP editor syncs the playhead with the edited frame and returns to it after playback at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    const { bar, buttons, slider, play, preview, source, errors } = await openBoard(page);
    const speed = bar.locator("[data-session-tactical-playback-speed]");
    const jump = bar.locator("[data-session-tactical-frame-select]");
    const loop = bar.locator('[data-session-tactical-playback="loop"]');
    const stop = bar.locator('[data-session-tactical-playback="stop"]');
    await expect(buttons).toHaveCount(3);
    await expect(slider).toHaveValue("1");
    await checkBounds(bar);
    expect((await bar.boundingBox()).height).toBeLessThan(width < 860 ? 92 : 60);
    await page.screenshot({ path: testInfo.outputPath("timeline.png") });
    for (const [index, position] of [[0, "0"], [1, "0.5"], [2, "1"]]) {
      if (index === 1) await jump.selectOption(frames[index].id);
      else await buttons.nth(index).click();
      await expect(buttons.nth(index)).toHaveAttribute("aria-pressed", "true");
      await expect(jump).toHaveValue(frames[index].id);
      await expect(slider).toHaveValue(position);
      await expect.poll(() => runnerX(source)).toBeCloseTo(frames[index].elements[0].x, 1);
    }

    const original = await source.elementHandle();
    const pitch = await source.locator(".session-pitch-diagram").boundingBox();
    await speed.selectOption("0.5");
    await play.click();
    await expect(play).toHaveAccessibleName("Pause");
    await expect(preview).toBeVisible();
    const playbackPitch = await preview.locator(".session-pitch-diagram").boundingBox();
    for (const key of ["x", "y", "width", "height"]) expect(Math.abs(playbackPitch[key] - pitch[key])).toBeLessThan(2);
    await expect(preview.locator('[data-session-tactical-element-id="runner"]')).toBeInViewport();
    await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(0);
    await play.click();
    await expect(play).toHaveAccessibleName("Play");
    await slider.fill("0.25");
    await expect.poll(() => runnerX(preview)).toBeCloseTo(35, 1);
    await checkBounds(bar);
    await page.screenshot({ path: testInfo.outputPath("timeline-preview.png") });
    await expect(buttons.first()).toHaveAttribute("aria-pressed", "true");
    await bar.locator('[data-session-tactical-playback="restart"]').click();
    await expect(slider).toHaveValue("0");
    await expect.poll(() => runnerX(preview)).toBeCloseTo(20, 1);

    await speed.selectOption("2");
    await loop.click();
    await expect(loop).toHaveAttribute("aria-pressed", "true");
    await slider.fill("0.95");
    await play.click();
    await expect.poll(async () => Number(await slider.inputValue())).toBeLessThan(.8);
    await expect(play).toHaveAccessibleName("Pause");
    await stop.click();
    await expect(preview).toHaveCount(0);
    await expect(slider).toHaveValue("1");
    await expect(buttons.last()).toHaveAttribute("aria-pressed", "true");
    expect(await original.evaluate(node => node.isConnected)).toBe(true);
    expect(await source.locator(".session-pitch-diagram").boundingBox()).toEqual(pitch);
    await expect.poll(() => runnerX(source)).toBeCloseTo(80, 1);
    await expect(speed).toHaveValue("2");
    await loop.click();
    await speed.selectOption("0.5");
    await buttons.nth(1).click();
    await play.click();
    expect(Number(await slider.inputValue())).toBeGreaterThanOrEqual(.5);
    await slider.press("Escape");
    await expect(preview).toHaveCount(0);
    await expect(slider).toHaveValue("0.5");
    await expect.poll(() => runnerX(source)).toBeCloseTo(50, 1);
    expect(errors).toEqual([]);
  });

  test(`IDP editor copies a frame, confirms destructive actions and keeps frame one at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const { modal, bar, buttons, slider, play, source, errors } = await openBoard(page);
    const add = bar.locator("[data-session-add-tactical-frame]");
    const options = bar.getByRole("button", { name: "Frame options", exact: true });
    const remove = bar.locator("[data-session-delete-tactical-frame]");
    const reset = bar.locator("[data-session-reset-tactical-animation]");
    const dialog = page.locator(".platform-confirm-dialog");
    await add.click();
    await expect(buttons).toHaveCount(4);
    await expect(buttons.last()).toHaveAttribute("aria-pressed", "true");
    await expect(slider).toHaveValue("1");
    await expect.poll(() => runnerX(source)).toBeCloseTo(80, 1);
    await options.click();
    await remove.click();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(buttons).toHaveCount(4);
    await options.click();
    await remove.click();
    await dialog.locator("[data-platform-confirm-ok]").click();
    await expect(dialog).toHaveCount(0);
    await expect(buttons).toHaveCount(3);
    await expect(slider).toHaveValue("1");
    for (let count = 4; count <= 8; count++) {
      await add.click();
      await expect(buttons).toHaveCount(count);
    }
    await expect(add).toBeDisabled();
    await expect(buttons.last()).toBeInViewport({ ratio: .95 });
    await options.click();
    await reset.click();
    await dialog.locator("[data-platform-confirm-ok]").click();
    await expect(dialog).toHaveCount(0);
    await expect(buttons).toHaveCount(1);
    await expect.poll(() => runnerX(source)).toBeCloseTo(20, 1);
    await expect(play).toBeDisabled();
    await expect(slider).toHaveValue("0");
    await expect(slider).toBeDisabled();
    await expect(add).toBeEnabled();
    await modal.locator("[data-session-undo-board]").click();
    await expect(buttons).toHaveCount(8);
    await expect(slider).toHaveValue("1");
    await expect.poll(() => runnerX(source)).toBeCloseTo(80, 1);
    expect(errors).toEqual([]);
  });
}
