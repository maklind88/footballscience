import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { test } from "node:test";
import reviewApi from "../api/_lib/medical-wellness-review.js";
import {
  createMedicalWellnessReviewPanel, createMedicalWellnessReviewRequest,
} from "../src/modules/medical/medical-wellness-review.mjs";

const actor = { id: "00000000-0000-4000-8000-000000000003", role: "medical", status: "active" };
const org = "00000000-0000-4000-8000-000000000101";
const team = "00000000-0000-4000-8000-000000000301";
const player = "fixture-player";
const date = "2026-12-03";
const path = `/api/medical?view=wellness-body-review&teamId=${team}&player=${player}&date=${date}`;
const note = "Private fixture note";
const updatedAt = "2026-12-03T15:00:00Z";
const medicalCase = { id: "00000000-0000-4000-8000-000000000501", caseType: "injury", openedOn: date };
const medicalPlan = { id: "00000000-0000-4000-8000-000000000502", startsOn: date, endsOn: "2026-12-10" };

async function route({ body, method = body ? "POST" : "GET", url = path, readScope, rpc } = {}) {
  const calls = [];
  const req = Object.assign(Readable.from(body === undefined ? [] : [JSON.stringify(body)]), {
    url, method, headers: { "content-type": "application/json" },
  });
  const res = {
    headers: {},
    setHeader(key, value) { this.headers[key] = value; },
    end(bodyText) { this.body = JSON.parse(bodyText); },
  };
  await reviewApi.handleMedicalWellnessReview(req, res, actor, {
    readScope: readScope ?? (async () => ({ ok: true, actor, scope: {
      teams: [{ id: team, organizationId: org }],
      memberships: [{ role: "medical", status: "active", organizationId: org, teamId: team }],
    } })),
    resolveTeam: async ({ actor: who }) => ({ actor: who, organizationId: org, teamId: team }),
    rpc: async (name, fields) => {
      calls.push({ name, fields });
      return rpc ? await rpc() : { state: "ready", review: null, caseOptions: [], planOptions: [] };
    },
  });
  return { status: res.statusCode, body: res.body, calls, headers: res.headers };
}

test("requires exact single-player selection and scoped active Medical membership before the review RPC", async () => {
  for (const url of [`${path}&player=other`, path.replace(team, "other"), path.replace(date, "2026-02-29")]) {
    const result = await route({ url });
    assert.equal(result.status, 400);
    assert.deepEqual(result.calls, []);
  }
  const forbidden = await route({ readScope: async () => ({ ok: true, actor, scope: {
    teams: [{ id: team }], memberships: [{ role: "performance", status: "active" }],
  } }) });
  assert.equal(forbidden.status, 403);
  assert.deepEqual(forbidden.calls, []);
  const result = await route();
  assert.deepEqual(result.body, { ok: true, review: null, caseOptions: [], planOptions: [] });
  assert.equal(result.headers["Cache-Control"], "private, no-store");
  assert.deepEqual(result.calls, [{ name: "access_medical_wellness_body_review", fields: {
    p_actor_id: actor.id, p_organization_id: org, p_team_id: team, p_player_id: player, p_day: date,
  } }]);
});

test("validates writes and returns only the bounded saved Medical review fields", async () => {
  for (const body of [{ action: "follow-up", expectedRevision: 1 }, { action: "review", expectedRevision: -1 },
    { action: "availability", expectedRevision: 1 }, { action: "acknowledge", expectedRevision: 0, note: "A".repeat(1201) },
    { action: "acknowledge", expectedRevision: 0, medicalCaseId: "not-a-case" },
    { action: "acknowledge", expectedRevision: 0, medicalPlanId: ["not-an-id"] },
    { action: "review", expectedRevision: 1, note, organizationId: "other" }]) {
    const invalid = await route({ body });
    assert.equal(invalid.status, 400);
    assert.deepEqual(invalid.calls, []);
    assert.doesNotMatch(JSON.stringify(invalid.body), /Private fixture note/);
  }
  const followUpOn = "2026-12-05";
  const body = { action: "follow-up", expectedRevision: 1, note, followUpOn, medicalCaseId: medicalCase.id, medicalPlanId: medicalPlan.id };
  const review = { status: "follow-up", revision: 2, updatedAt, note, followUpOn, medicalCase, medicalPlan };
  const saved = await route({ body, rpc: () => ({ state: "ready", review: { ...review, actor: "private", diagnosis: "private" },
    caseOptions: [{ ...medicalCase, diagnosis: "private" }],
    planOptions: [{ ...medicalPlan, internalNote: "private" }],
  }) });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body, { ok: true, review, caseOptions: [medicalCase], planOptions: [medicalPlan] });
  assert.deepEqual(saved.calls[0].fields, {
    p_actor_id: actor.id, p_organization_id: org, p_team_id: team, p_player_id: player, p_day: date,
    p_action: "follow-up", p_expected_revision: 1, p_note: note, p_follow_up_on: followUpOn,
    p_set_medical_case: true, p_medical_case_id: medicalCase.id,
    p_set_medical_plan: true, p_medical_plan_id: medicalPlan.id,
  });
  const conflict = await route({ body, rpc: () => ({ state: "conflict", note }) });
  assert.equal(conflict.status, 409);
  assert.doesNotMatch(JSON.stringify(conflict.body), /Private fixture note/);
});

