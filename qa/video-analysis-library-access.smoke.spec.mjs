import { test, expect } from "@playwright/test";

async function setup(page, admin = true) {
  await page.addInitScript(admin => {
    if (admin) window.__videoAnalysisSmokeUser = {
      id: "manager", role: "admin", clubId: "club-ncc", teamId: "team-ncc-first", status: "active",
    };
    const matchId = "829a87bc-9a8d-4205-966e-fccaa83b6231";
    const clip = { id: "example-clip", matchId, videoId: "example-video", startMs: 1000, endMs: 3000 };
    window.__videoAnalysisSmokeClips = [clip];
    window.__videoAnalysisSmokeTimelines = [{ id: "demo", matchId, revision: 1, title: "Timeline",
      rows: [{ id: "list", label: "Team clips", kind: "manual", clipIds: [clip.id],
        query: { source: "fs-player-playlist", playlistKey: "key" } }] }];
    window.__videoAnalysisInitialState = { view: "library", canEdit: true, match: { id: matchId }, video: { id: clip.videoId } };
    const staff = [
      { id: "a", name: "Alex Lind", role: "coach", hasAccess: false },
      { id: "b", name: "Sam Berg", role: "analyst", hasAccess: true },
      ...Array.from({ length: 7 }, (_, i) => ({ id: "c" + i, name: "Long name with multiple family names " + i, role: "coach", hasAccess: false })),
    ];
    window.__videoAnalysisSmokeRequest = (url, options) => {
      const action = url.searchParams.get("action");
      if (action === "playlist-inbox") return Response.json({ shares: [] });
      if (action === "playlist-staff") return Response.json({ staff: staff.filter(person => person.hasAccess) });
      if (action !== "fs-player-library" || url.pathname !== "/api/admin-users") return;
      if (options.method === "GET") return Response.json({ actorId: "manager", staff });
      if (options.method === "PATCH") {
        const body = JSON.parse(options.body);
        if (window.rejectSave) return Response.json({ reason: "Access changed. Refresh." }, { status: 409 });
        const member = staff.find(person => person.id === body.id);
        member.hasAccess = body.grant;
        return Response.json({ member });
      }
    };
  }, admin);
  await page.goto("/qa/video-analysis-browser-smoke.html?workspace=analysis-room");
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
}

const button = (root, name) => root.getByRole("button", { name, exact: true });
const writes = page => page.evaluate(() => window.__videoAnalysisRequests
  .filter(row => row.action === "fs-player-library" && row.body.id).map(row => row.body));

for (const width of [1470, 360]) test("grant, cancel, revoke and refresh recipients at " + width, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 763 });
  await setup(page);
  const dialog = page.getByRole("dialog", { name: "Library access" });
  const calendar = button(page, "Library access");
  await expect(calendar).toBeVisible();
  await page.screenshot({ path: info.outputPath("calendar.png") });
  await calendar.click();
  const give = button(dialog, "Give access to Alex Lind");
  await expect(give).toBeVisible();
  await expect(dialog.getByText("Has access (1)")).toBeVisible();
  expect(await dialog.evaluate(el => [el, el.querySelector("[data-members]")].every(node => node.scrollWidth <= node.clientWidth))).toBe(true);
  await page.screenshot({ path: info.outputPath("directory.png") });
  const search = dialog.getByRole("searchbox");
  const position = await search.boundingBox();
  await search.fill("alex");
  await expect(dialog.getByText("Sam Berg")).toHaveCount(0);
  expect((await search.boundingBox()).y).toBe(position.y);
  await give.click();
  await expect(dialog.getByText(/switch their FS Player/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(give).toBeFocused();
  expect(await writes(page)).toEqual([]);
  await give.click();
  await button(dialog, "Give access").click();
  await expect(dialog.getByText("Alex Lind now has access.")).toBeVisible();
  await button(dialog, "Close library access").click();
  await button(page, "Playlists").click();
  await button(page, "Share Team clips").click();
  const share = page.getByRole("dialog", { name: "Share playlist" });
  await share.getByRole("checkbox", { name: /Sam/ }).check();
  await share.getByRole("checkbox", { name: /Alex/ }).check();
  await button(share, "Library access").click();
  await button(dialog, "Remove access for Alex Lind").click();
  await expect(dialog.getByText(/return to their default library/)).toBeVisible();
  await page.screenshot({ path: info.outputPath("confirm.png") });
  await button(dialog, "Remove access").click();
  await expect(dialog.getByText("Alex Lind no longer has access.")).toBeVisible();
  await button(dialog, "Close library access").click();
  await expect(share.getByRole("checkbox", { name: /Sam/ })).toBeChecked();
  await expect(share.getByRole("checkbox", { name: /Alex/ })).toHaveCount(0);
  await expect(button(share, "Share with 1")).toBeEnabled();
  expect(await writes(page)).toEqual([true, false].map(grant => ({ actorId: "manager", id: "a", grant })));
  expect(await page.evaluate(() => window.__videoAnalysisRequests.some(row => row.action === "share-playlist"))).toBe(false);
});

test("unverified update reloads the staff list without showing success", async ({ page }) => {
  await setup(page);
  await page.evaluate(() => { window.rejectSave = true; });
  await button(page, "Library access").click();
  await button(page, "Give access to Alex Lind").click();
  await button(page, "Give access").click();
  await expect(page.getByText("Access changed. Refresh.")).toBeVisible();
  await button(page, "Refresh staff").click();
  await expect(button(page, "Give access to Alex Lind")).toBeVisible();
  expect(await writes(page)).toHaveLength(1);
});

test("ordinary staff have no admin control", async ({ page }) => {
  await setup(page, false);
  await expect(page.locator("[data-library-access]")).toHaveCount(0);
  await button(page, "Playlists").click();
  await button(page, "Share Team clips").click();
  await expect(page.getByRole("dialog", { name: "Share playlist" })).toBeVisible();
  await expect(page.locator("[data-library-access]")).toHaveCount(0);
  expect(await page.evaluate(() => window.__videoAnalysisRequests.some(row => row.action === "fs-player-library"))).toBe(false);
});
