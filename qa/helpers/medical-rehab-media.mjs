import { expect } from "@playwright/test";
import { Readable } from "node:stream";
import { staffHandler, playerHandler } from "../../api/_lib/medical-rehab.cjs";

const today = "2026-09-08", playerId = "qa-design-0", planId = "qa-design-case";
function fixture() {
  const storage = new Map();
  let days = [], failed = true;
  const deps = {
    roster: async () => [{ id: playerId }], today: () => today,
    store: async (method, key, bytes) => {
      if (method === "POST") {
        if (failed) { failed = false; return new Response(null, { status: 503 }); }
        storage.set(key, bytes);
        return new Response();
      }
      return new Response(storage.get(key), { headers: { "Content-Type": "image/jpeg" } });
    },
    rpc: async (_, p) => {
      if (p.p_player && p.p_player !== playerId) throw Error("Other player");
      if (p.p_changes) days = p.p_changes.map(row => ({ ...row, playerId, planId, revision: row.revision + 1 }));
      return structuredClone({ today, days, connected: true });
    },
  };
  const staff = staffHandler({ ...deps, identity: actor => ({ ok: true, actor, scope: { memberships: [] } }),
    resolve: () => ({ teamId: "team" }) });
  const player = playerHandler({ ...deps, bind: async () => ({ actor: { id: "linked" }, playerId }),
    guard: () => ({ ok: true }), config: () => ({}) });
  async function call(handler, url, body) {
    const req = Readable.from(body ? [body] : []);
    req.method = body ? "POST" : "GET";
    const res = { setHeader() {}, end(s) { this.data = JSON.parse(s); } };
    await handler(req, res, { id: "medical", role: "medical", status: "active" }, new URL(url, "https://qa.invalid").searchParams);
    return { status: res.statusCode, data: res.data };
  }
  return { storage, staff: (url, body) => call(staff, url, body), player: body => call(player, "/", JSON.stringify(body)) };
}

export async function verifyRehabMedia(page, testInfo) {
  const api = fixture();
  await page.exposeFunction("testSchedule", api.staff);
  await page.route("https://i.ytimg.com/**", route => route.fulfill({ path: "assets/pwa/icon-192.png", contentType: "image/png" }));
  await page.getByRole("button", { name: "Rehab", exact: true }).click();
  await page.evaluate(async () => {
    const { createRehabMount } = await import("/src/modules/medical/rehab-mount.mjs");
    const workspace = document.querySelector("#medicalTeamWorkspace");
    const { players, injuryPlans } = JSON.parse(localStorage.getItem("football-medical-team-v1"));
    const mount = createRehabMount({
      getAccessToken: () => "test", getWorkspaceTeamId: () => "team",
      getCurrentUser: () => ({ id: "10000000-0000-4000-8000-000000000001", role: "medical" }),
      fetchImpl: async (url, options) => {
        const { status, data } = await window.testSchedule(url, options.body);
        return Response.json(data, { status });
      },
    });
    // This signed-out fixture supplies the authenticated mount on every workspace render.
    const attach = () => mount(workspace, {
      activeCases: [{ player: players[0], plan: injuryPlans[0] }], clinicalDate: "2026-09-08",
    }, "programs", true);
    new MutationObserver(attach).observe(workspace, { childList: true });
    attach();
  });
  await page.locator('[data-medical-program-list-panel] [data-medical-open-program-detail="qa-design-case"]').first().click();
  const panel = page.locator("[data-medical-rehab-program-panel]:visible");
  const button = name => panel.getByRole("button", { name, exact: true });
  const dialog = panel.locator(".rx-dialog");
  await button("Add exercise").click();
  await button("Create exercise").click();
  await dialog.locator("[name=name]").fill("Balance");
  await dialog.locator("[name=dose]").fill("QA");
  await dialog.screenshot({ path: testInfo.outputPath("form.png") });
  await button("Video link").click();
  const link = dialog.getByLabel("YouTube link");
  await link.fill("https://youtube.com.invalid/watch?v=abcdef12345");
  await button("Add to plan").click();
  expect(await link.evaluate(el => el.validity.valid)).toBe(false);
  await link.fill("https://youtu.be/abcdef12345?si=removed");
  await button("Preview video").click();
  await expect(dialog.locator("iframe")).toHaveAttribute("src", /^https:\/\/www.youtube-nocookie.com\/embed\/abcdef12345\?/);
  await button("Add to plan").click();
  await expect(button("Play Balance")).toBeVisible();
  const first = (await api.player()).data.days[0].exercises[0];
  expect(first.video).toBe("abcdef12345");
  await button("Edit Balance").click();
  const choose = page.waitForEvent("filechooser");
  await button("Upload image").click();
  await (await choose).setFiles("assets/pwa/icon-192.png");
  await expect(dialog.locator(".rx-preview img")).toHaveAttribute("src", /^data:image\/jpeg;base64,/);
  await dialog.screenshot({ path: testInfo.outputPath("photo.png") });
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThan(3);
  expect(api.storage.size).toBe(0);
  await button("Save changes").click();
  await expect(dialog.locator("[data-save-alert]")).toContainText("Image upload failed");
  expect((await api.player()).data.days[0].exercises[0].video).toBe(first.video);
  await button("Save changes").click();
  await button("View image for Balance").click();
  await expect(dialog.locator(".rx-photo img")).toBeVisible();
  const image = await dialog.locator(".rx-photo img").getAttribute("src");
  const saved = (await api.player()).data.days[0];
  expect(saved.exercises[0]).toMatchObject({ image: true, video: null });
  expect(JSON.stringify(saved)).not.toContain([...api.storage.keys()][0]);
  const cmd = { action: "image", planId, day: today, revision: saved.revision, exerciseId: first.id };
  expect((await api.player(cmd)).data.image).toEqual(image);
  expect((await api.player({ ...cmd, playerId: "other" })).status).toBe(400);
  expect((await api.player({ ...cmd, planId: "other" })).status).toBe(404);
  expect((await api.player({ ...cmd, exerciseId: "other" })).status).toBe(404);
  expect((await api.player({ ...cmd, revision: 0 })).status).toBe(409);
  await button("Close").click();
  await button("Edit Balance").click();
  await expect(dialog.locator(".rx-preview img")).toBeVisible();
  await button("Remove").click();
  await button("Save changes").click();
  await expect(button("Edit Balance")).toBeVisible();
  expect((await api.player(cmd)).status).toBe(404);
}
