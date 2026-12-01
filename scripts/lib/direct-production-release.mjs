import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { assertProductionDeployment, deploymentIdOf, normalizeHttpsOrigin } from "./production-promotion.mjs";
import { createProtectedReleaseFetch, readReleaseClientConfig, supabaseRefFromConfig } from "./vercel-protected-read.mjs";
import { readVercelProjectLink, verifyCanonicalVercelProjectLink } from "./vercel-project-link.mjs";
import { verifyStagingDomainBinding } from "../verify-staging-domain-binding.mjs";

const runFile = promisify(execFile);
const liveOrigin = "https://footballscience.xyz";
const vercel = ["--yes", "vercel@53.2.0"];

function matchesRuntime(config, { id, sha }, productionRef) {
  return config.ok === true && (config.buildId === id || config.buildId === sha)
    && supabaseRefFromConfig(config) === productionRef;
}

async function clientConfig(fetcher, origin) {
  const url = new URL("/api/client-config", origin);
  url.searchParams.set("release", String(Date.now()));
  return readReleaseClientConfig(fetcher, url);
}

export async function publishDirectProduction({
  rootDir, releaseSha, fetchImpl = fetch, env = process.env, liveAttempts = 25, liveDelayMs = 2_000,
  releaseFetch = createProtectedReleaseFetch({ rootDir, fetchImpl }),
  execute = async (command, args) => {
    const { stdout } = await runFile(command, args, { cwd: rootDir, timeout: 360_000, maxBuffer: 8 * 1024 * 1024 });
    return stdout;
  },
}) {
  verifyCanonicalVercelProjectLink({ rootDir });
  const { orgId, projectId } = readVercelProjectLink(rootDir).project;
  if (!orgId || !projectId || !/^[0-9a-f]{40}$/.test(releaseSha)) {
    throw new Error("Direct publication requires a linked Vercel project and an exact Git commit.");
  }

  const readLive = (url, options) => fetchImpl(url, {
    ...options, redirect: "error", signal: AbortSignal.timeout(12_000),
  });
  const current = await clientConfig(readLive, liveOrigin);
  if (current.ok !== true) throw new Error("Current production client config is unhealthy.");
  const productionRef = supabaseRefFromConfig(current);

  const inspect = async (deployment) => JSON.parse(await execute("npx", [
    ...vercel, "api", `/v13/deployments/${deployment}`, "--scope", orgId, "--raw",
  ]));
  const deploymentResult = JSON.parse(await execute("npx", [
    ...vercel, "deploy", "--prod", "--skip-domain", "--yes", "--format=json",
    "--meta", `githubCommitSha=${releaseSha}`, "--meta", "githubCommitRef=main",
  ]));
  const id = deploymentResult.deployment?.id;
  if (!/^dpl_[a-zA-Z0-9]+$/.test(id || "")) throw new Error("Vercel did not return a deployment ID.");
  const origin = normalizeHttpsOrigin(deploymentResult.deployment?.url, "Direct production deployment");
  if (!new URL(origin).hostname.endsWith(".vercel.app")) {
    throw new Error("Direct production deployment must have an immutable Vercel origin.");
  }

  const expected = { id, sha: releaseSha };
  const metadata = { projectId, commitSha: releaseSha };
  if (assertProductionDeployment(await inspect(id), metadata) !== id) {
    throw new Error("Vercel returned a different deployment than the one built for this release.");
  }
  if (!matchesRuntime(await clientConfig(releaseFetch, origin), expected, productionRef)) {
    throw new Error("The deployment does not serve the expected runtime and production database.");
  }

  await execute("npm", ["run", "release:traffic"]);
  await execute("git", ["fetch", "origin", "main"]);
  const head = (await execute("git", ["rev-parse", "HEAD"])).trim();
  const main = (await execute("git", ["rev-parse", "origin/main"])).trim();
  const changes = (await execute("git", ["status", "--porcelain"])).trim();
  if (head !== releaseSha || main !== releaseSha || changes) {
    throw new Error("The release commit, origin/main, or worktree changed before production promotion.");
  }

  await verifyStagingDomainBinding({ rootDir, env, fetchImpl, execute });
  await execute("npx", [...vercel, "promote", id, "--yes", "--timeout=5m", "--scope", orgId]);
  const host = new URL(liveOrigin).hostname;
  for (let attempt = 0; attempt < liveAttempts; attempt += 1) {
    const live = await inspect(host);
    if (deploymentIdOf(live) === id) {
      assertProductionDeployment(live, metadata);
      if (matchesRuntime(await clientConfig(readLive, liveOrigin), expected, productionRef)) return origin;
    }
    if (attempt + 1 < liveAttempts) await new Promise((resolve) => setTimeout(resolve, liveDelayMs));
  }
  throw new Error(`Production domain did not serve the exact promoted deployment ${id}.`);
}
