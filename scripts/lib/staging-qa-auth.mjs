export const canonicalStagingOrigin = "https://staging.footballscience.xyz";
export const canonicalStagingBackend = "https://pokrksgempkuraueglpu.supabase.co";
const productionOrigin = "https://footballscience.xyz";
const productionBackend = "https://bustidorxevacosqhkcz.supabase.co";

const protectionHeader = "x-vercel-trusted-oidc-idp-token";

export function isCanonicalStagingBaseUrl(input) {
  return input === canonicalStagingOrigin || input === `${canonicalStagingOrigin}/`;
}

export function isCanonicalStagingOrigin(input) {
  try {
    const url = new URL(input);
    return url.origin === canonicalStagingOrigin && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function stagingQaHeaders(input, headers = {}, env = process.env) {
  const entries = headers instanceof Headers ? headers.entries() : Object.entries(headers);
  const scoped = Object.fromEntries(
    Array.from(entries).filter(([name]) => name.toLowerCase() !== protectionHeader)
  );
  if (isCanonicalStagingOrigin(input) && env.VERCEL_OIDC_TOKEN) {
    scoped[protectionHeader] = env.VERCEL_OIDC_TOKEN;
  }
  return scoped;
}

export async function fetchStagingQaRoute(route, options = {}, env = process.env) {
  if (options.url) throw new Error("Staging QA must keep the original request URL.");
  const request = route.request();
  const headers = stagingQaHeaders(request.url(), await request.allHeaders(), env);
  let response;
  try {
    response = await route.fetch({ ...options, headers, maxRedirects: 0 });
  } catch {
    throw new Error("Staging QA request failed.");
  }
  if (response.status() >= 300 && response.status() < 400) {
    throw new Error("Staging QA request refused a redirect.");
  }
  return response;
}

export async function verifyStagingQaBackend({ env = process.env, request = fetch } = {}) {
  async function readBackend(origin) {
    const url = new URL("/api/client-config", origin);
    let body;
    try {
      const response = await request(url, {
        headers: stagingQaHeaders(url, {}, env),
        redirect: "error", cache: "no-store", signal: AbortSignal.timeout(30_000),
      });
      if (response.ok) body = await response.json();
    } catch {
      throw new Error("Staging QA could not verify the backend identity before sign-in.");
    }
    if (body?.ok !== true) throw new Error("Staging QA backend identity was unavailable before sign-in.");
    return body.url;
  }

  const [staging, production] = await Promise.all([
    readBackend(canonicalStagingOrigin), readBackend(productionOrigin),
  ]);
  if (![canonicalStagingBackend, canonicalStagingBackend + "/"].includes(staging)
    || ![productionBackend, productionBackend + "/"].includes(production)) {
    throw new Error("Staging QA requires the canonical, isolated staging backend before sign-in.");
  }
}
