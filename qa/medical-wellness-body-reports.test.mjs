import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dailyIntensity, filterMedicalReports, projectMedicalReports,
} from "../src/modules/medical/medical-wellness-body-report-model.mjs";
import { buildMedicalWellnessView } from "../src/modules/medical/medical-wellness-body-report-view.mjs";
import {
  bindMedicalWellnessReports, createMedicalWellnessRequest,
} from "../src/modules/medical/medical-wellness-body-reports.mjs";
import {
  createMedicalWellnessModalMount, resolveMedicalWellnessTeam,
} from "../src/modules/medical/medical-wellness-modal-mount.mjs";
import { createMedicalPlayerModalRenderer } from "../src/modules/medical/medical-player-modal-renderer.mjs";
import { createMedicalWorkspaceRuntimeRenderer } from "../src/modules/medical/medical-workspace-runtime-renderer.mjs";

const scope = {
  role: "medical",
  actorId: "3fd78bdf-d76b-420b-ac7a-db043171ce47",
  teamId: "e752e3e1-cc9c-4421-88ff-87ffcefcc43e",
  playerId: "legacy-squad-player-1",
};
const fixtureId = (n) => `42e41f35-a43b-4f20-a56a-96205382e0b${n}`;
const note = "<img src=invalid> Player-reported";
const report = (date, ...sensations) => ({
  date, bodyReport: { version: 1, mapVersion: "athlete-v1", mode: sensations.length ? "reported" : "none", sensations },
});
const payload = {
  ok: true,
  reports: [
    report("2026-12-01", { id: fixtureId(1), region: "left-knee", view: "front", type: "soreness",
      intensity: 5, status: "ongoing" }),
    report("2026-12-03", { id: fixtureId(2), region: "left-knee", view: "front", type: "sharp-pain",
      intensity: 7, status: "new", development: "worse", note, diagnosis: "Never projected" },
    { id: fixtureId(3), region: "right-calf", view: "back", type: "tightness", intensity: 3, triggers: ["sprinting"], impact: "slight" }),
    report("2026-12-02"),
  ],
};
const all = { region: "", from: "", through: "", type: "", change: "", minimum: "" };
const identity = {
  ok: true,
  schema: "footballscience-platform-identity-scope-v1",
  actor: { id: scope.actorId, role: "medical", status: "active" },
  scope: {
    organizations: [{ id: "org-1", status: "active" }],
    teams: [{ id: scope.teamId, slug: "north-carolina-courage-first-team", organizationId: "org-1", clubId: "club-1", status: "active" }],
    memberships: [{ role: "medical", status: "active", scope: "team", organizationId: "org-1", teamId: scope.teamId }],
  },
};

class Element extends EventTarget {
  children = [];
  attributes = new Map();
  dataset = {};
  style = {};
  classList = { toggle() {} };
  value = "";
  hidden = false;
  constructor(tag, ownerDocument) {
    super();
    this.tagName = tag;
    this.ownerDocument = ownerDocument;
    this.text = "";
  }
  get childElementCount() { return this.children.length; }
  get textContent() { return this.text + this.children.map((child) => child.textContent).join(" "); }
  set textContent(text) {
    this.text = text;
    this.children = [];
  }
  setAttribute(key, value) { this.attributes.set(key, value); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) {
    this.text = "";
    this.children = children;
  }
  focus() { this.ownerDocument.activeElement = this; }
}

function stubDocument() {
  const doc = { createElement: (tag) => new Element(tag, doc) };
  return doc;
}

function find(element, match) {
  return match(element) ? element : element.children.map((child) => find(child, match)).find(Boolean);
}

test("projects only validated selected-player reports without inventing classifications", () => {
  const reports = projectMedicalReports(payload);
  assert.deepEqual(reports.map(({ date }) => date), ["2026-12-03", "2026-12-02", "2026-12-01"]);
  assert.equal(reports[0].sensations[0].diagnosis, undefined);
  assert.equal(reports[0].sensations[0].status, "new");
  assert.deepEqual(reports[1].sensations, []);
  const malformed = [{ ok: true, reports: [null] }, { ok: true, reports: [report("2026-02-30")] },
    { ok: true, reports: [report("2026-12-01"), report("2026-12-01")] },
    { ok: true, reports: [report("2026-12-01", { ...payload.reports[0].bodyReport.sensations[0], intensity: 11 })] }];
  for (const entry of malformed) assert.equal(projectMedicalReports(entry), null);
});

