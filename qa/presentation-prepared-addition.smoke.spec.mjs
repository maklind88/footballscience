import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const date = "2027-01-03";
const key = "football-dashboard-presentation-mode-v1";
const revision = 3533;
const old = Array.from({ length: 24 }, (_, index) => "synthetic-" + index);
const ids = Array.from({ length: 5 }, (_, index) => "new-" + index);
const before = {
  infoSlides: old.map(id => ({ id, title: id, body: "Editable", layout: "blank", canvasOnly: true })),
  slideOrder: ["cover", ...old], overviewHidden: true,
  textBoxes: { [old[0]]: [{ id: "sample", kind: "text", text: "Sample A" }] },
  textOverrides: { cover: { "cover.title": "Preserve cover" }, [old[0]]: { "textbox.sample.text": "Sample A" } },
  textOverrideUpdatedAt: { cover: { "cover.title": "2026-12-30T10:00:00.000Z" } },
  updatedAt: "2027-01-01T10:00:00.000Z",
};
const after = {
  ...before, infoSlides: [...before.infoSlides, ...ids.map(id => ({ id, title: id, body: "New" }))],
  slideOrder: ["cover", old[0], ids[0], ...old.slice(1), ...ids.slice(1)],
  textBoxes: { [old[0]]: [{ id: "sample", kind: "text", text: "Sample B" }] },
  textOverrides: { ...before.textOverrides, [old[0]]: { "textbox.sample.text": "Sample B" } },
  textFieldStyles: { [old[0]]: { "textbox.sample.text": { motion: [{ effect: "fade-in", order: 1, duration: 300 }] } } },
};
const content = JSON.stringify({ revision, before, after });
const approved = createHash("sha256").update(content).digest("hex");
const action = page => page.locator("[data-presentation-prepare-meeting]");
const dialog = page => page.getByRole("dialog", { name: "Prepare kickoff" });
const grant = { mode: "owner", userId: "admin", version: "test-1" };

