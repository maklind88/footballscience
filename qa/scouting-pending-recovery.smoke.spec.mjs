import { expect, test } from "@playwright/test";
import { cloneScoutingState } from "../src/modules/scouting/scouting-state.mjs";
import { installStorageHealthAppFixture, waitForStorageHealthApp } from "./helpers/storage-health-app-fixture.mjs";

const key = "football-scouting-v1";
const manifestKey = "football-data-safety-v1";
const draft = JSON.stringify(cloneScoutingState({ activeTab: "my-team", lists: [{ id: "a", name: "Private draft" }] }));

async function prepare(page) {
  const fixture = await installStorageHealthAppFixture(page);
  await page.goto("/?workspace=home");
  await waitForStorageHealthApp(page);
  await page.waitForFunction(() => window.footballScienceCentralState?.isHydrated?.());
  const remote = { revision: 8, value: JSON.stringify({ lists: [{ id: "a", name: "Team edit" }] }) };
  await page.route("**/api/app-state**", route => {
    if (route.request().method() !== "GET") return route.fallback();
    return route.fulfill({ json: { ok: true, entries: { [key]: remote.value },
      metadata: { [key]: { revision: remote.revision, moduleId: "scouting" } } } });
  });
  return { remote, writes: fixture.server.writes };
}

async function pending(page, overrides = {}) {
  await page.evaluate(({ key, manifestKey, draft, overrides }) => {
    const bridge = window.footballScienceCentralState;
    const manifest = JSON.parse(localStorage.getItem(manifestKey));
    manifest.entries[key] = { pendingCentralSync: true, pendingBaseRevision: 7, serverRevision: 7,
      hash: "generation-a", writes: 5, principalScope: bridge.getReadScope(), ...overrides };
    manifest.lastCentralError = "Stale scouting data was not saved because the central state is already newer.";
    window.__setPiecesNativeSet.call(localStorage, key, draft);
    window.__setPiecesNativeSet.call(localStorage, manifestKey, JSON.stringify(manifest));
  }, { key, manifestKey, draft, overrides });
}

async function read(page) {
  return page.evaluate(async ({ key, manifestKey }) => {
    const bridge = window.footballScienceCentralState;
    const ok = await bridge.hydrate({ keys: [key], forceApply: true, fresh: true });
    const manifest = JSON.parse(window.__setPiecesNativeGet.call(localStorage, manifestKey));
    return { ok, entry: manifest.entries[key], raw: window.__setPiecesNativeGet.call(localStorage, key),
      error: manifest.lastCentralError, visible: localStorage.getItem(key) };
  }, { key, manifestKey });
}

test("Scouting saves two overlapping edits against consecutive server revisions", async ({ page }) => {
  const { remote } = await prepare(page);
  expect((await read(page)).ok).toBe(true);
  const requests = [];
  let resume;
  const first = new Promise(resolve => { resume = resolve; });
  await page.route("**/api/app-state**", async route => {
    if (route.request().method() !== "POST") return route.fallback();
    const body = route.request().postDataJSON();
    if (body.key !== key) return route.fallback();
    requests.push(body.baseRevision);
    if (requests.length === 1) await first;
    if (body.baseRevision !== remote.revision) {
      return route.fulfill({ status: 409, json: { ok: false, currentRevision: remote.revision } });
    }
    remote.value = body.value;
    remote.revision++;
    return route.fulfill({ json: { ok: true, value: remote.value, metadata: { revision: remote.revision } } });
  });
  const edit = name => page.evaluate(({ key, draft, name }) => {
    const value = JSON.parse(draft);
    value.lists[0].name = name;
    localStorage.setItem(key, JSON.stringify(value));
  }, { key, draft, name });
  try {
    await edit("First edit");
    await expect.poll(() => requests.length).toBe(1);
    await edit("Second edit");
  } finally { resume(); }
  await expect.poll(() => requests).toEqual([8, 9]);
  await expect.poll(() => page.evaluate(({ key, manifestKey }) =>
    JSON.parse(localStorage.getItem(manifestKey)).entries[key].pendingCentralSync, { key, manifestKey })).toBe(false);
  expect(JSON.parse(remote.value).lists[0].name).toBe("Second edit");
  expect(JSON.parse((await read(page)).visible).lists[0].name).toBe("Second edit");
});