test("filters by region, date, symptom, player-reported change and intensity", () => {
  const reports = projectMedicalReports(payload);
  for (const change of ["new", "worse"]) {
    const filtered = filterMedicalReports(reports, {
      ...all, region: "left-knee", from: "2026-12-02", through: "2026-12-03", type: "sharp-pain", change, minimum: "6",
    });
    assert.deepEqual(filtered.map(({ date, sensations }) => [date, ...sensations.map(({ id }) => id)]), [
      ["2026-12-03", fixtureId(2)],
    ]);
  }
  assert.deepEqual(filterMedicalReports(reports, { ...all, from: "2026-12-02", through: "2026-12-02" }),
    [{ date: "2026-12-02", sensations: [] }]);
  assert.deepEqual(dailyIntensity(reports), [{ date: "2026-12-01", intensity: 5 }, { date: "2026-12-03", intensity: 7 }]);
});

test("renders player-reported trend, timeline and notes as text in a scoped view", () => {
  const view = buildMedicalWellnessView(stubDocument(), projectMedicalReports(payload));
  assert.match(view.textContent, /Highest reported intensity by day/);
  assert.match(view.textContent, /1 new 1 worse/);
  assert.match(view.textContent, /No symptoms reported/);
  assert.ok(view.textContent.includes(note));
  const artwork = find(view, ({ tagName }) => tagName === "canvas");
  assert.equal(artwork.dataset.view, "front");
  assert.equal(artwork.width / artwork.height, (344 + 2 * 24) / 640);
  const playerNote = find(view, ({ className }) => className === "medical-wellness-note");
  assert.equal(find(playerNote, ({ tagName }) => tagName === "img"), undefined);
  assert.doesNotMatch(view.textContent, /Never projected/);
  const filterBar = find(view, ({ className }) => className === "medical-wellness-filters");
  const region = find(filterBar, (el) => el.tagName === "select" && el.children.some((option) => option.value === "right-calf"));
  region.value = "right-calf";
  filterBar.dispatchEvent(new Event("change"));
  const results = find(view, ({ className }) => className === "medical-wellness-results");
  assert.match(results.textContent, /Right calf/);
  assert.doesNotMatch(results.textContent, /Sharp pain|No symptoms reported/);
  const reset = find(filterBar, (el) => el.tagName === "button");
  reset.dispatchEvent(new Event("click"));
  assert.equal(view.ownerDocument.activeElement, region);
  assert.match(results.textContent, /Sharp pain/);
});

test("shows same-day recorded activities and the latest exact mark in the Medical map", () => {
  const data = structuredClone(payload);
  const date = "2026-12-03";
  data.reports[1].bodyReport.sensations[0].point = { view: "front", x: 0.72, y: 0.65 };
  data.activityContext = [
    { date, type: "training", title: "Training with the squad", source: "recorded-rpe", rating: 5 },
    { date, type: "match", title: "Unconfirmed match", source: "calendar" },
    { date: "2026-11-01", type: "match", title: "Outside reports", source: "recorded-rpe" },
  ];
  const reports = projectMedicalReports(data);
  assert.deepEqual(reports[0].activityContext, [{ type: "training", title: "Training with the squad" }]);
  const view = buildMedicalWellnessView(stubDocument(), reports);
  assert.match(view.textContent, /Training with the squad Training · RPE recorded/);
  assert.doesNotMatch(view.textContent, /Unconfirmed match|Outside reports/);
  const exactMark = find(view, ({ className, style }) =>
    className === "medical-wellness-heatmap-marker" && style.left === "72%" && style.top === "65%");
  assert.ok(exactMark);
});

test("does not fetch for other roles and clears sensitive DOM on identity, player or team changes", async () => {
  const container = stubDocument().createElement("section");
  const requested = [];
  const controller = bindMedicalWellnessReports(container, {
    request(scopeRequest) {
      const response = Promise.withResolvers();
      requested.push({ ...scopeRequest, ...response });
      return response.promise;
    },
  });
  for (const role of ["coach", "performance", "guest", "admin"]) await controller.show({ ...scope, role });
  assert.equal(container.hidden, true);
  assert.equal(requested.length, 0);

  const first = controller.show(scope);
  const second = controller.show({ ...scope, playerId: "legacy-squad-player-2" });
  assert.equal(requested[0].signal.aborted, true);
  requested[0].resolve(payload);
  assert.equal(await first, false);
  assert.doesNotMatch(container.textContent, /Player-reported symptoms/);

  requested[1].resolve(payload);
  assert.equal(await second, true);
  assert.ok(container.textContent.includes(note));
  await controller.show({ ...scope, role: "coach" });
  assert.equal(container.hidden, true);
  assert.equal(container.textContent, "");
  assert.equal(requested.length, 2);
});

