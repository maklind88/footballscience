import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/tactics-display", route => route.fulfill({
    contentType: "text/html", body: `<!doctype html>
      <style>.session-readonly-viewport { width:320px;height:180px }
      .session-visual-board { width:640px;height:360px }</style>
      <section id="coach"></section><section id="audience"></section>`,
  }));
  await page.goto("/tactics-display");
  await page.evaluate(async () => {
    const { bindDisplayTactics, applyAudienceTactics } = await import("/src/modules/presentation-mode/presentation-display-tactics.mjs");
    const { displayFragment } = await import("/src/modules/presentation-mode/presentation-display-fragment.mjs");
    window.connect = html => {
      window.packetLog = [];
      audience.replaceChildren(displayFragment(document, html));
      window.detach = bindDisplayTactics(coach, packet => {
        packetLog.push(packet);
        applyAudienceTactics(audience, structuredClone(packet));
      });
    };
  });
});

test("set pieces follow the current phase, marker motion and routes without replacing the pitch on each tick", async ({ page }) => {
  await page.evaluate(async () => {
    const { renderPresentationSetPieceBoard } = await import("/src/modules/presentation-mode/presentation-mode-set-pieces.mjs");
    const { renderSetPiecePlaybackFrame } = await import("/src/modules/set-pieces-room/playback-view.mjs");
    window.draw = id => renderPresentationSetPieceBoard({
      available: true, pitchView: "attacking-half",
      phases: [{ id, elements: [{ id, kind: "ball", x: 12, y: 36 }],
        drawings: [{ id: "run", type: "run", startX: 12, startY: 36, endX: 21, endY: 39 }] }],
    });
    coach.innerHTML = `<div class="presentation-set-piece-board">${draw("second")}</div>`;
    connect(`<div class="presentation-set-piece-board">${draw("first")}</div>`);
    window.original = audience.querySelector('[data-element-id="second"]');
    window.move = progress => renderSetPiecePlaybackFrame(coach, new Set(["run"]),
      new Map([["second", { kind: "ball", x: 21, y: 39, routeId: "run", localProgress: progress }]]));
    move(0.5);
  });
  const marker = page.locator('#audience [data-element-id="second"]');
  await expect(marker).toHaveAttribute("transform", "translate(21 39) rotate(90)");
  await expect(page.locator("#audience .is-playing")).toHaveCount(1);
  expect(await page.evaluate(() => original.isConnected && !packetLog.at(-1).pitch)).toBe(true);
  await page.evaluate(() => move(1));
  await expect(page.locator("#audience .is-playing")).toHaveCount(0);
  await page.evaluate(() => {
    coach.firstChild.innerHTML = draw("third").replace("<svg ", '<svg onload="window.unexpected=true" ');
  });
  await expect(page.locator('#audience [data-element-id="third"]')).toHaveCount(1);
  await expect(page.locator("#audience [onload]")).toHaveCount(0);
  await page.evaluate(() => { detach(); coach.firstChild.innerHTML = draw("fourth"); });
  await expect(page.locator('#audience [data-element-id="third"]')).toHaveCount(1);
});

