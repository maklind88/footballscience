import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

import { normalizeDeck } from "../src/modules/presentation-mode/presentation-deck-normalization.mjs";

const date = "2027-01-03";
const key = "football-dashboard-presentation-mode-v1";
const revision = 84;
const id = "ncc27-kickoff-18";
const old = Array.from({ length: 30 }, (_, index) => index === 22 ? id : "synthetic-" + index);
const future = "2030-01-01T15:00:00.000Z";
const before = normalizeDeck({
  infoSlides: [...old].reverse().map(key => ({ id: key, title: "Existing", body: "", layout: "blank", canvasOnly: true,
    precisionCanvas: true, fieldUpdatedAt: { title: future, body: future } })),
  slideOrder: ["cover", ...old], overviewHidden: true,
  textBoxes: { [id]: [{ id: "sample", kind: "text", text: "Old text" }] },
  shapes: { [id]: [{ id: "oldrect", type: "rect", x: 7, y: 8, width: 9, height: 10 }] },
  textFieldStyles: { [id]: { "textbox.sample.text": { fontSize: "30" } } },
  textOverrides: { cover: { "cover.title": "Preserve cover" }, [id]: { "textbox.sample.text": "Previous edit" } },
  textOverrideUpdatedAt: { cover: { "cover.title": "2026-12-30T10:00:00.000Z" }, [id]: { "textbox.sample.text": future } },
  slideTransitions: { [id]: { effect: "dissolve", duration: 500 } }, slideStyles: { [id]: { theme: "custom" } },
  updatedAt: "2027-01-01T10:00:00.000Z",
}, date, "technical");
const table = normalizeDeck({
  textBoxes: { [id]: [{ id: "sample", kind: "text", text: "Revised" }, { id: "new", kind: "text", text: "Another" }] },
  shapes: { [id]: [{ id: "rect1", type: "rect", x: 7, y: 8, width: 9, height: 10 }] },
  textFieldStyles: { [id]: { "textbox.sample.text": { motion: [{ effect: "fade-in", order: 1, duration: 300 }] } } },
}, date, "technical");
const content = JSON.stringify({
  id, position: 24,
  before: { title: "Existing", textBoxes: before.textBoxes[id], shapes: before.shapes[id],
    textFieldStyles: before.textFieldStyles[id], textOverrides: before.textOverrides[id] },
  after: { title: "Replacement", textBoxes: table.textBoxes[id], shapes: table.shapes[id], textFieldStyles: table.textFieldStyles[id] },
});
const approved = createHash("sha256").update(content).digest("hex");
const action = page => page.locator("[data-presentation-prepare-meeting]");
const dialog = page => page.getByRole("dialog", { name: "Update department expectations" });
const grant = { mode: "owner", userId: "admin", version: "test-1" };

async function start(page, { team = "North Carolina Courage", enabled = true, edit = () => {}, digest = approved, serverRevision = revision, restricted = true } = {}) {
  const original = {
    ...structuredClone(before),
    ...(restricted && { access: grant }), originalMetadata: "Keep unknown fields",
  };
  edit(original);
  const store = { decks: { [date]: { infoSlides: [] } }, meetingDecks: { technical: { [date]: original, "2027-01-04": { infoSlides: [] } } } };
  const server = { store: structuredClone(store), revision: serverRevision, writes: 0, original, stale: false, grant, attempts: 0 };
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
      return reply(restricted ? server.grant : { mode: "open", userId: "admin" });
    }
    if (params.has("keys")) return reply({
      entries: { [key]: JSON.stringify(server.store) }, metadata: { [key]: { revision: server.revision } },
    });
    if (req.method() !== "POST") return route.abort();
    server.attempts++;
    const body = req.postDataJSON();
    expect(body.key).toEqual(key);
    expect(body.baseRevision).toEqual(server.revision);
    if (server.stale) return route.fulfill({ status: 409, json: { ok: false } });
    server.writes++;
    server.revision++;
    server.store = JSON.parse(body.value);
    if (server.diverge) server.store.meetingDecks.technical[date].textBoxes[id].pop();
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
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^technical-2027-01-03-before-departments-[0-9]+[.]json$/);
  return JSON.parse(await readFile(await file.path(), "utf8"));
}

