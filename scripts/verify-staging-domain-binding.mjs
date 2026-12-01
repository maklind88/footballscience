import { execFile } from "node:child_process";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { canonicalVercelProjectName, readVercelProjectLink } from "./lib/vercel-project-link.mjs";

const runFile = promisify(execFile);
const stagingHost = "staging.footballscience.xyz";
const domainPath = `/v9/projects/${canonicalVercelProjectName}/domains/${stagingHost}`;

export async function verifyStagingDomainBinding({
  rootDir = process.cwd(), env = process.env, fetchImpl = fetch,
  execute = async (command, args) => {
    const { stdout } = await runFile(command, args, { cwd: rootDir, timeout: 30_000 });
    return stdout;
  },
} = {}) {
  const link = readVercelProjectLink(rootDir);
  if (link.exists && link.projectName !== canonicalVercelProjectName) {
    throw new Error("Staging binding verification requires the canonical footballscience project.");
  }
  const linkedProjectId = link.project?.projectId;
  const linkedTeamId = link.project?.orgId;
  const envProjectId = env.VERCEL_PROJECT_ID?.trim();
  const envTeamId = env.VERCEL_ORG_ID?.trim();
  if ((envProjectId && linkedProjectId && envProjectId !== linkedProjectId)
    || (envTeamId && linkedTeamId && envTeamId !== linkedTeamId)) {
    throw new Error("Vercel environment and linked project disagree about staging ownership.");
  }
  const projectId = linkedProjectId || envProjectId;
  const teamId = linkedTeamId || envTeamId;
  if (!projectId || !teamId || (!link.exists && !env.VERCEL_TOKEN?.trim())) {
    throw new Error("Staging binding verification requires the canonical Vercel link or release credentials.");
  }

  let domain;
  try {
    if (env.VERCEL_TOKEN?.trim()) {
      const url = new URL(domainPath, "https://api.vercel.com");
      url.searchParams.set("teamId", teamId);
      const response = await fetchImpl(url, {
        headers: { Authorization: `Bearer ${env.VERCEL_TOKEN.trim()}` },
        cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new Error("Vercel domain lookup failed.");
      domain = await response.json();
    } else {
      domain = JSON.parse(await execute("npx", [
        "--yes", "vercel@53.2.0", "api", domainPath, "--scope", teamId, "--raw",
      ]));
    }
  } catch {
    throw new Error(`Could not verify the Vercel project-domain binding for ${stagingHost}.`);
  }

  if (domain?.name !== stagingHost || domain.projectId !== projectId || domain.verified !== true
    || domain.gitBranch !== "staging" || domain.customEnvironmentId || domain.redirect) {
    throw new Error(`${stagingHost} must be a verified Preview domain bound to the staging branch in the canonical Vercel project.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await verifyStagingDomainBinding();
    console.log(`Vercel staging domain binding: ${stagingHost} → staging`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
