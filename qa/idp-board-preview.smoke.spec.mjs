import { expect, test } from "@playwright/test";

const profile = { playerId: "p1", playerName: "Player One" };
const markers = [
  { id: "attacker", type: "blue-player", x: 20, y: 40 },
  { id: "defender", type: "red-player", x: 70, y: 45 },
  { id: "ball", type: "ball", x: 25, y: 45 },
];
const start = { id: "start", label: "Start", elements: markers };
const finish = { id: "finish", label: "Finish", elements: markers.map((item) => ({ ...item, x: item.x + 20 })) };
const interventions = [
  {
    id: "exercise-1v1", playerId: profile.playerId, title: "1v1", status: "active", rowVersion: 1,
    boardState: {
      tacticalPitchMode: "full-wide",
      tacticalFrames: [start, finish],
      tacticalActiveFrameId: finish.id,
      tacticalElements: finish.elements,
    },
  },
  {
    id: "exercise-static", playerId: profile.playerId, title: "Static setup", status: "active", rowVersion: 1,
    boardState: { tacticalPitchMode: "full", tacticalFrames: [start] },
  },
];

async function mount(page, { exercises = interventions, courageCoach = false } = {}) {
  const writes = [];
  await page.route("**/__idp-preview-test", (route) => route.fulfill({
    contentType: "text/html",
    body: `<html><head>
      <link rel="stylesheet" href="/styles.css">
      <link rel="stylesheet" href="/session-planner-overrides.css">
      <link rel="stylesheet" href="/src/modules/session-planner/session-planner-tacticalboard.css">
      <link rel="stylesheet" href="/src/modules/idp/idp.css">
    </head><body><main id="idpWorkspace"></main></body></html>`,
  }));
  await page.route("**/api/idp**", (route) => {
    const request = route.request();
    if (request.method() !== "GET") {
      writes.push(request.postDataJSON());
      return route.fulfill({ status: 500, json: { reason: "Preview must not write" } });
    }
    const action = new URL(request.url()).searchParams.get("action");
    if (action === "player-feedback-status") return route.fulfill({ json: { ok: true, hasUnread: false } });
    if (action === "player-sharing") return route.fulfill({ json: { ok: true, sharing: { items: [] } } });
    return route.fulfill({ json: action === "dashboard" ? { players: [{ profile }] } : { profile, interventions: exercises } });
  });
  await page.goto("/__idp-preview-test");
  await page.evaluate(async (isCourageCoach) => {
    const idp = await import("/src/modules/idp/index.mjs");
    const root = document.getElementById("idpWorkspace");
    root.addEventListener("click", idp.handleClick);
    root.addEventListener("input", idp.handleInput);
    root.addEventListener("change", idp.handleChange);
    const context = {
      ui: { idpWorkspace: root },
      win: window,
      ...(isCourageCoach ? {
        teamName: "North Carolina Courage",
        currentUser: { id: "4ddc7de8-9ad4-4c09-a7bd-10d750b51e65", role: "coach" },
      } : {}),
    };
    idp.render({ ...context, canEdit: () => true });
    window.repaintIdpAsViewer = () => idp.render({ ...context, canEdit: () => false });
  }, courageCoach);
  await page.locator('[data-idp-player="p1"]').click();
  await page.locator('.idp-profile-menu [data-idp-profile-view="player-board"]').click();
  return writes;
}

function attacker(view) {
  return view.locator('[data-session-tactical-element-id="attacker"]');
}

function pitchPosition(marker) {
  return marker.evaluate((node) => {
    const pitch = node.closest(".session-visual-board-surface").getBoundingClientRect();
    const { x, width } = node.getBoundingClientRect();
    return (x + width / 2 - pitch.x) / pitch.width * 100;
  });
}

