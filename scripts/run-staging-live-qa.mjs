import { spawn, spawnSync } from "node:child_process";
import process from "node:process";
import { createInterface } from "node:readline";
import { canonicalStagingOrigin, isCanonicalStagingBaseUrl, verifyStagingQaBackend } from "./lib/staging-qa-auth.mjs";
import { readVercelProjectLink, verifyCanonicalVercelProjectLink } from "./lib/vercel-project-link.mjs";
import { verifyStagingWriteTarget } from "./verify-staging-write-target.mjs";

const required = process.argv.includes("--required");
const releaseFixtures = process.argv.includes("--release-fixtures");
const verifyAlias = process.argv.includes("--verify-alias");
const stagingBaseUrl = String(process.env.STAGING_QA_BASE_URL || "").trim();
const stagingUsername = String(process.env.STAGING_QA_USERNAME || "").trim();
const stagingPassword = String(process.env.STAGING_QA_PASSWORD || "").trim();
const missing = [];

if (stagingBaseUrl && !isCanonicalStagingBaseUrl(stagingBaseUrl)) {
  console.error(`STAGING_QA_BASE_URL must be ${canonicalStagingOrigin}.`);
  process.exit(1);
}

if (!stagingBaseUrl) {
  missing.push("STAGING_QA_BASE_URL");
}
if (!verifyAlias && !stagingUsername) {
  missing.push("STAGING_QA_USERNAME");
}
if (!verifyAlias && !stagingPassword) {
  missing.push("STAGING_QA_PASSWORD");
}

if (missing.length) {
  const message = `Missing staging smoke environment: ${missing.join(", ")}`;
  if (required || releaseFixtures || verifyAlias) {
    console.error(message);
    process.exit(1);
  }
  console.warn(`${message}. Skipping staging smoke.`);
  process.exit(0);
}

function getStagingOidcToken() {
  if (process.env.VERCEL_OIDC_TOKEN) return process.env.VERCEL_OIDC_TOKEN;
  const rootDir = process.cwd();
  verifyCanonicalVercelProjectLink({ rootDir, repairFromFallback: false });
  const { project } = readVercelProjectLink(rootDir);
  if ((process.env.VERCEL_PROJECT_ID && process.env.VERCEL_PROJECT_ID !== project.projectId)
    || (process.env.VERCEL_ORG_ID && process.env.VERCEL_ORG_ID !== project.orgId)) {
    throw new Error("Staging QA requires the configured Vercel project and scope.");
  }

  // Capture the short-lived token in memory. Development env values remain in
  // the Vercel child process and are never loaded into the QA environment.
  const args = ["--yes", "vercel@53.2.0"];
  if (process.env.VERCEL_TOKEN) args.push("--token", process.env.VERCEL_TOKEN);
  if (process.env.VERCEL_ORG_ID) args.push("--scope", process.env.VERCEL_ORG_ID);
  args.push("env", "run", "--environment", "development", "--", process.execPath, "-e",
    'console.log("FS_QA_OIDC=" + (process.env.VERCEL_OIDC_TOKEN || ""))');
  const result = spawnSync("npx", args, {
    cwd: rootDir, encoding: "utf8", timeout: 90_000, maxBuffer: 256 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const token = result.stdout?.match(/^FS_QA_OIDC=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/m)?.[1];
  if (result.status !== 0 || !token) throw new Error("Could not obtain short-lived Vercel authentication for staging QA.");
  return token;
}

const qaOidcToken = getStagingOidcToken();
if (qaOidcToken) process.env.VERCEL_OIDC_TOKEN = qaOidcToken;
const proof = releaseFixtures || verifyAlias ? await verifyStagingWriteTarget() : null;
if (verifyAlias) {
  console.log(`Staging alias and isolated backend verified for ${proof.buildId}.`);
  process.exit(0);
}
if (!releaseFixtures) await verifyStagingQaBackend();

const testEnv = {
  ...process.env,
  LIVE_QA_BASE_URL: stagingBaseUrl,
  PLAYWRIGHT_BASE_URL: stagingBaseUrl,
  LIVE_QA_USERNAME: stagingUsername,
  LIVE_QA_PASSWORD: stagingPassword,
  LIVE_QA_PEER_USERNAME: "",
  LIVE_QA_PEER_PASSWORD: "",
  LEADERBOARD_READONLY_EXPECTED_ORIGIN: new URL(stagingBaseUrl).origin,
  LEADERBOARD_READONLY_EXPECTED_SUPABASE_REF: process.env.STAGING_SUPABASE_PROJECT_REF,
  LEADERBOARD_READONLY_DENIED_SUPABASE_REF: proof?.liveRef || process.env.SUPABASE_PROJECT_REF,
  LIVE_QA_EXPECT_ADMIN: proof ? "1" : process.env.STAGING_QA_EXPECT_ADMIN || "0",
  CHAT_QA_EXPECTED_BUILD: proof?.buildId || "",
  SCHEDULE_QA_EXPECTED_BUILD: proof?.buildId || "",
  SCHEDULE_QA_DATABASE_MODE: proof ? "database" : "",
  SUPABASE_PROJECT_REF: proof?.liveRef || process.env.SUPABASE_PROJECT_REF,
  VERCEL_TOKEN: "",
  VERCEL_OIDC_TOKEN: qaOidcToken,
  DEBUG: "",
  PWDEBUG: "",
};

async function run(config) {
  const args = ["playwright", "test", `--config=${config}`];
  if (qaOidcToken) args.push("--trace=off");
  const child = spawn("npx", args, { env: testEnv, stdio: ["ignore", "pipe", "pipe"] });
  // Playwright API transport errors can report request headers. Mask the token
  // before forwarding output, including when a line arrives in multiple chunks.
  for (const [input, output] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
    createInterface({ input }).on("line", line => {
      output.write((qaOidcToken ? line.replaceAll(qaOidcToken, "[redacted]") : line) + "\n");
    });
  }
  return new Promise(resolve => {
    child.once("close", code => resolve(code ?? 1));
    child.once("error", () => {
      console.error("Could not start Playwright staging QA.");
      resolve(1);
    });
  });
}

if (proof) {
  console.log(`Isolated staging write target verified for ${proof.buildId}.`);
  const scheduleResult = await run("qa/schedule-write.staging.config.mjs");
  const chatResult = await run("qa/chat-write.staging.config.mjs");
  // Each fixture rechecks the staging identity before its own requests.
  // Report both results while requiring both to pass the production gate.
  process.exitCode = scheduleResult || chatResult;
} else {
  process.exitCode = await run("qa/live.playwright.config.mjs");
}