test("Scouting keeps a second tab's draft visible when the first tab receives a late save receipt", async ({ page, context }) => {
  const other = await context.newPage();
  await prepare(other);
  const { remote } = await prepare(page);
  await read(page);
  await read(other);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let captured = false;
  await page.route("**/api/app-state**", async route => {
    const request = route.request();
    if (request.method() !== "POST" || request.postDataJSON().key !== key) return route.fallback();
    captured = true;
    await gate;
    remote.value = request.postDataJSON().value;
    remote.revision++;
    return route.fulfill({ json: { ok: true, value: remote.value, metadata: { revision: remote.revision } } });
  });
  try {
    await page.evaluate(({ key, draft }) => {
      const first = JSON.parse(draft);
      first.lists[0].name = "First edit";
      localStorage.setItem(key, JSON.stringify(first));
    }, { key, draft });
    await expect.poll(() => captured).toBe(true);
    await pending(other, { pendingBaseRevision: 8, serverRevision: 8, hash: "second", writes: 123 });
    expect(await read(page)).toMatchObject({ ok: true, raw: draft, visible: draft, entry: { pendingCentralSync: true } });
  } finally { release(); }
  await page.waitForFunction(key => window.footballScienceCentralState.getStatus().metadata[key]?.revision === 9, key);
  // Observe without another hydrate, which could mask a stale cache entry.
  expect(await page.evaluate(({ key, manifestKey }) => ({
    raw: window.__setPiecesNativeGet.call(localStorage, key),
    visible: localStorage.getItem(key),
    entry: JSON.parse(window.__setPiecesNativeGet.call(localStorage, manifestKey)).entries[key],
  }), { key, manifestKey })).toMatchObject({ raw: draft, visible: draft, entry: { pendingCentralSync: true, hash: "second" } });
});

