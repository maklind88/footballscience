import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const date = "2027-01-03";
const key = "football-dashboard-presentation-mode-v1";
const ids = ["new-a", "new-b"];
const old = Array.from({ length: 10 }, (_, index) => "synthetic-" + index);
const bundle = ids => ({
  infoSlides: ids.map(id => ({ id, title: id, body: "Editable", layout: "blank", canvasOnly: true })),
  textBoxes: { [ids[0]]: [{ id: "sample", kind: "text", text: "A sample" }] },
  textFieldStyles: {}, shapes: {}, slideStyles: {},
});
const before = bundle(old);
const content = JSON.stringify({ before, after: bundle(ids) });
const approved = createHash("sha256").update(content).digest("hex");
const action = page => page.locator("[data-presentation-prepare-meeting]");
const dialog = page => page.getByRole("dialog", { name: "Combine prepared slides" });
const grant = { mode: "owner", userId: "admin", version: "test-1" };

async function start(page, { team = "North Carolina Courage", enabled = true, modified = false } = {}) {
  const original = {
    infoSlides: [{ id: "before", title: "Do not edit", body: "Original", layout: "text" }, ...structuredClone(before.infoSlides)],
    slideOrder: ["before", ...old.slice(0, 5), "cover", ...old.slice(5)], overviewHidden: true, updatedAt: "2027-01-01T10:00:00.000Z", access: grant,
    textBoxes: { ...structuredClone(before.textBoxes), before: [{ id: "existing-text", text: "Keep me", kind: "text" }] },
    originalMetadata: "Keep unknown fields",
  };
  if (modified) original.textBoxes[old[0]][0].text += " edited";
  const store = { decks: { [date]: { infoSlides: [] } }, meetingDecks: { technical: { [date]: original, "2027-01-04": { infoSlides: [] } } } };
  const server = { store: structuredClone(store), revision: 8, writes: 0, original, stale: false };
  await page.route("**/presentation-prepared-addition.mjs*", async route => {
    const response = await route.fetch();
    const source = (await response.text()).replace(/const fingerprint = "[^"]+";/, `const fingerprint = "${approved}";`);
    await route.fulfill({ response, body: source });
  });
  await page.route("**/api/app-state*", route => {
    const req = route.request(), params = new URL(req.url()).searchParams;
    const reply = body => route.fulfill({ json: { ok: true, revision: server.revision, ...body } });
    if (req.headers().authorization !== "Bearer test") return route.abort();
    if (params.has("presentationGate")) {
      expect(params.get("meetingType")).toBe("technical");
      expect(params.get("date")).toBe(date);
      return reply(grant);
    }
    if (params.has("keys")) return reply({
      entries: { [key]: JSON.stringify(server.store) }, metadata: { [key]: { revision: server.revision } },
    });
    if (req.method() !== "POST") return route.abort();
    const body = req.postDataJSON();
    expect(body.key).toEqual(key);
    expect(body.baseRevision).toEqual(server.revision);
    if (server.stale) return route.fulfill({ status: 409, json: { ok: false } });
    server.writes++;
    server.revision++;
    server.store = JSON.parse(body.value);
    return reply({ key });
  });
  await page.route("**/addition-harness*", route => route.fulfill({ contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"><body></body>',
  }));
  await page.goto("/addition-harness" + (enabled ? "?prepareMeeting=1" : ""));
  await page.evaluate(async ({ store, date, key, team }) => {
    const { createPresentationModeController, createPresentationModeRenderer } = await import("/src/modules/presentation-mode/index.mjs");
    const user = { id: "admin", teamId: "one", role: "admin" };
    let revision = 8;
    const bridge = {
      getStatus: () => ({ metadata: { [key]: { revision } } }), getReadScope: () => "admin",
      async hydrate() {
        const response = await fetch("/api/app-state?keys=" + key, { headers: { Authorization: "Bearer test" } });
        const data = await response.json();
        store = JSON.parse(data.entries[key]);
        revision = data.metadata[key].revision;
      },
    };
    const controller = createPresentationModeController({
      documentRef: document, win: window, renderer: createPresentationModeRenderer(),
      getTodayValue: () => date, getTeamName: () => team,
      readJson: (name, fallback) => name === key ? structuredClone(store) : fallback,
      accessServices: {
        getUser: () => user, canManage: () => true, getTeamId: () => "one", getToken: async () => "test",
        bridge: () => bridge, pending: () => false, flush: async () => {},
      },
    });
    controller.bindInteractions();
    controller.open(date, "technical");
  }, { store, date, key, team });
  await page.locator("[data-presentation-slide-actions-menu] > summary").click();
  return server;
}

