import { scheduleStorageKey } from "../../src/modules/schedule/schedule-state.mjs";

const centralPath = "/api/app-state";
const readMethods = new Set(["GET", "HEAD", "OPTIONS"]);
const blocked = "blockedbyclient";

export async function guardScheduleStagingRoute(route, { qa, guard, operation, report, readSchedule }) {
  const request = route.request();
  const url = new URL(request.url());
  const method = request.method();
  const readOnly = readMethods.has(method);
  const stageAuth = url.origin === qa.backend && /^\/auth\/v1\/(user|token)$/.test(url.pathname);
  if (readOnly && stageAuth) return route.continue();
  if (method === "GET" && url.href === "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js") {
    const response = await route.fetch({ maxRedirects: 0, timeout: 20000 });
    if (response.ok()) return route.fulfill({ response });
    return route.abort(blocked);
  }

  if (readOnly && url.origin === qa.origin) {
    if (url.pathname === "/api/chat" && request.headers()["x-footballscience-chat-active"]) {
      report.blockedUnrelated += 1;
      return route.abort(blocked);
    }
    try {
      return await route.fulfill({ response: await qa.fetchRoute(route) });
    } catch {
      // Passive reads can be abandoned on page or context close. The fixture
      // verifies sign-in, hydration and the central Schedule state separately.
      report.refusedPassiveReads += 1;
      await route.abort(blocked).catch(() => {});
      return;
    }
  }

  let phase = "staging authentication";
  try {
    if (method === "POST" && (stageAuth && url.pathname.endsWith("/token") ||
        url.origin === qa.origin && url.pathname === "/api/client-config" && !url.search)) {
      await qa.identity();
      const response = await qa.fetchRoute(route, { timeout: 40000 });
      return await route.fulfill({ response });
    }
    if (method !== "POST" || url.origin !== qa.origin || url.pathname !== centralPath || url.search || !operation()) {
      return route.abort(blocked);
    }
    phase = "Schedule request envelope";
    const body = request.postDataJSON();
    if (body?.key !== scheduleStorageKey) {
      report.blockedUnrelated += 1;
      return route.abort(blocked);
    }
    phase = "Schedule target identity";
    await qa.identity();
    phase = "Schedule central revision";
    const authorization = await request.headerValue("authorization");
    const current = await readSchedule(qa, authorization);
    phase = "owned Schedule change";
    const payload = guard.prepare(body, current, operation());
    phase = "Schedule database response";
    report.forwarded += 1;
    const response = await qa.fetchRoute(route, { postData: payload, timeout: 45000 });
    if (response.ok() && /(?:^|,)\s*database;dur=/.test(response.headers()["server-timing"] || "")) {
      report.databaseReceipts += 1;
    }
    return await route.fulfill({ response });
  } catch {
    report.refused.push(phase);
    await route.abort(blocked).catch(() => {});
  }
}
