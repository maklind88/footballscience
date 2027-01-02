import { test, expect } from "@playwright/test";
import { installStorageHealthAppFixture, waitForStorageHealthApp } from "./helpers/storage-health-app-fixture.mjs";
import { manifestKey, qaCoach } from "./helpers/set-pieces-central-fixture.mjs";
import { dashboardNewsSeenStorageKey as news, dashboardNewsVersion } from "../src/modules/home/dashboard-runtime-controller.mjs";
import { readJournal } from "./helpers/session-full-app-storage-fixture.mjs";

test.use({ serviceWorkers: "block" });
const tasks = "football-dashboard-tasks-v1";
const presentation = "football-dashboard-presentation-mode-v1";
const sessions = "football-session-planner-v3";
const task = id => ({ id, title: id, createdBy: qaCoach.id, assignedTo: qaCoach.id, scope: "team",
  note: "", status: "open", createdAt: "2026-12-31T12:00:00.000Z", completedAt: "" });
const done = row => ({ ...row, status: "done", completedAt: "2027-01-01T12:00:00.000Z" });

async function start(page, baseURL, key = tasks) {
  const origin = new URL(baseURL).origin;
  // Only public static assets leave the test. All identity, API and save traffic is synthetic.
  await page.route("**/*", route => {
    const request = route.request(), url = new URL(request.url());
    return request.method() === "GET" && url.origin === origin && !url.pathname.startsWith("/api/")
      ? route.continue() : route.abort();
  });
  const { server } = await installStorageHealthAppFixture(page);
  const state = { reads: 0, reports: 0, attempts: [], incidents: [], failures: 0, active: 0, peak: 0, revision: 7,
    value: JSON.stringify(key === tasks ? [task("one"), task("two")] : key === sessions ? { sessions: {} } : { team: {}, technical: {} }) };
  await page.route("**/api/admin-users?me=1", route => route.fulfill({ json: {
    ok: true, canPreviewWorkspaces: true, user: { ...server.actor, role: "admin", status: "active", appMetadataRole: "admin" },
  } }));
  await page.route("**/api/support-reports**", route => {
    if (route.request().method() === "GET") state.reports++;
    else state.incidents.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true, reports: [], count: 0, critical: 0 } });
  });
  const metadata = () => ({ revision: state.revision, organizationId: "set-pieces-org", moduleId: key === sessions ? "session-planner" : "home" });
  await page.route("**/api/app-state**", async route => {
    const req = route.request();
    if (req.method() === "GET") {
      state.reads++;
      if (state.lag) {
        state.peak = Math.max(state.peak, ++state.active);
        await new Promise(resolve => setTimeout(resolve, state.lag));
        state.active--;
      }
      const keys = new URL(req.url()).searchParams.get("keys")?.split(",") || [];
      // This user has already dismissed the release notes. Closing that dialog
      // in the shared fixture would otherwise trigger an unrelated Home save.
      const entries = {}, info = {};
      if (keys.includes(news)) {
        entries[news] = JSON.stringify({ [server.actor.id]: dashboardNewsVersion });
        info[news] = { ...metadata(), revision: 1 };
      }
      if (!keys.includes(key)) return route.fulfill({ json: { ok: true, entries, metadata: info } });
      if (state.failures > 0) {
        state.failures--;
        return route.fulfill({ status: 503, json: { ok: false } });
      }
      return route.fulfill({ json: { ok: true, entries: { ...entries, [key]: state.value }, metadata: { ...info, [key]: metadata() },
        absentKeys: [], deniedKeys: state.denied ? [key] : [] } });
    }
    const change = req.postDataJSON();
    expect(change.key).not.toBe(news);
    if (change.key !== key) return route.fallback();
    state.attempts.push(change);
    if (change.baseRevision !== state.revision) return route.fulfill({ status: 409,
      json: { ok: false, reason: "Version conflict.", ...(key === tasks && { currentRevision: state.revision }) } });
    if (state.gate) await state.gate;
    state.value = change.value;
    state.revision++;
    if (state.lost) return route.abort("failed");
    if (state.incomplete) return route.fulfill({ json: { ok: true } });
    return route.fulfill({ json: { ok: true, key, value: state.value, revision: state.revision, merged: false, metadata: metadata() } });
  });
  await page.goto("/?workspace=home", { waitUntil: "domcontentloaded" });
  await waitForStorageHealthApp(page);
  await page.waitForFunction(() => window.footballScienceCentralState.isHydrated());
  return state;
}
const write = (page, key, draft) => page.evaluate(({ key, draft }) =>
  localStorage.setItem(key, JSON.stringify(draft)), { key, draft });
