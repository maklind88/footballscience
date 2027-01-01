import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

import { motionTimeline } from "../src/modules/presentation-mode/presentation-motion.mjs";
import { motionGroups } from "../src/modules/presentation-mode/presentation-motion-timing.mjs";
import { motionBuilds } from "../src/modules/presentation-mode/presentation-motion-builds.mjs";
import { normalizeDeck } from "../src/modules/presentation-mode/presentation-deck-normalization.mjs";

const date = "2027-01-03";
const key = "football-dashboard-presentation-mode-v1";
const revision = 84;
const slides = [{ id: "ncc27-feedback-staff", rows: 6 }, { id: "ncc27-feedback-players", rows: 7 }];
const ids = slides.map(s => s.id);
const content = JSON.stringify({ slides });
const old = Array.from({ length: 31 }, (_, index) => ids[index - 1] ?? "synthetic-" + index);
const titles = ["Staff feedback", "Player feedback"];
const fixture = {
  infoSlides: [...old].reverse().map(id => ({ id, title: titles[ids.indexOf(id)] ?? id, body: "",
    layout: "blank", canvasOnly: true, precisionCanvas: true })),
  slideOrder: ["cover", ...old], overviewHidden: true,
  textBoxes: { [old[0]]: [{ id: "sample", kind: "text", text: "Sample A" }] },
  textOverrides: { cover: { "cover.title": "Preserve cover" }, [old[0]]: { "textbox.sample.text": "Sample A" } },
  textOverrideUpdatedAt: { cover: { "cover.title": "2026-12-30T10:00:00.000Z" } },
  slideTransitions: { [ids[0]]: { effect: "dissolve", duration: 500 } },
  shapes: {}, textFieldStyles: { [old[0]]: { "textbox.sample.text": { motion: [{ effect: "zoom-in", duration: 410, order: 1 }] } } },
  updatedAt: "2027-01-01T10:00:00.000Z",
};

// Preserve the two columns' original object IDs, geometry and three grouped reveals.
for (const { id, rows } of slides) {
  const boxes = fixture.textBoxes[id] = [], shapes = fixture.shapes[id] = [];
  const styles = fixture.textFieldStyles[id] = {}, groups = [[], [], [], []];
  function box(value, x, y, width, height, group = 0) {
    const oid = "t" + (boxes.length + 1), field = "textbox." + oid + ".text";
    boxes.push({ kind: "text", id: oid, text: value, x, y, width, height, fontSize: "26", textColor: "#10283F" });
    styles[field] = { fontWeight: "500", fontSize: "26", textColorExplicit: true, textColor: "#10283F", textAlign: "left" };
    groups[group].push(field);
  }
  function rect(x, y, width, height, fill, group) {
    const oid = "s" + (shapes.length + 1);
    shapes.push({ type: "rect", id: oid, x, y, width, height, opacity: 100, strokeWidth: 0,
      strokeColor: fill, fillColor: fill });
    groups[group].push("shape." + oid);
  }
  box(titles[ids.indexOf(id)], 3.83, 8.5, 60, 11.53);
  box("Sample", 66.4, 10.4, 24.1, 7.8);
  for (const side of [0, 1]) {
    const x = side ? 50.65 : 3.98, base = side * 2, spacing = 53 / rows;
    rect(x, 23.4, 45.36, 65.6, "#FFFFFF", base);
    box("Column " + side, x + 1.95, 25, 41.96, 8, base);
    for (let i = 0; i < rows; i++) {
      const y = 33.55 + (i + 0.5) * spacing, group = base + Number(i >= Math.ceil(rows / 2));
      rect(x + 1.96, y - 0.49, 0.55, 0.98, side ? "#3072BB" : "#098673", group);
      box("Sample " + side + "." + i, x + 3.48, y - spacing / 2, 40.86, spacing, group);
    }
  }
  let order = 0;
  for (const g of [1, 2, 3]) groups[g].forEach((field, i) => {
    (styles[field] ??= {}).motion = [{ effect: "fade-in", duration: 260, order: ++order,
      groupId: id + "-" + g, ...(i && { trigger: "with" }) }];
  });
}
const before = normalizeDeck(fixture, date, "technical");
const approved = createHash("sha256").update(content).digest("hex");
const action = page => page.locator("[data-presentation-prepare-meeting]");
const dialog = page => page.getByRole("dialog", { name: "Feedback animations" });
const grant = { mode: "owner", userId: "admin", version: "test-1" };