test("Scouting keeps a divergent draft on a forced read and only accepts a matching newer receipt", async ({ page }) => {
  const { remote, writes } = await prepare(page);
  await pending(page);
  // Simulate another tab's disk edit while this tab still has its previous view.
  remote.revision = 7;
  await page.evaluate(key => window.footballScienceCentralState.setCachedValue(key, "{}"), key);
  expect(await read(page)).toMatchObject({ ok: true, raw: draft, visible: draft, entry: { pendingCentralSync: true } });
  remote.revision = 8;
  expect(await read(page)).toMatchObject({ ok: true, raw: draft, visible: draft, entry: { pendingCentralSync: true, pendingBaseRevision: 7 } });
  await page.locator("#profileMenuButton").click();
  await page.getByRole("menuitem", { name: "Storage health", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Storage health" });
  await expect(dialog).toContainText("Scouting needs review");
  await expect(dialog).toContainText("based on version 7");
  await expect(dialog).toContainText("version 8");
  await expect(dialog).not.toContainText("Private draft");
  await dialog.getByRole("button", { name: "Compare Scouting versions" }).click();
  await expect(dialog).toContainText(/Draft and team differ in .*Lists \(1 vs 1 entries\)/);
  await dialog.getByRole("button", { name: "Find saved base version" }).click();
  await expect(dialog).toContainText("No unique confirmed browser copy for version 7");
  await expect(dialog).not.toContainText("Private draft");
  await expect(dialog).not.toContainText("Team edit");
  expect(await page.evaluate(({ key, manifestKey }) => ({
    raw: window.__setPiecesNativeGet.call(localStorage, key),
    entry: JSON.parse(window.__setPiecesNativeGet.call(localStorage, manifestKey)).entries[key],
  }), { key, manifestKey })).toMatchObject({ raw: draft, entry: { pendingCentralSync: true, pendingBaseRevision: 7 } });
  await dialog.getByRole("button", { name: "Close storage health" }).click();
  remote.value = JSON.stringify({ ...JSON.parse(draft), lists: [{ name: "Private draft", id: "a", recordIds: [] }], activeTab: "database" });
  remote.revision = 7;
  expect((await read(page)).entry.pendingCentralSync).toBe(true);
  remote.revision = 9;
  expect(await read(page)).toMatchObject({ ok: true, raw: draft, visible: draft, error: "", entry: {
    pendingCentralSync: false, pendingBaseRevision: 7, serverRevision: 9, writes: 5, hash: "generation-a" } });
  expect(writes.filter(body => body.key === key)).toEqual([]);
});

test("A Scouting read cannot acknowledge a prepared edit, deletion or another account's marker", async ({ page }) => {
  const { remote } = await prepare(page);
  remote.value = draft;
  for (const flags of [{ localWritePrepared: true }, { deletedAt: "2026-12-01" }]) {
    await pending(page, flags);
    expect(await read(page)).toMatchObject({ ok: true, raw: draft, entry: { pendingCentralSync: true, ...flags } });
  }
  remote.value = JSON.stringify({ lists: [{ id: "public", name: "Team edit" }] });
  for (const principalScope of ["other", ""]) {
    await pending(page, { principalScope });
    const result = await read(page);
    expect(result).toMatchObject({ ok: true, raw: draft, entry: { pendingCentralSync: true, principalScope } });
    expect(result.visible).toContain("Team edit");
    expect(result.visible).not.toContain("Private draft");
  }
  await page.locator("#profileMenuButton").click();
  await page.getByRole("menuitem", { name: "Storage health", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Storage health" });
  await expect(dialog).toContainText("Pending module markers");
  await expect(dialog).not.toContainText("Scouting needs review");
  await expect(dialog.getByRole("button", { name: "Compare Scouting versions" })).toHaveCount(0);
});

test("Scouting comparison rejects a server version change and a replaced local draft", async ({ page }) => {
  const { remote, writes } = await prepare(page);
  await pending(page);
  expect((await read(page)).ok).toBe(true);
  await page.locator("#profileMenuButton").click();
  await page.getByRole("menuitem", { name: "Storage health", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Storage health" });
  const compare = dialog.getByRole("button", { name: "Compare Scouting versions" });
  remote.revision = 9;
  await compare.click();
  await expect(dialog).toContainText("Could not verify these copies.");
  remote.revision = 8;
  await page.route("**/api/app-state**", async route => {
    if (!route.request().url().includes("football-scouting-v1")) return route.fallback();
    await pending(page, { writes: 6 });
    return route.fallback();
  });
  await compare.click();
  await expect(dialog).toContainText("Could not verify these copies.");
  await expect(dialog).not.toContainText("Draft and team differ");
  expect(await page.evaluate(manifestKey =>
    JSON.parse(localStorage.getItem(manifestKey)).entries["football-scouting-v1"], manifestKey))
    .toMatchObject({ pendingCentralSync: true, writes: 6 });
  expect(writes.filter(body => body.key === key)).toEqual([]);
});

test("Scouting archive preserves both raw versions and the unverified marker without acknowledging it", async ({ page }) => {
  const { remote, writes } = await prepare(page);
  const local = JSON.parse(draft);
  local.playerSnapshots = { a: { recordId: "a", name: "Do not log this name" } };
  remote.value = JSON.stringify({ ...local, playerSnapshots: { a: { ...local.playerSnapshots.a, facts: [] } } });
  await pending(page);
  const raw = JSON.stringify(local);
  await page.evaluate(({ key, raw }) => window.__setPiecesNativeSet.call(localStorage, key, raw), { key, raw });
  expect((await read(page)).ok).toBe(true);
  const show = async () => {
    await page.locator("#profileMenuButton").click();
    await page.getByRole("menuitem", { name: "Storage health", exact: true }).click();
  };
  await show();
  const dialog = page.getByRole("dialog", { name: "Storage health" });
  await dialog.getByRole("button", { name: "Compare Scouting versions" }).click();
  await expect(dialog).toContainText("facts second only × 1");
  await expect(dialog).not.toContainText("Do not log this name");
  await dialog.getByRole("button", { name: "Archive both Scouting copies" }).click();
  await expect(dialog).toContainText("Scouting copies saved and verified");
  await dialog.getByRole("button", { name: "Close storage health" }).click();
  await show();
  const download = dialog.getByRole("button", { name: /Download Scouting copies/ });
  await expect(download).toHaveCount(1);
  const event = page.waitForEvent("download");
  await download.click();
  const file = await event;
  const archive = JSON.parse((await import("node:fs")).readFileSync(await file.path(), "utf8"));
  expect(archive).toMatchObject({ raw, team: remote.value, base: 7, latest: 8, entry: { hash: "generation-a" } });
  expect(Object.keys(archive).sort()).toEqual(["base", "createdAt", "entry", "latest", "raw", "schema", "team"]);
  expect(await read(page)).toMatchObject({ raw, entry: { pendingCentralSync: true } });
  expect(writes.filter(body => body.key === key)).toEqual([]);
});

function digestText(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
}

async function prepareHistory(page) {
  const { remote, writes } = await prepare(page);
  const raw = JSON.parse(draft);
  const marked = JSON.stringify({ ...raw, activeTab: "database", playerSnapshots: {
    a: { recordId: "a", facts: [{ label: "Synthetic private field" }] }
  } });
  remote.value = JSON.stringify({ ...JSON.parse(marked), comparisonLab: {
    ...raw.comparisonLab, playerIds: ["synthetic-id", "", "", ""]
  } });
  const updatedAt = "2026-12-08T05:00:00Z";
  raw.playerSnapshots = { a: { recordId: "a" } };
  const visibleDraft = JSON.stringify(raw);
  await pending(page, { size: marked.length, hash: digestText(marked), updatedAt, deletedAt: "" });
  await page.evaluate(async ({ key, manifestKey, marked, draft }) => {
    const put = text => window.__setPiecesNativeSet.call(localStorage, key, text);
    put(marked);
    if (!await window.footballScienceDataSafety.saveSnapshot("autosave")) throw new Error("No pending copy");
    put(draft);
    const manifest = JSON.parse(localStorage.getItem(manifestKey));
    const entry = { ...manifest.entries[key], pendingBaseRevision: 6, pendingCentralSync: false, writes: 4 };
    window.__setPiecesNativeSet.call(localStorage, manifestKey, JSON.stringify({ ...manifest, entries: { [key]: entry } }));
    if (!await window.footballScienceDataSafety.saveSnapshot("pagehide")) throw new Error("No older copy");
    window.__setPiecesNativeSet.call(localStorage, manifestKey, JSON.stringify(manifest));
  }, { key, manifestKey, marked, draft: visibleDraft });
  expect((await read(page)).ok).toBe(true);
  await page.locator("#profileMenuButton").click();
  await page.getByRole("menuitem", { name: "Storage health", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Storage health" });
  const click = name => dialog.getByRole("button", { name, exact: true }).click();
  await click("Compare Scouting versions");
  await click("Find saved base version");
  await expect(dialog).toContainText("Recovered the recorded draft");
  await expect(dialog).toContainText("Base marker mismatches 1");
  await expect(dialog).toContainText("Recorded draft and team differ in Comparison settings (playerIds · 0 first only, 1 second only");
  await expect(dialog).not.toContainText(/synthetic-id|Synthetic private field/);
  await click("Archive Scouting with verified history");
  await expect(dialog).toContainText("Scouting copies saved and verified");
  return { remote, writes, marked, dialog, click, visibleDraft };
}

test("an independently matched draft is archived alongside the visible copy and the team despite stale earlier caches", async ({ page }) => {
  const { remote, writes, marked, dialog, visibleDraft } = await prepareHistory(page);
  const event = page.waitForEvent("download");
  await dialog.getByRole("button", { name: /Download Scouting copies/ }).click();
  const file = await event;
  const saved = JSON.parse((await import("node:fs")).readFileSync(await file.path(), "utf8"));
  expect(saved).toMatchObject({ raw: visibleDraft, team: remote.value, base: 7, latest: 8, pendingValue: marked });
  expect(saved.original).toBeUndefined();
  expect(await read(page)).toMatchObject({ raw: visibleDraft, entry: { pendingCentralSync: true } });
  expect(writes.filter(body => body.key === key)).toEqual([]);
});

const teamChoice = "Use team version 8 on this device";
async function onDisk(page) {
  return page.evaluate(({ key, manifestKey }) => {
    const get = name => window.__setPiecesNativeGet.call(localStorage, name);
    const manifest = JSON.parse(get(manifestKey));
    return { raw: get(key), visible: localStorage.getItem(key), entry: manifest.entries[key],
      other: manifest.entries.unrelated, error: manifest.lastCentralError };
  }, { key, manifestKey });
}

test("an archived Scouting draft can adopt the inclusive team copy locally with no write or invented receipt", async ({ page, context }) => {
  const { remote, writes, click, dialog, visibleDraft } = await prepareHistory(page);
  const other = await context.newPage();
  await other.goto("/footballscience-sw.js");
  await click(teamChoice);
  await expect(dialog).toContainText("One Football Science tab is required. Other windows detected: 1. Embedded pages: 0.");
  await expect(dialog).toContainText("Look for another Football Science page");
  expect(await onDisk(page)).toMatchObject({ raw: visibleDraft, entry: { pendingCentralSync: true } });
  await other.close();
  await page.evaluate(manifestKey => {
    const manifest = JSON.parse(localStorage.getItem(manifestKey));
    manifest.entries.unrelated = { pendingCentralSync: true, hash: "untouched" };
    manifest.lastCentralError = "Another module";
    window.__setPiecesNativeSet.call(localStorage, manifestKey, JSON.stringify(manifest));
  }, manifestKey);
  await click(teamChoice);
  await expect(dialog).toContainText("Using Scouting version 8 on this device");
  const next = await onDisk(page);
  expect(next).toMatchObject({ raw: remote.value, visible: remote.value,
    entry: { hash: digestText(remote.value), size: remote.value.length, serverRevision: 8, pendingCentralSync: false },
    other: { pendingCentralSync: true, hash: "untouched" }, error: "Another module" });
  expect(next.entry.reviewedArchiveId).toMatch(/^[0-9a-f]{64}$/);
  expect(Object.hasOwn(next.entry, "pendingBaseRevision")).toBe(false);
  await click("Close storage health");
  await page.locator("#profileMenuButton").click();
  await page.getByRole("menuitem", { name: "Storage health", exact: true }).click();
  await expect(dialog).not.toContainText("Scouting needs review");
  await expect(dialog.getByRole("button", { name: /Download Scouting copies/ })).toHaveCount(1);
  expect((await read(page)).visible).toEqual(remote.value);
  expect(writes.filter(body => body.key === key)).toEqual([]);
});

for (const change of ["team revision", "team bytes", "marker", "disk", "manifest quota"]) {
  test("Scouting refuses an unsafe switch after a change to " + change, async ({ page }) => {
    if (change === "manifest quota") await page.addInitScript(({ manifestKey, key }) => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function(name, text) {
        if (name === manifestKey && JSON.parse(text).entries?.[key]?.reviewedArchiveId) {
          throw new DOMException("quota", "QuotaExceededError");
        }
        return original.call(this, name, text);
      };
    }, { manifestKey, key });
    const { remote, writes, click, dialog } = await prepareHistory(page);
    if (change === "team revision") remote.revision++;
    if (change === "team bytes") remote.value += " ";
    if (change === "marker") await pending(page, { writes: 6 });
    if (change === "disk") await page.evaluate(key =>
      window.__setPiecesNativeSet.call(localStorage, key, '{"lists":["new edit"]}'), key);
    const before = await onDisk(page);
    await click(teamChoice);
    await expect(dialog).toContainText(/Could not verify the switch|previous draft is still pending/);
    expect(await onDisk(page)).toEqual(before);
    expect(writes.filter(body => body.key === key)).toEqual([]);
  });
}

test("a stale Scouting warning disappears only after the verified working copy has been installed", async ({ page }) => {
  const { remote, writes, click, dialog } = await prepareHistory(page);
  await click(teamChoice);
  await expect(dialog).toContainText("Using Scouting version 8 on this device");
  expect(await onDisk(page)).toMatchObject({ error: "", raw: remote.value, entry: { pendingCentralSync: false } });
  await click("Close storage health");
  await page.reload();
  await waitForStorageHealthApp(page);
  expect(await read(page)).toMatchObject({ visible: remote.value, entry: { pendingCentralSync: false } });
  expect(writes.filter(body => body.key === key)).toEqual([]);
});
