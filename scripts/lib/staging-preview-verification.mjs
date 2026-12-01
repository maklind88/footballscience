import { canonicalStagingOrigin } from "./staging-qa-auth.mjs";
import { deploymentIdOf, normalizeHttpsOrigin } from "./production-promotion.mjs";
import { createProtectedReleaseFetch, readReleaseClientConfig, supabaseRefFromConfig } from "./vercel-protected-read.mjs";

const stagingRef = "pokrksgempkuraueglpu";

export async function verifyStagingPreviewBeforeAlias({
  env = process.env, request = fetch, read = createProtectedReleaseFetch({ env, fetchImpl: request }),
} = {}) {
  if (env.STAGING_QA_BASE_URL !== canonicalStagingOrigin || env.STAGING_SUPABASE_PROJECT_REF !== stagingRef
    || env.SUPABASE_PROJECT_REF === stagingRef || !env.VERCEL_TOKEN || !env.VERCEL_ORG_ID || !env.VERCEL_PROJECT_ID
    || !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA || "")) {
    throw new Error("Exact staging domain, project, backend, and commit configuration are required before alias assignment.");
  }
  const host = new URL(normalizeHttpsOrigin(env.STAGING_DEPLOYMENT_URL, "Staging preview")).host;
  if (!/^[a-z0-9-]+\.vercel\.app$/.test(host)) {
    throw new Error("An immutable HTTPS Vercel preview hostname is required before staging alias assignment.");
  }

  const metadataUrl = new URL(`/v13/deployments/${host}`, "https://api.vercel.com");
  metadataUrl.searchParams.set("teamId", env.VERCEL_ORG_ID);
  const result = await request(metadataUrl, {
    headers: { Authorization: `Bearer ${env.VERCEL_TOKEN}` },
    redirect: "error", cache: "no-store", signal: AbortSignal.timeout(30_000),
  });
  if (!result.ok) throw new Error(`Could not inspect the staging preview (HTTP ${result.status}).`);
  const deployment = await result.json();
  const deploymentId = deploymentIdOf(deployment);
  if (!/^dpl_[A-Za-z0-9]+$/.test(deploymentId) || deployment.url !== host
    || (deployment.projectId || deployment.project?.id) !== env.VERCEL_PROJECT_ID
    || deployment.readyState !== "READY" || ![null, "preview"].includes(deployment.target)
    || deployment.meta?.githubCommitRef !== "staging" || deployment.meta?.githubCommitSha !== env.GITHUB_SHA
    || deployment.meta?.scheduleQaDatabaseMode !== "database") {
    throw new Error("The exact staging preview could not be verified.");
  }

  const clientUrl = new URL("/api/client-config", `https://${host}`);
  const client = await readReleaseClientConfig(read, clientUrl);
  if (client.ok !== true || supabaseRefFromConfig(client) !== stagingRef
    || ![deploymentId, env.GITHUB_SHA].includes(client.buildId)) {
    throw new Error("The immutable preview did not serve the approved staging commit and backend.");
  }
  return { deploymentId, deploymentHost: host, stagingHost: new URL(canonicalStagingOrigin).hostname };
}