async function start(page, { team = "North Carolina Courage", enabled = true, edit = () => {}, digest = approved, serverRevision = revision, restricted = true } = {}) {
  const original = {
    ...structuredClone(before),
    textOverrides: { [old[0]]: before.textOverrides[old[0]], cover: before.textOverrides.cover },
    ...(restricted && { access: grant }), originalMetadata: "Keep unknown fields",
  };
  edit(original);
  const store = { decks: { [date]: { infoSlides: [] } }, meetingDecks: { technical: { [date]: original, "2027-01-04": { infoSlides: [] } } } };
  const server = { store: structuredClone(store), revision: serverRevision, writes: 0, original, stale: false, grant, attempts: 0, reads: 0 };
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
    if (params.has("keys")) server.reads++;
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
    if (server.diverge) server.store.meetingDecks.technical[date].originalMetadata = "Changed concurrently";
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

function assertRows(styles, rows) {
  const steps = motionTimeline(styles), clicks = motionGroups(steps);
  expect(clicks).toHaveLength(rows * 2);
  expect(motionBuilds(styles)).toHaveLength(rows * 2);
  for (const [row, group] of clicks.entries()) {
    const right = row >= rows;
    const fields = ["shape.s" + (row + 2 + Number(right)), "textbox.t" + (row + 4 + Number(right)) + ".text"];
    if (row === rows) fields.push("shape.s" + (rows + 2), "textbox.t" + (rows + 4) + ".text");
    const members = steps.slice(group.start, group.end);
    expect(group.automatic).toBe(false);
    expect(members.map(s => s.field).sort()).toEqual(fields.sort());
    expect(group.offsets.every(offset => offset === 0)).toBe(true);
    expect(members.every(s => s.duration === 260 && s.effect === "fade-in")).toBe(true);
  }
}

function withoutFeedbackMotion(source) {
  const copy = structuredClone(source);
  delete copy.updatedAt;
  for (const id of ids) {
    const styles = copy.textFieldStyles[id];
    for (const [field, style] of Object.entries(styles)) {
      delete style.motion;
      if (!Object.keys(style).length) delete styles[field];
    }
  }
  return copy;
}

test("save once, verify all 26 paired reveals and preserve every other field", async ({ page }) => {
  const server = await start(page, { serverRevision: revision + 7, edit: d => {
    d.textBoxes[ids[0]][3].text = "Newer text";
    d.textFieldStyles[ids[1]]["textbox.t8.text"].textColor = "#123456";
  } });
  await action(page).click();
  await choose(page, "{}");
  await expect(dialog(page).getByRole("alert")).not.toBeEmpty();
  await choose(page);
  await expect(dialog(page).getByRole("status")).toContainText("12 + 14 clicks · 32 slides. Revision 91.");
  const save = dialog(page).getByText("Save animations");
  await expect(save).toBeHidden();
  expect(await backup(page)).toEqual({ date, meetingType: "technical", revision: revision + 7, deck: server.original });
  expect(server.writes).toBe(0);
  const reads = server.reads;
  await save.click();
  await expect(dialog(page).getByRole("status")).toContainText("Verified 32 slides");
  expect(server.reads).toBeGreaterThanOrEqual(reads + 2);
  const next = server.store.meetingDecks.technical[date];
  for (const { id, rows } of slides) assertRows(next.textFieldStyles[id], rows);
  expect(withoutFeedbackMotion(next)).toEqual(withoutFeedbackMotion(server.original));
  expect(server.store.decks[date].infoSlides).toEqual([]);
  expect(server.store.meetingDecks.technical["2027-01-04"].infoSlides).toEqual([]);
  await dialog(page).getByText("Close").click();
  await page.locator("[data-presentation-slide-actions-menu] > summary").click();
  await action(page).click();
  await choose(page);
  await expect(dialog(page).getByRole("status")).toContainText("Verified 32 slides");
  await expect(save).toBeHidden();
  expect(server.writes).toBe(1);
});

for (const issue of ["conflict", "divergent receipt"]) {
  test("do not report success on " + issue, async ({ page }) => {
    const server = await start(page);
    await action(page).click();
    await choose(page);
    await backup(page);
    if (issue === "conflict") server.stale = true;
    else server.diverge = true;
    await dialog(page).getByText("Save animations").click();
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
    await dialog(page).getByText("Save animations").click();
    await expect(dialog(page).getByRole("alert")).toContainText("changed");
    expect(server.attempts).toBe(0);
  });
}

for (const [label, edit] of [
  ["missing slide", d => { d.infoSlides = d.infoSlides.filter(s => s.id !== ids[1]); }],
  ["missing dot", d => { d.shapes[ids[0]].splice(2, 1); }],
  ["missing text", d => { d.textBoxes[ids[1]].pop(); }],
  ["misaligned dot", d => { d.shapes[ids[0]][1].y += 5; }],
  ["wrong column", d => { d.shapes[ids[0]][1].x += 50; }],
  ["new animation", d => { d.textFieldStyles[ids[1]]["textbox.t4.text"].motion = [{ effect: "zoom-in", order: 123 }]; }],
  ["retimed animation", d => { d.textFieldStyles[ids[0]]["textbox.t8.text"].motion[0].duration = 750; }],
  ["ungrouped animation", d => { delete d.textFieldStyles[ids[1]]["textbox.t8.text"].motion[0].groupId; }],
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
  ["target ID", d => { d.slides[1].id = "cover"; }],
  ["row count", d => { d.slides[0].rows = 5; }],
  ["duplicate target", d => { d.slides[1] = d.slides[0]; }],
]) {
  test(`reject even an approved file that changes ${label}`, async ({ page }) => {
    const bundle = JSON.parse(content);
    mutate(bundle);
    const data = JSON.stringify(bundle);
    const digest = createHash("sha256").update(data).digest("hex");
    const server = await start(page, { digest });
    await action(page).click();
    await choose(page, data);
    await expect(dialog(page).getByRole("alert")).not.toBeEmpty();
    await expect(dialog(page).getByText("Download backup")).toBeHidden();
    expect(server.writes).toBe(0);
  });
}