test("exercise joins mid-playback, follows native keyframes, seeking, pause, and stop without publishing controls", async ({ page }) => {
  await page.evaluate(async () => {
    const { createReadonlyTacticalPlaybackController } = await import("/src/modules/session-planner/session-planner-readonly-playback-controller.mjs");
    const { renderReadonlyTacticalPlayback } = await import("/src/modules/session-planner/session-planner-readonly-playback-renderer.mjs");
    const block = { id: "session", tacticalFrames: [10, 50, 90].map(x => ({
      id: String(x), elements: [{ type: "player", id: "p", x, y: 100 - x }],
    })) };
    const visual = view => {
      const { x, y } = view.tacticalElements[0];
      return `<div class="session-visual-board">
        <svg class="session-tactical-svg-layer"><text>${x}</text></svg>
        <div class="session-tactical-html-layer"><span class="session-tactical-marker"
          data-session-tactical-element-id="p" style="left:${x}%;top:${y}%"></span></div></div>`;
    };
    const html = renderReadonlyTacticalPlayback(block, visual);
    coach.innerHTML = html;
    const player = createReadonlyTacticalPlaybackController({ win: window, getWorkspace: () => coach, renderVisual: visual });
    player.retain(block, "key");
    player.mount();
    window.seek = value => {
      const head = coach.querySelector("input");
      head.value = value;
      head.dispatchEvent(new Event("input", { bubbles: true }));
    };
    seek(0.25);
    connect(html);
    window.xy = () => {
      const style = audience.querySelector(".session-tactical-marker").style;
      return [parseFloat(style.left), parseFloat(style.top)];
    };
  });
  const coordinates = () => page.evaluate(() => xy());
  await expect(page.locator("#audience button, #audience input")).toHaveCount(0);
  expect(await coordinates()).toEqual([30, 70]);
  expect(await page.locator("#audience .session-readonly-viewport").evaluate(el => el.style.getPropertyValue("--readonly-board-scale"))).toBe("0.5");
  await page.evaluate(() => seek(0.375));
  await expect.poll(coordinates).toEqual([40, 60]);
  expect(await page.evaluate(() => Object.keys(packetLog.at(-1)))).toEqual(["points"]);
  await page.evaluate(() => seek(0.75));
  await expect.poll(coordinates).toEqual([70, 30]);
  await expect(page.locator("#audience svg text")).toHaveText("50");
  const play = page.locator('#coach [data-session-tactical-playback="play"]');
  await play.click();
  await expect.poll(async () => (await coordinates())[0]).toBeGreaterThan(70);
  await play.click();
  await page.locator('#coach [data-session-tactical-playback="stop"]').click();
  await expect.poll(coordinates).toEqual([10, 90]);
  await page.evaluate(() => { detach(); seek(0.75); });
  expect(await coordinates()).toEqual([10, 90]);
});

test("the separate audience document renders only the current revision's pitch and receives its live transforms", async ({ page, context }) => {
  const id = await page.evaluate(async () => {
    const { bindDisplayTactics } = await import("/src/modules/presentation-mode/presentation-display-tactics.mjs");
    const { renderPresentationSetPieceBody } = await import("/src/modules/presentation-mode/presentation-mode-set-pieces.mjs");
    const setPiece = {
      available: true, playTitle: "Corner", variantTitle: "Near post",
      phases: [{ id: "p", title: "Start", elements: [{ id: "ball", kind: "ball", x: 28, y: 42 }] }],
    };
    const body = renderPresentationSetPieceBody({ presenting: true }, { id: "set-piece", setPiece });
    coach.innerHTML = `<section class="presentation-slide presentation-slide-set-piece">
        <main class="presentation-slide-body">${body}</main></section>`;
    const id = crypto.randomUUID();
    window.channel = new BroadcastChannel("meeting-display-" + id);
    channel.onmessage = ({ data }) => {
      if (data.kind === "alive") window.receivedPing = true;
      if (data.kind !== "ready") return;
      channel.postMessage({ kind: "slide", revision: 2, payload: { html: coach.innerHTML, cursor: 0, styles: {} } });
      window.detach = bindDisplayTactics(coach, payload => channel.postMessage({ kind: "tactics", revision: 2, payload }));
    };
    return id;
  });
  const screen = await context.newPage();
  await screen.goto(`/src/modules/presentation-mode/presentation-audience.html#${id}`);
  const ball = screen.locator('[data-element-id="ball"]');
  await expect(ball).toBeVisible();
  await expect(screen.locator(".presentation-slide :is(select,button,input)")).toHaveCount(0);
  await page.evaluate(() => coach.querySelector("[data-element-id]").setAttribute("transform", "translate(42 42)"));
  await expect(ball).toHaveAttribute("transform", "translate(42 42)");
  await page.evaluate(() => {
    channel.postMessage({ kind: "tactics", revision: 1, payload: { transforms: ["translate(1 1)"], playing: [] } });
    channel.postMessage({ kind: "ping" });
  });
  await expect.poll(() => page.evaluate(() => window.receivedPing)).toBe(true);
  await expect(ball).toHaveAttribute("transform", "translate(42 42)");
  await page.evaluate(() => { detach(); channel.close(); });
});