test("uses the fixed authenticated read contract with no browser caching", async () => {
  const controller = new AbortController();
  const request = createMedicalWellnessRequest({
    getAccessToken: async () => "fixture.token",
    fetchImpl: async (url, options) => {
      const parsed = new URL(url, "https://footballscience.xyz");
      assert.equal(parsed.pathname, "/api/performance-load-plan");
      assert.deepEqual(Object.fromEntries(parsed.searchParams), {
        view: "wellness-body-reports", teamId: scope.teamId, player: scope.playerId,
      });
      assert.equal(options.method, "GET");
      assert.equal(options.cache, "no-store");
      assert.equal(options.redirect, "error");
      assert.equal(options.headers.Authorization, "Bearer fixture.token");
      return Response.json(payload);
    },
  });
  assert.deepEqual(await request({ ...scope, signal: controller.signal }), payload);
});

test("confirms a single explicitly selected active team using current Medical membership", () => {
  assert.equal(resolveMedicalWellnessTeam(identity, scope.actorId, scope.teamId), scope.teamId);
  assert.equal(resolveMedicalWellnessTeam(identity, scope.actorId, "team-north-carolina-courage"), scope.teamId);
  assert.equal(resolveMedicalWellnessTeam(identity, scope.actorId, "wrong-team"), null);
  assert.equal(resolveMedicalWellnessTeam(identity, fixtureId(4), scope.teamId), null);
  const otherRole = structuredClone(identity);
  otherRole.scope.memberships[0].role = "performance";
  assert.equal(resolveMedicalWellnessTeam(otherRole, scope.actorId, scope.teamId), null);
  const otherTenant = structuredClone(identity);
  otherTenant.scope.memberships[0].organizationId = "org-2";
  assert.equal(resolveMedicalWellnessTeam(otherTenant, scope.actorId, scope.teamId), null);
  const ambiguous = structuredClone(identity);
  ambiguous.scope.teams.push({ ...ambiguous.scope.teams[0], id: fixtureId(4) });
  assert.equal(resolveMedicalWellnessTeam(ambiguous, scope.actorId, "team-north-carolina-courage"), null);
});

test("Courage resolves only one exact legacy or first-team identifier with active Medical access", () => {
  const workspace = "team-north-carolina-courage";
  const resolve = (candidate) => resolveMedicalWellnessTeam(candidate, scope.actorId, workspace);
  const legacy = structuredClone(identity);
  legacy.scope.teams[0].slug = "north-carolina-courage";
  assert.equal(resolve(legacy), scope.teamId);
  const both = structuredClone(identity);
  both.scope.teams.push({ ...legacy.scope.teams[0], id: fixtureId(4) });
  assert.equal(resolve(both), null);
  for (const change of [
    (candidate) => { candidate.scope.teams[0].slug = "north-carolina-courage-first-team-b"; },
    (candidate) => { candidate.actor.role = "coach"; },
    (candidate) => { candidate.scope.memberships[0].role = "performance"; },
    (candidate) => { candidate.scope.memberships[0].teamId = fixtureId(4); },
    (candidate) => { candidate.scope.memberships[0].status = "removed"; },
    (candidate) => { candidate.scope.organizations[0].status = "paused"; },
  ]) {
    const candidate = structuredClone(identity);
    change(candidate);
    assert.equal(resolve(candidate), null);
  }
});

