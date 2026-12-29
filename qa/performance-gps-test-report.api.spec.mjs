import { Readable } from "node:stream";
import { expect, test } from "@playwright/test";
import endpoint from "../api/performance-load-plan.js";
import platformSecurity from "../api/_lib/platform-security.js";

const actorId = "5fde923a-69d6-4806-ba5c-c6a47cef514f";
const teamId = "c42c5d9e-d78b-4267-9ad8-1663360a84fe";
const organizationId = "8065153f-58c1-4955-a0ee-361a4255431b";
const sample = { date: "2026-11-18", distance: 5000, hsr: 350, maxSpeed: 29.4 };

test.beforeEach(() => platformSecurity.rateLimitBuckets.clear());

async function request({ method = "GET", body, role = "performance", signedIn = true, query = "", result } = {}) {
  const calls = [];
  const headers = {};
  const res = {
    setHeader(name, value) { headers[name.toLowerCase()] = value; },
    end(payload) { this.body = JSON.parse(payload); },
  };
  const handler = endpoint.createPerformanceLoadPlanHandler({
    readAccess: async () => ({}),
    readActor: async (auth) => auth ? { id: actorId, status: "active" } : null,
    readScope: async () => ({ ok: true }),
    resolveTeam: async (_platform, action) => {
      expect(action).toBe("write");
      return { actor: { id: actorId, role }, teamId, organizationId, canEdit: role !== "coach" };
    },
    gpsTestRpc: async (name, fields) => {
      calls.push({ name, fields });
      return result === undefined ? { eligible: true, report: { ...sample, auditActor: "private" } } : result;
    },
    readSources: async () => { throw new Error("Test reports must not read team GPS sources."); },
  });
  const req = Object.assign(Readable.from(body === undefined ? [] : [JSON.stringify(body)]), {
    method, url: `/api/performance-load-plan?view=gps-test-report${query}`,
    headers: signedIn ? { authorization: "Bearer fixture", "content-type": "application/json" } : {},
  });
  await handler(req, res);
  expect(headers["cache-control"]).toBe("private, no-store");
  return { status: res.statusCode, response: res.body, calls };
}

test("only forwards verified Staff and its tenant to the isolated test publication", async () => {
  const result = await request({ method: "POST", body: sample });
  expect(result).toEqual({
    status: 200, response: { ok: true, eligible: true, report: sample },
    calls: [{ name: "access_performance_gps_test_report", fields: {
      p_actor_id: actorId, p_team_id: teamId, p_organization_id: organizationId,
      p_date: sample.date, p_distance: 5000, p_hsr: 350, p_max_speed: 29.4,
    } }],
  });
  expect(await request({ signedIn: false })).toMatchObject({ status: 401, calls: [] });
  expect(await request({ role: "coach", method: "POST", body: sample })).toMatchObject({ status: 403, calls: [] });
  expect(await request({ role: "medical" })).toMatchObject({ status: 403, calls: [] });
  expect(await request({ query: "&playerId=other" })).toMatchObject({ status: 400, calls: [] });
  expect(await request({ method: "POST", body: { ...sample, playerId: "other" } })).toMatchObject({ status: 400, calls: [] });
  expect(await request({ method: "POST", body: { ...sample, hsr: 5001 } })).toMatchObject({ status: 400, calls: [] });
  expect(await request({ result: { eligible: false, report: null } })).toMatchObject({
    status: 200, response: { ok: true, eligible: false, report: null },
  });
  expect(await request({ method: "POST", body: sample, result: { eligible: false, report: null } })).toMatchObject({ status: 409 });
});
