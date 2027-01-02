import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const endpoints = ["app-state", "support-reports", "nutrition"].map(name => ({
  url: "/api/" + name,
  handle: require("../api/" + name + ".js"),
}));

let client = 0;
async function request(endpoint, method, authResponse, token = true, ip = "192.0.2." + ++client) {
  const original = globalThis.fetch;
  const config = { SUPABASE_URL: "https://staff.invalid", SUPABASE_ANON_KEY: "fixture" };
  const previous = Object.fromEntries(Object.keys(config).map(key => [key, process.env[key]]));
  const calls = [];
  try {
    Object.assign(process.env, config);
    globalThis.fetch = async (url, options) => {
      calls.push([String(url), options.method]);
      return authResponse();
    };
    const req = { url: endpoint.url, method, socket: { remoteAddress: ip },
      headers: token ? { authorization: "Bearer unavailable-fixture" } : {} };
    const res = { setHeader() {}, end(body) { this.body = JSON.parse(body); } };
    await endpoint.handle(req, res);
    // No second identity lookup, downstream read, notification or write.
    expect(calls).toEqual(token ? [["https://staff.invalid/auth/v1/user", "GET"]] : []);
    expect(res.body.ok).toBe(false);
    if (res.statusCode === 503) expect(res.body.code).toBe("AUTH_UNAVAILABLE");
    expect(JSON.stringify(res.body)).not.toContain("upstream-detail");
    return res.statusCode;
  } finally {
    globalThis.fetch = original;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

for (const endpoint of endpoints) {
  test(endpoint.url + " distinguishes unavailable identity service from rejected access before reading or saving", async () => {
    for (const method of ["GET", "POST"]) {
      for (const [status, expected] of [[503, 503], [521, 503], [408, 503], [429, 429], [401, 401], [403, 401]]) {
        const reply = () => new Response("upstream-detail", { status });
        expect(await request(endpoint, method, reply)).toBe(expected);
      }
      expect(await request(endpoint, method, () => null, false)).toBe(401);
    }
  });

  test(endpoint.url + " fails closed on a lost or unreadable identity response", async () => {
    const interrupted = () => { throw new TypeError("upstream-detail"); };
    for (const reply of [interrupted, () => ({ ok: true, status: 200, text: interrupted }),
      () => new Response("upstream-detail")]) {
      expect(await request(endpoint, "POST", reply)).toBe(503);
    }
  });
}

test("the support write limit still applies when identity verification fails", async () => {
  const endpoint = endpoints.find(item => item.url === "/api/support-reports");
  const reply = () => new Response("", { status: 521 });
  for (let attempt = 1; attempt <= 7; attempt++) {
    expect(await request(endpoint, "POST", reply, true, "192.0.2.249")).toBe(attempt <= 6 ? 503 : 429);
  }
});
