import { expect, test } from "@playwright/test";
import { createIsolatedStagingProbe } from "./helpers/isolated-staging-probe.mjs";
import { guardScheduleStagingRoute } from "./helpers/schedule-staging-route-guard.mjs";
import { createScheduleStagingWriteGuard } from "./helpers/schedule-staging-write-guard.mjs";
import { fetchStagingQaRoute } from "../scripts/lib/staging-qa-auth.mjs";
import { createDefaultScheduleState, scheduleStorageKey } from "../src/modules/schedule/schedule-state.mjs";

const stage = "https://staging.footballscience.xyz";
const live = "https://footballscience.xyz";
const stageRef = "pokrksgempkuraueglpu";
const liveRef = "bustidorxevacosqhkcz";
const expectedBuild = "2".repeat(40);
const env = {
  STAGING_QA_BASE_URL: stage,
  STAGING_SUPABASE_PROJECT_REF: stageRef,
  SUPABASE_PROJECT_REF: liveRef,
  STAGING_QA_USERNAME: "synthetic-stage-account",
  STAGING_QA_PASSWORD: "synthetic-test-password",
  SCHEDULE_QA_EXPECTED_BUILD: expectedBuild,
};

test("Schedule staging isolation proves live and staging config before authorizing the probe", async () => {
  const requests = [];
  const fetchImpl = (url, options) => {
    requests.push(url);
    const isStage = url.startsWith(stage);
    expect(options.redirect).toBe("error");
    expect(options.headers).toBeUndefined();
    return Response.json({
      ok: true,
      buildId: isStage ? expectedBuild : "1".repeat(40),
      url: `https://${isStage ? stageRef : liveRef}.supabase.co`,
    });
  };

  for (const config of [
    { STAGING_QA_BASE_URL: live },
    { STAGING_SUPABASE_PROJECT_REF: liveRef },
    { SUPABASE_PROJECT_REF: stageRef },
    { SCHEDULE_QA_EXPECTED_BUILD: "latest" },
  ]) {
    await expect(createIsolatedStagingProbe({ env: { ...env, ...config }, fetchImpl })).rejects.toThrow();
  }
  expect(requests).toEqual([]);
  const probe = await createIsolatedStagingProbe({ env, fetchImpl });
  await probe.identity();
  expect(requests.map(url => new URL(url).origin)).toEqual([stage, live, stage, live]);
  expect(requests.every(url => new URL(url).pathname === "/api/client-config")).toBe(true);
  expect(new Set(requests.map(url => new URL(url).searchParams.get("qaProbe"))).size).toBe(4);
  expect(probe.origin).toBe(stage);
  expect(probe.expectedBuild).toBe(expectedBuild);
});

test("staging aliases pointing to production, stale builds and noncanonical backends all fail closed", async () => {
  for (const body of [
    { url: `https://${liveRef}.supabase.co` },
    { url: "https://other.supabase.co" },
    { buildId: "3".repeat(40) },
  ]) {
    const fetchImpl = url => Response.json(url.startsWith(stage)
      ? { ok: true, buildId: expectedBuild, url: `https://${stageRef}.supabase.co`, ...body }
      : { ok: true, buildId: "1".repeat(40), url: `https://${liveRef}.supabase.co` });
    await expect(createIsolatedStagingProbe({ env, fetchImpl, wait: async () => {} }))
      .rejects.toThrow(/(isolation|exact build identity) is unverified/);
  }
});

test("rechecks wait for an intermittent stale build only on the configured staging backend", async () => {
  let stagingReads = 0;
  let waits = 0;
  let stageBackend = stageRef;
  const fetchImpl = url => {
    const isStage = url.startsWith(stage);
    if (isStage) stagingReads += 1;
    return Response.json({
      ok: true,
      buildId: isStage && stagingReads !== 2 ? expectedBuild : "3".repeat(40),
      url: `https://${isStage ? stageBackend : liveRef}.supabase.co`,
    });
  };
  const probe = await createIsolatedStagingProbe({ env, fetchImpl, wait: async () => { waits += 1; } });
  await probe.identity();
  expect(waits).toBe(1);

  stageBackend = liveRef;
  await expect(probe.identity()).rejects.toThrow("backend isolation is unverified");
  expect(waits).toBe(1);
});

const date = "2090-04-18";
const title = "QA Live 1234567890-abcdef";
const owned = { id: "event-1234567890-abcdef", date, title, type: "training", time: "", note: "" };
const existing = { ...owned, id: "event-existing", date: "2090-04-17", title: "Already saved", note: "Preserve" };
const schedule = { ...createDefaultScheduleState(new Date("2090-04-01T13:00:00Z")), events: [existing], dayNotes: { "2090-04-17": "Preserve" } };
const revision = 11;
const current = { state: schedule, revision };
const body = (state, baseRevision = revision) => ({
  key: scheduleStorageKey, value: JSON.stringify(state), removed: false,
  baseRevision, metadata: { baseRevision, revision: baseRevision },
});

test("only the exact staging event is added and removed, preserving central view and saved work", () => {
  const guard = createScheduleStagingWriteGuard();
  const state = { ...schedule, events: [existing, owned] };
  expect(() => guard.prepare(body(state), current, "create")).toThrow("outside the run-owned");
  guard.arm({ title, date });
  const accepted = guard.prepare(body({ ...state, selectedDate: date }), current, "create");
  expect(JSON.parse(accepted.value)).toStrictEqual(state);
  const cleanup = guard.prepare(body(schedule, revision + 1), { state, revision: revision + 1 }, "cleanup");
  expect(JSON.parse(cleanup.value)).toStrictEqual(schedule);
});