for (const width of [1450, 390]) {
  test(`Staff Preview plays a saved 1v1 without editing at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const writes = await mount(page);
    const actions = page.locator(".idp-player-board-actions");
    const preview = actions.getByRole("button", { name: "Preview", exact: true });
    const edit = actions.getByRole("button", { name: "Edit", exact: true });
    const dialog = page.getByRole("dialog", { name: "Exercise visual preview", exact: true });
    const playback = dialog.locator("[data-session-readonly-playback]");
    const startBoard = playback.locator(".session-readonly-source");
    const animation = playback.locator(".session-tactical-playback-surface");
    const frame = playback.locator("[data-session-tactical-playback-status]");
    const play = playback.locator('[data-session-tactical-playback="play"]');
    for (const button of [preview, edit]) {
      await expect(button).toHaveText("");
      await expect(button.locator('svg[aria-hidden="true"]')).toBeVisible();
      const box = await button.boundingBox();
      expect(box.width).toBe(box.height);
    }
    await edit.locator("svg").click();
    const editor = page.getByRole("dialog", { name: "IDP Player Board", exact: true });
    await expect(editor).toBeVisible();
    await editor.getByRole("button", { name: "Close tacticalboard", exact: true }).click();
    await expect(editor).toBeHidden();

    await preview.locator("svg").click();
    await expect(dialog.getByRole("button", { name: "Close preview", exact: true })).toBeFocused();
    await expect(dialog.getByRole("heading", { name: "1v1", exact: true })).toBeVisible();
    await expect(startBoard.locator(".session-pitch-diagram")).toHaveClass(/\bsession-pitch-diagram-mode-full-wide\b/);
    await expect(frame).toHaveText("Frame 1 / 2");
    await expect.poll(() => pitchPosition(attacker(startBoard))).toBeCloseTo(20, 1);
    await expect(startBoard.locator(".session-visual-board-surface")).toBeInViewport({ ratio: .95 });
    const previewGoal = startBoard.locator(".session-pitch-goal-top");
    await expect(previewGoal).toBeInViewport({ ratio: .98 });
    const previewGoalBox = await previewGoal.boundingBox();
    expect(previewGoalBox.height / previewGoalBox.width).toBeCloseTo(960 / 575, 2);
    await expect(dialog.locator("[data-idp-board-save], [data-session-tactical-tool]")).toHaveCount(0);
    await expect(play).toBeInViewport();

    await playback.getByLabel("Animation position").evaluate((input) => {
      input.value = "0.5";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await expect(animation).toBeVisible();
    await expect.poll(() => pitchPosition(attacker(animation))).toBeCloseTo(30, 1);
    const animatedGoal = animation.locator(".session-pitch-goal-top");
    await expect(animatedGoal).toBeInViewport({ ratio: .98 });
    const animatedGoalBox = await animatedGoal.boundingBox();
    expect(animatedGoalBox.width).toBeCloseTo(previewGoalBox.width, 1);
    expect(animatedGoalBox.height).toBeCloseTo(previewGoalBox.height, 1);

    const speed = playback.getByLabel("Playback speed");
    await speed.focus();
    await page.evaluate(() => window.repaintIdpAsViewer());
    await expect(edit).toBeDisabled();
    await expect(speed).toBeFocused();
    await expect.poll(() => pitchPosition(attacker(animation))).toBeCloseTo(30, 1);

    await play.click();
    await expect(play).toHaveAccessibleName("Pause");
    await play.click();
    await expect(play).toHaveAccessibleName("Play");
    await playback.getByRole("button", { name: "Back to start", exact: true }).click();
    await expect.poll(() => pitchPosition(attacker(animation))).toBeCloseTo(20, 1);
    await speed.selectOption("2");
    await play.click();
    await expect(frame).toHaveText("Frame 2 / 2");
    await expect.poll(() => pitchPosition(attacker(animation))).toBeCloseTo(40, 1);

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(preview).toBeFocused();
    await preview.click();
    await expect(frame).toHaveText("Frame 1 / 2");
    await expect.poll(() => pitchPosition(attacker(startBoard))).toBeCloseTo(20, 1);
    await dialog.getByRole("button", { name: "Close preview", exact: true }).click();

    await page.locator('[data-idp-board-select="exercise-static"]').click();
    await preview.click();
    await expect(dialog.getByRole("heading", { name: "Static setup", exact: true })).toBeVisible();
    await expect(attacker(startBoard)).toBeVisible();
    await expect(play).toHaveCount(0);
    expect(writes).toEqual([]);
  });
}

test("Staff shares each exercise and sees its own publication receipt", async ({ page }) => {
  await page.clock.install();
  const saved = { ...interventions[0], id: "cdbcbb1f-ada2-4fc0-87ae-421b4da71422", rowVersion: 6 };
  const other = { ...interventions[1], id: "f39c655d-31b5-40c6-a916-9ef69463955f" };
  const draft = { ...interventions[1], id: "798baa44-231f-4756-ba94-f3993eab09a7", status: "draft" };
  const writes = await mount(page, { exercises: [saved, other, draft], courageCoach: true });
  const previewRequests = [];
  let exerciseStatusAvailable = true;
  let item = {
    id: saved.id, kind: "exercise", title: saved.title, description: "Protect the ball under pressure.",
    revision: 0, sourceVersion: saved.rowVersion, published: false, visible: false,
  };

  await page.route("**/api/idp?action=player-sharing&playerId=p1**", (route) => {
    const request = route.request();
    const params = Object.fromEntries(new URL(request.url()).searchParams);
    if (request.method() === "GET") {
      if (!params.kind) {
        const sharing = exerciseStatusAvailable ? { items: [item] } : { items: [], unavailableKinds: ["exercise"] };
        return route.fulfill({ json: { ok: true, sharing } });
      }
      previewRequests.push(params);
    } else {
      expect(request.method()).toBe("POST");
      expect(params).toEqual({ action: "player-sharing", playerId: profile.playerId });
      const change = request.postDataJSON();
      writes.push(change);
      const published = change.operation === "publish";
      item = { ...item, revision: item.revision + 1, published, visible: published,
        publishedSourceVersion: published ? change.sourceVersion : null, playerSeenAt: null,
      };
    }
    return route.fulfill({ json: { ok: true, sharing: { item } } });
  });

  const shareName = { name: "Share exercise with player", exact: true };
  const bank = page.getByRole("region", { name: "Individual exercise bank", exact: true });
  const entries = bank.locator(".idp-exercise-entry");
  const savedRow = entries.filter({ has: page.locator(`[data-idp-board-select="${saved.id}"]`) });
  const draftRow = entries.filter({ has: page.locator(`[data-idp-board-select="${draft.id}"]`) });
  const share = savedRow.getByRole("button", shareName);
  const otherShare = entries.filter({ has: page.locator(`[data-idp-board-select="${other.id}"]`) }).getByRole("button", shareName);
  const marker = share.locator("[data-idp-share-seen-mark]");
  const tooltip = share.locator(".idp-share-tooltip");
  await expect(bank.getByRole("button", shareName)).toHaveCount(2);
  await expect(page.locator('[aria-label="Board actions"]').getByRole("button", shareName)).toHaveCount(0);
  await expect(draftRow.getByRole("button", shareName)).toHaveCount(0);
  await page.locator("[data-idp-board-new]").click();
  await page.getByRole("button", { name: "Start from scratch", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "IDP Player Board", exact: true });
  await expect(editor).toBeVisible();
  const unsavedRow = entries.filter({ hasText: "Draft exercise" });
  await expect(unsavedRow).toHaveCount(1);
  await expect(unsavedRow.getByRole("button", { ...shareName, includeHidden: true })).toHaveCount(0);
  await editor.getByRole("button", { name: "Close tacticalboard", exact: true }).click();
  await expect(editor).toBeHidden();
  const otherSelect = page.locator(`[data-idp-board-select="${other.id}"]`);
  await otherSelect.click();
  await expect(share).toBeVisible();
  await expect(share.locator("svg")).toBeVisible();
  await expect(tooltip).toBeHidden();
  await share.hover();
  await expect(tooltip).toHaveText("Share with player");
  await expect(tooltip).toBeVisible();
  await expect(share).toHaveAttribute("data-idp-share-status", "unshared");
  await expect(otherShare).toHaveAttribute("data-idp-share-status", "unshared");
  await expect(share.locator(".idp-share-slash")).toBeVisible();
  await expect(marker).toBeHidden();
  expect(previewRequests).toEqual([]);
  expect(writes).toEqual([]);

  await share.click();
  const dialog = page.getByRole("dialog", { name: "Share exercise", exact: true });
  const sharedBadge = dialog.locator(".idp-share-dialog-badge");
  await expect(dialog.getByText(`Preview for ${profile.playerName}`, { exact: true })).toBeVisible();
  await expect(sharedBadge).toBeHidden();
  await expect(dialog.getByText(saved.title, { exact: true })).toBeVisible();
  await expect(dialog.getByText("Internal · Only visible to staff", { exact: true })).toBeVisible();
  expect(previewRequests).toEqual([{
    action: "player-sharing", playerId: profile.playerId, kind: "exercise", id: saved.id,
  }]);
  expect(writes).toEqual([]);

  await dialog.getByRole("button", { name: "Share with player", exact: true }).click();
  await expect(dialog.getByRole("status")).toHaveText(`Shared with ${profile.playerName}.`);
  await expect(sharedBadge).toHaveText("Shared");
  await expect(sharedBadge).toBeInViewport({ ratio: 1 });
  expect(writes).toEqual([{
    kind: "exercise", id: saved.id, operation: "publish", revision: 0, sourceVersion: saved.rowVersion,
  }]);

  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(otherSelect).toHaveAttribute("aria-pressed", "true");
  await page.setViewportSize({ width: 390, height: 850 });
  await expect(share).toBeInViewport({ ratio: 1 });
  await expect(share).toHaveAttribute("data-idp-share-status", "visible");
  await expect(otherShare).toHaveAttribute("data-idp-share-status", "unshared");
  await expect(share.locator(".idp-share-slash")).toBeHidden();
  await expect(marker).toBeHidden();
  await expect(share).toHaveCSS("background-color", "rgba(15, 118, 110, 0.1)");
  await expect(tooltip).toHaveText("Not seen by the player yet");

  item = { ...item, playerSeenAt: "2026-12-01T14:30:00Z" };
  await page.clock.fastForward(30000);
  await expect(marker).toBeVisible();
  await expect(otherShare.locator("[data-idp-share-seen-mark]")).toBeHidden();
  await expect(otherSelect).toHaveAttribute("aria-pressed", "true");
  await expect(share).toHaveAccessibleDescription("Seen by player · 1 Dec 2026, 09:30. Visible to the player. Open sharing options.");
  await share.hover();
  await expect(tooltip).toHaveText("Seen by player · 1 Dec 2026, 09:30");
  await expect(tooltip).toBeInViewport({ ratio: 1 });
  await share.click();
  await expect(sharedBadge).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByText("Seen by player · 1 Dec 2026, 09:30", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();

  item = { ...item, sourceVersion: 7 };
  await share.click();
  await expect(dialog.getByText(/The player sees the previously shared version/)).toBeVisible();
  await expect(dialog.getByText("Seen by player · 1 Dec 2026, 09:30", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Update shared preview" }).click();
  await expect(dialog.getByRole("status")).toHaveText(`Shared with ${profile.playerName}.`);
  await expect(marker).toBeHidden();
  await expect(tooltip).toHaveText("Not seen by the player yet");
  expect(writes[1]).toEqual({ kind: "exercise", id: saved.id, operation: "publish", revision: 1, sourceVersion: 7 });
  await dialog.getByRole("button", { name: "Remove from player view" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Removed from player view.");
  await expect(sharedBadge).toBeHidden();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(share).toHaveAttribute("data-idp-share-status", "unshared");
  await expect(share.locator(".idp-share-slash")).toBeVisible();
  expect(writes[2]).toEqual({ kind: "exercise", id: saved.id, operation: "withdraw", revision: 2 });

  exerciseStatusAvailable = false;
  await page.clock.fastForward(30000);
  await expect(share).toHaveAttribute("data-idp-share-status", "unavailable");
  await expect(marker).toBeHidden();
  await expect(share.locator(".idp-share-slash")).toBeHidden();
  await expect(share).toHaveAccessibleDescription("Sharing status could not be confirmed. Open sharing options.");
  await page.evaluate(() => window.repaintIdpAsViewer());
  await expect(bank.getByRole("button", shareName)).toHaveCount(0);
});