const view = (page, key) => page.evaluate(({ key, manifestKey }) => {
  const disk = window.__setPiecesNativeGet.bind(localStorage);
  const entry = JSON.parse(disk(manifestKey)).entries[key];
  return { disk: JSON.parse(disk(key)), visible: JSON.parse(localStorage.getItem(key)), pending: entry?.pendingCentralSync,
    base: entry?.pendingBaseRevision, revision: entry?.serverRevision };
}, { key, manifestKey });
const read = (page, key) => page.evaluate(key => window.footballScienceCentralState.hydrate({
  fresh: true, forceApply: true, keys: [key],
}), key);

test("Staff Sessions distinguishes a connection loss, unavailable verification and rejection without losing the queued edit", async ({ page, baseURL }) => {
  const state = await start(page, baseURL, sessions);
  expect(await read(page, sessions)).toBe(true);
  const attempts = [];
  let status = 0;
  await page.route("**/api/app-state**", route => {
    const req = route.request();
    if (req.method() !== "POST" || req.postDataJSON().key !== sessions) return route.fallback();
    attempts.push(req.postDataJSON().sessionChange);
    if (!status) return route.abort("failed");
    return route.fulfill({ status, json: { ok: false, reason: "Test unavailable" } });
  });
  const save = replay => page.evaluate(async ({ key, replay }) => {
    const api = window.footballScienceCentralState;
    const date = "2027-01-02";
    const value = JSON.stringify({ sessions: { [date]: { date, title: "Synthetic test", blocks: [] } } });
    const result = await api.syncKey(key, value, { sessionStaged: replay });
    return { ok: result.ok, pending: result.durablePending, diagnosis: api.getStatus().writeDiagnosis };
  }, { key: sessions, replay });
  expect(await save(false)).toEqual({ ok: false, pending: true, diagnosis: "network" });
  const rows = await readJournal(page);
  expect(rows).toHaveLength(1);
  status = 503;
  expect(await save(true)).toEqual({ ok: false, pending: true, diagnosis: "busy" });
  status = 401;
  expect(await save(true)).toEqual({ ok: false, pending: true, diagnosis: "session" });
  expect(await readJournal(page)).toEqual(rows);
  expect(attempts).toHaveLength(3);
  expect(attempts[0]).toBeTruthy();
  expect(attempts).toEqual([attempts[0], attempts[0], attempts[0]]);
  expect(state.revision).toBe(7);
});

test("two rapid edits use the previous exact receipt, without a 409", async ({ page, baseURL }) => {
  const state = await start(page, baseURL, presentation);
  let release;
  state.gate = new Promise(resolve => { release = resolve; });
  const draft = { team: {}, technical: {}, updatedAt: "2027-01-01T11:59:00.000Z" };
  await write(page, presentation, draft);
  await expect.poll(() => state.attempts.length).toBe(1);
  draft.updatedAt = "2027-01-01T12:01:00.000Z";
  await write(page, presentation, draft);
  release();
  await expect.poll(() => view(page, presentation)).toMatchObject({ pending: false, revision: 9, disk: draft });
  expect(state.attempts.map(change => change.baseRevision)).toEqual([7, 8]);
  expect(JSON.parse(state.value)).toEqual(draft);
});

test("Home combines separate task edits against the latest authorized view", async ({ page, baseURL }) => {
  const state = await start(page, baseURL);
  const delegated = { ...task("new"), title: "New task from colleague", createdBy: "other-coach" };
  state.value = JSON.stringify([task("one"), done(task("two")), delegated]);
  state.revision++;
  await write(page, tasks, [done(task("one")), task("two")]);
  const result = [done(task("one")), done(task("two")), delegated];
  await expect.poll(() => view(page, tasks)).toMatchObject({ disk: result, visible: result, pending: false, revision: 9 });
  await expect(page.locator("[data-home-notifications]").getByText(delegated.title, { exact: true })).toBeVisible();
  await expect(page.locator('#dashboardGrid [data-dashboard-toggle-task="two"]')).toHaveCount(0);
  expect(state.attempts.map(change => change.baseRevision)).toEqual([7, 8]);
  expect(JSON.parse(state.value)).toEqual(result);
  expect(state.incidents).toEqual([]);
});

