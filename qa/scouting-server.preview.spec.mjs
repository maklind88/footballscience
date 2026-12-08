import { expect, test } from "@playwright/test";

const stagingBackend = "https://pokrksgempkuraueglpu.supabase.co";
const productionOrigins = new Set([
  "https://footballscience.xyz",
  "https://bustidorxevacosqhkcz.supabase.co",
]);

function requiredEnv(name) {
  const value = String(process.env[name] || "").trim();
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

test("authenticated Scouting Preview uses bounded versioned reads without the legacy database", async ({ page, context, baseURL }) => {
  const preview = new URL(requiredEnv("SCOUTING_PREVIEW_BASE_URL"));
  const expectedSha = requiredEnv("SCOUTING_PREVIEW_EXPECTED_SHA");
  const oidcToken = requiredEnv("SCOUTING_PREVIEW_OIDC_TOKEN");
  const username = requiredEnv("STAGING_QA_USERNAME");
  const password = requiredEnv("STAGING_QA_PASSWORD");
  expect(baseURL).toBe(preview.origin);
  expect(preview.hostname).toMatch(/^footballscience-[a-z0-9]+-makattack\.vercel\.app$/);
  expect(expectedSha).toMatch(/^[a-f0-9]{40}$/);

  const requestedUrls = [];
  const scoutingResponses = [];
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    requestedUrls.push(url.href);
    if (productionOrigins.has(url.origin)) return route.abort("blockedbyclient");
    if (url.origin === preview.origin) {
      if (!["GET", "HEAD", "OPTIONS"].includes(method)) return route.abort("blockedbyclient");
      return route.continue({
        headers: {
          ...(await request.allHeaders()),
          "x-vercel-trusted-oidc-idp-token": oidcToken,
        },
      });
    }
    if (url.origin === stagingBackend) {
      const authRequest = url.pathname.startsWith("/auth/v1/");
      if (!["GET", "HEAD", "OPTIONS"].includes(method) && !authRequest) return route.abort("blockedbyclient");
    } else if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
      return route.abort("blockedbyclient");
    }
    return route.continue();
  });
  await context.routeWebSocket("**/*", (socket) => socket.close());
  page.on("response", (response) => {
    if (response.url().includes("/api/scouting")) {
      scoutingResponses.push({ url: response.url(), status: response.status() });
    }
  });

  await page.goto("/?workspace=scouting", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.platformAuthStore?.getSupabaseClient?.());
  const login = await page.request.post(new URL("/api/client-config", preview).href, {
    headers: { "x-vercel-trusted-oidc-idp-token": oidcToken },
    data: { email: username, password },
    maxRedirects: 0,
  });
  const loginPayload = await login.json().catch(() => ({}));
  expect(login.ok(), loginPayload?.reason || "Preview login failed.").toBe(true);
  expect(loginPayload.session?.access_token).toBeTruthy();
  const sessionResult = await page.evaluate(async (session) => {
    const { error } = await window.platformAuthStore.getSupabaseClient().auth.setSession(session);
    return error?.message || "ok";
  }, loginPayload.session);
  expect(sessionResult).toBe("ok");

  await page.goto("/?workspace=scouting", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__footballScienceAppReady === true);
  await expect(page.locator("#hubShell")).toBeVisible();

  const proof = await page.evaluate(async () => {
    const token = await window.platformAuthStore.getAccessToken();
    const read = async (path) => {
      const response = await fetch(path, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
      });
      const text = await response.text();
      return {
        status: response.status,
        bytes: new TextEncoder().encode(text).byteLength,
        payload: text ? JSON.parse(text) : {},
      };
    };
    const configResponse = await fetch("/api/client-config", { cache: "no-store" });
    const status = await read("/api/scouting?action=status");
    const database = await read("/api/scouting?action=database&limit=50&includeMetrics=1&includeTotal=1");
    const search = await read("/api/scouting?action=search&query=Sheridan&season=2026&limit=20&includeTotal=1");
    const metricFilter = await read("/api/scouting?action=database&league=NWSL&season=2026&metricIds=xg&metricMin=75&limit=20&includeTotal=1");
    const recordId = search.payload?.records?.[0]?.[0] || "";
    const profile = await read(`/api/scouting?action=profile&recordId=${encodeURIComponent(recordId)}`);
    return {
      configStatus: configResponse.status,
      config: await configResponse.json(),
      status,
      database,
      search,
      metricFilter,
      profile,
    };
  });
  expect(proof.configStatus).toBe(200);
  expect(proof.config.buildId).toBe(expectedSha);
  expect(new URL(proof.config.url).origin).toBe(stagingBackend);
  expect(proof.status.status, JSON.stringify(proof.status.payload)).toBe(200);
  expect(proof.status.payload.dataset).toMatchObject({ readMode: "versioned", rowCount: 24_351, metricCount: 100 });
  expect(proof.database.status, JSON.stringify(proof.database.payload)).toBe(200);
  expect(proof.database.payload.source).toBe("api");
  expect(proof.database.payload.records).toHaveLength(50);
  expect(proof.database.payload.page.total).toBe(24_351);
  expect(proof.database.bytes).toBeLessThan(2_000_000);
  expect(proof.search.status, JSON.stringify(proof.search.payload)).toBe(200);
  expect(proof.search.payload.records.some((record) => String(record?.[1] || "").includes("Sheridan"))).toBe(true);
  expect(proof.metricFilter.status, JSON.stringify(proof.metricFilter.payload)).toBe(200);
  expect(proof.metricFilter.payload.records).toHaveLength(20);
  expect(proof.metricFilter.payload.page.total).toBeGreaterThan(20);
  expect(proof.profile.status, JSON.stringify(proof.profile.payload)).toBe(200);
  expect(proof.profile.payload.ok).toBe(true);
  expect(proof.profile.payload.seasons.length).toBeGreaterThan(0);
  const profileBenchmarks = proof.profile.payload.record?.[20]?.versionedBenchmarks;
  const resultBenchmarks = proof.search.payload.records[0]?.[20]?.versionedBenchmarks;
  expect(Object.keys(profileBenchmarks || {}).length).toBeGreaterThan(0);
  expect(profileBenchmarks).toEqual(resultBenchmarks);
  const averageMinutes = proof.profile.payload.record?.[20]?.versionedAverageBenchmarks?.minutes;
  expect(averageMinutes?.p?.[0]).toBeGreaterThan(0);
  expect(averageMinutes.ls).toBeUndefined();

  await page.setViewportSize({ width: 390, height: 844 });
  const widths = await page.evaluate(() => ({
    viewport: window.innerWidth,
    body: document.body.scrollWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(widths.body).toBeLessThanOrEqual(widths.viewport + 1);
  expect(widths.document).toBeLessThanOrEqual(widths.viewport + 1);
  expect(requestedUrls.filter((url) => /scouting-import-data\.js(?:\?|$)/.test(url))).toHaveLength(0);
  expect(scoutingResponses).toHaveLength(5);
  expect(scoutingResponses.every((entry) => entry.status === 200)).toBe(true);
});
