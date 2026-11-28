// Check the intended project, Git revision, runtime binding and staff access before promotion.
const projectName = "footballscience-player";
const playerOrigin = "https://player.footballscience.xyz";
const staffOrigin = "https://footballscience.xyz";
const phase = process.argv[2];
const env = process.env;
const required = ["GITHUB_REPOSITORY", "GITHUB_SHA", "GITHUB_TOKEN", "VERCEL_TOKEN", "VERCEL_ORG_ID", "VERCEL_PROJECT_ID"];

function requireProof(value, message) {
  if (!value) throw new Error(message);
}

async function readJson(url, { label, ...options }) {
  const response = await fetch(url, { ...options, redirect: "error", signal: AbortSignal.timeout(20000) });
  let payload;
  try { payload = await response.json(); } catch { throw new Error(`${label} returned no JSON (${response.status}).`); }
  return { status: response.status, payload };
}

async function vercel(path) {
  const url = new URL(path, "https://api.vercel.com");
  url.searchParams.set("teamId", env.VERCEL_ORG_ID);
  const { status, payload } = await readJson(url, {
    label: "Vercel", headers: { Authorization: `Bearer ${env.VERCEL_TOKEN}` },
  });
  requireProof(status === 200, `Vercel check failed (${status}).`);
  return payload;
}

async function proveProject() {
  requireProof(/^([a-zA-Z0-9_.-]+\/){1}[a-zA-Z0-9_.-]+$/.test(env.GITHUB_REPOSITORY), "Invalid GitHub repository.");
  requireProof(/^[0-9a-f]{40}$/.test(env.GITHUB_SHA), "An exact commit is required.");
  const { status, payload } = await readJson(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/git/ref/heads/main`, {
    label: "GitHub", headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json" },
  });
  requireProof(status === 200 && payload.object?.sha === env.GITHUB_SHA, "The player release must match current main.");
  const projectId = encodeURIComponent(env.VERCEL_PROJECT_ID);
  const project = await vercel(`/v9/projects/${projectId}`);
  requireProof(project.id === env.VERCEL_PROJECT_ID && project.name === projectName && !project.link,
    "The player project must be the separate CLI-managed Vercel project.");
  const domain = await vercel(`/v9/projects/${projectId}/domains/player.footballscience.xyz`);
  requireProof(domain.name === "player.footballscience.xyz" && domain.verified === true && !domain.gitBranch && !domain.redirect,
    "The player production domain must be verified on the player project.");
}

async function proveDeployment(origin) {
  const stagedHost = encodeURIComponent(new URL(env.PLAYER_DEPLOYMENT_URL).hostname);
  const deployment = await vercel(`/v13/deployments/${stagedHost}`);
  requireProof(deployment.projectId === env.VERCEL_PROJECT_ID && deployment.target === "production"
    && deployment.readyState === "READY" && deployment.meta?.githubCommitSha === env.GITHUB_SHA,
  "Vercel is not serving this exact ready player commit.");
  if (phase === "live") {
    const alias = await vercel(`/v4/aliases/${encodeURIComponent(new URL(origin).hostname)}`);
    requireProof(alias.projectId === env.VERCEL_PROJECT_ID && alias.deploymentId === deployment.id,
      "The player domain does not serve the verified deployment.");
  }
}

async function verifyPlayer(origin) {
  const headers = env.PLAYER_AUTOMATION_BYPASS && phase === "staged"
    ? { "x-vercel-protection-bypass": env.PLAYER_AUTOMATION_BYPASS } : {};
  const { status, payload } = await readJson(`${origin}/api/session`, {
    label: "Player sign-in",
    method: "POST", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ email: env.PLAYER_QA_EMAIL, password: env.PLAYER_QA_PASSWORD }),
  });
  const token = payload.session?.access_token;
  requireProof(status === 200 && payload.ok && typeof token === "string", "Courage QA sign-in failed.");
  const auth = { Authorization: `Bearer ${token}` };
  const staff = await readJson(`${staffOrigin}/api/admin-users?me=1`, { label: "Staff identity boundary", headers: auth });
  requireProof(staff.status === 200 && staff.payload.user?.role === "guest" && staff.payload.user?.playerOnly === true,
    "The staff app has not enabled the player-account boundary.");
  const blocked = await readJson(`${staffOrigin}/api/app-state`, { label: "Staff data boundary", headers: auth });
  requireProof(blocked.status === 403 && blocked.payload.reason === "Use Player Profile to access your account.",
    "The staff state API did not enforce the player-account boundary.");
  const week = new Date(`${new Intl.DateTimeFormat("en-CA", { dateStyle: "short", timeZone: "America/New_York" })
    .format(new Date())}T00:00:00Z`);
  week.setUTCDate(week.getUTCDate() - (week.getUTCDay() + 6) % 7);
  const checkins = `${origin}/api/checkins?week=${week.toISOString().slice(0, 10)}`;
  const profile = await readJson(checkins, { label: "Player data", headers: { ...headers, ...auth } });
  const data = profile.payload;
  requireProof(profile.status === 200 && data.ok && data.demo === true && data.profile?.id === staff.payload.user.id
    && data.development === null && Array.isArray(data.gps) && !data.gps.length
    && Array.isArray(data.wellness) && !data.wellness.length && Array.isArray(data.rpe)
    && data.rpe.every((entry) => entry.activityId === "performance-qa-session"), "The isolated Courage profile check failed.");
  for (const rating of [0, 11]) {
    const answer = await readJson(checkins, {
      label: "RPE validation", method: "POST", headers: { ...headers, ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ week: data.week, activityId: "performance-qa-session", rating }),
    });
    requireProof(answer.status === 400 && /1 to 10/.test(answer.payload.reason), `The player API did not reject RPE ${rating}.`);
  }
  const home = await fetch(origin, { headers, redirect: "error", signal: AbortSignal.timeout(15000) });
  requireProof(home.ok && (await home.text()).includes('data-player-app="standalone"'), "The standalone player page is unavailable.");
  const staffAssets = await fetch(`${origin}/api/admin-users`, { headers, redirect: "error", signal: AbortSignal.timeout(15000) });
  requireProof(staffAssets.status === 404, "The player project serves a staff API route.");
}

try {
  requireProof(["preflight", "staged", "live"].includes(phase), "Select preflight, staged, or live.");
  for (const key of required) requireProof(env[key], `Missing ${key}.`);
  await proveProject();
  if (phase !== "preflight") {
    requireProof(env.PLAYER_QA_EMAIL && env.PLAYER_QA_PASSWORD, "An isolated Courage practice account is required.");
    const staged = new URL(env.PLAYER_DEPLOYMENT_URL);
    requireProof(staged.protocol === "https:" && staged.origin === env.PLAYER_DEPLOYMENT_URL
      && /^[a-z0-9-]+\.vercel\.app$/.test(staged.hostname), "Invalid staged Vercel deployment URL.");
    const origin = phase === "staged" ? staged.origin : playerOrigin;
    await proveDeployment(origin);
    await verifyPlayer(origin);
  }
  console.log(`Player release check passed (${phase}).`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