test("stale revisions, other records, notes, duplicate dates and unexpected commands are blocked", () => {
  const guard = createScheduleStagingWriteGuard();
  guard.arm({ title, date });
  const state = { ...schedule, events: [existing, owned] };
  for (const [outbound, canonical] of [
    [body(state, revision - 1), current],
    [body({ ...state, events: [{ ...existing, note: "Mutated" }, owned] }), current],
    [body({ ...state, events: [owned] }), current],
    [body({ ...state, events: [existing, owned, { ...owned, id: "event-1234567890-other" }] }), current],
    [body({ ...state, events: [existing, { ...owned, id: existing.id }] }), current],
    [body({ ...state, dayNotes: {} }), current],
    [body(state), { ...current, state: { ...schedule, events: [{ ...existing, date }] } }],
    [{ ...body(state), entries: { "other-module": "changed" } }, current],
    [{ ...body(state), key: "other-module" }, current],
    [{ ...body(state), removed: true }, current],
  ]) {
    expect(() => guard.prepare(outbound, canonical, "create")).toThrow("outside the run-owned");
  }
  guard.prepare(body(state), current, "create");
  const compromised = { ...state, events: [existing, { ...owned, note: "Edited externally" }] };
  expect(() => guard.prepare(body(schedule, revision + 1), { state: compromised, revision: revision + 1 }, "cleanup"))
    .toThrow("outside the run-owned");
});

function fixtureRoute(path, {
  method = "GET", origin = stage, status = 200, headers = {}, data, cancelled = false,
} = {}) {
  const actions = [];
  const request = {
    url: () => origin + path,
    method: () => method,
    headers: () => headers,
    allHeaders: async () => headers,
    headerValue: async name => headers[name],
    postDataJSON: () => data,
  };
  return {
    actions,
    request: () => request,
    async fetch(options) {
      actions.push(["fetch", options]);
      if (cancelled) throw new Error("Browser context closed");
      return {
        status: () => status,
        ok: () => status >= 200 && status < 300,
        headers: () => ({ "server-timing": "database;dur=1" }),
      };
    },
    async fulfill() { actions.push(["fulfill"]); },
    async abort(reason) {
      actions.push(["abort", reason]);
      if (cancelled) throw new Error("Browser context closed");
    },
  };
}

function fixtureGuard(identity = async () => {}) {
  const guard = createScheduleStagingWriteGuard();
  guard.arm({ title, date });
  const report = { forwarded: 0, databaseReceipts: 0, refused: [], blockedUnrelated: 0, refusedPassiveReads: 0 };
  const qa = {
    origin: stage,
    backend: `https://${stageRef}.supabase.co`,
    identity,
    fetchRoute: (route, options) => fetchStagingQaRoute(route, options, { VERCEL_OIDC_TOKEN: "synthetic-staging-oidc" }),
  };
  return {
    report,
    handle: route => guardScheduleStagingRoute(route, {
      qa, guard, report, operation: () => "create",
      readSchedule: async (_probe, authorization) => {
        if (authorization !== "Bearer synthetic-staff-session") throw new Error("Missing staging authorization");
        return current;
      },
    }),
  };
}

test("cancelled or redirected passive staging reads are blocked without counting as failed authentication", async () => {
  const fixture = fixtureGuard();
  for (const options of [{ cancelled: true }, { status: 307 }]) {
    const route = fixtureRoute("/optional-asset.css", options);
    await fixture.handle(route);
    expect(route.actions).toEqual([
      ["fetch", { headers: { "x-vercel-trusted-oidc-idp-token": "synthetic-staging-oidc" }, maxRedirects: 0 }],
      ["abort", "blockedbyclient"],
    ]);
  }
  expect(fixture.report).toMatchObject({ refused: [], refusedPassiveReads: 2, forwarded: 0, databaseReceipts: 0 });
});

test("staging authentication and writes still fail closed when target identity cannot be proved", async () => {
  const fixture = fixtureGuard(async () => { throw new Error("Staging identity changed"); });
  const auth = fixtureRoute("/api/client-config", { method: "POST" });
  const write = fixtureRoute("/api/app-state", { method: "POST", data: body({ ...schedule, events: [existing, owned] }) });
  await fixture.handle(auth);
  await fixture.handle(write);
  expect(auth.actions).toEqual([["abort", "blockedbyclient"]]);
  expect(write.actions).toEqual([["abort", "blockedbyclient"]]);
  expect(fixture.report).toMatchObject({ refused: ["staging authentication", "Schedule target identity"], forwarded: 0 });
});

test("the probe blocks active Chat reads and writes outside staging and only counts a guarded Schedule receipt", async () => {
  const fixture = fixtureGuard();
  const data = body({ ...schedule, events: [existing, owned] });
  const activeChat = fixtureRoute("/api/chat", { headers: { "x-footballscience-chat-active": "active" } });
  const outsideStage = fixtureRoute("/api/app-state", { origin: live, method: "POST", data });
  const missingAuthorization = fixtureRoute("/api/app-state", { method: "POST", data });
  for (const route of [activeChat, outsideStage, missingAuthorization]) {
    await fixture.handle(route);
    expect(route.actions).toEqual([["abort", "blockedbyclient"]]);
  }
  const authorized = fixtureRoute("/api/app-state", {
    method: "POST", data, headers: { authorization: "Bearer synthetic-staff-session" },
  });
  await fixture.handle(authorized);
  expect(authorized.actions.map(([action]) => action)).toEqual(["fetch", "fulfill"]);
  expect(fixture.report).toMatchObject({
    blockedUnrelated: 1, refused: ["Schedule central revision"], forwarded: 1, databaseReceipts: 1,
  });
});