async function choose(page, data = content) {
  await dialog(page).locator('input[type=file]').setInputFiles({
    name: "approved.json", mimeType: "application/json", buffer: Buffer.from(data),
  });
}

async function backup(page) {
  const download = page.waitForEvent("download");
  await dialog(page).getByText("Download backup").click();
  return JSON.parse(await readFile(await (await download).path(), "utf8"));
}

test("combine once, verify preserved scoped content and verify again without writing", async ({ page }) => {
  const server = await start(page);
  await action(page).click();
  await choose(page, "{}");
  await expect(dialog(page).getByRole("alert")).toContainText("approved file");
  await choose(page);
  await expect(dialog(page).getByRole("status")).toContainText("12 existing → 4");
  const save = dialog(page).getByText("Combine 10 slides into 2");
  await expect(save).toBeHidden();
  expect(await backup(page)).toEqual({ date, meetingType: "technical", revision: 8, deck: server.original });
  expect(server.writes).toBe(0);
  await save.click();
  await expect(dialog(page).getByRole("status")).toContainText("Verified 2");
  const next = server.store.meetingDecks.technical[date];
  expect(next.slideOrder).toEqual(["before", ids[0], "cover", ids[1]]);
  expect(next.infoSlides[0]).toEqual(server.original.infoSlides[0]);
  expect(next.infoSlides.map(s => s.id)).toEqual(["before", ...ids]);
  expect(next.textBoxes[old[0]]).toBeUndefined();
  expect(next.textBoxes[ids[0]][0].text).toBe("A sample");
  expect(next.access).toEqual(grant);
  expect(next.originalMetadata).toEqual(server.original.originalMetadata);
  expect(next.textBoxes.before).toEqual(server.original.textBoxes.before);
  expect(server.store.decks[date].infoSlides).toEqual([]);
  expect(server.store.meetingDecks.technical["2027-01-04"].infoSlides).toEqual([]);
  await dialog(page).getByText("Close").click();
  await page.locator("[data-presentation-slide-actions-menu] > summary").click();
  await action(page).click();
  await choose(page);
  await expect(dialog(page).getByRole("status")).toContainText("Verified 2");
  await expect(save).toBeHidden();
  expect(server.writes).toBe(1);
});

test("pasted data cannot replace a concurrent save", async ({ page }) => {
  const server = await start(page);
  await action(page).click();
  await dialog(page).locator("summary").click();
  await dialog(page).locator("textarea").fill(content);
  await dialog(page).getByText("Verify data").click();
  await backup(page);
  server.stale = true;
  await dialog(page).getByText("Combine 10 slides into 2").click();
  await expect(dialog(page).getByRole("alert")).toContainText("changed");
  expect(server.writes).toBe(0);
});

test("the control stays hidden for a different team or ordinary editor URL", async ({ page }) => {
  await start(page, { enabled: false });
  await expect(action(page)).toHaveCount(0);
  await start(page, { team: "Different team" });
  await expect(action(page)).toHaveCount(0);
});

test("an edited source blocks the replacement even before backup", async ({ page }) => {
  const server = await start(page, { modified: true });
  await action(page).click();
  await choose(page);
  await expect(dialog(page).getByRole("alert")).toContainText("Source slides have changed");
  await expect(dialog(page).getByText("Combine 10 slides into 2")).toBeHidden();
  expect(server.writes).toBe(0);
});
