import { expect, test } from "@playwright/test";

const clip = {
  id: "829a87bc-9a8d-4205-966e-fccaa83b6231",
  matchId: "829a87bc-9a8d-4205-966e-fccaa83b6232",
  videoId: "829a87bc-9a8d-4205-966e-fccaa83b6233",
  eventType: "match",
  startMs: 12_136,
  endMs: 27_136,
};
const assetId = "829a87bc-9a8d-4205-966e-fccaa83b6236";
const recipients = [
  { id: "player-first", name: "First Player", roleGroup: "defender" },
  { id: "player-second", name: "Second Player", roleGroup: "defender" },
  { id: "player-third", name: "Third Player", roleGroup: "goalkeeper" },
];

async function openDialog(page, { withSource = false, individuallyTagged = recipients, squad = recipients, editor = false } = {}) {
  await page.route("**/__fs-player-delivery-test", (route) => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/src/modules/video-analysis/video-analysis.css"><button id="trigger">Share clip</button><input aria-label="Notes">',
  }));
  await page.goto("/__fs-player-delivery-test");
  await page.evaluate(async ({ clip, recipients, individuallyTagged, withSource, editor }) => {
    const { createMediaProductionRepository } = await import("/src/modules/video-analysis/repositories/mediaProductionRepository.js");
    const { openPlayerClipShare } = await import("/src/modules/video-analysis/controllers/playerClipShareController.js");
    const { createLocalVideoReference, revokeLocalVideoReference } = await import("/src/modules/video-analysis/services/localVideoBridgeService.js");
    const trigger = document.querySelector("#trigger");
    if (editor) {
      const modal = document.createElement("dialog");
      modal.dataset.videoAnalysisClipEditor = "";
      modal.className = "video-analysis-clip-editor";
      modal.append(trigger);
      document.body.append(modal);
      modal.showModal();
    }
    window.FOOTBALL_SCIENCE_LOCAL_VIDEO_BRIDGE_URL = window.location.origin + "/__fs-player-delivery-bridge";
    const file = new File([new Uint8Array([1, 2, 3])], "source.mp4", { type: "video/mp4", lastModified: 10 });
    const videoRef = withSource ? await createLocalVideoReference(file) : null;
    window.moveToNextClip = () => {
      revokeLocalVideoReference(videoRef);
      clip.startMs = 20_000;
      clip.endMs = 25_000;
      const modal = document.querySelector("dialog[data-video-analysis-clip-editor]");
      modal?.close();
      modal?.remove();
    };
    window.shareState = { canEdit: true, players: recipients.map(player => ({ ...player, eligibleForUnit: true })) };
    window.shareContext = { currentUser: { id: "staff", teamId: "first-team" } };
    trigger.addEventListener("click", () => openPlayerClipShare({
      clip, recipients: individuallyTagged, unitRecipients: recipients, videoRef, trigger,
      getState: () => window.shareState, getContext: () => window.shareContext,
      sourceId: withSource ? "829a87bc-9a8d-4205-966e-fccaa83b6234" : "",
      sourceDurationMs: withSource ? 60_000 : 0,
      repository: createMediaProductionRepository(),
    }));
  }, { clip, recipients: squad, individuallyTagged, withSource, editor });
  await page.getByRole("button", { name: "Share clip" }).click();
  return page.getByRole("dialog", { name: /Share with players|Review clip/ });
}

function readyAsset(targetCount, shareMode) {
  return {
    id: assetId, clipId: clip.id, status: "ready", visibility: "targets", targetCount,
    manifest: { delivery: "player-clip", ...(shareMode ? { shareMode } : {}) },
  };
}

