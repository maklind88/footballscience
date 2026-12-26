import { test, expect } from "@playwright/test";

test("Companion reconnect uses a signed ticket, never forwards login and discards late or wrong matches", async ({ page }) => {
  await page.goto("/qa/video-analysis-browser-smoke.html");
  const result = await page.evaluate(async () => {
    const { companionPlayback } = await import("/src/modules/video-analysis/services/companionPlayback.js");
    const context = { win: { location: { origin: "https://footballscience.xyz" } }, getAuthToken: () => "test-login" };
    const identity = { matchId: "match", videoId: "video", identifier: "local-video-" + "b".repeat(40) };
    const fetch = window.fetch;
    let exposed = false, authorized = false, mode = "", current = true;
    let opens = 0;
    try {
      window.fetch = async (url, options) => {
        const resource = new URL(url);
        if (resource.origin === location.origin && resource.searchParams.get("action") === "local-playback-ticket") {
          authorized = options.headers.Authorization === "Bearer test-login"
            && resource.searchParams.get("videoId") === "video" && resource.searchParams.get("matchId") === "match";
          if (mode === "switch") current = false;
          return Response.json({ publicKey: "test-key", ticket: "test-ticket", signature: "test-signature" });
        }
        if (resource.origin !== "http://127.0.0.1:47831") return fetch(url, options);
        exposed ||= JSON.stringify([url, options.headers, options.body]).includes("test-login");
        if (resource.pathname === "/session") return Response.json({ sessionToken: "local-only",
          expiresAt: new Date(Date.now() + 900000).toISOString(),
          folderPlayback: { challenge: "a".repeat(64), device: "e".repeat(64) } });
        opens++;
        if (mode === "offline") throw new TypeError("offline");
        if (resource.pathname !== "/folder/playback" || options.headers["x-football-science-session"] !== "local-only"
          || JSON.parse(options.body).ticket !== "test-ticket") return Response.json({}, { status: 403 });
        return Response.json({ identifier: mode === "wrong" ? "other" : identity.identifier, size: 900, type: "video/mp4",
          id: "a".repeat(36), access: "b".repeat(43) });
      };
      const restore = () => companionPlayback(context, identity, () => current);
      const connected = (await restore())?.reference;
      mode = "wrong";
      const wrong = await restore();
      mode = "offline";
      const offline = await restore();
      mode = "switch";
      const late = await restore();
      return { connected: connected?.folderPlayback, exposed, authorized, opens, wrong, offline, late };
    } finally {
      window.fetch = fetch;
    }
  });
  expect(result).toEqual({ connected: true, exposed: false, authorized: true, opens: 3, wrong: null, offline: null, late: null });
});