test("the existing private player profile mounts a hidden report host and disposes the prior one before rerendering", () => {
  const renderer = createMedicalPlayerModalRenderer({
    getPlayerModalTab: () => "profile",
    normalizeMedicalPlayerModalTab: (value) => value,
    renderMedicalPlayerProfileSummary: () => "Profile summary",
    renderMedicalLogCard: () => "Activity history",
  });
  const player = { id: scope.playerId };
  const host = {};
  const mounts = [];
  let enabled = true;
  const workspace = {
    ownerDocument: { defaultView: {} },
    querySelectorAll: () => [],
    querySelector(selector) {
      return selector === "[data-medical-wellness-player]" && this.innerHTML.includes("data-medical-wellness-player") ? host : null;
    },
  };
  const runtime = createMedicalWorkspaceRuntimeRenderer({
    getWorkspace: () => workspace,
    canMountWellnessReports: () => enabled,
    mountWellnessReports: (element) => mounts.push(element),
    playerModalRenderer: { renderPlayerModal: (options) => renderer.renderPlayerModalBody({ player, canEdit: true }, options) },
  });
  runtime.renderMedicalTeamWorkspace();
  assert.match(workspace.innerHTML, /data-medical-wellness-player="legacy-squad-player-1"[^>]*hidden/);
  assert.deepEqual(mounts, [null, host]);
  enabled = false;
  runtime.renderMedicalTeamWorkspace();
  assert.doesNotMatch(workspace.innerHTML, /data-medical-wellness-player/);
  assert.deepEqual(mounts, [null, host, null]);
});

function createModalHost() {
  const doc = stubDocument();
  const win = new EventTarget();
  let notify;
  win.MutationObserver = class {
    constructor(callback) { notify = callback; }
    observe() {}
    disconnect() {}
  };
  doc.defaultView = win;
  const view = { classList: { contains: (name) => name === "is-active" }, hidden: false };
  const host = doc.createElement("section");
  host.hidden = true;
  host.isConnected = true;
  host.dataset = { medicalWellnessPlayer: scope.playerId };
  host.closest = (selector) => selector === '[data-workspace-view="medical-team"]' ? view : null;
  return { host, win, leave() { view.hidden = true; notify(); } };
}

test("the selected-player modal stays closed when identity proof is absent and clears on workspace leave", async () => {
  const mock = createModalHost();
  let teamId = "not-explicit";
  let role = "performance";
  const urls = [];
  const mount = createMedicalWellnessModalMount({
    getCurrentUser: () => ({ id: scope.actorId, role }),
    getWorkspaceTeamId: () => teamId,
    getAccessToken: () => "fixture.token",
    fetchImpl: async (url, options) => {
      urls.push(url);
      assert.equal(options.headers.Authorization, "Bearer fixture.token");
      if (url === "/api/platform-identity") return Response.json(identity);
      assert.match(url, /\/api\/performance-load-plan\?/);
      return Response.json(payload);
    },
  });
  await mount(mock.host);
  assert.deepEqual(urls, []);
  role = "medical";
  await mount(mock.host);
  assert.deepEqual(urls, []);
  teamId = "team-north-carolina-courage";
  assert.equal(await mount(mock.host), true);
  assert.equal(mock.host.hidden, false);
  assert.match(mock.host.textContent, /Player-reported symptoms/);
  assert.equal(new URL(urls[1], "https://footballscience.xyz").searchParams.get("teamId"), scope.teamId);
  mock.leave();
  assert.equal(mock.host.hidden, true);
  assert.equal(mock.host.textContent, "");
});

test("sign-out invalidates identity requests and prevents a late report read", async () => {
  const mock = createModalHost();
  const response = Promise.withResolvers();
  const requested = Promise.withResolvers();
  const urls = [];
  const mount = createMedicalWellnessModalMount({
    getCurrentUser: () => ({ id: scope.actorId, role: "medical" }),
    getWorkspaceTeamId: () => scope.teamId,
    getAccessToken: () => "fixture.token",
    fetchImpl: (url, options) => {
      urls.push(url);
      requested.resolve(options.signal);
      return response.promise;
    },
  });
  const mounting = mount(mock.host);
  const signal = await requested.promise;
  mock.win.dispatchEvent(new Event("platform:user-change"));
  assert.equal(signal.aborted, true);
  response.resolve(Response.json(identity));
  assert.equal(await mounting, false);
  assert.deepEqual(urls, ["/api/platform-identity"]);
  assert.equal(mock.host.hidden, true);
});

test("review alerts attach only to the matching day and approved reasons", () => {
  const reports = projectMedicalReports({ ...payload, reviewAlerts: [
    { date: "2026-12-03", id: fixtureId(2), reasons: ["increasing", "increasing", "diagnosis"] },
    { date: "2026-12-02", id: fixtureId(3), reasons: ["persistent"] },
  ] });
  assert.deepEqual(reports[0].sensations[0].reviewReasons, ["increasing"]);
  assert.equal(reports[0].sensations[1].reviewReasons, undefined);
});
