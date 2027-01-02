import { test as base } from '@playwright/test';
import { canonicalStagingBackend, fetchStagingQaRoute, isCanonicalStagingOrigin } from '../../scripts/lib/staging-qa-auth.mjs';

const productionOrigin = 'https://footballscience.xyz';
const productionAuth = 'https://bustidorxevacosqhkcz.supabase.co';
const readMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

// A fresh Staff window also probes two optional team integrations. The
// production smoke account receives 403 for both. A denied GET creates
// a real incident, so stop it before transport without faking a success.
function isOptionalStaffProbe(request, url) {
  if (request.method() !== 'GET' || url.origin !== productionOrigin) return false;
  const headers = request.headers();
  if (!headers.authorization) return false;
  if (url.pathname === '/api/nutrition') return url.searchParams.get('view') === 'access';
  return url.pathname === '/api/schedule-agenda' && headers['x-agenda-display'] === 'delayed-v1' &&
    url.searchParams.has('date');
}

export async function installProductionBrowserReadGuard(context, baseURL) {
  const isStagingBrowser = isCanonicalStagingOrigin(baseURL);
  const isProductionBrowser = Boolean(baseURL && new URL(baseURL).origin === productionOrigin);

  // Browser routes do not cover APIRequestContext. Direct API smoke requests
  // use explicit origins and keep their auth and permitted reads separate.
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const isProductionTarget = url.origin === productionOrigin || url.origin === productionAuth;
    if (isStagingBrowser) {
      if (isProductionTarget) return route.abort('blockedbyclient');
      const isStagingTarget = isCanonicalStagingOrigin(url);
      const method = request.method();
      if (isStagingTarget && url.pathname === '/api/chat' &&
          request.headers()['x-footballscience-chat-active']) return route.abort('blockedbyclient');
      const auth = method === 'POST' && (
        (isStagingTarget && url.pathname === '/api/client-config') ||
        (url.origin === canonicalStagingBackend && url.pathname === '/auth/v1/token')
      );
      if (!auth && !readMethods.has(method)) return route.abort('blockedbyclient');
      if (!auth && !isStagingTarget) return route.fallback();
      try { return route.fulfill({ response: await fetchStagingQaRoute(route) }); }
      catch { return route.abort('blockedbyclient'); }
    }
    if (!isProductionBrowser && !isProductionTarget) return route.fallback();
    if (isProductionBrowser && isOptionalStaffProbe(request, url)) return route.abort('blockedbyclient');
    if (url.origin === productionOrigin && url.pathname === '/api/chat' &&
        request.headers()['x-footballscience-chat-active']) return route.abort('blockedbyclient');
    if (readMethods.has(request.method())) return route.fallback();

    const auth = isProductionBrowser && request.method() === 'POST' && (
      (url.origin === productionOrigin && url.pathname === '/api/client-config') ||
      (url.origin === productionAuth && url.pathname === '/auth/v1/token')
    );
    if (!auth) return route.abort('blockedbyclient');
    const response = await route.fetch({ maxRedirects: 0 });
    if (response.status() >= 300 && response.status() < 400) return route.abort('blockedbyclient');
    return route.fulfill({ response });
  });
  // Ignore local application state changes; do not open a browser socket to
  // production during a read probe.
  await context.routeWebSocket('**/*', socket => {
    const origin = new URL(socket.url().replace(/^ws/, 'http')).origin;
    if (isProductionBrowser || isStagingBrowser || [productionOrigin, productionAuth].includes(origin)) return socket.close();
    return socket.connectToServer();
  });
}

export const test = base.extend({
  serviceWorkers: 'block',
  context: async ({ context, baseURL }, use) => {
    await installProductionBrowserReadGuard(context, baseURL);
    await use(context);
  },
});