test("Home defers a merged reminder while the user is typing, then shows it after blur", async ({ page, baseURL }) => {
  const state = await start(page, baseURL);
  const search = page.getByRole("combobox", { name: "Search Football Science" });
  await search.fill("Training");
  const incoming = { ...task("assigned"), title: "New shared task", createdBy: "other-coach" };
  state.value = JSON.stringify([task("one"), task("two"), incoming]);
  state.revision++;
  await write(page, tasks, [done(task("one")), task("two")]);
  await expect.poll(() => view(page, tasks)).toMatchObject({ pending: false, revision: 9 });
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("Training");
  await expect(page.locator('#dashboardGrid [data-dashboard-toggle-task="one"]').first()).toBeAttached();
  await search.press("Escape");
  await search.blur();
  await expect(page.locator("[data-home-notifications]").getByText(incoming.title, { exact: true })).toBeVisible();
  await expect(page.locator('#dashboardGrid [data-dashboard-toggle-task="one"]')).toHaveCount(0);
});

for (const issue of ["lost", "incomplete"]) {
  test("Home verifies an interrupted save without resubmission · " + issue, async ({ page, baseURL }) => {
    const state = await start(page, baseURL);
    state[issue] = true;
    const draft = [done(task("one")), task("two")];
    const status = () => page.evaluate(() => window.footballScienceCentralState.getStatus().lastWriteError);
    await write(page, tasks, draft);
    await expect.poll(() => state.attempts.length).toBe(1);
    await expect.poll(status).toBeTruthy();
    expect(await view(page, tasks)).toMatchObject({ disk: draft, pending: true });
    await read(page, presentation);
    expect(await status()).toBeTruthy();
    expect(await view(page, tasks)).toMatchObject({ disk: draft, pending: true });
    await read(page, tasks);
    expect(await view(page, tasks)).toMatchObject({ disk: draft, pending: false, revision: 8 });
    expect(await status()).toBe("");
    expect(state.attempts).toHaveLength(1);
  });
}

for (const key of [tasks, presentation]) {
  test("divergent server version survives forced reads and reopening · " + key, async ({ page, baseURL }) => {
    const state = await start(page, baseURL, key);
    const other = key === tasks ? [task("two")] : { team: {}, technical: {}, updatedAt: "2027-01-01T12:00:00.000Z" };
    const draft = key === tasks ? [done(task("one")), task("two")] :
      { team: {}, technical: {}, updatedAt: "2027-01-01T12:01:00.000Z" };
    state.value = JSON.stringify(other);
    state.revision++;
    await write(page, key, draft);
    await expect.poll(() => state.incidents.find(item => item.diagnosis === "conflict")?.source)
      .toBe(key === tasks ? "home" : "presentation-mode");
    expect(await read(page, key)).toBe(true);
    const expected = { disk: draft, visible: draft, pending: true, base: 7 };
    expect(await view(page, key)).toMatchObject(expected);
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForStorageHealthApp(page);
    await read(page, key);
    expect(await view(page, key)).toMatchObject(expected);
    expect(state.attempts).toHaveLength(1);
    expect(JSON.parse(state.value)).toEqual(other);
  });
}

test("same-owner profile events and concurrent background wakeups reuse current reads", async ({ page, baseURL }) => {
  const state = await start(page, baseURL);
  await expect.poll(() => state.reports).toBeGreaterThan(0);
  const initial = state.reports, batches = state.reads;
  state.reads = 0;
  state.lag = 50;
  await page.evaluate(async () => {
    const bridge = window.footballScienceCentralState;
    const user = window.platformAuthStore.getCurrentUser();
    for (let i = 0; i < 8; i++) {
      window.dispatchEvent(new CustomEvent("platform:user-change", { detail: { user } }));
      await new Promise(resolve => setTimeout(resolve, 15));
    }
    await Promise.all(Array.from({ length: 5 }, () => bridge.hydrate({ background: true })));
  });
  console.log("Read batch measurements", { initial, batches, extraReports: state.reports - initial,
    reads: state.reads, peak: state.peak });
  expect(state.reports).toBe(initial);
  expect(state.reads).toBe(batches);
  expect(state.peak).toBeLessThanOrEqual(4);
});