class Element extends EventTarget {
  children = [];
  value = "";
  hidden = false;
  disabled = false;
  constructor(tagName) {
    super();
    this.tagName = tagName;
    this.text = "";
  }
  setAttribute() {}
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  get textContent() { return [this.text, ...this.children.map((child) => child.textContent)].join(" "); }
  set textContent(value) { this.text = value; this.children = []; }
  reportValidity() { return true; }
  find(tag) {
    return this.tagName === tag ? this : this.children.map((child) => child.find(tag)).find(Boolean);
  }
}
const settles = () => new Promise((resolve) => setImmediate(resolve));

test("the Medical editor loads on demand and saves only by explicit individual action", async () => {
  const scope = new AbortController();
  const calls = [];
  const panel = createMedicalWellnessReviewPanel({ createElement: (tag) => new Element(tag) }, {
    signal: scope.signal,
    async request({ body }) {
      calls.push(body);
      const choices = { caseOptions: [medicalCase], planOptions: [medicalPlan] };
      if (!body) return { ok: true, review: null, ...choices };
      return { ok: true, review: { status: "acknowledged", revision: 1, note, updatedAt, medicalCase, medicalPlan }, ...choices };
    },
  });
  assert.deepEqual(calls, []);
  panel.open = true;
  panel.dispatchEvent(new Event("toggle"));
  await settles();
  assert.deepEqual(calls, [undefined]);
  const action = panel.find("select");
  action.value = "acknowledge";
  action.dispatchEvent(new Event("change"));
  panel.find("textarea").value = note;
  panel.find("fieldset").children[2].children[1].value = medicalCase.id;
  panel.find("fieldset").children[3].children[1].value = medicalPlan.id;
  assert.deepEqual(calls, [undefined]);
  panel.find("form").dispatchEvent(new Event("submit", { cancelable: true }));
  await settles();
  assert.deepEqual(calls, [undefined, {
    action: "acknowledge", expectedRevision: 0, note, medicalCaseId: medicalCase.id, medicalPlanId: medicalPlan.id,
  }]);
  assert.match(panel.textContent, /Acknowledged.*Medical review saved/);
  scope.abort();
  action.value = "review";
  action.dispatchEvent(new Event("change"));
  panel.find("form").dispatchEvent(new Event("submit", { cancelable: true }));
  assert.equal(calls.length, 2);
});

test("Medical review reads and writes use the same fixed uncached endpoint", async () => {
  const calls = [];
  const readWrite = createMedicalWellnessReviewRequest({
    getAccessToken: () => "fixture.session",
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return Response.json({ ok: true, review: null });
    },
  });
  const context = { teamId: team, playerId: player, date, signal: new AbortController().signal };
  await readWrite(context);
  const body = { action: "review", expectedRevision: 2, note };
  await readWrite({ ...context, body });
  assert.deepEqual(calls.map(({ url }) => url), [path, path]);
  assert.equal(calls[0].options.method, "GET");
  assert.equal(calls[1].options.method, "POST");
  assert.equal(calls[1].options.cache, "no-store");
  assert.equal(calls[1].options.headers.Authorization, "Bearer fixture.session");
  assert.deepEqual(JSON.parse(calls[1].options.body), body);
});
