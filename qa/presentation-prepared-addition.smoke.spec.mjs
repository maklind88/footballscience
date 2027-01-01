import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const date = "2027-01-03";
const key = "football-dashboard-presentation-mode-v1";
const revision = 84;
const anchor = "ncc27-feedback-players";
const ids = ["ncc27-feedback-discussion"];
const old = Array.from({ length: 30 }, (_, index) => index === 3 ? anchor : "synthetic-" + index);
const before = {
  infoSlides: [...old].reverse().map(id => ({ id, title: id === anchor ? "Player feedback" : id, body: "Editable", layout: "blank", canvasOnly: true })),
  slideOrder: ["cover", ...old], overviewHidden: true,
  textBoxes: { [old[0]]: [{ id: "sample", kind: "text", text: "Sample A" }] },
  textOverrides: { cover: { "cover.title": "Preserve cover" }, [old[0]]: { "textbox.sample.text": "Sample A" } },
  textOverrideUpdatedAt: { cover: { "cover.title": "2026-12-30T10:00:00.000Z" } },
  slideTransitions: { [anchor]: { effect: "dissolve", duration: 500 } },
  updatedAt: "2027-01-01T10:00:00.000Z",
};
const sampleSlide = {
  anchor,
  infoSlides: ids.map((id, i) => ({ id, title: "Sample " + i, body: "", layout: "blank", canvasOnly: true })),
  textBoxes: { [ids[0]]: [{ id: "sample", kind: "text", text: "New text" }] },
  shapes: { [ids[0]]: [{ id: "rect1", type: "rect", x: 7, y: 8, width: 9, height: 10 }] },
  textFieldStyles: { [ids[0]]: { "textbox.sample.text": { motion: [{ effect: "fade-in", order: 1, duration: 300 }] } } },
  slideStyles: { [ids[0]]: { backgroundColor: "#111111" } },
};
const content = JSON.stringify(sampleSlide);
const approved = createHash("sha256").update(content).digest("hex");
const action = page => page.locator("[data-presentation-prepare-meeting]");
const dialog = page => page.getByRole("dialog", { name: "Add discussion slide" });
const grant = { mode: "owner", userId: "admin", version: "test-1" };

async function start(page, { team = "North Carolina Courage", enabled = true, edit = () => {}, digest = approved, serverRevision = revision, restricted = true } = {}) {
  const original = {
    ...structuredClone(before),
    textOverrides: { [old[0]]: before.textOverrides[old[0]], cover: before.textOverrides.cover },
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
  const server = await start(page, { serverRevision: revision + 7, edit: d => { d.infoSlides[0].body = "Newer text"; } });
  await action(page).click();
  await choose(page, "{}");
  await expect(dialog(page).getByRole("alert")).toContainText("approved file");
  await choose(page);
  await expect(dialog(page).getByRole("status")).toContainText("Add after slide 5 · 31 → 32 slides");
  const save = dialog(page).getByText("Save slide");
  await expect(save).toBeHidden();
  expect(await backup(page)).toEqual({ date, meetingType: "technical", revision: revision + 7, deck: server.original });
  expect(server.writes).toBe(0);
  await save.click();
  await expect(dialog(page).getByRole("status")).toContainText("Verified 32");
  const next = server.store.meetingDecks.technical[date];
  expect(next.slideOrder).toEqual([...before.slideOrder.slice(0, 5), ...ids, ...before.slideOrder.slice(5)]);
  expect(next.infoSlides.map(s => s.id)).toEqual([...old].reverse().flatMap(id => id === anchor ? [id, ...ids] : [id]));
  expect(next.textBoxes[ids[0]][0].text).toBe("New text");
  expect(next.textFieldStyles[ids[0]]["textbox.sample.text"].motion[0].effect).toEqual("fade-in");
  expect(next.shapes[ids[0]][0].id).toBe("rect1");
  const preserved = structuredClone(next);
  preserved.infoSlides = next.infoSlides.filter(s => !ids.includes(s.id));
  preserved.slideOrder = next.slideOrder.filter(id => !ids.includes(id));
  for (const key of ["textBoxes", "textFieldStyles", "shapes", "slideStyles"]) {
    for (const id of ids) delete preserved[key][id];
    if (!Object.keys(preserved[key]).length) delete preserved[key];
  }
  preserved.updatedAt = server.original.updatedAt;
  expect(preserved).toEqual(server.original);
  expect(server.store.decks[date].infoSlides).toEqual([]);
  expect(server.store.meetingDecks.technical["2027-01-04"].infoSlides).toEqual([]);
  await dialog(page).getByText("Close").click();
  await page.locator("[data-presentation-slide-actions-menu] > summary").click();
  await action(page).click();
  await choose(page);
  await expect(dialog(page).getByRole("status")).toContainText("Verified 32");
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
  await dialog(page).getByText("Save slide").click();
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
  ["duplicate title", d => { d.infoSlides[0].title = "  SAMPLE   0 "; }],
  ["slide ID collision", d => { d.infoSlides.push(sampleSlide.infoSlides[0]); }],
  ["leftover transition", d => { d.slideTransitions[ids[0]] = { effect: "zoom" }; }],
  ["renamed anchor", d => { d.infoSlides.find(s => s.id === anchor).title = "Other"; }],
  ["missing anchor", d => { d.infoSlides = d.infoSlides.filter(s => s.id !== anchor); }],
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
  ["cover", d => { d.shapes.cover = []; }],
  ["number of slides", d => { d.infoSlides.push({ id: "extra", title: "Extra slide" }); }],
  ["anchor", d => { d.anchor = "other"; }],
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