async function start(page, { team = "North Carolina Courage", enabled = true, modified = false, digest = approved, serverRevision = revision, restricted = true } = {}) {
  const original = {
    ...structuredClone(before),
    textOverrides: { [old[0]]: before.textOverrides[old[0]], cover: before.textOverrides.cover },
    ...(restricted && { access: grant }), originalMetadata: "Keep unknown fields",
  };
  if (modified) original.textBoxes[old[0]][0].text += " edited";
  const store = { decks: { [date]: { infoSlides: [] } }, meetingDecks: { technical: { [date]: original, "2027-01-04": { infoSlides: [] } } } };
  const server = { store: structuredClone(store), revision: serverRevision, writes: 0, original, stale: false };
  await page.route("**/presentation-prepared-addition.mjs*", async route => {
    const response = await route.fetch();
    const source = (await response.text()).replace(/const fingerprint = "[^"]+";/, `const fingerprint = "${digest}";`);
    await route.fulfill({ response, body: source });
  });
  await page.route("**/api/app-state*", route => {
    const req = route.request(), params = new URL(req.url()).searchParams;
    const reply = body => route.fulfill({ json: { ok: true, revision: server.revision, ...body } });
    if (req.headers().authorization !== "Bearer test") return route.abort();
    if (params.has("presentationGate")) {
      expect(params.get("meetingType")).toBe("technical");
      expect(params.get("date")).toBe(date);
      return reply(restricted ? grant : { mode: "open", userId: "admin" });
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
  await page.evaluate(async ({ store, date, key, team, serverRevision }) => {
    const { createPresentationModeController, createPresentationModeRenderer } = await import("/src/modules/presentation-mode/index.mjs");
    const user = { id: "admin", teamId: "one", role: "admin" };
    let revision = serverRevision;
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
  }, { store, date, key, team, serverRevision });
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

test("save once, verify preserved scoped content and verify again without writing", async ({ page }) => {
  const server = await start(page);
  await action(page).click();
  await choose(page, "{}");
  await expect(dialog(page).getByRole("alert")).toContainText("approved file");
  await choose(page);
  await expect(dialog(page).getByRole("status")).toContainText("25 existing → 30");
  const save = dialog(page).getByText("Save kickoff");
  await expect(save).toBeHidden();
  expect(await backup(page)).toEqual({ date, meetingType: "technical", revision, deck: server.original });
  expect(server.writes).toBe(0);
  await save.click();
  await expect(dialog(page).getByRole("status")).toContainText("Verified 30");
  const next = server.store.meetingDecks.technical[date];
  expect(next.slideOrder).toEqual(after.slideOrder);
  expect(next.infoSlides[6]).toEqual(server.original.infoSlides[6]);
  expect(next.infoSlides.map(s => s.id)).toEqual([...old, ...ids]);
  expect(next.textBoxes[old[0]][0].text).toBe("Sample B");
  expect(next.textOverrides.cover).toEqual(before.textOverrides.cover);
  expect(next.textOverrideUpdatedAt.cover).toEqual(before.textOverrideUpdatedAt.cover);
  expect(next.textFieldStyles[old[0]]["textbox.sample.text"].motion[0].effect).toEqual("fade-in");
  expect(next.access).toEqual(grant);
  expect(next.originalMetadata).toEqual(server.original.originalMetadata);
  expect(server.store.decks[date].infoSlides).toEqual([]);
  expect(server.store.meetingDecks.technical["2027-01-04"].infoSlides).toEqual([]);
  await dialog(page).getByText("Close").click();
  await page.locator("[data-presentation-slide-actions-menu] > summary").click();
  await action(page).click();
  await choose(page);
  await expect(dialog(page).getByRole("status")).toContainText("Verified 30");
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
  await dialog(page).getByText("Save kickoff").click();
  await expect(dialog(page).getByRole("alert")).toContainText("changed");
  expect(server.writes).toBe(0);
});

test("the control stays hidden for a different team or ordinary editor URL", async ({ page }) => {
  await start(page, { enabled: false });
  await expect(action(page)).toHaveCount(0);
  await start(page, { restricted: false });
  await expect(action(page)).toHaveCount(0);
  await start(page, { team: "Different team" });
  await expect(action(page)).toHaveCount(0);
});

test("an edited source blocks the replacement even before backup", async ({ page }) => {
  const server = await start(page, { modified: true });
  await action(page).click();
  await choose(page);
  await expect(dialog(page).getByRole("alert")).toContainText("Source slides have changed");
  await expect(dialog(page).getByText("Save kickoff")).toBeHidden();
  expect(server.writes).toBe(0);
});

test("a new central revision blocks the prepared file even when the deck still matches", async ({ page }) => {
  const server = await start(page, { serverRevision: revision + 1 });
  await action(page).click();
  await choose(page);
  await expect(dialog(page).getByRole("alert")).toContainText("changed");
  await expect(dialog(page).getByText("Download backup")).toBeHidden();
  expect(server.writes).toBe(0);
});

for (const [label, mutate] of [
  ["cover", d => { d.textOverrides.cover["cover.title"] = "Modified"; }],
  ["image", d => { d.infoSlides[6].title = "Modified"; }],
  ["order", d => { [d.slideOrder[3], d.slideOrder[4]] = [d.slideOrder[4], d.slideOrder[3]]; }],
  ["access", d => { d.access = grant; }],
]) {
  test(`reject even an approved file that changes ${label}`, async ({ page }) => {
    const bundle = JSON.parse(content);
    mutate(bundle.after);
    const data = JSON.stringify(bundle);
    const digest = createHash("sha256").update(data).digest("hex");
    const server = await start(page, { digest });
    await action(page).click();
    await choose(page, data);
    await expect(dialog(page).getByRole("alert")).toContainText("approved file");
    await expect(dialog(page).getByText("Download backup")).toBeHidden();
    expect(server.writes).toBe(0);
  });
}