test("save once, verify preserved scoped content and verify again without writing", async ({ page }) => {
  const server = await start(page, { serverRevision: revision + 7, edit: d => { d.infoSlides[0].body = "Newer text"; } });
  await action(page).click();
  await choose(page, "{}");
  await expect(dialog(page).getByRole("alert")).toContainText("approved file");
  await choose(page);
  await expect(dialog(page).getByRole("status")).toContainText("Update slide 24 · 31 slides");
  const save = dialog(page).getByText("Save slide");
  await expect(save).toBeHidden();
  expect(await backup(page)).toEqual({ date, meetingType: "technical", revision: revision + 7, deck: server.original });
  expect(server.writes).toBe(0);
  await save.click();
  await expect(dialog(page).getByRole("status")).toContainText("Verified 31");
  const next = server.store.meetingDecks.technical[date];
  const preserved = structuredClone(next);
  expect(Date.parse(next.updatedAt)).toBeGreaterThan(Date.parse(future));
  const target = next.infoSlides.find(s => s.id === id);
  expect(target.title).toBe("Replacement");
  expect(target.fieldUpdatedAt.title).toBe(next.updatedAt);
  expect(next.textOverrides[id]).toEqual({ "textbox.sample.text": "Revised", "textbox.new.text": "Another" });
  expect(next.textOverrideUpdatedAt[id]).toEqual({ "textbox.sample.text": next.updatedAt, "textbox.new.text": next.updatedAt });
  for (const key of ["textBoxes", "textFieldStyles", "shapes"]) expect(next[key][id]).toEqual(table[key][id]);
  const original = server.original.infoSlides.find(s => s.id === id);
  const reverted = preserved.infoSlides.find(s => s.id === id);
  reverted.title = original.title;
  reverted.fieldUpdatedAt.title = original.fieldUpdatedAt.title;
  for (const key of ["textBoxes", "textFieldStyles", "shapes", "textOverrides", "textOverrideUpdatedAt"]) {
    preserved[key][id] = server.original[key][id];
  }
  preserved.updatedAt = server.original.updatedAt;
  expect(preserved).toEqual(server.original);
  expect(server.store.decks[date].infoSlides).toEqual([]);
  expect(server.store.meetingDecks.technical["2027-01-04"].infoSlides).toEqual([]);
  await dialog(page).getByText("Close").click();
  await page.locator("[data-presentation-slide-actions-menu] > summary").click();
  await action(page).click();
  await choose(page);
  await expect(dialog(page).getByRole("status")).toContainText("Verified 31");
  await expect(save).toBeHidden();
  expect(server.writes).toBe(1);
});

test("assign missing title and text timestamps without changing neighbouring slides", async ({ page }) => {
  const server = await start(page, { edit: d => {
    d.infoSlides.find(s => s.id === id).fieldUpdatedAt = {};
    delete d.textOverrideUpdatedAt[id];
  } });
  await action(page).click();
  await choose(page);
  await expect(dialog(page).getByRole("status")).toContainText("Update slide 24 · 31 slides");
  expect((await backup(page)).deck).toEqual(server.original);
  await dialog(page).getByText("Save slide").click();
  await expect(dialog(page).getByRole("status")).toContainText("Verified 31");
  const next = server.store.meetingDecks.technical[date];
  expect(server.writes).toBe(1);
  expect(Date.parse(next.updatedAt)).toBeGreaterThan(Date.parse(server.original.updatedAt));
  expect(next.infoSlides.find(s => s.id === id).fieldUpdatedAt.title).toBe(next.updatedAt);
  expect(next.textOverrideUpdatedAt[id]).toEqual({ "textbox.sample.text": next.updatedAt, "textbox.new.text": next.updatedAt });
  expect(next.slideOrder).toEqual(server.original.slideOrder);
  expect(next.infoSlides.filter(s => s.id !== id)).toEqual(server.original.infoSlides.filter(s => s.id !== id));
});

