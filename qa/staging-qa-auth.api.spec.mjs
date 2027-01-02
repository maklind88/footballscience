import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import {
  canonicalStagingBackend, canonicalStagingOrigin, fetchStagingQaRoute, stagingQaHeaders, verifyStagingQaBackend,
} from "../scripts/lib/staging-qa-auth.mjs";
import { verifyStagingPreviewBeforeAlias } from "../scripts/lib/staging-preview-verification.mjs";
import { installProductionBrowserReadGuard } from "./helpers/live-browser-readonly.mjs";

const header = "x-vercel-trusted-oidc-idp-token";
const env = { VERCEL_OIDC_TOKEN: "synthetic-staging-oidc" };
const stageUrl = canonicalStagingOrigin + "/api/client-config";
const production = "https://footballscience.xyz";
const productionBackend = "https://bustidorxevacosqhkcz.supabase.co";

test("staging entry points reject an alternate address before launching browser QA", () => {
  const cwd = fileURLToPath(new URL("../", import.meta.url));
  for (const baseUrl of [production, "https://alternate-preview.example.test", canonicalStagingOrigin + "/?preview=1"]) {
    for (const script of ["verify-staging-env.mjs", "run-staging-live-qa.mjs"]) {
      const result = spawnSync(process.execPath, [`scripts/${script}`, "--required"], {
        cwd, encoding: "utf8", timeout: 5_000,
        env: {
          PATH: "/nonexistent", STAGING_QA_BASE_URL: baseUrl, STAGING_SUPABASE_PROJECT_REF: "synthetic-stage",
          STAGING_QA_USERNAME: "synthetic-user", STAGING_QA_PASSWORD: "synthetic-password",
        },
      });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(`STAGING_QA_BASE_URL must be ${canonicalStagingOrigin}.`);
      expect(result.stderr).not.toContain("Could not start Playwright staging QA.");
    }
  }
});

test("short-lived QA authentication attaches only to canonical staging requests", () => {
  const original = { Authorization: "synthetic-staff-session", [header.toUpperCase()]: "supplied" };
  expect(stagingQaHeaders(stageUrl, original, env)).toEqual({
    Authorization: original.Authorization, [header]: env.VERCEL_OIDC_TOKEN,
  });
  for (const url of [
    production, canonicalStagingBackend, "https://preview.vercel.app", "https://api.vercel.com",
    "https://staging.footballscience.xyz.example.test", "https://staff@staging.footballscience.xyz",
    "http://staging.footballscience.xyz", "https://staging.footballscience.xyz:8080", "/api/client-config",
  ]) {
    expect(stagingQaHeaders(url, original, env)).toEqual({ Authorization: original.Authorization });
  }
});

function browserRoute(url, method, status = 200, headers = {}) {
  return {
    events: [],
    request: () => ({ url: () => url, method: () => method, headers: () => headers, allHeaders: async () => headers }),
    async fetch(options) { this.events.push({ action: "fetch", options }); return { status: () => status }; },
    async fulfill() { this.events.push({ action: "fulfill" }); },
    async abort() { this.events.push({ action: "abort" }); },
    async fallback() { this.events.push({ action: "fallback" }); },
  };
}

test("browser transport never forwards an authenticated redirect or allows URL overrides", async () => {
  const route = browserRoute(stageUrl, "GET", 307);
  await expect(fetchStagingQaRoute(route, { maxRedirects: 10 }, env)).rejects.toThrow("refused a redirect");
  expect(route.events).toEqual([{ action: "fetch", options: { headers: { [header]: env.VERCEL_OIDC_TOKEN }, maxRedirects: 0 } }]);
  await expect(fetchStagingQaRoute(route, { url: production }, env)).rejects.toThrow("original request URL");
  expect(route.events).toHaveLength(1);
  const backend = browserRoute(canonicalStagingBackend + "/auth/v1/token", "POST", 200, { [header]: "supplied" });
  await fetchStagingQaRoute(backend, {}, env);
  expect(backend.events).toEqual([{ action: "fetch", options: { headers: {}, maxRedirects: 0 } }]);
});

test("production smoke isolates optional background reads while checking the actual planner and sync APIs", async () => {
  let handler;
  await installProductionBrowserReadGuard({
    async route(_, dispatch) { handler = dispatch; },
    async routeWebSocket() {},
  }, production);
  const headers = { authorization: "Bearer synthetic", "x-agenda-display": "delayed-v1" };
  const check = async (path, action, { method = "GET", ...options } = {}) => {
    const route = browserRoute(production + path, method, 200, options.headers ?? headers);
    await handler(route);
    expect(route.events, path).toEqual([{ action }]);
  };
  await check("/api/schedule-agenda?date=2027-01-02", "abort");
  await check("/api/nutrition?teamId=qa-team&view=access", "abort");
  await check("/api/nutrition?view=access", "abort");
  await check("/api/schedule-agenda?date=2027-01-02", "fallback", { headers: {} });
  await check("/api/schedule-agenda?date=2027-01-02", "fallback", { headers: { authorization: headers.authorization } });
  await check("/api/nutrition?view=access", "fallback", { headers: {} });
  for (const path of [
    "/api/nutrition?view=updates", "/api/nutrition", "/api/schedule-agenda-publish",
    "/api/app-state?keys=football-schedule-v1", "/api/support-reports", "/api/admin-users?me=1",
  ]) await check(path, "fallback");
  for (const path of ["/api/nutrition", "/api/schedule-agenda-publish", "/api/app-state", "/api/support-reports"]) {
    await check(path, "abort", { method: "POST" });
  }
});