test("FS Player opens the player picker without duplicate unit labels", async ({ page }) => {
  const dialog = await openDialog(page, { individuallyTagged: [] });
  await expect(dialog).toHaveAccessibleName("Share with players");
  await expect(dialog.getByRole("group", { name: "Players", exact: true })).toBeVisible();
  await expect(dialog.getByRole("combobox", { name: "Player group", exact: true })).toBeVisible();
  await expect(dialog.getByText("Unit players", { exact: true })).toHaveCount(0);
  await expect(dialog.getByText("Unit", { exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("checkbox", { name: "First Player" })).toBeVisible();
  await expect(dialog.getByText("0 selected")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Review", exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
});

test("FS Player resumes an uploaded individual clip with the original disconnected", async ({ page }) => {
  const calls = [];
  await page.route("**/api/video-analysis?*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const action = url.searchParams.get("action");
    calls.push(action);
    if (action === "player-clip-delivery-status") {
      expect(url.searchParams.get("clipIds")).toBe(clip.id);
      expect(url.searchParams.get("recipientId")).toBe(recipients[0].id);
      return route.fulfill({ json: { deliveries: [{ clipId: clip.id, recipientId: recipients[0].id, status: "uploading", assetId }] } });
    }
    expect(request.postDataJSON()).toEqual({
      action: "resume-player-clip-delivery", clipId: clip.id, recipientId: recipients[0].id, assetId,
    });
    return route.fulfill({ json: { asset: readyAsset(1) } });
  });
  const dialog = await openDialog(page);
  await expect(dialog).toHaveAccessibleName("Share with players");
  await dialog.getByRole("combobox", { name: "Player", exact: true }).selectOption(recipients[0].id);
  await dialog.getByRole("button", { name: "Resume share" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText("Delivered to First Player.");
  expect(calls).toEqual(["player-clip-delivery-status", "resume-player-clip-delivery"]);
});

async function expectSquadShare(page, targetCount) {
  let finish;
  const hold = new Promise(resolve => { finish = resolve; });
  const writes = [];
  const statusLookups = [];
  let rendered = 0;
  const sha = "a".repeat(64);
  const squad = targetCount === 28 ? Array.from({ length: 28 }, (_, index) => ({
    id: `player-${String(index).padStart(2, "0")}`, name: `Player ${index + 1}`, number: index + 1,
  })) : recipients;
  const chosen = squad.slice(0, targetCount);
  await page.route("**/api/video-analysis?*", async (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      const params = new URL(request.url()).searchParams;
      const unitPlayers = params.get("unitPlayerIds");
      if (unitPlayers) statusLookups.push(unitPlayers);
      expect(params.get("recipientId")).toBe(unitPlayers?.split(",")[0] || squad[0].id);
      return route.fulfill({ json: { deliveries: [] } });
    }
    const body = request.postDataJSON();
    writes.push(body.action);
    if (body.action === "save-export-manifest") return route.fulfill({ json: { exportManifest: { id: "saved-export" } } });
    if (body.action === "reserve-portable-media") {
      expect(body.portableMedia).toMatchObject({
        shareMode: "unit",
        coachMessage: "Step together.\nClose the middle.",
        shareTargets: chosen.map(({ id }) => ({ targetType: "player", targetId: id, accessLevel: "view" })),
      });
      return route.fulfill({ json: { asset: { id: assetId, status: "uploading" }, upload: { assetId } } });
    }
    expect(body).toEqual({ action: "complete-portable-media", assetId });
    await hold;
    return route.fulfill({ json: { asset: readyAsset(targetCount, "unit") } });
  });
  await page.route("**/__fs-player-delivery-bridge/**", (route) => {
    const action = new URL(route.request().url()).pathname.split("/__fs-player-delivery-bridge/")[1];
    if (action === "session") return route.fulfill({ json: { sessionToken: "test", expiresAt: "2099-01-01T00:00:00Z" } });
    if (action === "capabilities") return route.fulfill({ json: { capabilities: ["render-export", "publish-export"] } });
    if (action === "jobs/render-export") {
      rendered++;
      const spec = JSON.parse(Buffer.from(route.request().headers()["x-football-science-export-spec"], "base64url").toString());
      expect(spec.exportId).toMatch(/^player-clip-message-[0-9a-f]{64}$/);
      expect(spec).not.toHaveProperty("coachMessage");
      expect([spec.startMs, spec.endMs]).toEqual([clip.startMs, clip.endMs]);
      return route.fulfill({ json: { statusUrl: "/__fs-player-delivery-bridge/render" } });
    }
    if (action === "render") return route.fulfill({ json: {
      job: { status: "succeeded", result: { artifactId: "test", fileName: "clip.mp4", sizeBytes: 500, sha256: sha } },
    } });
    if (action === "jobs/publish-export") return route.fulfill({ json: { statusUrl: "/__fs-player-delivery-bridge/publish" } });
    expect(action).toBe("publish");
    return route.fulfill({ json: { job: { status: "succeeded" } } });
  });
  const onePlayer = targetCount === 1;
  const dialog = await openDialog(page, { withSource: true, individuallyTagged: targetCount === 2 ? recipients.slice(0, 1) : [], squad });
  if (targetCount === 28) {
    const search = dialog.getByRole("searchbox", { name: "Find player" });
    await search.fill("#28");
    await expect(dialog.getByRole("checkbox")).toHaveCount(1);
    await dialog.getByRole("checkbox", { name: "Player 28" }).check();
    await search.fill("Player 10");
    await expect(dialog.getByText("1 selected")).toBeVisible();
    await dialog.getByRole("button", { name: "Full squad" }).click();
    await expect(search).toHaveValue("");
    await expect(dialog.locator("input:checked")).toHaveCount(28);
  } else if (onePlayer) {
    await dialog.getByRole("checkbox", { name: "First Player" }).check();
  } else {
    await expect(dialog.getByRole("combobox", { name: "Player", exact: true })).toBeVisible();
    await expect(dialog.getByRole("checkbox", { name: "First Player" })).toBeHidden();
    await dialog.getByRole("button", { name: "Choose from squad" }).click();
    await expect(dialog.getByRole("button", { name: "Review", exact: true })).toBeDisabled();
    await dialog.getByRole("combobox", { name: "Player group", exact: true }).selectOption({ label: "GK + Back Line (3)" });
    await expect(dialog.getByText("3 selected")).toBeVisible();
    await expect(dialog.getByRole("checkbox", { name: "Second Player" })).toBeChecked();
    await dialog.getByRole("checkbox", { name: "Third Player" }).uncheck();
  }
  await expect(dialog).toHaveAccessibleName("Share with players");
  await expect(dialog.getByText(`${targetCount} selected`)).toBeVisible();
  await dialog.getByLabel(onePlayer ? "Message to player (optional)" : "Message to players (optional)").fill("  Step together.\nClose the middle.  ");
  expect(writes).toEqual([]);
  await dialog.getByRole("button", { name: "Review" }).click();
  await expect(dialog.locator(".fs-clip-range")).toHaveText("0:00:12.136 – 0:00:27.136 · 15 seconds");
  await expect(dialog.locator(".fs-clip-names span")).toHaveCount(targetCount);
  await expect(page.locator("dialog:modal")).toHaveCount(0);
  await dialog.getByTitle("Minimize review").click();
  await page.getByLabel("Notes").fill("Working during review");
  await dialog.getByTitle("Expand review").click();
  await dialog.getByRole("button", { name: "Back" }).click();
  await expect(dialog.locator("textarea")).toHaveValue("  Step together.\nClose the middle.  ");
  await dialog.getByRole("button", { name: "Review" }).click();
  expect(rendered).toBe(0);
  expect(writes).toEqual([]);
  await page.evaluate(() => window.moveToNextClip());
  await dialog.getByRole("button", { name: "Share clip", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText("Verifying the share…");
  await page.getByRole("button", { name: "Minimize transfers" }).click();
  await expect(page.getByRole("status")).toHaveCount(0);
  await page.getByRole("button", { name: "Show player shares" }).click();
  await page.getByLabel("Notes").fill("Working during delivery");
  finish();
  await expect(page.getByRole("status")).toHaveText(`Delivered to ${targetCount > 2 ? "28 players" : chosen.map(({ name }) => name).join(", ")}.`);
  await expect(page.getByLabel("Notes")).toBeFocused();
  expect(statusLookups.at(-1)).toBe(chosen.map(({ id }) => id).join(","));
  expect(rendered).toBe(1);
  expect(writes).toEqual(["save-export-manifest", "reserve-portable-media", "complete-portable-media"]);
}

test("FS Player shares a protected clip with only one untagged squad player", async ({ page }) => {
  await expectSquadShare(page, 1);
});

test("Full squad shares one exact clip with 28 distinct player grants", async ({ page }) => {
  await expectSquadShare(page, 28);
});

test("a former padded delivery cannot replace the marked interval", async ({ page }) => {
  await page.route("**/api/video-analysis?*", route => route.fulfill({ json: { deliveries: [{
    clipId: clip.id, recipientId: recipients[0].id, status: "ready", assetId, startMs: 7_136, endMs: 32_136,
  }] } }));
  const dialog = await openDialog(page, { withSource: true, individuallyTagged: recipients.slice(0, 1) });
  await dialog.getByRole("button", { name: "Review" }).click();
  await expect(dialog.locator(".fs-clip-range")).toHaveText("0:00:12.136 – 0:00:27.136 · 15 seconds");
  await page.keyboard.press("Escape");
  await expect(dialog.getByRole("button", { name: "Review" })).toBeEnabled();
});

test("FS Player previews a squad unit, lets the coach refine it, and shares with several players", async ({ page }) => {
  await expectSquadShare(page, 2);
});

test("FS Player resumes a pending one-player squad share without reconnecting the video", async ({ page }) => {
  const recipientId = recipients[0].id;
  await page.route("**/api/video-analysis?*", (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      expect(new URL(request.url()).searchParams.get("unitPlayerIds")).toBe(recipientId);
      return route.fulfill({ json: { deliveries: [{ clipId: clip.id, recipientId, status: "uploading", assetId, shareMode: "unit", targetCount: 1 }] } });
    }
    expect(request.postDataJSON()).toEqual({ action: "resume-player-clip-delivery", clipId: clip.id, recipientId, assetId });
    return route.fulfill({ json: { asset: readyAsset(1, "unit") } });
  });
  const dialog = await openDialog(page, { individuallyTagged: [] });
  await dialog.getByRole("checkbox", { name: "First Player" }).check();
  await dialog.getByRole("button", { name: "Resume share" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText("Delivered to First Player.");
});

test("an expired upload returns to review without silently sharing a replacement", async ({ page }) => {
  const writes = [];
  await page.route("**/api/video-analysis?*", route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { deliveries: [{
      clipId: clip.id, recipientId: recipients[0].id, status: "uploading", assetId,
    }] } });
    writes.push(route.request().postDataJSON().action);
    return route.fulfill({ status: 410, json: { reason: "Expired" } });
  });
  const dialog = await openDialog(page, { withSource: true, individuallyTagged: recipients.slice(0, 1) });
  await dialog.getByRole("button", { name: "Resume share" }).click();
  await page.getByRole("button", { name: "Review again" }).click();
  await dialog.getByRole("button", { name: "Review" }).click();
  await expect(dialog.locator(".fs-clip-names")).toHaveText("First Player");
  expect(writes).toEqual(["resume-player-clip-delivery"]);
});

test("a reviewed share follows the editor, then survives closing it and releasing the source", async ({ page }) => {
  const writes = [];
  await page.route("**/api/video-analysis?*", route => {
    if (route.request().method() !== "GET") writes.push(route.request().postDataJSON());
    return route.fulfill({ json: { deliveries: [] } });
  });
  const review = await openDialog(page, { withSource: true, editor: true, individuallyTagged: recipients.slice(0, 1) });
  await review.getByLabel("Clip title").fill("First touch");
  await review.getByRole("button", { name: "Review" }).click();
  await expect(page.locator("dialog:modal .fs-share-activity")).toBeVisible();
  await expect(page.locator("dialog:modal")).toHaveCount(1);
  await page.evaluate(() => window.moveToNextClip());
  await expect(page.locator("body > .fs-share-activity")).toBeVisible();
  await expect(review.locator(".fs-clip-range")).toContainText("0:00:12.136");
  await page.getByLabel("Notes").fill("Continue reviewing");
  await review.getByRole("button", { name: "Cancel share" }).click();
  await expect(page.locator(".fs-share-activity")).toHaveCount(0);
  expect(writes).toEqual([]);
});

for (const changeTeam of [false, true]) {
  test(`player shares queue in order, prevent duplicates and ${changeTeam ? "stop on team change" : "recover after failure"}`, async ({ page }) => {
    const attempts = [];
    let release;
    const hold = new Promise(resolve => { release = resolve; });
    await page.route("**/api/video-analysis?*", async route => {
      const req = route.request();
      if (req.method() === "GET") {
        const recipientId = new URL(req.url()).searchParams.get("recipientId");
        return route.fulfill({ json: { deliveries: [{ clipId: clip.id, recipientId, status: "uploading", assetId }] } });
      }
      const { recipientId } = req.postDataJSON();
      attempts.push(recipientId);
      if (attempts.length === 1) {
        await hold;
        return route.fulfill({ status: 503, json: { reason: "Service unavailable" } });
      }
      return route.fulfill({ json: { asset: readyAsset(1) } });
    });
    const dialog = await openDialog(page);
    const resume = async player => {
      await dialog.getByRole("combobox", { name: "Player", exact: true }).selectOption(player.id);
      await dialog.getByRole("button", { name: "Resume share" }).click();
    };
    await resume(recipients[0]);
    await expect(page.getByRole("status")).toHaveText("Checking the previous share…");
    await page.locator("#trigger").click();
    await resume(recipients[0]);
    await expect(dialog.getByRole("status")).toContainText("already in Player shares");
    await resume(recipients[1]);
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText("Queued", { exact: true })).toBeVisible();
    expect(attempts).toEqual(["player-first"]);
    if (changeTeam) await page.evaluate(() => { window.shareContext.currentUser.teamId = "other"; });
    release();
    if (changeTeam) {
      await expect(page.locator(".fs-share-activity")).toHaveCount(0);
      expect(attempts).toEqual(["player-first"]);
    } else {
      await expect(page.getByText("Delivered to Second Player.")).toBeVisible();
      await expect(page.getByText("Service unavailable")).toBeVisible();
      await page.getByRole("button", { name: "Retry" }).click();
      await expect(page.getByText("Delivered to First Player.")).toBeVisible();
      expect(attempts).toEqual(["player-first", "player-second", "player-first"]);
    }
  });
}

test("a mobile player review fits the viewport without locking the workspace", async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await page.route("**/api/video-analysis?*", route => route.fulfill({ json: { deliveries: [] } }));
  const squad = Array.from({ length: 29 }, (_, i) => ({
    id: `p-${i}`, name: `Squad Player ${i}`, number: i, roleGroup: i < 10 ? "defender" : "forward",
  }));
  const dialog = await openDialog(page, { withSource: true, individuallyTagged: [], squad });
  await dialog.getByRole("combobox", { name: "Player group" }).selectOption({ label: "Back Line (10)" });
  await expect(dialog.getByText("10 selected")).toBeVisible();
  const review = dialog.getByRole("button", { name: "Review" });
  await expect(review).toBeInViewport();
  await expect(review).toBeEnabled();
  await page.screenshot({ path: info.outputPath("mobile-picker.png") });
  await review.click();
  await expect(dialog.locator(".fs-clip-names span")).toHaveCount(10);
  await expect(dialog.getByRole("button", { name: "Share clip" })).toBeInViewport();
  await expect(page.locator("dialog:modal")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("mobile-review.png") });
  await page.getByLabel("Notes").fill("Still working");
  await dialog.getByRole("button", { name: "Cancel share" }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});