for (const issue of ["conflict", "divergent receipt"]) {
  test("do not report success on " + issue, async ({ page }) => {
    const server = await start(page);
    await action(page).click();
    await choose(page);
    await backup(page);
    if (issue === "conflict") server.stale = true;
    else server.diverge = true;
    await dialog(page).getByText("Save slide").click();
    await expect(dialog(page).getByRole("alert")).not.toBeEmpty();
    await expect(dialog(page).getByRole("status")).not.toContainText("Verified");
    expect(server.writes).toBe(issue === "conflict" ? 0 : 1);
  });
}

test("the control stays hidden for a different team or ordinary editor URL", async ({ page }) => {
  await start(page, { enabled: false });
  await expect(action(page)).toHaveCount(0);
  await start(page, { restricted: false });
  await expect(action(page)).toHaveCount(0);
  await start(page, { team: "Different team" });
  await expect(action(page)).toHaveCount(0);
});

for (const [label, change] of [
  ["revision", server => { server.revision++; }],
  ["owner access", server => { server.grant = { ...grant, mode: "editor" }; }],
  ["central contents", server => { server.store.decks[date].updatedAt = "2027-01-01T15:00:00Z"; }],
]) {
  test(`a change to ${label} after backup stops the save before POST`, async ({ page }) => {
    const server = await start(page);
    await action(page).click();
    await choose(page);
    await backup(page);
    change(server);
    await dialog(page).getByText("Save slide").click();
    await expect(dialog(page).getByRole("alert")).toContainText("changed");
    expect(server.attempts).toBe(0);
  });
}

for (const [label, edit] of [
  ["different position", d => { [d.slideOrder[22], d.slideOrder[23]] = [d.slideOrder[23], d.slideOrder[22]]; }],
  ["duplicate slide", d => { d.infoSlides.push(d.infoSlides.find(s => s.id === id)); }],
  ["missing slide", d => { d.infoSlides = d.infoSlides.filter(s => s.id !== id); }],
  ["different canvas", d => { d.infoSlides.find(s => s.id === id).precisionCanvas = false; }],
  ["renamed slide", d => { d.infoSlides.find(s => s.id === id).title = "Changed"; }],
  ["modified override", d => { d.textOverrides[id]["textbox.sample.text"] = "Changed"; }],
  ["modified text", d => { d.textBoxes[id][0].text = "Changed"; }],
  ["modified style", d => { d.textFieldStyles[id]["textbox.sample.text"].fontSize = "34"; }],
  ["moved object", d => { d.shapes[id][0].x += 3; }],
]) {
  test(`stop before backup on ${label}`, async ({ page }) => {
    const server = await start(page, { edit });
    await action(page).click();
    await choose(page);
    await expect(dialog(page).getByRole("alert")).not.toBeEmpty();
    await expect(dialog(page).getByText("Download backup")).toBeHidden();
    expect(server.attempts).toBe(0);
  });
}

for (const [label, mutate] of [
  ["access", d => { d.access = grant; }],
  ["target", d => { d.id = "cover"; }],
  ["number of slides", d => { d.infoSlides = []; }],
  ["position", d => { d.position = 23; }],
  ["slide theme", d => { d.after.slideStyles = {}; }],
  ["new override", d => { d.after.textOverrides = {}; }],
  ["duplicate box", d => { d.after.textBoxes.push(d.after.textBoxes[0]); }],
  ["extra style", d => { d.after.textFieldStyles["cover.title"] = {}; }],
]) {
  test(`reject even an approved file that changes ${label}`, async ({ page }) => {
    const bundle = JSON.parse(content);
    mutate(bundle);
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