test("ordinary staging browser blocks writes and active Chat reads before transport", async () => {
  let routeHandler;
  let socketHandler;
  await installProductionBrowserReadGuard({
    async route(_, handler) { routeHandler = handler; },
    async routeWebSocket(_, handler) { socketHandler = handler; },
  }, canonicalStagingOrigin);

  for (const route of [
    browserRoute(canonicalStagingOrigin + "/api/app-state", "POST"),
    browserRoute(canonicalStagingOrigin + "/api/chat", "GET", 200, { "x-footballscience-chat-active": "active" }),
    browserRoute(production + "/api/client-config", "GET"),
    browserRoute(productionBackend + "/auth/v1/token", "POST"),
    browserRoute("https://external.example.test/upload", "POST"),
  ]) {
    await routeHandler(route);
    expect(route.events).toEqual([{ action: "abort" }]);
  }

  const stageAuth = browserRoute(stageUrl, "POST", 302);
  await routeHandler(stageAuth);
  expect(stageAuth.events.map(event => event.action)).toEqual(["fetch", "abort"]);
  const allowedRead = browserRoute(stageUrl, "GET");
  await routeHandler(allowedRead);
  expect(allowedRead.events.map(event => event.action)).toEqual(["fetch", "fulfill"]);
  for (const path of ["/api/nutrition?view=access", "/api/schedule-agenda?date=2027-01-02"]) {
    const probe = browserRoute(canonicalStagingOrigin + path, "GET", 200,
      { authorization: "Bearer synthetic", "x-agenda-display": "delayed-v1" });
    await routeHandler(probe);
    expect(probe.events.map(event => event.action)).toEqual(["fetch", "fulfill"]);
  }
  const staticAsset = browserRoute("https://cdn.example.test/asset.js", "GET");
  await routeHandler(staticAsset);
  expect(staticAsset.events).toEqual([{ action: "fallback" }]);
  let closed = false;
  socketHandler({ url: () => "wss://staging.footballscience.xyz", close: () => { closed = true; } });
  expect(closed).toBe(true);
});

test("ordinary staging QA verifies both deployed databases without sending staff credentials", async () => {
  const calls = [];
  let stageBackend = canonicalStagingBackend;
  async function request(url, options) {
    calls.push({ url: url.href, ...options });
    return Response.json({ ok: true, url: url.origin === production ? productionBackend : stageBackend });
  }
  await verifyStagingQaBackend({ env, request });
  expect(calls.map(({ url, headers, redirect, method, body }) => ({ url, headers, redirect, method, body }))).toEqual([
    { url: stageUrl, headers: { [header]: env.VERCEL_OIDC_TOKEN }, redirect: "error", method: undefined, body: undefined },
    { url: production + "/api/client-config", headers: {}, redirect: "error", method: undefined, body: undefined },
  ]);
  stageBackend = productionBackend;
  await expect(verifyStagingQaBackend({ env, request })).rejects.toThrow("requires the canonical, isolated staging backend");
});

test("alias proof reads the exact immutable preview and refuses a production-backed or wrong-build candidate", async () => {
  const host = "footballscience-synthetic-preview.vercel.app";
  const sha = "a".repeat(40);
  const deployEnv = {
    ...env, STAGING_QA_BASE_URL: canonicalStagingOrigin, STAGING_DEPLOYMENT_URL: "https://" + host,
    STAGING_SUPABASE_PROJECT_REF: new URL(canonicalStagingBackend).hostname.split(".")[0],
    VERCEL_TOKEN: "synthetic-vercel-api-token", VERCEL_ORG_ID: "team_test", VERCEL_PROJECT_ID: "prj_test", GITHUB_SHA: sha,
  };
  const deployment = {
    url: host, id: "dpl_testpreview", projectId: deployEnv.VERCEL_PROJECT_ID, readyState: "READY", target: null,
    meta: { githubCommitSha: sha, githubCommitRef: "staging", scheduleQaDatabaseMode: "database" },
  };
  const config = { ok: true, url: canonicalStagingBackend, buildId: sha };
  const request = async (url, options) => {
    expect(url.origin).toBe("https://api.vercel.com");
    expect(url.pathname).toBe("/v13/deployments/" + host);
    expect(options.redirect).toBe("error");
    expect(options.headers).toEqual({ Authorization: "Bearer " + deployEnv.VERCEL_TOKEN });
    return Response.json(deployment);
  };
  let reads = 0;
  const read = async (url, options) => {
    reads += 1;
    expect(url.href).toBe(`https://${host}/api/client-config`);
    expect(options.headers).toBeUndefined();
    return Response.json(config);
  };
  await expect(verifyStagingPreviewBeforeAlias({ env: deployEnv, request, read })).resolves.toEqual({
    deploymentId: deployment.id, deploymentHost: host, stagingHost: "staging.footballscience.xyz",
  });
  config.buildId = "dpl_other";
  await expect(verifyStagingPreviewBeforeAlias({ env: deployEnv, request, read })).rejects.toThrow("approved staging commit and backend");
  config.buildId = sha;
  config.url = productionBackend;
  await expect(verifyStagingPreviewBeforeAlias({ env: deployEnv, request, read })).rejects.toThrow("approved staging commit and backend");
  deployment.target = "production";
  await expect(verifyStagingPreviewBeforeAlias({ env: deployEnv, request, read })).rejects.toThrow("preview could not be verified");
  expect(reads).toBe(3);
});
