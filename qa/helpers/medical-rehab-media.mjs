import { expect } from "@playwright/test";
import { Readable } from "node:stream";
import { staffHandler, playerHandler } from "../../api/_lib/medical-rehab.cjs";

const today = "2026-09-08", playerId = "qa-design-0", planId = "qa-design-case";
function fixture(seed = []) {
  const storage = new Map();
  const days = seed.map(row => ({ playerId, planId, revision: 1, rest: false, ...row }));
  const writes = [];
  let failed = true;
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
      if (p.p_changes) {
        if (p.p_plan !== planId || p.p_player !== playerId) throw Error("Wrong assignment");
        writes.push(p.p_changes);
        for (const row of p.p_changes) {
          const old = days.find(x => x.day === row.day);
          if (old) Object.assign(old, row, { revision: old.revision + 1 });
          else days.push({ ...row, playerId, planId, revision: 1 });
        }
      }
      const range = days.filter(x => x.day >= p.p_first && x.day <= p.p_last);
      return structuredClone({ today, days: range, connected: true });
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
  return { writes, storage, staff: (url, body) => call(staff, url, body), player: body => call(player, "/", JSON.stringify(body)) };
}

export async function mountRehabList(page, seed) {
  const api = fixture(seed);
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
  return api;
}

export async function openRehabSchedule(page, seed) {
  const api = await mountRehabList(page, seed);
  await page.locator('[data-medical-program-list-panel] [data-medical-open-program-detail="qa-design-case"]').first().click();
  const panel = page.locator("[data-medical-rehab-program-panel]:visible");
  return { panel, api };
}

async function openExerciseForm(page) {
  const { panel, api } = await openRehabSchedule(page);
  const button = name => panel.getByRole("button", { name, exact: true });
  const dialog = panel.locator(".rx-dialog");
  await button("Add exercise").click();
  return { api, button, dialog };
}

export async function verifyExercisePicker(page, testInfo) {
  const { api, dialog } = await openExerciseForm(page);
  const button = name => dialog.getByRole("button", { name, exact: true });
  const mobile = page.viewportSize().width < 740;
  const search = dialog.getByRole("searchbox");
  const list = dialog.locator(".rx-picker-list");
  const fits = async () => expect(await dialog.evaluate(el =>
    [el, ...el.querySelectorAll(".rx-picker-list, .rx-picker-info, .rx-picker-tools, .rx-picker-sources")]
      .every(node => node.scrollWidth <= node.clientWidth + 1))).toBe(true);
  await button("Choose from library").click();
  await expect(search).toBeFocused();
  await expect(list.getByRole("button")).toHaveCount(72);
  await expect(dialog.getByLabel("With video")).toBeVisible();
  await search.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(list.getByRole("button", { name: /Adductor squeeze/ })).toBeFocused();
  if (!mobile) await expect(dialog.locator(".rx-picker-info h4")).toHaveText("Adductor squeeze isometric");
  await page.keyboard.press("ArrowUp");
  await search.focus();
  await fits();
  await dialog.screenshot({ path: testInfo.outputPath("picker.png") });
  await button("Program templates").click();
  await list.getByRole("button", { name: /Controlled strength/ }).click();
  await button("Next: Set dose").click();
  await expect(dialog.locator("[name=dose]")).toHaveValue("3 x 8");
  await button("Back to exercises").click();
  await button("Exercise Bank").click();
  await search.fill("no such exercise");
  await expect(list).toContainText("No matching exercises");
  await expect(button("Next: Set dose")).toHaveCount(0);
  await fits();
  await button("Clear filters").click();
  await search.fill("line markers");
  await dialog.getByLabel("Body area").selectOption("calf");
  await dialog.getByLabel("Stage", { exact: true }).selectOption("full");
  await dialog.getByLabel("With video").check();
  await list.getByRole("button", { name: /Achilles energy/ }).click();
  await expect(dialog.locator(".rx-picker-info")).toContainText("Calf / Ankle");
  await expect(button("Next: Set dose")).toBeInViewport();
  await fits();
  await dialog.screenshot({ path: testInfo.outputPath("preview.png") });
  await button("Watch demonstration").click();
  await button("Play video").click();
  await button("Next: Set dose").click();
  await expect(dialog.locator("iframe")).toHaveCount(0);
  await expect(dialog.locator("[name=area]")).toHaveValue("calf");
  await button("Back to exercises").click();
  await expect(search).toHaveValue("line markers");
  await expect(dialog.getByLabel("With video")).toBeChecked();
  if (mobile) {
    await list.getByRole("button", { name: /Achilles energy/ }).click();
    await button("Exercises").click();
    await expect(search).toBeVisible();
  }
  await button("Clear filters").click();
  await search.fill("adductor squeeze");
  await list.getByRole("button", { name: /Adductor squeeze/ }).click();
  await button("Next: Set dose").click();
  expect((await api.player()).data.days).toHaveLength(0);
  await dialog.locator("[name=dose]").fill("QA dose");
  await button("Add to plan").click();
  await expect(dialog).toBeHidden();
  const { days } = (await api.player()).data;
  expect(days).toHaveLength(1);
  expect(days[0].day).toBe(today);
  expect(days[0].exercises).toMatchObject([{ name: "Adductor squeeze isometric", dose: "QA dose" }]);
}

export async function verifyRehabMedia(page, testInfo) {
  const { api, button, dialog } = await openExerciseForm(page);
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
