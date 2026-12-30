import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import ffmpegPath from "ffmpeg-static";

for (const width of [1450, 768, 390]) {
  test(`IDP clip bank empty and filtered layouts at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    const profile = { playerId: "p1", playerName: "Carly Wickenheiser" };
    const crossingId = "829a87bc-9a8d-4205-966e-fccaa83b6241";
    const crossingLinkId = "829a87bc-9a8d-4205-966e-fccaa83b6243";
    const defendingId = "829a87bc-9a8d-4205-966e-fccaa83b6242";
    const unsharedId = "829a87bc-9a8d-4205-966e-fccaa83b6244";
    const watchedAt = "2026-12-02T12:19:00.000Z";
    const viewedTime = "2 Dec 2026(?:,| at) 07:19";
    const viewedTooltip = new RegExp(`^Viewed by this player · ${viewedTime}$`);
    const viewedStatus = new RegExp(`Viewed by the player · ${viewedTime}`);
    let clipBank = [];
    let principleSaves = 0;
    let tagSaves = 0;
    await page.route("**/__idp-clips-test", (route) => route.fulfill({
      contentType: "text/html",
      body: '<html><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/src/modules/idp/idp.css"><link rel="stylesheet" href="/src/modules/idp/idp-clip-bank.css"></head><body style="margin:0"><main id="idpWorkspace"></main></body></html>',
    }));
    await page.route("**/api/idp?*", (route) => {
      const action = new URL(route.request().url()).searchParams.get("action");
      const players = [{ profile, focus: { title: "Attacking the box" }, overallStatus: "New Clips To Review" }];
      return route.fulfill({ json: action === "dashboard" ? { players } : { profile, focuses: [{ id: crossingId, playerId: "p1", title: "Find space", status: "Active" }], clipBank } });
    });
    await page.route("**/api/idp", (route) => {
      expect(route.request().method()).toBe("POST");
      const { action, clipBankItem } = route.request().postDataJSON();
      expect(clipBankItem.id).toBe(crossingLinkId);
      expect(clipBankItem.playerId).toBe(profile.playerId);
      if (action === "review-clip-bank") {
        const current = clipBank[0];
        expect(clipBankItem.rowVersion).toBe(current.row_version);
        expect(clipBankItem.focusId).toBe(current.linked_focus_id ? "" : crossingId);
        expect(clipBankItem.status).toBe(clipBankItem.focusId ? "Linked To Focus" : "Reviewed");
        clipBank[0] = { ...current, linked_focus_id: clipBankItem.focusId || null,
          status: clipBankItem.status, row_version: current.row_version + 1 };
        return route.fulfill({ json: { clipBankItem: clipBank[0] } });
      }
      if (action === "update-clip-bank-classification") {
        const current = clipBank[0];
        expect(clipBankItem.rowVersion).toBe(current.row_version);
        expect(clipBankItem.classification).toEqual(++tagSaves === 1
          ? { phase: "In Possession", subPhase: "Build Up", outcome: "Development" }
          : { subPhase: "" });
        const metadata = { ...current.metadata, idp_clip_classification: {
          ...current.metadata.idp_clip_classification, ...clipBankItem.classification,
        } };
        const row_version = current.row_version + 1;
        clipBank[0] = { ...current, metadata, row_version };
        return route.fulfill({ json: { clipBankItem: { id: crossingLinkId, player_id: profile.playerId, metadata, row_version } } });
      }
      expect(action).toBe("update-clip-bank-principles");
      principleSaves++;
      if (principleSaves === 1) return route.fulfill({ status: 503, json: { reason: "Principles could not be saved. Try again." } });
      const expected = principleSaves === 2 ? ["third-player", "provoke-press"] : [];
      expect(clipBankItem.principleIds).toEqual(expected);
      expect(clipBankItem.rowVersion).toBe(principleSaves - 1);
      const metadata = { idp_clip_principle_ids: clipBankItem.principleIds };
      const row_version = clipBankItem.rowVersion + 1;
      clipBank[0] = { ...clipBank[0], metadata, row_version };
      return route.fulfill({ json: { clipBankItem: { id: crossingLinkId, player_id: profile.playerId, metadata, row_version } } });
    });
    await page.route("**/api/video-analysis?*", (route) => {
      const request = route.request();
      const query = new URL(request.url()).searchParams;
      expect(request.method()).toBe("GET");
      expect(query.get("action")).toBe("player-clip-delivery-status");
      expect(query.get("includeTeamShared")).toBe("true");
      expect(query.get("recipientId")).toBe(profile.playerId);
      const idsInBank = [crossingId, defendingId, unsharedId].filter((id) => clipBank.some((clip) => clip.clipInstanceId === id));
      expect(query.get("clipIds")).toBe(idsInBank.join(","));
      return route.fulfill({ json: { deliveries: [
        { clipId: crossingId, recipientId: profile.playerId, status: "ready", canManage: false },
        { clipId: defendingId, recipientId: profile.playerId, status: "ready", canManage: false, viewedAt: watchedAt },
      ] } });
    });
    async function openBank() {
      await page.goto("/__idp-clips-test");
      await page.evaluate(async () => {
        const module = await import("/src/modules/idp/index.mjs");
        const videoControls = await import("/src/modules/platform/video-interactions.mjs");
        videoControls.bindPlatformVideoInteractions(window);
        const root = document.getElementById("idpWorkspace");
        root.addEventListener("click", module.handleClick);
        root.addEventListener("input", module.handleInput);
        root.addEventListener("change", module.handleChange);
        module.render({
          ui: { idpWorkspace: root }, win: window, canEdit: () => true,
          currentUser: { id: "coach1", role: "coach" }, teamName: "North Carolina Courage",
        });
      });
      await page.locator('[data-idp-player="p1"]').click();
      await page.locator('.idp-profile-menu [data-idp-profile-view="clip-bank"]').click();
    }
    await openBank();
    const exerciseLocalPlayback = width === 1450 && await page.evaluate(() => typeof window.showOpenFilePicker === "function");
    const bank = page.locator(".idp-clip-bank-organizer");
    const columns = bank.locator(".idp-clip-bank-columns");
    const profileName = page.getByRole("heading", { name: profile.playerName, exact: true });
    const profileStatus = page.getByRole("button", { name: `Clips to Review for ${profile.playerName}. Open Clip Bank.` });
    await expect(profileName).toBeInViewport({ ratio: 1 });
    await expect(profileStatus).toBeInViewport({ ratio: 1 });
    const profileNameBox = await profileName.boundingBox();
    const profileStatusBox = await profileStatus.boundingBox();
    const nameLineHeight = await profileName.evaluate((heading) => parseFloat(getComputedStyle(heading).lineHeight));
    expect(profileNameBox.height).toBeCloseTo(nameLineHeight, 0);
    if (width >= 768) {
      expect(profileStatusBox.x).toBeGreaterThanOrEqual(profileNameBox.x + profileNameBox.width);
      expect(Math.abs(profileStatusBox.y + profileStatusBox.height / 2 - profileNameBox.y - profileNameBox.height / 2)).toBeLessThan(2);
    }
    await expect(bank.getByRole("status")).toHaveText("No clips yet");
    await expect(columns).toHaveCount(0);
    await expect(bank.getByText("0 clips", { exact: true })).toHaveCount(1);
    await expect(bank.getByRole("searchbox", { name: "Search clips" })).toBeVisible();
    await expect(bank.getByRole("heading", { name: "Clip Bank" })).toBeVisible();
    await expect(bank.getByRole("button", { name: "Log observation" })).toHaveCount(0);
    await expect(bank.locator(".idp-clip-bank-head").getByRole("searchbox")).toHaveCount(1);
    const headBox = await bank.locator(".idp-clip-bank-head").boundingBox();
    const searchBox = await bank.locator(".idp-clip-bank-search").boundingBox();
    const titleBox = await bank.locator(".idp-clip-bank-head > div:first-child").boundingBox();
    const bankBox = await bank.boundingBox();
    if (width > 760) {
      expect(searchBox.width).toBeGreaterThanOrEqual(300);
      expect(searchBox.x).toBeGreaterThan(titleBox.x + titleBox.width);
      expect(Math.abs(searchBox.x + searchBox.width - headBox.x - headBox.width)).toBeLessThan(2);
      expect(Math.abs(searchBox.y + searchBox.height / 2 - titleBox.y - titleBox.height / 2)).toBeLessThan(2);
    } else {
      expect(searchBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height);
      expect(Math.abs(searchBox.width - headBox.width)).toBeLessThan(2);
    }
    expect(bankBox.height).toBeLessThan(310);
    expect(searchBox.x + searchBox.width).toBeLessThanOrEqual(width);
    await testInfo.attach(`empty-clips-${width}.png`, { body: await bank.screenshot(), contentType: "image/png" });

    clipBank = [
      {
        id: crossingLinkId, playerId: "p1", clipInstanceId: crossingId, videoTitle: "Crossing practice", subPhase: "Attacking the box",
        eventType: "training", matchDate: "2026-11-03", outcome: "Positive", startMs: 1000, endMs: 4000,
        row_version: 1, miniGamePrincipleId: "third-player",
      },
      {
        id: "clip-2", playerId: "p1", clipInstanceId: defendingId, match_title: "NCC - Denver",
        event_type: "match", created_at: "2026-11-01T17:00:00Z", phase: "In Possession", sub_phase: "Player",
        startMs: 0, endMs: 15000, outcome: "Development",
      },
    ];
    await openBank();
    await expect(bank.locator(".idp-clip-bank-row")).toHaveCount(2);
    const crossing = bank.locator(".idp-clip-bank-row").filter({ has: page.locator(`[data-idp-clip-play="${crossingLinkId}"]`) });
    const defending = bank.locator(".idp-clip-bank-row").filter({ hasText: "NCC - Denver" });
    await expect(crossing.locator(".idp-clip-bank-row__identity strong")).toHaveText("Training");
    await expect(crossing.locator(".idp-clip-bank-row__source")).toHaveText("2026-11-03");
    await expect(defending.locator(".idp-clip-bank-row__identity strong")).toHaveText("NCC - Denver");
    await expect(defending.locator(".idp-clip-bank-row__source")).toHaveText("2026-11-01");
    const subPhase = crossing.locator(".idp-clip-bank-row__sub-phase");
    const subPhaseValue = subPhase.locator("span");
    const subPhaseLabel = subPhase.getByText("Sub-Phase", { exact: true });
    if (width === 1450) {
      await expect(columns).toBeVisible();
      await expect(columns.getByText("Outcome", { exact: true })).toHaveCount(0);
      await expect(subPhaseLabel).toBeHidden();
    } else {
      await expect(columns).toBeHidden();
      await expect(subPhaseLabel).toBeVisible();
    }
    await expect(subPhaseValue).toHaveText("Attacking the box");
    await expect(subPhaseValue).toHaveAttribute("title", "Attacking the box");
    await expect(defending.locator(".idp-clip-bank-row__sub-phase")).toHaveCount(0);
    await expect(crossing.locator(".idp-clip-bank-row__timing")).toHaveText("0:01 (3s)");
    await expect(defending.locator(".idp-clip-bank-row__timing")).toHaveText("0:00 (15s)");
    const shared = crossing.locator("[data-idp-clip-receipt]");
    const viewed = defending.locator("[data-idp-clip-receipt]");
    await expect(shared.getByText("Shared", { exact: true })).toBeVisible();
    await expect(shared.locator("time")).toBeHidden();
    await expect(viewed.getByText("Viewed", { exact: true })).toBeVisible();
    await expect(viewed.locator("time")).toHaveText("2 Dec (07:19)");
    await expect(viewed.locator("time")).toHaveAttribute("datetime", watchedAt);
    const receiptBox = await viewed.boundingBox();
    expect(receiptBox.x + receiptBox.width).toBeLessThanOrEqual(width);
    const viewedShare = defending.getByRole("button", { name: "View delivery status" });
    await expect(viewedShare.locator("[data-idp-share-seen-mark]")).toBeVisible();
    await expect(viewedShare.locator(".idp-share-tooltip")).toHaveText(viewedTooltip);
    await expect(crossing.getByRole("button", { name: "View delivery status" }).locator("[data-idp-share-seen-mark]")).toBeHidden();
    await viewedShare.click();
    const receiptDialog = page.getByRole("dialog", { name: "Share clip", exact: true });
    await expect(receiptDialog.getByRole("status")).toContainText(viewedStatus);
    await expect(receiptDialog.getByRole("button", { name: "Resume sharing" })).toBeHidden();
    await receiptDialog.getByRole("button", { name: "Close", exact: true }).click();
    const play = crossing.getByRole("button", { name: "Play clip: Training, 2026-11-03, 0:01", exact: true });
    await expect(play).toHaveAccessibleDescription("Sub-Phase: Attacking the box");
    await expect(crossing.locator("[data-idp-clip-play]")).toHaveCount(1);
    await expect(play.getByText("Play", { exact: true })).toHaveCount(0);
    await expect(play.locator(".idp-clip-bank-play")).toHaveCount(0);
    await expect(play.getByText("Third Player", { exact: true })).toBeVisible();
    if (width === 1450) {
      for (const [label, cell] of [
        ["Clip / Date", play.getByText("Training", { exact: true })],
        ["Time / Length", play.locator(".idp-clip-bank-row__timing")],
        ["Sub-Phase", subPhaseValue],
        ["Principles", play.getByText("Third Player", { exact: true })],
      ]) {
        const heading = await columns.getByText(label, { exact: true }).evaluate((element) => {
          const { left, bottom } = element.getBoundingClientRect();
          return { textLeft: left + parseFloat(getComputedStyle(element).paddingLeft), bottom };
        });
        const cellBox = await cell.boundingBox();
        expect(heading.textLeft, label).toBeCloseTo(cellBox.x);
        expect(heading.bottom, label).toBeLessThan(cellBox.y);
      }
      const sharing = await columns.getByText("Sharing", { exact: true }).boundingBox();
      const share = await viewedShare.boundingBox();
      expect(sharing.x + sharing.width / 2).toBeCloseTo(share.x + share.width / 2);
      expect(sharing.y + sharing.height).toBeLessThan(share.y);
      const stamp = await viewed.locator("time").boundingBox();
      expect(receiptBox.width).toBeCloseTo(stamp.width);
      expect(stamp.x + stamp.width).toBeLessThan(share.x);
    }
    const playBox = await play.boundingBox();
    const detailsBox = await play.locator(".idp-clip-bank-row__details").boundingBox();
    const remove = crossing.getByRole("button", { name: "Remove clip from Clip Bank" });
    const removeBox = await remove.boundingBox();
    expect(detailsBox.x).toBeCloseTo(playBox.x);
    expect(detailsBox.width).toBeCloseTo(playBox.width);
    expect(removeBox.x + removeBox.width).toBeLessThanOrEqual(width);
    const subPhaseBox = await subPhaseValue.boundingBox();
    const timing = await play.locator(".idp-clip-bank-row__timing").boundingBox();
    if (width === 390) {
      const date = await play.locator(".idp-clip-bank-row__source").boundingBox();
      expect(subPhaseBox.y).toBeGreaterThan(date.y + date.height);
      expect(removeBox.x).toBeGreaterThan(detailsBox.x + detailsBox.width);
      expect(Math.abs(removeBox.y + removeBox.height / 2 - playBox.y - playBox.height / 2)).toBeLessThan(2);
      expect(removeBox.height).toBeGreaterThanOrEqual(44);
      expect(playBox.height).toBeGreaterThanOrEqual(44);
    } else {
      const identity = await play.locator(".idp-clip-bank-row__identity").boundingBox();
      expect(timing.x).toBeGreaterThan(identity.x + identity.width);
      expect(subPhaseBox.x).toBeGreaterThan(timing.x + timing.width);
      expect((await defending.locator(".idp-clip-bank-row__timing").boundingBox()).x).toBeCloseTo(timing.x);
    }
    if (width === 390) await play.press("Enter");
    else await play.getByText("Training", { exact: true }).click();
    const preview = page.getByRole("dialog", { name: "Player Clip Bank review player" });
    const previewTitle = preview.locator(".idp-clip-preview-title");
    const previewTags = preview.getByRole("group", { name: "Clip tags", exact: true });
    const previewSubPhase = preview.locator(".idp-clip-preview-sub-phase");
    const taggedPrinciples = preview.getByRole("list", { name: "Tagged principles", exact: true });
    await expect(previewTitle.locator("strong")).toHaveText("Training");
    await expect(previewTitle.locator("time")).toHaveText("(2026-11-03)");
    await expect(previewTitle.locator("time")).toHaveAttribute("datetime", "2026-11-03");
    await expect(previewSubPhase).toHaveText("Attacking the box");
    await expect(taggedPrinciples.getByRole("listitem")).toHaveText(["Third Player"]);
    const [titleBounds, tagsBounds, subPhaseBounds, principlesBounds] = await Promise.all([
      previewTitle.boundingBox(), previewTags.boundingBox(), previewSubPhase.boundingBox(), taggedPrinciples.boundingBox(),
    ]);
    expect(principlesBounds.x).toBeGreaterThan(subPhaseBounds.x + subPhaseBounds.width);
    if (width > 760) expect(tagsBounds.x).toBeGreaterThan(titleBounds.x + titleBounds.width);
    else expect(tagsBounds.y).toBeGreaterThan(titleBounds.y + titleBounds.height);
    expect(await previewTags.evaluate((tags) =>
      tags.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true })),
    )).toBe(true);
    await expect(preview.locator(".idp-clip-preview-queue")).toHaveCount(0);
    const reconnectPreview = preview.getByRole("button", { name: "Reconnect local file", exact: true });
    await expect(reconnectPreview).toBeInViewport({ ratio: 1 });
    const closePreviewButton = preview.getByRole("button", { name: "Close preview" });
    await expect(closePreviewButton).toBeInViewport({ ratio: 1 });
    const principles = preview.getByRole("button", { name: "Principles", exact: true });
    const editClip = preview.getByRole("button", { name: "Edit clip", exact: true });
    const clipEditor = page.getByRole("dialog", { name: "Edit clip", exact: true });
    const editPhase = clipEditor.getByRole("combobox", { name: "Phase", exact: true });
    const editSubPhase = clipEditor.getByRole("combobox", { name: "Sub-Phase", exact: true });
    const saveTags = clipEditor.getByRole("button", { name: "Save clip tags", exact: true });
    await expect(editClip).toBeInViewport({ ratio: 1 });
    await expect(editClip.locator("svg")).toBeVisible();
    await editClip.click();
    await expect(clipEditor).toBeInViewport({ ratio: 1 });
    await expect(editSubPhase).toHaveValue("Attacking the box");
    await expect(saveTags).toBeDisabled();
    await clipEditor.getByRole("button", { name: "Cancel", exact: true }).focus();
    await page.keyboard.press("Escape");
    await expect(clipEditor).toBeHidden();
    await expect(editClip).toBeFocused();
    await expect(principles).toHaveAccessibleDescription("1 selected");
    const previewShare = preview.getByRole("button", { name: "View delivery status", exact: true });
    const previewReceipt = previewShare.locator("[data-idp-share-seen-mark]");
    const previewTooltip = previewShare.locator(".idp-share-tooltip");
    await expect(previewShare).toHaveAttribute("data-idp-clip-share", crossingLinkId);
    await expect(previewShare).toHaveAttribute("data-idp-share-status", "visible");
    await expect(previewReceipt).toBeHidden();
    await expect(previewTooltip).toHaveText("Shared with player");
    await expect(previewShare.locator("svg")).toBeVisible();
    await expect(previewShare).toBeInViewport({ ratio: 1 });
    const shareBox = await previewShare.boundingBox();
    expect((await principles.boundingBox()).x).toBeLessThan(shareBox.x);
    expect(shareBox.x + shareBox.width).toBeLessThan((await closePreviewButton.boundingBox()).x);
    await previewShare.click();
    await expect(receiptDialog.getByText("Crossing practice", { exact: true })).toBeVisible();
    await expect(receiptDialog.getByRole("status")).toContainText("This clip was already shared");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Escape");
    await expect(receiptDialog).toBeHidden();
    await expect(previewShare).toBeFocused();
    await expect(preview).toBeVisible();
    const picker = page.getByRole("dialog", { name: "Principles", exact: true });
    const principleSearch = picker.getByRole("searchbox", { name: "Search principles" });
    const subPhaseFilter = picker.getByRole("combobox", { name: "Filter by sub-phase" });
    const selectedCount = picker.locator("[data-idp-clip-principles-count]");
    await principles.click();
    await expect(picker).toBeInViewport({ ratio: 1 });
    await expect(selectedCount).toHaveText("1 selected");
    await expect(principleSearch).toBeFocused();
    const filterBox = await subPhaseFilter.boundingBox();
    const pickerCloseBox = await picker.getByRole("button", { name: "Close principles" }).boundingBox();
    expect(filterBox.x + filterBox.width).toBeLessThan(pickerCloseBox.x);
    await expect(subPhaseFilter).toHaveValue("");
    const phaseNames = [
      "Build with GK", "Build Up", "Creating Phase", "Finishing Phase",
      "High Press vs GK & High Press", "Block Defending", "Box Defending",
      "Offensive Transition", "Defensive Transition", "Goalkicks (Off)",
      "Offensive Set Pieces", "Defensive Set Pieces", "Throw Ins (Off)", "Throw Ins (Def)",
    ];
    const phaseHeadings = picker.getByRole("heading", { level: 3 });
    await expect(phaseHeadings).toHaveText([...phaseNames, "Football Science Core"]);
    await expect(subPhaseFilter.locator("option")).toHaveText(["All sub-phases", ...phaseNames]);
    await expect(picker.getByRole("checkbox", { name: "Drive past press", exact: true })).toHaveCount(1);
    await subPhaseFilter.selectOption("build-up");
    await expect(phaseHeadings).toHaveCount(0);
    await expect(picker.getByRole("checkbox", { name: "Provoke press", exact: true })).toBeVisible();
    await principleSearch.fill("drive past press");
    const drivePastPress = picker.getByRole("checkbox", { name: /Drive past press/ });
    await expect(picker.getByRole("checkbox")).toHaveCount(1);
    await drivePastPress.check();
    await subPhaseFilter.selectOption("build-with-gk");
    await expect(drivePastPress).toBeChecked();
    await subPhaseFilter.selectOption("finishing-phase");
    await expect(picker.getByText("No matching principles.", { exact: true })).toBeVisible();
    await expect(selectedCount).toHaveText("2 selected");
    await subPhaseFilter.selectOption("");
    await expect(drivePastPress).toBeChecked();
    await drivePastPress.uncheck();
    await principleSearch.fill("  box    arrivals  ");
    await expect(picker.getByRole("checkbox")).toHaveCount(1);
    await expect(picker.getByRole("checkbox", { name: /Box Arrivals/ })).toBeVisible();
    await picker.getByRole("button", { name: "Cancel", exact: true }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(picker).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(picker).toBeHidden();
    await expect(principles).toBeFocused();
    await expect(preview).toBeVisible();
    const screen = preview.locator(".idp-clip-preview-video-wrap");
    const screenBox = await screen.boundingBox();
    const previewBox = await preview.boundingBox();
    expect(Math.abs(screenBox.width - previewBox.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(screenBox.x + screenBox.width / 2 - width / 2)).toBeLessThan(2);
    expect(screenBox.height / previewBox.height).toBeGreaterThan(.72);
    const speed = preview.getByRole("combobox", { name: "Playback speed" });
    await expect(speed).toHaveValue("1");
    await expect(speed).toBeDisabled();
    await expect(preview.getByRole("button", { name: "2×" })).toHaveCount(0);

    if (exerciseLocalPlayback) {
      const encoded = execFileSync(ffmpegPath, [
        "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=15",
        "-t", "5", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+frag_keyframe+empty_moov", "-f", "mp4", "pipe:1",
      ]).toString("base64");
      await page.evaluate(async (base64) => {
        const directory = await navigator.storage.getDirectory();
        const handle = await directory.getFileHandle("clip-preview.mp4", { create: true });
        const writable = await handle.createWritable();
        await writable.write(Uint8Array.from(atob(base64), (character) => character.charCodeAt(0)));
        await writable.close();
        window.showOpenFilePicker = async () => [handle];
      }, encoded);
      await reconnectPreview.click();
      const video = preview.locator("video[data-idp-clip-preview-video]");
      await expect.poll(() => video.evaluate((element) => element.readyState)).toBeGreaterThanOrEqual(2);
      expect(await video.evaluate((element) => element.videoWidth)).toBe(320);
      await expect(video).toHaveCSS("object-fit", "contain");
      const startPlayback = preview.getByRole("button", { name: "Play", exact: true });
      if (await video.evaluate((element) => element.paused)) await startPlayback.click();
      await expect.poll(() => video.evaluate((element) => element.currentTime)).toBeGreaterThan(1.1);
      await previewShare.click();
      await expect(receiptDialog).toBeVisible();
      await expect.poll(() => video.evaluate((element) => element.paused)).toBe(true);
      await page.keyboard.press("Escape");
      await expect(receiptDialog).toBeHidden();
      await expect.poll(() => video.evaluate((element) => element.paused)).toBe(false);
      await preview.focus();
      await page.keyboard.press("Space");
      await expect(startPlayback).toBeVisible();
      await expect.poll(() => video.evaluate((element) => element.paused)).toBe(true);
      await page.keyboard.press("Space");
      await expect(preview.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
      await expect(speed).toBeEnabled();
      await speed.selectOption("2");
      await expect(speed).toHaveValue("2");
      expect(await video.evaluate((element) => element.playbackRate)).toBe(2);
      await page.setViewportSize({ width: 390, height: 756 });
      await expect(video).toBeInViewport({ ratio: 1 });
      await expect(preview.getByRole("button", { name: "Close preview" })).toBeInViewport({ ratio: 1 });
      await expect.poll(() => video.evaluate((element) => element.paused && element.currentTime >= 4)).toBe(true);
      await preview.focus();
      await page.keyboard.press("Space");
      await expect.poll(() => video.evaluate((element) => !element.paused && element.currentTime >= 1 && element.currentTime < 2)).toBe(true);
      await expect.poll(() => video.evaluate((element) => element.paused && element.currentTime === 4)).toBe(true);
      await page.setViewportSize({ width, height: 850 });
      await video.evaluate((element) => {
        element.dataset.testRetainedNode = "true";
        element.currentTime = 2;
      });
      await principles.click();
      await expect(picker.getByRole("checkbox", { name: /Third Player/ })).toBeChecked();
      await principleSearch.fill("provoke press");
      const provokePress = picker.getByRole("checkbox", { name: "Provoke press", exact: true });
      await provokePress.check();
      await expect(selectedCount).toHaveText("2 selected");
      await subPhaseFilter.selectOption("finishing-phase");
      await expect(picker.getByText("No matching principles.", { exact: true })).toBeVisible();
      const savePrinciples = picker.getByRole("button", { name: "Save principles" });
      await savePrinciples.click();
      await expect(picker.getByRole("alert")).toHaveText("Principles could not be saved. Try again.");
      await subPhaseFilter.selectOption("");
      await expect(provokePress).toBeChecked();
      await savePrinciples.click();
      await expect(picker).toBeHidden();
      await expect(principles).toHaveAccessibleDescription("2 selected");
      await expect(taggedPrinciples.getByRole("listitem")).toHaveText(["Third Player", "Provoke press"]);
      await expect(video).toHaveAttribute("data-test-retained-node", "true");
      expect(await video.evaluate((element) => element.currentTime)).toBe(2);
      expect(await video.evaluate((element) => element.playbackRate)).toBe(2);
      await expect(speed).toHaveValue("2");
      await expect(principles).toBeFocused();

      await principles.click();
      await expect(provokePress).toBeChecked();
      await provokePress.uncheck();
      await picker.getByRole("checkbox", { name: /Third Player/ }).uncheck();
      await expect(selectedCount).toHaveText("0 selected");
      await savePrinciples.click();
      await expect(picker).toBeHidden();
      await expect(principles).toHaveAccessibleDescription("0 selected");
      await expect(video).toHaveAttribute("data-test-retained-node", "true");
      await expect(crossing.getByText("Third Player", { exact: true })).toHaveCount(0);

      await editClip.click();
      await editPhase.selectOption("In Possession");
      await editSubPhase.selectOption("Build Up");
      await clipEditor.getByRole("combobox", { name: "Outcome", exact: true }).selectOption("Development");
      await saveTags.click();
      await expect(clipEditor).toBeHidden();
      await expect(previewSubPhase).toHaveText("Build Up");
      await expect(taggedPrinciples).toHaveCount(0);
      await expect(subPhaseValue).toHaveText("Build Up");
      await expect(video).toHaveAttribute("data-test-retained-node", "true");
      expect(await video.evaluate((element) => element.currentTime)).toBe(2);
      await expect(speed).toHaveValue("2");
      await expect(editClip).toBeFocused();
    }
    await preview.getByRole("button", { name: "Close preview" }).click();
    await expect(preview).toBeHidden();
    await expect(play).toBeFocused();
    await expect(shared.getByText("Shared", { exact: true })).toBeVisible();
    await expect(shared.locator("time")).toBeHidden();
    await bank.locator('.idp-clip-bank-row input[type="checkbox"]').first().check();
    await expect(bank.getByRole("button", { name: "Open selected (1)" })).toBeVisible();
    await expect(bank.getByRole("searchbox")).toBeVisible();
    await testInfo.attach(`populated-clips-${width}.png`, { body: await bank.screenshot(), contentType: "image/png" });
    await bank.getByRole("searchbox").fill("Crossing");
    await expect(bank.locator(".idp-clip-bank-row")).toHaveCount(1);
    await expect(bank).toContainText("1 of 2 clips");
    await bank.getByRole("searchbox").fill(exerciseLocalPlayback ? "Build Up" : "Attacking the box");
    await expect(crossing).toBeVisible();
    await expect(defending).toHaveCount(0);
    await bank.getByRole("searchbox").fill("no-match");
    await expect(bank.getByRole("status")).toHaveText("No clips match this search.");
    await expect(columns).toHaveCount(0);
    await expect(bank).toContainText("0 of 2 clips");
    await bank.getByRole("searchbox").fill("");
    await expect(bank.locator(".idp-clip-bank-row")).toHaveCount(2);
    await bank.locator('.idp-clip-bank-row input[type="checkbox"]').last().check();
    await bank.getByRole("button", { name: "Open selected (2)" }).click();
    await expect(reconnectPreview).toBeVisible();
    const progress = preview.locator(".idp-clip-preview-progress");
    const transport = preview.locator(".idp-clip-preview-transport");
    const [progressBox, transportBox, speedBox] = await Promise.all([
      progress.boundingBox(), transport.boundingBox(), speed.boundingBox(),
    ]);
    expect(progressBox.x).toBeGreaterThan(transportBox.x + transportBox.width);
    expect(progressBox.x + progressBox.width).toBeLessThan(speedBox.x);
    expect(progressBox.width).toBeGreaterThan(width * (width >= 768 ? .5 : .15));
    expect(Math.abs(progressBox.y + progressBox.height / 2 - speedBox.y - speedBox.height / 2)).toBeLessThan(2);
    expect(speedBox.x + speedBox.width).toBeLessThanOrEqual(width);
    const clipQueue = preview.locator(".idp-clip-preview-queue");
    await closePreviewButton.press("Tab");
    await expect(previewTitle.locator("strong")).toHaveText("NCC - Denver");
    await expect(preview.locator("[data-idp-clip-preview-next]")).toBeDisabled();
    await page.keyboard.press("Shift+Tab");
    await expect(preview.locator("[data-idp-clip-preview-prev]")).toBeDisabled();
    await expect(reconnectPreview).toBeVisible();
    const screenHeight = () => screen.evaluate((element) => element.getBoundingClientRect().height);
    const beforeQueue = await screenHeight();
    await expect(clipQueue.locator(".idp-clip-preview-queue-popover")).toBeHidden();
    expect(await previewTitle.locator("time").evaluate((date) => date.scrollWidth - date.clientWidth)).toBe(0);
    if (width === 390) {
      await page.setViewportSize({ width: 320, height: 850 });
      await expect(previewTitle.locator("time")).toBeInViewport({ ratio: 1 });
      await expect(closePreviewButton).toBeInViewport({ ratio: 1 });
      await page.setViewportSize({ width, height: 850 });
    }
    await clipQueue.locator("summary").click();
    await expect(clipQueue.locator(".idp-clip-preview-queue-popover")).toBeInViewport({ ratio: 1 });
    expect(await screenHeight()).toBeCloseTo(beforeQueue);
    await clipQueue.getByRole("button", { name: /NCC - Denver/ }).click();
    await expect(previewTitle.locator("strong")).toHaveText("NCC - Denver");
    await expect(previewTitle.locator("time")).toHaveText("(2026-11-01)");
    await expect(previewTags).toHaveCount(0);
    await expect(editClip).toHaveCount(0);
    await expect(previewShare).toHaveAttribute("data-idp-clip-delivery-id", defendingId);
    await expect(previewReceipt).toBeVisible();
    await expect(previewShare).toHaveAccessibleDescription(viewedTooltip);
    await previewShare.hover();
    await expect(previewTooltip).toHaveText(viewedTooltip);
    await expect(previewTooltip).toBeInViewport({ ratio: 1 });
    await previewShare.click();
    await expect(receiptDialog.getByText("NCC - Denver", { exact: true })).toBeVisible();
    await expect(receiptDialog.getByRole("status")).toContainText(viewedStatus);
    await receiptDialog.getByRole("button", { name: "Close", exact: true }).click();
    await principles.click();
    await expect(picker.getByText("No principles selected.")).toBeVisible();
    await expect(picker.getByRole("button", { name: "Save principles" })).toHaveCount(0);
    await picker.getByRole("button", { name: "Done" }).focus();
    await page.keyboard.press("Escape");
    await expect(picker).toBeHidden();
    await expect(preview).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(preview).toBeHidden();
    if (exerciseLocalPlayback) {
      await openBank();
      await expect(crossing.getByText("Third Player", { exact: true })).toHaveCount(0);
      expect(principleSaves).toBe(3);
      await expect(subPhaseValue).toHaveText("Build Up");
      await play.click();
      await editClip.click();
      await expect(clipEditor.getByRole("combobox", { name: "Outcome", exact: true })).toHaveValue("Development");
      await editSubPhase.selectOption("");
      await saveTags.click();
      await expect(clipEditor).toBeHidden();
      await expect(previewTitle.locator("strong")).toHaveText("Training");
      await expect(previewTags).toHaveCount(0);
      await expect(subPhase).toHaveCount(0);
      const link = preview.locator("[data-idp-clip-focus-open]");
      await link.click();
      const dialog = page.getByRole("dialog", { name: "Link clip to focus" });
      await dialog.getByLabel("Player focus").selectOption({ label: "Find space" });
      await dialog.getByRole("button", { name: "Save link" }).click();
      await expect(link).toHaveText("Focus ✓");
      await link.click();
      await expect(dialog.getByLabel("Player focus")).toHaveValue(crossingId);
      await dialog.getByLabel("Player focus").selectOption("");
      await dialog.getByRole("button", { name: "Remove link" }).click();
      await expect(link).toHaveText("+ Focus");
      await preview.getByRole("button", { name: "Close preview" }).click();
      await bank.getByRole("searchbox").fill("Build Up");
      await expect(bank.getByRole("status")).toHaveText("No clips match this search.");
      expect(tagSaves).toBe(2);
    }

    const outcomes = ["Development", "Positive", "Neutral"];
    const shortLabels = ["Follow pressure", "1v1", "Cover"];
    const longLabels = ["Create a free player behind the first line", "Find the third player", "Keep the far side available"];
    clipBank = Array.from({ length: 28 }, (_, index) => ({
      id: `clip-${index + 1}`,
      playerId: "p1",
      clipInstanceId: [crossingId, defendingId, unsharedId][index],
      videoTitle: `Training session ${index + 1} — first-team progression against high pressure`,
      phase: index === 0 ? "Offensive Transition" : "In Possession",
      sub_phase: ["Offensive Transition", "Unit", ""][index] ?? "Receive beyond the first line while keeping the next passing lane open",
      matchDate: `2026-11-${String(index + 1).padStart(2, "0")}`,
      outcome: outcomes[index] || "Positive",
      miniGamePrinciples: index < outcomes.length ? [] : (index === 27 ? shortLabels : longLabels).map(label => ({ label })),
      startMs: 2_624_000,
      endMs: 2_639_000,
    }));
    await openBank();
    const rows = bank.locator(".idp-clip-bank-row");
    await expect(bank.getByText("28 clips", { exact: true })).toBeVisible();
    await expect(rows).toHaveCount(24);
    await expect(rows.getByText(/^(Development|Positive|Neutral)$/)).toHaveCount(0);
    const tags = rows.first().locator(".idp-clip-bank-row__meta");
    const visibleTags = tags.locator("span:not(.is-principle-count):visible");
    const remainder = tags.locator(".is-principle-count");
    if (width === 1450) {
      await expect(visibleTags).toHaveText(shortLabels);
      await expect(remainder).toBeHidden();
      // Resize only the column, as happens when a receipt arrives.
      const widths = await visibleTags.evaluateAll(items => items.map(item => item.getBoundingClientRect().width));
      await tags.evaluate((cell, size) => { cell.style.width = size + "px"; }, widths[0] + widths[1] + 42);
      await expect(visibleTags).toHaveText(shortLabels.slice(0, 2));
      await expect(remainder).toHaveAttribute("title", "Cover");
      await tags.evaluate((cell, size) => { cell.style.width = size + "px"; }, widths[1] + widths[2] + 42);
      await expect(visibleTags).toHaveText(shortLabels.slice(1));
      await expect(remainder).toHaveText("+1");
      await expect(remainder).toHaveAttribute("title", "Follow pressure");
      await tags.evaluate(cell => { cell.style.width = "70px"; });
      await expect(visibleTags).toHaveText(["1v1"]);
      await expect(remainder).toHaveText("+2");
      await expect(remainder).toHaveAttribute("title", "Follow pressure · Cover");
      await tags.evaluate(cell => cell.style.removeProperty("width"));
      await expect(visibleTags).toHaveText(shortLabels);
      await expect(remainder).toBeHidden();
    }
    await expect.poll(() => tags.evaluate(cell => cell.scrollWidth - cell.clientWidth)).toBeLessThanOrEqual(1);
    const longTags = rows.nth(1).locator(".idp-clip-bank-row__meta");
    await expect.poll(() => longTags.evaluate(cell => {
      const labels = [...cell.querySelectorAll("span:not(.is-principle-count)")];
      const hidden = labels.filter(label => label.hidden).map(label => label.title);
      const counter = cell.querySelector(".is-principle-count");
      return labels.some(label => !label.hidden) && cell.scrollWidth <= cell.clientWidth + 1 &&
        (hidden.length ? !counter.hidden && counter.textContent === "+" + hidden.length &&
          counter.title === hidden.join(" · ") : counter.hidden);
    })).toBe(true);
    const rowBounds = await rows.evaluateAll((items) => items.map((el) => {
      const { left, right, height } = el.getBoundingClientRect();
      return { left, right, height, overflow: el.scrollWidth - el.clientWidth };
    }));
    const heightLimit = width === 390 ? 102 : 58;
    expect(Math.max(...rowBounds.map(({ height }) => height))).toBeLessThanOrEqual(heightLimit);
    expect(rowBounds.filter(({ left, right, overflow }) => left < 0 || right > width || overflow > 1)).toEqual([]);
    await bank.getByRole("button", { name: "Show 4 more" }).click();
    await expect(rows).toHaveCount(28);
    await expect(bank.getByRole("button", { name: "Show 4 more" })).toHaveCount(0);
    const savedTransition = bank.locator('[data-idp-clip-play="clip-1"]').locator(".idp-clip-bank-row__sub-phase span");
    await expect(savedTransition).toHaveText("Offensive Transition");
    await expect(bank.locator('[data-idp-clip-play="clip-2"]').locator(".idp-clip-bank-row__sub-phase")).toHaveCount(0);
    await expect(rows.filter({ has: page.locator('[data-idp-clip-play="clip-1"]') }).getByText("Shared", { exact: true })).toBeVisible();
    await expect(rows.filter({ has: page.locator('[data-idp-clip-play="clip-2"]') }).getByText("Viewed", { exact: true })).toBeVisible();
    await expect(rows.filter({ has: page.locator('[data-idp-clip-play="clip-3"]') }).locator("[data-idp-clip-receipt]")).toBeHidden();
    if (width === 1450) {
      await page.setViewportSize({ width: 1180, height: 763 });
      const heading = columns.getByText("Sharing", { exact: true });
      const principles = columns.getByText("Principles", { exact: true });
      const withReceipts = await principles.boundingBox();
      const before = await heading.boundingBox();
      await bank.getByRole("searchbox").fill("Training session 3 —");
      await expect(rows).toHaveCount(1);
      const share = await rows.getByRole("button", { name: "Share clip with player" }).boundingBox();
      const after = await heading.boundingBox();
      const available = await principles.boundingBox();
      expect(after.x).toBeCloseTo(before.x);
      expect(after.x + after.width / 2).toBeCloseTo(share.x + share.width / 2);
      expect(available.width).toBeGreaterThan(withReceipts.width + 50);
      expect(share.x - available.x - available.width).toBeLessThan(30);
    }
    await bank.getByRole("searchbox").fill("Development");
    await expect(rows).toHaveCount(1);
    await expect(rows.first().locator("[data-idp-clip-play]")).toHaveAttribute("data-idp-clip-play", "clip-1");
    await bank.getByRole("searchbox").fill("Training session 1 —");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("2026-11-01");
  });
}

test("a delayed clip share cannot follow a player, workspace or permission change", async ({ page }) => {
  await page.route("**/__idp-share-test", route => route.fulfill({
    contentType: "text/html", body: '<main><button data-idp-clip-share="clip">Share</button></main>',
  }));
  await page.route("**/idp-clip-sharing.mjs*", route => route.fulfill({
    contentType: "text/javascript", body: "export function openIdpClipSharing() { window.opens++; }",
  }));
  await page.goto("/__idp-share-test");
  const result = await page.evaluate(async () => {
    const { handleIdpClipSharingClick } = await import("/src/modules/idp/idp-player-sharing.mjs");
    const root = document.querySelector("main");
    const trigger = root.querySelector("button");
    window.opens = 0;
    const counts = [];
    for (const change of ["player", "workspace", "permission", "team", "none"]) {
      let open;
      let playerId = "first";
      const context = { ui: { idpWorkspace: root }, teamName: "North Carolina Courage",
        team: { id: "one" }, currentUser: { role: "coach", id: "coach" }, canEdit: () => true };
      const runtime = { context, runAction: action => { open = action; }, store: {
        getState: () => ({ ui: { selectedPlayerId: playerId }, playerDetail: { profile: { playerId } } }),
      } };
      handleIdpClipSharingClick({ target: trigger, preventDefault() {} }, runtime);
      const pending = open();
      if (change === "player") playerId = "second";
      if (change === "workspace") root.hidden = true;
      if (change === "permission") context.canEdit = () => false;
      if (change === "team") context.team.id = "two";
      await pending;
      counts.push(window.opens);
      root.hidden = false;
    }
    return counts;
  });
  expect(result).toEqual([0, 0, 0, 0, 1]);
});

test("retries a previewed Clip Bank upload and resumes a selected clip without cutting another copy", async ({ page }) => {
  const sharingRequests = [];
  page.on("request", request => {
    const file = new URL(request.url()).pathname.split("/").pop();
    if (["idp-clip-sharing.mjs", "playerClipDeliveryService.js"].includes(file)) sharingRequests.push(file);
  });
  await page.setViewportSize({ width: 390, height: 756 });
  const profile = { playerId: "test-player", playerName: "Test Player" };
  const uuid = (last) => `829a87bc-9a8d-4205-966e-fccaa83b624${last}`;
  const [clipInstanceId, matchId, videoId, clipDeliverySourceId, exportManifestId, assetId] = "123456".split("").map(uuid);
  const clip = {
    id: "bank-row", playerId: profile.playerId, videoTitle: "Test training clip", clipInstanceId, matchId, videoId,
    clipDeliverySourceId, clipDeliveryDurationMs: 60_000, startMs: 20_000, endMs: 35_000, matchDate: "2026-11-28",
  };
  const pendingClip = {
    id: "pending-row", playerId: profile.playerId, videoTitle: "Previously uploaded clip",
    clipInstanceId: uuid("7"), startMs: 2_000, endMs: 17_000, matchDate: "2026-11-27",
  };
  const unitClip = {
    id: "unit-row", playerId: profile.playerId, videoTitle: "Defending unit clip",
    clipInstanceId: uuid("9"), startMs: 2_000, endMs: 17_000, matchDate: "2026-11-26",
  };
  const pendingAssetId = uuid("8");
  const unitAssetId = uuid("a");
  const pendingStatus = {
    clipId: pendingClip.clipInstanceId, recipientId: profile.playerId, status: "uploading", assetId: pendingAssetId,
  };
  const delivery = [];
  const statuses = new Map([
    [pendingClip.clipInstanceId, pendingStatus],
    [unitClip.clipInstanceId, { ...pendingStatus, clipId: unitClip.clipInstanceId, assetId: unitAssetId, shareMode: "unit" }],
  ]);
  let heldLookup;
  let releaseLookup;
  const waitForStaleLookup = new Promise((resolve) => { heldLookup = resolve; });
  const waitForConfirmation = new Promise((resolve) => { releaseLookup = resolve; });
  const isStatusRequest = (response) => new URL(response.url()).searchParams.get("action") === "player-clip-delivery-status";
  const readyAsset = (id, clipId) => ({ id, clipId, status: "ready", visibility: "targets", targetCount: 1,
    manifest: { delivery: "player-clip" } });
  let uploads = 0;
  let verificationAttemptsAfterUpload = 0;
  const coachMessage = "Press early, then scan before receiving.\nGood first touch.";
  const bytes = Buffer.from([1, 2, 3]);
  const sha256 = "a".repeat(64);
  await page.route("**/__idp-clips-test", (route) => route.fulfill({
    contentType: "text/html",
    body: '<html><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/src/modules/idp/idp.css"></head><body><main id="idpWorkspace"></main></body></html>',
  }));
  await page.route("**/api/idp?*", (route) => {
    const action = new URL(route.request().url()).searchParams.get("action");
    expect(route.request().method()).toBe("GET");
    return route.fulfill({ json: action === "dashboard" ? { players: [{ profile }] } : { profile, focuses: [], clipBank: [clip, pendingClip, unitClip] } });
  });
  await page.route("**/__test-bridge/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.split("/__test-bridge/")[1];
    if (path === "session") return route.fulfill({ json: { sessionToken: "test", expiresAt: "2099-01-01T00:00:00Z" } });
    if (path === "capabilities") return route.fulfill({ json: { capabilities: ["render-export", "publish-export"] } });
    if (path === "jobs/render-export") {
      const spec = JSON.parse(Buffer.from(request.headers()["x-football-science-export-spec"], "base64url").toString());
      expect(request.postDataBuffer()).toEqual(bytes);
      expect(spec.sourceIdentifier).toBe(clip.localVideoIdentifier);
      expect(spec.analysis).toMatchObject({ clipId: clipInstanceId, sourceId: clipDeliverySourceId });
      expect([spec.startMs, spec.endMs]).toEqual([20_000, 35_000]);
      delivery.push("render");
      return route.fulfill({ json: { statusUrl: "/__test-bridge/render-status" } });
    }
    if (path === "render-status") {
      return route.fulfill({ json: { job: { status: "succeeded", result: { artifactId: "test", fileName: "clip.mp4", sizeBytes: 500, sha256 } } } });
    }
    if (path === "jobs/publish-export") {
      expect(request.postDataJSON()).toMatchObject({ assetId, exportArtifactId: "test" });
      delivery.push("upload");
      uploads += 1;
      return route.fulfill({ json: { statusUrl: "/__test-bridge/upload-status" } });
    }
    expect(path).toBe("upload-status");
    const job = uploads === 1 ? { status: "failed", error: "Test upload interrupted." } : { status: "succeeded" };
    return route.fulfill({ json: { job } });
  });
  await page.route("**/api/video-analysis?*", async (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      const query = new URL(request.url()).searchParams;
      expect(query.get("action")).toBe("player-clip-delivery-status");
      expect(query.get("includeTeamShared")).toBe("true");
      expect(query.get("recipientId")).toBe(profile.playerId);
      expect(query.get("clipIds")?.split(",")).toEqual([clipInstanceId, pendingClip.clipInstanceId, unitClip.clipInstanceId]);
      const deliveries = [...statuses.values()];
      if (uploads === 0) deliveries.push({
        clipId: clipInstanceId, recipientId: "another-player", status: "ready", assetId: uuid("b"), viewedAt: "2026-12-02T19:21:00.000Z",
      });
      if (uploads === 1) {
        heldLookup();
        await waitForConfirmation;
      }
      return route.fulfill({ json: { deliveries } });
    }
    const input = request.postDataJSON();
    delivery.push(input.action);
    if (input.action === "resume-player-clip-delivery") {
      if (input.clipId === unitClip.clipInstanceId) {
        expect(input).toEqual({
          action: "resume-player-clip-delivery", clipId: unitClip.clipInstanceId,
          recipientId: profile.playerId, assetId: unitAssetId,
        });
        return route.fulfill({ status: 425, json: { ok: false, reason: "The upload is still missing." } });
      }
      expect(input).toEqual({
        action: "resume-player-clip-delivery", clipId: pendingClip.clipInstanceId,
        recipientId: profile.playerId, assetId: pendingAssetId,
      });
      statuses.set(pendingClip.clipInstanceId, { ...pendingStatus, status: "ready" });
      return route.fulfill({ json: { asset: readyAsset(pendingAssetId, pendingClip.clipInstanceId) } });
    }
    if (input.action === "save-export-manifest") {
      expect(input.exportManifest).toMatchObject({ clipId: clipInstanceId, sourceId: clipDeliverySourceId, startMs: 20_000, endMs: 35_000 });
      return route.fulfill({ json: { exportManifest: { id: exportManifestId } } });
    }
    if (input.action === "reserve-portable-media") {
      expect(input.portableMedia).toMatchObject({ delivery: "player-clip", clipId: clipInstanceId, exportManifestId });
      expect(input.portableMedia.coachMessage).toBe(coachMessage);
      expect(input.portableMedia.shareTargets).toEqual([{ targetType: "player", targetId: profile.playerId, accessLevel: "view" }]);
      statuses.set(clipInstanceId, { clipId: clipInstanceId, recipientId: profile.playerId, status: "uploading", assetId });
      return route.fulfill({ json: { asset: { id: assetId, status: "uploading" }, upload: { assetId } } });
    }
    expect(input).toEqual({ action: "complete-portable-media", assetId });
    if (uploads === 1) return route.fulfill({ status: 425, json: { ok: false, reason: "The upload is still missing." } });
    verificationAttemptsAfterUpload += 1;
    if (verificationAttemptsAfterUpload === 1) {
      return route.fulfill({ status: 503, json: { ok: false, reason: "Storage verification temporarily unavailable." } });
    }
    statuses.set(clipInstanceId, { ...statuses.get(clipInstanceId), status: "ready" });
    return route.fulfill({ json: { asset: readyAsset(assetId, clipInstanceId) } });
  });
  await page.goto("/__idp-clips-test");
  clip.localVideoIdentifier = await page.evaluate(async () => {
    const { localVideoIdentifierForFile } = await import("/src/modules/video-analysis/services/localVideoBridgeService.js");
    const directory = await navigator.storage.getDirectory();
    const handle = await directory.getFileHandle("original.mp4", { create: true });
    const writable = await handle.createWritable();
    await writable.write(new Uint8Array([1, 2, 3]));
    await writable.close();
    let blockPicker = true;
    window.showOpenFilePicker = async () => {
      if (!blockPicker) return [handle];
      blockPicker = false;
      throw new DOMException("Picker unavailable", "NotAllowedError");
    };
    window.FOOTBALL_SCIENCE_LOCAL_VIDEO_BRIDGE_URL = window.location.origin + "/__test-bridge";
    // The range dialog is tested with deterministic source metadata. Local rendering is fulfilled by the bridge fixture.
    const src = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "src");
    Object.defineProperty(HTMLMediaElement.prototype, "src", { ...src, set(value) {
      if (!this.closest(".idp-clip-share-dialog")) return src.set.call(this, value);
      Object.defineProperty(this, "duration", { value: 60 });
      queueMicrotask(() => this.dispatchEvent(new Event("loadedmetadata")));
    } });
    return localVideoIdentifierForFile(await handle.getFile());
  });
  await page.evaluate(async () => {
    const module = await import("/src/modules/idp/index.mjs");
    const root = document.getElementById("idpWorkspace");
    root.addEventListener("click", module.handleClick);
    root.addEventListener("change", module.handleChange);
    module.render({
      ui: { idpWorkspace: root }, win: window, canEdit: () => true,
      currentUser: { role: "coach", id: "idp-coach" }, teamName: "North Carolina Courage",
    });
  });
  await page.locator('[data-idp-player="test-player"]').click();
  await page.getByRole("button", { name: "Clip Bank", exact: true }).click();
  await expect(page.getByText("3 clips", { exact: true })).toBeVisible();
  const rows = page.locator(".idp-clip-bank-row");
  const first = rows.filter({ has: page.locator('[data-idp-clip-play="bank-row"]') });
  const second = rows.filter({ has: page.locator('[data-idp-clip-play="pending-row"]') });
  const third = rows.filter({ has: page.locator('[data-idp-clip-play="unit-row"]') });
  await expect(second.getByRole("button", { name: "Resume clip sharing" })).toBeVisible();
  const trigger = first.getByRole("button", { name: "Share clip with player" });
  expect(sharingRequests).toEqual([]);
  await trigger.evaluate(button => { button.click(); button.click(); });
  const dialog = page.getByRole("dialog", { name: "Share clip", exact: true });
  await expect(dialog.getByText("Preview for Test Player")).toBeVisible();
  expect(sharingRequests).toEqual(["idp-clip-sharing.mjs", "playerClipDeliveryService.js"]);
  await expect(trigger).not.toHaveAttribute("aria-busy", "true");
  const message = dialog.getByRole("textbox", { name: "Message to player (optional)" });
  await expect(message).toHaveAttribute("maxlength", "1000");
  await message.fill("Unsent draft");
  const reconnect = dialog.getByRole("button", { name: "Reconnect original video" });
  await reconnect.click();
  await expect(dialog.getByRole("status")).toContainText("Picker unavailable");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), reconnect.click()]);
  await chooser.setFiles({ name: "wrong.mp4", mimeType: "video/mp4", buffer: Buffer.from("different") });
  await expect(dialog.getByRole("status")).toContainText("does not match the clip’s original video");
  await expect(dialog.getByRole("button", { name: "Share with player", exact: true })).toBeHidden();
  expect(delivery).toEqual([]);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await first.locator("[data-idp-clip-play]").click();
  const preview = page.getByRole("dialog", { name: "Player Clip Bank review player" });
  const previewShare = preview.locator("[data-idp-clip-share]");
  await expect(previewShare).toHaveAttribute("data-idp-clip-delivery-status", "unsent");
  await expect(previewShare.locator(".idp-share-slash")).toBeVisible();
  await expect(previewShare.locator(".idp-share-tooltip")).toHaveText("Not shared");
  await previewShare.click();
  await expect(message).toHaveValue("");
  await message.fill(`  ${coachMessage}  `);
  await reconnect.click();
  await expect(dialog.getByText("0:20 – 0:35 · 15 seconds")).toBeVisible();
  const confirm = dialog.getByRole("button", { name: "Share with player", exact: true });
  await expect(confirm).toBeInViewport();
  expect(delivery).toEqual([]);
  await confirm.click();
  await expect(dialog.getByRole("status")).toContainText("Test upload interrupted.");
  await expect(message).toHaveValue(`  ${coachMessage}  `);
  await expect(message).not.toBeEditable();
  await expect(message).toHaveAccessibleDescription("This message is saved with this share.");
  await waitForStaleLookup;
  await dialog.getByRole("button", { name: "Retry share", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("Shared with Test Player.");
  expect(delivery).toEqual([
    "render", "save-export-manifest", "reserve-portable-media", "upload", "complete-portable-media",
    "upload", "complete-portable-media", "complete-portable-media",
  ]);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(preview.getByRole("button", { name: "View delivery status", exact: true })).toBeFocused();
  await expect(previewShare.locator(".idp-share-slash")).toBeHidden();
  await expect(previewShare.locator("[data-idp-share-seen-mark]")).toBeHidden();
  await expect(previewShare.locator(".idp-share-tooltip")).toHaveText("Shared with player");
  await preview.getByRole("button", { name: "Close preview", exact: true }).click();
  const staleResponse = page.waitForResponse(isStatusRequest);
  releaseLookup();
  await (await staleResponse).finished();
  await expect(first.getByRole("button", { name: "View delivery status" })).toBeVisible();
  await expect(first.locator("[data-idp-clip-receipt-label]")).toHaveText("Shared");
  await expect(first.locator("[data-idp-clip-receipt] time")).toBeHidden();
  await first.getByRole("checkbox").check();
  await second.getByRole("checkbox").check();
  await third.getByRole("checkbox").check();
  const beforeQueue = [...delivery];
  await page.getByRole("button", { name: "Share selected (3)" }).click();
  await expect(dialog.getByText("Clip 1 of 3")).toBeVisible();
  await expect(message).toBeHidden();
  await expect(dialog.getByRole("status")).toContainText("available under Video");
  await expect(reconnect).toBeHidden();
  await dialog.getByRole("button", { name: "Next clip" }).click();
  await expect(dialog.getByText("Clip 2 of 3")).toBeVisible();
  await expect(message).toBeHidden();
  await expect(dialog.getByRole("status")).toContainText("Any message added earlier goes with it.");
  await expect(reconnect).toBeHidden();
  expect(delivery).toEqual(beforeQueue);
  await dialog.getByRole("button", { name: "Resume sharing", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("Shared with Test Player.");
  expect(delivery).toEqual([...beforeQueue, "resume-player-clip-delivery"]);
  await dialog.getByRole("button", { name: "Next clip" }).click();
  await expect(dialog.getByText("Clip 3 of 3")).toBeVisible();
  await dialog.getByRole("button", { name: "Resume sharing", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("Open this clip in FS Player to retry the unit delivery.");
  await expect(reconnect).toBeHidden();
  expect(delivery).toEqual([...beforeQueue, "resume-player-clip-delivery", "resume-player-clip-delivery"]);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(second.getByRole("button", { name: "View delivery status" })).toBeVisible();
  await expect(second.locator("[data-idp-clip-receipt-label]")).toHaveText("Shared");
  await expect(second.locator("[data-idp-clip-receipt] time")).toBeHidden();
  await expect(second.locator("[data-idp-share-seen-mark]")).toBeHidden();
});
