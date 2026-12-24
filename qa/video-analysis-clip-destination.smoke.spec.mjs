import { expect, test } from "@playwright/test";

test("Clip Library plus chooses, cancels, creates or appends to a saved playlist", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  await page.addInitScript(() => {
    const matchId = "2a4e615e-f3e7-4fc7-bb70-a02db63c9152";
    const clip = { id: "bell", matchId, phase: "In Possession", subPhase: "Build Up", startMs: 177000, endMs: 192000 };
    window.__videoAnalysisSmokeClips = [clip];
    window.__videoAnalysisInitialState = { status: "ready", view: "workspace", canEdit: true, activeAnalysisRoomTab: "match-report",
      match: { id: matchId, title: "Seattle" }, clips: [clip] };
    const row = { id: "lane", label: "Seattle review", kind: "manual", clipIds: ["previous"],
      query: { source: "fs-player-playlist", playlistKey: "first", clipEdits: { previous: { note: "Keep this" } } } };
    const timeline = { id: "first", matchId, revision: 4, title: "Seattle", rows: [row] };
    const presentations = [{ id: "saved", title: "Team meeting" }];
    window.writes = [];
    window.__videoAnalysisSmokeRequest = (url, options) => {
      const action = url.searchParams.get("action");
      if (action === "timelines") return Response.json({ timelines: [timeline,
        { ...timeline, id: "second", matchId: "other", title: "Denver" }] });
      if (action === "list-presentations") return Response.json({ presentations });
      if (!["save-timeline", "add-presentation-clip"].includes(action)) return;
      const body = JSON.parse(options.body);
      window.writes.push(body);
      if (action === "save-timeline") {
        Object.assign(timeline, body.timeline, { revision: 5 });
        return Response.json({ timeline });
      }
      if (window.failSave) return Response.json({ reason: "Save failed" }, { status: 409 });
      const presentation = { id: body.presentationId || "new", title: body.title || "Team meeting",
        sections: [{ id: "section", items: [{ id: "item", clipId: body.clipId }] }] };
      if (!body.presentationId) presentations.push(presentation);
      return Response.json({ presentation });
    };
  });
  await page.goto("/qa/video-analysis-browser-smoke.html");
  const plus = page.getByRole("button", { name: "Add to playlist", exact: true });
  const dialog = page.getByRole("dialog", { name: "Add to playlist" });
  const select = dialog.getByRole("combobox");
  const add = dialog.getByRole("button", { name: "Add clip", exact: true });
  const writes = () => page.evaluate(() => window.writes);
  await plus.click();
  await expect(dialog).toContainText("0:02:57");
  await expect(add).toBeDisabled();
  await expect(select.locator('option[value="timeline:second:lane"]')).toHaveJSProperty("disabled", true);
  await select.selectOption("presentation:saved");
  await dialog.screenshot({ path: testInfo.outputPath("destination.png") });
  await dialog.getByText("Cancel").click();
  await expect(plus).toBeFocused();
  expect(await writes()).toEqual([]);
  await plus.click();
  await select.selectOption("timeline:first:lane");
  await add.click();
  await expect(page.locator(".video-analysis-toast")).toContainText("Seattle review");
  expect((await writes())[0].timeline).toMatchObject({ revision: 4, id: "first", rows: [
    { clipIds: ["previous", "bell"], query: { clipEdits: { previous: { note: "Keep this" } } } },
  ] });
  await plus.click();
  await expect(select.locator('option[value="timeline:first:lane"]')).toHaveJSProperty("disabled", true);
  await select.selectOption("presentation:saved");
  await page.evaluate(() => { window.failSave = true; });
  await add.click();
  await expect(dialog.getByRole("alert")).toHaveText("Save failed");
  await page.evaluate(() => { window.failSave = false; });
  await add.click();
  await expect(page.locator(".video-analysis-toast")).toContainText("Team meeting");
  expect((await writes())[2]).toEqual({ action: "add-presentation-clip", clipId: "bell", presentationId: "saved" });
  await page.setViewportSize({ width: 375, height: 720 });
  await plus.click();
  await dialog.getByText("New playlist").click();
  const create = dialog.getByText("Create & add clip");
  await dialog.getByRole("textbox").fill("  ");
  await expect(create).toBeDisabled();
  await dialog.getByRole("textbox").fill("  Player review  ");
  await dialog.screenshot({ path: testInfo.outputPath("new.png") });
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await create.click();
  await expect(page.locator(".video-analysis-toast")).toContainText("Player review");
  expect((await writes())[3]).toEqual({ action: "add-presentation-clip", clipId: "bell", title: "Player review" });
  await page.getByRole("button", { name: "Playlists", exact: true }).click();
  await expect(page.locator(".video-analysis-playlist-library")).toContainText("Player review");
});