test("a passive window coalesces reconnects and checks once on focus without sending writes", async ({ page, baseURL }) => {
  const state = await start(page, baseURL);
  await expect.poll(() => state.reports).toBeGreaterThanOrEqual(2);
  const initial = state.reports, batches = state.reads;
  state.reads = 0;
  await page.evaluate(() => {
    Object.defineProperty(document, "hasFocus", { configurable: true, value: () => false });
    for (let i = 0; i < 3; i++) {
      window.dispatchEvent(new Event("offline"));
      window.dispatchEvent(new Event("online"));
      document.dispatchEvent(new Event("visibilitychange"));
      // A queued focus event can arrive after focus has already moved on.
      window.dispatchEvent(new Event("focus"));
    }
  });
  // Allow the online listeners' asynchronous work to reach the HTTP boundary.
  await page.waitForTimeout(400);
  console.log("Passive window requests", { central: state.reads, support: state.reports - initial });
  expect(state.reads).toBe(0);
  expect(state.reports).toBe(initial);
  await page.evaluate(() => {
    Object.defineProperty(document, "hasFocus", { configurable: true, value: () => true });
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => state.reads).toBe(batches);
  await expect.poll(() => state.reports).toBe(initial + 2);
  await expect.poll(() => state.active).toBe(0);
  expect(state.attempts).toHaveLength(0);
  expect(state.incidents).toHaveLength(0);
});

test("Staff checks again when connectivity returns before a partial background read settles", async ({ page, baseURL }) => {
  const state = await start(page, baseURL);
  await expect.poll(() => state.reports).toBeGreaterThanOrEqual(2);
  const batches = state.reads;
  let attempts = 0;
  await page.route("**/api/app-state**", async route => {
    const request = route.request();
    if (request.method() !== "GET" ||
        !new URL(request.url()).searchParams.get("keys")?.split(",").includes(tasks) ||
        ++attempts !== 1) return route.fallback();
    await page.evaluate(() => {
      Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
      window.dispatchEvent(new Event("offline"));
    });
    return route.abort("internetdisconnected");
  });
  await page.evaluate(() => {
    Object.defineProperty(document, "hasFocus", { configurable: true, value: () => true });
    window.addEventListener("footballscience:central-state-partial", () => {
      window.__qaInterruptedRead = window.footballScienceCentralState.getStatus().readDiagnosis;
      Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
      window.dispatchEvent(new Event("online"));
    }, { once: true });
    window.dispatchEvent(new Event("online"));
  });
  await expect.poll(() => page.evaluate(() => window.__qaInterruptedRead)).toBe("offline");
  await expect.poll(() => attempts, { timeout: 12000 }).toBe(2);
  await expect.poll(() => page.evaluate(() => {
    const { hydrating, readDiagnosis, lastError } = window.footballScienceCentralState.getStatus();
    return !hydrating && !readDiagnosis && !lastError;
  })).toBe(true);
  expect(state.reads + 1).toBe(3 * batches);
  expect(state.attempts).toHaveLength(0);
  expect(state.revision).toBe(7);
});

test("Staff wake reads share one session lookup and use only the renewed token", async ({ page, baseURL }) => {
  const state = await start(page, baseURL);
  await expect.poll(() => state.reports).toBeGreaterThanOrEqual(2);
  let rejected = 0;
  await page.route("**/api/support-reports**", route => {
    if (route.request().headers().authorization === "Bearer qa-wake-renewed") return route.fallback();
    rejected++;
    return route.fulfill({ status: 401, json: { ok: false } });
  });
  const result = await page.evaluate(async () => {
    const { requestSupport } = await import("/src/core/staff-support.mjs");
    const { requestIncidentSummary } = await import("/src/core/staff-incidents.mjs");
    const auth = window.platformAuthStore.getSupabaseClient().auth;
    let lookups = 0;
    let forced = 0;
    auth.refreshSession = async () => { forced++; throw new Error("Unexpected rotation"); };
    auth.getSession = async () => {
      lookups++;
      const session = { ...window.__qaSetPiecesSession, access_token: "qa-wake-renewed",
        expires_at: Math.floor(Date.now() / 1000) + 3600 };
      window.__qaSetPiecesSession = session;
      await window.__qaSetPiecesAuth("TOKEN_REFRESHED", session);
      return { data: { session }, error: null };
    };
    // A sleeping browser has missed the scheduled renewal. The auth service
    // still owns the current account and announces renewal through its listener.
    window.__qaSetPiecesSession.expires_at = Math.floor(Date.now() / 1000) - 60;
    const results = await Promise.allSettled([requestSupport(window, () => true, "GET"),
      requestIncidentSummary(window, () => true)]);
    return { lookups, forced, available: results.filter(r => r.status === "fulfilled").length };
  });
  expect({ rejected, ...result }).toEqual({ rejected: 0, available: 2, lookups: 1, forced: 0 });
  expect(state.attempts).toEqual([]);
  expect(state.incidents).toEqual([]);
});

test("Staff wake reads reject failed or unverified renewal and preserve pending Home work", async ({ page, baseURL }) => {
  const state = await start(page, baseURL);
  const draft = [done(task("one")), task("two")];
  let release;
  state.gate = new Promise(resolve => { release = resolve; });
  try {
    await write(page, tasks, draft);
    await expect.poll(() => state.attempts.length).toBe(1);
    const before = await view(page, tasks);
    expect(before).toMatchObject({ pending: true, disk: draft });
    const result = await page.evaluate(async () => {
      const store = window.platformAuthStore;
      const auth = store.getSupabaseClient().auth;
      const session = window.__qaSetPiecesSession;
      const now = Math.floor(Date.now() / 1000);
      let lookups = 0;
      const outcomes = [
        { error: { status: 503 } },
        { data: { session } },
        { data: { session: { ...session, expires_at: now + 3600, access_token: "qa-unconfirmed" } } },
        { data: { session: { ...session, expires_at: now + 3600, user: { id: "different" } } } },
      ];
      auth.getSession = async () => outcomes[lookups++];
      session.expires_at = now + 3600;
      const immediate = await store.getAccessToken() === session.access_token;
      session.expires_at = now - 60;
      const blocked = [];
      for (const _ of outcomes) blocked.push(await store.getAccessToken() === null);
      return { immediate, blocked, lookups, sameOwner: store.getCurrentUser()?.id === session.user.id };
    });
    expect(result).toEqual({ immediate: true, blocked: [true, true, true, true], lookups: 4, sameOwner: true });
    expect(await view(page, tasks)).toEqual(before);
  } finally { release(); }
  await expect.poll(() => view(page, tasks)).toMatchObject({ pending: false, revision: 8, disk: draft });
  expect(state.attempts).toHaveLength(1);
});

test("a delayed Staff wake lookup cannot authorize an earlier caller after sign-out", async ({ page, baseURL }) => {
  const state = await start(page, baseURL);
  const blocked = await page.evaluate(async () => {
    const store = window.platformAuthStore;
    const auth = store.getSupabaseClient().auth;
    const session = window.__qaSetPiecesSession;
    const now = Math.floor(Date.now() / 1000);
    session.expires_at = now - 60;
    let release;
    auth.getSession = () => new Promise(resolve => { release = resolve; });
    const reading = store.getAccessToken();
    store.clearCurrentUser();
    release({ data: { session: { ...session, expires_at: now + 3600 } } });
    return await reading === null && !store.getCurrentUser();
  });
  expect(blocked).toBe(true);
  expect(state.attempts).toHaveLength(0);
});

test("later recovery is linked only after the affected document is independently verified", async ({ page, baseURL }) => {
  const state = await start(page, baseURL);
  state.failures = 1;
  expect(await read(page, tasks)).toBe(false);
  await expect.poll(() => state.incidents.length).toBe(1);
  const event = state.incidents[0];
  expect(event).toEqual({ eventId: expect.any(String), source: "home", diagnosis: "busy", status: "attention" });
  expect(await read(page, presentation)).toBe(true);
  state.denied = true;
  expect(await read(page, tasks)).toBe(true);
  await page.waitForTimeout(200);
  expect(state.incidents).toEqual([event]);
  state.denied = false;
  expect(await read(page, tasks)).toBe(true);
  await expect.poll(() => state.incidents).toEqual([event, { ...event, status: "recovered", recovery: "read-retry" }]);
  expect(state.attempts).toHaveLength(0);
});

test("real focus and visibility changes during a team refresh avoid a second full read", async ({ page, baseURL }) => {
  const state = await start(page, baseURL);
  const batches = state.reads;
  state.lag = 80;
  state.reads = 0;
  await page.evaluate(async () => {
    const refresh = window.footballScienceCentralState.hydrate({ fresh: true });
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    await refresh;
  });
  // Allow any mistakenly queued hydration to start.
  await page.waitForTimeout(200);
  expect(state.reads).toBe(batches);
  expect(state.attempts).toHaveLength(0);
});

test("background recovery retries only the failing batch and never posts a save", async ({ page, baseURL }) => {
  const state = await start(page, baseURL);
  const initial = state.reads;
  state.failures = 1;
  // The second read must prove every document in the affected batch.
  const ok = await page.evaluate(() => window.footballScienceCentralState.hydrate({ background: true }));
  expect(ok).toBe(true);
  expect(state.reads - initial).toBe(initial + 1);
  expect(state.attempts).toHaveLength(0);
  await expect.poll(() => state.incidents.length).toBe(1);
  expect(state.incidents[0]).toMatchObject({ status: "attention", diagnosis: "unverified" });
});
