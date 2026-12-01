import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertProductionDeployment,
  verifyProductionPromotion,
} from "../scripts/lib/production-promotion.mjs";
import { runProductionPromotionVerification } from "../scripts/verify-production-promotion.mjs";
import { publishDirectProduction } from "../scripts/lib/direct-production-release.mjs";
import { verifyStagingDomainBinding } from "../scripts/verify-staging-domain-binding.mjs";

const rootDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const deploymentOrigin = "https://footballscience-release-owner.vercel.app";
const liveOrigin = "https://footballscience.xyz";
const deploymentId = "dpl_exactRelease";
const projectId = "prj_footballscience";
const commitSha = "a".repeat(40);
const projectRef = "bustidorxevacosqhkcz";
const stagingDomainPath = "/v9/projects/footballscience/domains/staging.footballscience.xyz";

function response(body, status = 200) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
}

function deployment(overrides = {}) {
  return {
    id: deploymentId,
    projectId,
    readyState: "READY",
    target: "production",
    meta: { githubCommitSha: commitSha },
    ...overrides,
  };
}

function stagingDomain(overrides = {}) {
  return {
    name: "staging.footballscience.xyz", projectId, verified: true, gitBranch: "staging", ...overrides,
  };
}

function fakeFetch(options = {}) {
  const liveDeploymentIds = Array.isArray(options.liveDeploymentIds)
    ? [...options.liveDeploymentIds]
    : [options.liveDeploymentId || deploymentId];
  return async (input) => {
    const url = new URL(input);
    if (url.hostname === "api.vercel.com") {
      const inspectedHost = decodeURIComponent(url.pathname.split("/").pop());
      const liveDeploymentId = liveDeploymentIds.length > 1 ? liveDeploymentIds.shift() : liveDeploymentIds[0];
      return response(deployment({ id: inspectedHost === "footballscience.xyz" ? liveDeploymentId : deploymentId }));
    }
    if (url.pathname === "/api/client-config") {
      return response({ ok: true, url: `https://${projectRef}.supabase.co` });
    }
    const relativePath = url.pathname.replace(/^\//, "");
    return response(fs.readFileSync(path.join(rootDir, relativePath), "utf8"));
  };
}

function env() {
  return {
    PRODUCTION_DEPLOYMENT_URL: deploymentOrigin,
    LIVE_QA_BASE_URL: liveOrigin,
    SUPABASE_PROJECT_REF: projectRef,
    VERCEL_PROJECT_ID: projectId,
    VERCEL_ORG_ID: "team_owner",
    VERCEL_TOKEN: "not-a-real-token",
    GITHUB_SHA: commitSha,
  };
}

test("CI verifies staging's saved branch assignment in the canonical Vercel project", async ({}, testInfo) => {
  const rootDir = testInfo.outputPath("unlinked-release-project");
  const fetchImpl = async (input, options) => {
    const url = new URL(input);
    expect(url.origin).toBe("https://api.vercel.com");
    expect(url.pathname).toBe(stagingDomainPath);
    expect(url.searchParams.get("teamId")).toBe("team_owner");
    expect(options.redirect).toBe("error");
    expect(options.method || "GET").toBe("GET");
    expect(options.headers.Authorization).toBe("Bearer not-a-real-token");
    return response(stagingDomain());
  };
  await expect(verifyStagingDomainBinding({ rootDir, env: env(), fetchImpl })).resolves.toBeUndefined();
  await expect(verifyStagingDomainBinding({
    rootDir, env: env(), fetchImpl: async () => response({}, 403),
  })).rejects.toThrow(/Could not verify/);
});

test("production promotion accepts only the exact ready production deployment", () => {
  expect(typeof runProductionPromotionVerification).toBe("function");
  expect(assertProductionDeployment(deployment(), { projectId, commitSha })).toBe(deploymentId);
  expect(() => assertProductionDeployment(deployment({ projectId: "wrong" }), { projectId, commitSha })).toThrow(/wrong Vercel project/);
  expect(() => assertProductionDeployment(deployment({ readyState: "BUILDING" }), { projectId, commitSha })).toThrow(/not ready/);
  expect(() => assertProductionDeployment(deployment({ target: "preview" }), { projectId, commitSha })).toThrow(/target must be production/);
  expect(() => assertProductionDeployment(deployment({ meta: { githubCommitSha: "b".repeat(40) } }), { projectId, commitSha })).toThrow(/release SHA/);
});

test("staged production verification proves project, Supabase, and release assets", async () => {
  await expect(verifyProductionPromotion({ env: env(), fetchImpl: fakeFetch(), rootDir, phase: "staged" }))
    .resolves.toMatchObject({ deploymentId, phase: "staged" });
});

test("live promotion fails closed unless the custom domain resolves to the exact staged deployment", async () => {
  await expect(verifyProductionPromotion({ env: env(), fetchImpl: fakeFetch(), rootDir, phase: "live" }))
    .resolves.toMatchObject({ deploymentId, phase: "live" });
  await expect(verifyProductionPromotion({
    env: env(),
    fetchImpl: fakeFetch({ liveDeploymentId: "dpl_old_live" }),
    rootDir,
    phase: "live",
    liveVerifyAttempts: 1,
    liveVerifyDelayMs: 0,
  })).rejects.toThrow(/expected exact deployment/);
});

test("live promotion waits for bounded custom-domain propagation", async () => {
  await expect(verifyProductionPromotion({
    env: env(),
    fetchImpl: fakeFetch({ liveDeploymentIds: ["dpl_old_live", deploymentId] }),
    rootDir,
    phase: "live",
    liveVerifyAttempts: 2,
    liveVerifyDelayMs: 0,
  })).resolves.toMatchObject({ deploymentId, phase: "live" });
});

test("production promotion rejects staging Supabase and modified assets", async () => {
  const wrongSupabase = async (input) => {
    const url = new URL(input);
    if (url.hostname === "api.vercel.com") return response(deployment());
    if (url.pathname === "/api/client-config") return response({ ok: true, url: "https://pokrksgempkuraueglpu.supabase.co" });
    return response("");
  };
  await expect(verifyProductionPromotion({ env: env(), fetchImpl: wrongSupabase, rootDir, phase: "staged" }))
    .rejects.toThrow(/does not use production Supabase/);

  const changedAsset = async (input) => {
    const url = new URL(input);
    if (url.hostname === "api.vercel.com") return response(deployment());
    if (url.pathname === "/api/client-config") return response({ ok: true, url: `https://${projectRef}.supabase.co` });
    return response("changed");
  };
  await expect(verifyProductionPromotion({ env: env(), fetchImpl: changedAsset, rootDir, phase: "staged" }))
    .rejects.toThrow(/does not match the release artifact/);
});

for (const defect of ["none", "database", "asset"]) {
  test(`protected production artifact preserves identity checks: ${defect}`, async () => {
    const originalFetch = fakeFetch();
    const protectedFetch = async (url, options) => new URL(url).hostname === "api.vercel.com"
      ? originalFetch(url, options) : new Response("", { status: 401 });
    const verification = verifyProductionPromotion({
      env: env(), fetchImpl: protectedFetch, rootDir, phase: "staged",
      protectedReadOptions: {
        verifyLink: () => {},
        run: async (_command, args) => {
          const pathname = args[3].split("?")[0];
          const body = pathname === "/api/client-config"
            ? JSON.stringify({ url: `https://${defect === "database" ? "pokrksgempkuraueglpu" : projectRef}.supabase.co` })
            : defect === "asset" ? "wrong release" : fs.readFileSync(path.join(rootDir, pathname.slice(1)), "utf8");
          return { stdout: body + "\n200" };
        },
      },
    });
    if (defect === "none") await expect(verification).resolves.toMatchObject({ deploymentId });
    else await expect(verification).rejects.toThrow(defect === "database" ? /production Supabase/ : /release artifact/);
  });
}

function directReleaseFixture(testInfo, {
  candidateMetadata = {},
  candidateBuildId = deploymentId,
  candidateProjectRef = projectRef,
  remoteMain = commitSha,
  aliasMoves = true,
  publicBuildMoves = true,
  stagingMetadata = {},
} = {}) {
  const fixtureRoot = testInfo.outputPath("direct-release-project");
  const projectLink = path.join(fixtureRoot, ".vercel");
  fs.mkdirSync(projectLink, { recursive: true });
  fs.writeFileSync(path.join(projectLink, "project.json"), JSON.stringify({
    orgId: "team_owner",
    projectId,
    projectName: "footballscience",
  }));

  const oldDeploymentId = "dpl_previous_release";
  const oldSha = "b".repeat(40);
  const events = [];
  let promoted = false;

  const execute = async (command, args) => {
    if (command === "npm" && args.includes("release:traffic")) {
      events.push("release traffic");
      return "";
    }
    if (command === "git") {
      if (args[0] === "status" || args[0] === "fetch") return "";
      const mainSha = events.includes("build without changing domain") ? remoteMain : commitSha;
      if (args[0] === "rev-parse") {
        if (args.includes("HEAD")) return commitSha;
        events.push("remote main");
        return mainSha;
      }
      if (args[0] === "ls-remote") {
        events.push("remote main");
        return `${mainSha}\trefs/heads/main\n`;
      }
    }
    if (command === "npx") {
      if (args.includes("deploy")) {
        events.push("build without changing domain");
        expect(args).toContain("--skip-domain");
        expect(args).toContain(`githubCommitSha=${commitSha}`);
        return JSON.stringify({
          status: "ok",
          deployment: { ...deployment(), url: deploymentOrigin },
        });
      }
      if (args.includes("api")) {
        if (args.includes(stagingDomainPath)) {
          expect(args).toContain("team_owner");
          events.push("verify staging branch binding");
          return JSON.stringify(stagingDomain(stagingMetadata));
        }
        const endpoint = args.find((arg) => arg.startsWith("/v13/deployments/"));
        const inspected = endpoint && new URL(endpoint, "https://api.vercel.com").pathname.split("/").pop();
        if (inspected === deploymentId || inspected === new URL(deploymentOrigin).hostname) {
          events.push("inspect candidate");
          return JSON.stringify(deployment(candidateMetadata));
        }
        expect(inspected).toBe("footballscience.xyz");
        events.push("inspect live domain");
        return JSON.stringify(promoted && aliasMoves
          ? deployment() : deployment({ id: oldDeploymentId, meta: { githubCommitSha: oldSha } }));
      }
      if (args.includes("promote")) {
        events.push("promote exact deployment");
        expect(args).toContain(deploymentId);
        promoted = true;
        return "";
      }
    }
    throw new Error(`Unexpected synthetic release command: ${command} ${args.join(" ")}`);
  };

  const clientConfig = (buildId, ref) => response({
    ok: true,
    buildId,
    url: `https://${ref}.supabase.co`,
    hasServiceRoleKey: true,
  });
  const fetchImpl = async (input) => {
    const url = new URL(input);
    expect(url.origin).toBe(liveOrigin);
    expect(url.pathname).toBe("/api/client-config");
    events.push("read public build");
    return clientConfig(promoted && aliasMoves && publicBuildMoves ? deploymentId : oldSha, projectRef);
  };
  const releaseFetch = async (input) => {
    const url = new URL(input);
    expect(url.origin).toBe(deploymentOrigin);
    expect(url.pathname).toBe("/api/client-config");
    events.push("read protected candidate build");
    return clientConfig(candidateBuildId, candidateProjectRef);
  };

  return {
    events,
    publish: () => publishDirectProduction({
      rootDir: fixtureRoot,
      releaseSha: commitSha,
      execute,
      fetchImpl,
      releaseFetch,
      env: {},
      liveAttempts: 1,
      liveDelayMs: 0,
    }),
  };
}

test("direct production verifies the artifact before promoting it and verifies the exact live build afterward", async ({}, testInfo) => {
  const { events, publish } = directReleaseFixture(testInfo);
  await publish();

  const built = events.indexOf("build without changing domain");
  const inspected = events.indexOf("inspect candidate");
  const verified = events.indexOf("read protected candidate build");
  const guarded = events.lastIndexOf("release traffic");
  const mainChecked = events.lastIndexOf("remote main");
  const promoted = events.indexOf("promote exact deployment");
  const aliasChecked = events.lastIndexOf("inspect live domain");
  const liveChecked = events.lastIndexOf("read public build");
  expect(built).toBeGreaterThanOrEqual(0);
  expect(inspected).toBeGreaterThan(built);
  expect(verified).toBeGreaterThan(inspected);
  expect(guarded).toBeGreaterThan(verified);
  expect(mainChecked).toBeGreaterThan(verified);
  expect(promoted).toBeGreaterThan(Math.max(guarded, mainChecked));
  expect(events[promoted - 1]).toBe("verify staging branch binding");
  expect(aliasChecked).toBeGreaterThan(promoted);
  expect(liveChecked).toBeGreaterThan(promoted);
});

for (const [description, changes, reason] of [
  ["wrong project", { candidateMetadata: { projectId: "prj_wrong" } }, /wrong Vercel project/],
  ["wrong commit metadata", { candidateMetadata: { meta: { githubCommitSha: "b".repeat(40) } } }, /release SHA/],
  ["old runtime build", { candidateBuildId: "dpl_previous_release" }, /expected runtime/],
  ["wrong database", { candidateProjectRef: "pokrksgempkuraueglpu" }, /production database/],
  ["main moved", { remoteMain: "b".repeat(40) }, /changed before production promotion/],
  ["staging configured as a production domain", { stagingMetadata: { gitBranch: null } }, /verified Preview domain/],
  ["staging owned by a different project", { stagingMetadata: { projectId: "prj_wrong" } }, /canonical Vercel project/],
  ["staging configured to redirect", { stagingMetadata: { redirect: "footballscience.xyz" } }, /verified Preview domain/],
]) {
  test(`direct promotion refuses ${description} before touching the domain`, async ({}, testInfo) => {
    const { events, publish } = directReleaseFixture(testInfo, changes);
    await expect(publish()).rejects.toThrow(reason);
    expect(events).toContain("build without changing domain");
    expect(events).not.toContain("promote exact deployment");
  });
}

for (const [description, changes] of [
  ["the custom domain stayed on the previous deployment", { aliasMoves: false }],
  ["the live API still reports the previous build", { publicBuildMoves: false }],
]) {
  test(`direct promotion reports failure if ${description}`, async ({}, testInfo) => {
    const { events, publish } = directReleaseFixture(testInfo, changes);
    await expect(publish()).rejects.toThrow(/Production domain did not serve the exact promoted deployment/);
    expect(events).toContain("promote exact deployment");
    expect(events).toContain("inspect live domain");
  });
}
