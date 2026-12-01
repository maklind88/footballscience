import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { chromium, expect } from '@playwright/test';

assert.equal(process.platform, 'win32', 'The native notification probe requires a Windows runtime.');
const root = process.cwd();
const require = createRequire(join(root, 'package.json'));
const webPush = require('web-push');
const { notifyChatMessageCreated, sendStaffPlayerFeedbackPush } = require('./api/_lib/chat-push-notifications.js');
const { dispatchStaffPlayerFeedback } = require('./api/_lib/staff-player-feedback-notifications.js');
const [staffId, senderId, orgId, teamId, subscriptionId, deliveryId, threadId, messageId] = Array.from({ length: 8 }, randomUUID);
const localControlThread = randomUUID();
const marker = randomUUID().slice(0, 12);
const chatBody = `Synthetic Desktop push check ${marker}`;
const feedbackBody = 'New player feedback is available.';
const localControlTitle = `Staff QA local ${marker}`;
const installedName = `Football Science Staff QA ${marker}`;
const testKey = webPush.generateVAPIDKeys();
const dbOrigin = 'https://staff-push-fixture.example.test';
const args = process.argv.slice(2);
const openControl = args.includes('--open-control');
const installedProfile = args.includes('--installed-profile');
const observeWorker = args.includes('--observe-worker');
const verifyBuiltInWnsPolicy = args.includes('--verify-builtin-wns-policy');
const output = resolve(args.find(arg => !arg.startsWith('--')) || join(tmpdir(), 'fs-windows-staff-edge-notification-result.json'));
const stages = { isolated: true, browserMode: 'Edge browser window', stateAtSend: openControl ? 'staff-open' : 'staff-closed', marker, os: process.platform, architecture: process.arch };
if (verifyBuiltInWnsPolicy) {
  stages.pushProviderResponses = [];
  const sendNotification = webPush.sendNotification;
  webPush.sendNotification = async function(...input) {
    const result = await sendNotification.apply(this, input);
    const responses = { statusCode: result.statusCode };
    for (const key of ['x-wns-status', 'x-wns-notificationstatus', 'x-wns-deviceconnectionstatus']) {
      const value = result.headers?.[key];
      if (typeof value === 'string' && /^(received|dropped|channelthrottled|connected|disconnected|tempconnected)$/i.test(value)) responses[key] = value;
    }
    stages.pushProviderResponses.push(responses);
    return result;
  };
}
const execute = promisify(execFile);
let device;
let session;
let debugBrowser;
let localControlArmed = false;
const navigations = [];
const pageObservations = [];
const pageDiagnostics = [];
const workerObservations = [];
const originalWorkerFile = '/qa-original-staff-worker.js';
let originalWorkerSource;
const workerObserver = `
const expectedTags = new Map([
  [${JSON.stringify(`footballscience-chat-${threadId}`)}, 'chat'],
  [${JSON.stringify(`footballscience-staff-feedback-${deliveryId}`)}, 'idp'],
]);
function reportWorker(kind, phase, error = '') {
  return fetch('/qa-worker-diagnostic', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind, phase, error }) }).catch(() => {});
}
self.addEventListener('activate', event => event.waitUntil(reportWorker('observer', 'ready')));
self.addEventListener('push', event => {
  let kind;
  try {
    const payload = event.data?.json();
    kind = expectedTags.get(payload?.tag);
  } catch {}
  if (kind) event.waitUntil(reportWorker(kind, 'push'));
});
const originalShowNotification = ServiceWorkerRegistration.prototype.showNotification;
ServiceWorkerRegistration.prototype.showNotification = function(title, options) {
  const kind = expectedTags.get(options?.tag);
  if (!kind) return originalShowNotification.call(this, title, options);
  const show = reportWorker(kind, 'show-called');
  return (async () => {
    try {
      const result = await originalShowNotification.call(this, title, options);
      await Promise.all([show, reportWorker(kind, 'show-resolved')]);
      return result;
    } catch (error) {
      await Promise.all([show, reportWorker(kind, 'show-rejected', error?.name)]);
      throw error;
    }
  })();
};
importScripts(${JSON.stringify(originalWorkerFile)});
`;

// These values are used only by this isolated process and can never reach a real database.
Object.assign(process.env, {
  SUPABASE_URL: dbOrigin,
  SUPABASE_SECRET_KEY: 'synthetic-local-fixture',
  CHAT_PUSH_VAPID_PUBLIC_KEY: testKey.publicKey,
  CHAT_PUSH_VAPID_PRIVATE_KEY: testKey.privateKey,
  CHAT_PUSH_VAPID_SUBJECT: 'mailto:staff-qa@footballscience.xyz',
});

const pageHtml = `<!DOCTYPE html><meta charset="utf-8"><title>Staff Desktop QA · isolated</title>
<link rel="manifest" href="/manifest.webmanifest">
<button id="installStaffQA" hidden>Install Staff QA app</button>
<button id="directStaffQA">Send local notification control</button>
<button id="profileMenuButton">Account</button><button id="staffDesktopNotificationsButton">Desktop notifications</button>
<script>
const install = document.querySelector('#installStaffQA');
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  install.hidden = false;
  install.onclick = () => void event.prompt();
});
void navigator.serviceWorker.register('/footballscience-sw.js');
</script>
<script type="module">
import { createChatPushClient } from '/src/modules/chat/chat-push-client.mjs';
import { createDashboardChatNotificationLinkRuntime } from '/src/modules/chat/chat-notification-link.mjs';
import { createWorkspaceAccessRuntimeService } from '/src/core/workspace-access-runtime-service.mjs';
import { bindStaffDesktopNotifications } from '/src/core/staff-desktop-notifications.mjs';
const userId = ${JSON.stringify(staffId)};
const push = createChatPushClient({win:window, getAuthStore:()=>({getAccessToken:async()=>"isolated-test",getCurrentUser:()=>({id:userId})})});
bindStaffDesktopNotifications({documentRef:document,win:window,push,getStaffUserId:()=>userId,closeAccountMenu(){},getChatLevel:()=>"all"});
const user = { id: userId, role: 'coach', organizationId: ${JSON.stringify(orgId)}, teamId: ${JSON.stringify(teamId)} };
const workspaces = [{ id: 'home', kind: 'home' }, { id: 'idp', kind: 'idp' }];
const access = createWorkspaceAccessRuntimeService({ window, defaultHubState: { workspaces }, getCurrentPlatformUser: () => user, isPlatformStaffUser: () => user.role === 'coach' });
const workspaceId = access.getWorkspaceIdFromUrl() || 'home';
if (workspaces.some(workspace => workspace.id === workspaceId && access.canUserAccessWorkspace(workspace, user))) {
  document.body.dataset.openWorkspace = workspaceId;
}
const expectedThread = ${JSON.stringify(threadId)};
const expectedMessage = ${JSON.stringify(messageId)};
const runtime = createDashboardChatNotificationLinkRuntime({
  namedThreads: new Set(), readLocation: () => location, replaceLocation: url => history.replaceState(null, '', url),
  waitForAuth: async () => {}, getUser: () => user, isStaff: candidate => candidate.role === 'coach',
  readChatState: () => ({ isOpen: false, selectedThreadId: '' }),
  fetchChat: async ({ threadId, messageId }) => ({ ok: threadId === expectedThread && messageId === expectedMessage,
    result: { thread: { id: expectedThread }, targetMessageId: expectedMessage } }),
  applyThread: result => {
    document.body.dataset.openChat = result.thread.id;
    document.body.dataset.openMessage = result.targetMessageId;
    return true;
  },
});
await runtime.openFromUrl();
const report = values => fetch('/qa-page-diagnostic', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(values) });
if (${verifyBuiltInWnsPolicy}) void report({ beforeOptInPermission: window.Notification?.permission });
document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  void report({ action: button.id || button.dataset.staffNotificationAction || '', trusted: event.isTrusted });
  if (${verifyBuiltInWnsPolicy} && button.dataset.staffNotificationAction === 'enable') {
    for (const delay of [2000, 7000]) window.setTimeout(() => {
      const status = document.querySelector('[data-staff-notification-status]');
      void report({ afterOptInPermission: window.Notification?.permission, status: status?.textContent?.slice(0, 180) });
    }, delay);
  }
});
const entry = document.querySelector('#staffDesktopNotificationsButton');
entry.addEventListener('click', () => {
  window.setTimeout(() => {
    const status = document.querySelector('[data-staff-notification-status]');
    const button = document.querySelector('[data-staff-notification-action="enable"]');
    void report({ notificationPermission: window.Notification?.permission, status: status?.textContent, disabled: button?.disabled, hidden: button?.hidden });
  }, 1200);
});
const runLocalControl = async () => {
  let workerNotification = false;
  let documentNotification = false;
  let staffOptionsNotification = false;
  try {
    const registration = await navigator.serviceWorker.ready;
    await registration.showNotification(${JSON.stringify(localControlTitle)} + ' worker', { body: 'Synthetic local Edge control.' });
    workerNotification = true;
  } catch (error) { void report({ localWorkerError: error.name }); }
  try {
    const registration = await navigator.serviceWorker.ready;
    const icon = new URL('/assets/football-science-mark.png', location.origin).href;
    const url = new URL('/?workspace=home&chatThread=' + expectedThread + '&message=' + expectedMessage, location.origin).href;
    await registration.showNotification(${JSON.stringify(localControlTitle)} + ' staff-options', {
      body: 'Synthetic local Edge control.',
      tag: ${JSON.stringify(`footballscience-chat-${localControlThread}`)},
      icon,
      badge: icon,
      data: { url, threadId: expectedThread, messageId: expectedMessage },
      renotify: false,
    });
    staffOptionsNotification = true;
  } catch (error) { void report({ localStaffOptionsError: error.name }); }
  try {
    new Notification(${JSON.stringify(localControlTitle)} + ' document', { body: 'Synthetic local Edge control.' });
    documentNotification = true;
  } catch (error) { void report({ localDocumentError: error.name }); }
  void report({ localControl: { workerNotification, documentNotification, staffOptionsNotification } });
};
document.querySelector('#directStaffQA').onclick = runLocalControl;
if (${installedProfile}) {
  const interval = setInterval(async () => {
    if (Notification.permission !== 'granted') return;
    const response = await fetch('/qa-local-control-arm');
    if ((await response.json()).armed) {
      clearInterval(interval);
      await runLocalControl();
    }
  }, 450);
}
void fetch('/qa-observed-view', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
  workspace: document.body.dataset.openWorkspace,
  thread: document.body.dataset.openChat,
  message: document.body.dataset.openMessage,
  standalone: matchMedia('(display-mode: standalone)').matches,
}) });
</script>`;
const assets = new Set([
  '/footballscience-sw.js', '/src/core/sessions-offline-code-worker.js', '/src/modules/chat/chat-push-client.mjs',
  '/src/core/staff-desktop-notifications.mjs', '/assets/football-science-mark.png', '/manifest.webmanifest',
  '/src/modules/chat/chat-notification-link.mjs', '/src/core/workspace-access-runtime-service.mjs',
  '/src/core/workspace-hub-state.mjs', '/src/core/workspace-defaults.mjs',
  '/assets/pwa/icon-192.png', '/assets/pwa/icon-512.png', '/assets/pwa/maskable-512.png', '/assets/pwa/apple-touch-icon-180.png',
]);

function json(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

async function serve(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (observeWorker && (url.pathname === '/footballscience-sw.js' || url.pathname === originalWorkerFile)) {
    res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
    return res.end(url.pathname === originalWorkerFile ? originalWorkerSource : workerObserver);
  }
  if (assets.has(url.pathname)) {
    let data = await readFile(join(root, url.pathname.slice(1)));
    if (installedProfile && url.pathname === '/manifest.webmanifest') {
      data = JSON.stringify({ ...JSON.parse(data), name: installedName, short_name: installedName });
    }
    const contentType = url.pathname.endsWith('.png') ? 'image/png' : url.pathname === '/manifest.webmanifest' ? 'application/manifest+json' : 'text/javascript';
    res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-store' });
    return res.end(data);
  }
  if (url.pathname === '/api/client-config') return json(res, 200, { chatPush: { enabled: true, publicKey: testKey.publicKey } });
  if (url.pathname === '/qa-local-control-arm' && installedProfile) {
    const armed = localControlArmed;
    localControlArmed = false;
    return json(res, 200, { armed });
  }
  if (url.pathname === '/qa-observed-view' && req.method === 'POST') {
    const parts = [];
    for await (const part of req) parts.push(part);
    pageObservations.push(JSON.parse(Buffer.concat(parts).toString()));
    return json(res, 200, { ok: true });
  }
  if (url.pathname === '/qa-page-diagnostic' && req.method === 'POST') {
    const parts = [];
    for await (const part of req) parts.push(part);
    pageDiagnostics.push(JSON.parse(Buffer.concat(parts).toString()));
    return json(res, 200, { ok: true });
  }
  if (observeWorker && url.pathname === '/qa-worker-diagnostic' && req.method === 'POST') {
    const parts = [];
    for await (const part of req) parts.push(part);
    const { kind, phase, error } = JSON.parse(Buffer.concat(parts).toString());
    if (['observer', 'chat', 'idp'].includes(kind) && ['ready', 'push', 'show-called', 'show-resolved', 'show-rejected'].includes(phase)) {
      const errorName = /^[A-Za-z]*Error$/.test(error) ? error : '';
      workerObservations.push({ kind, phase, ...(errorName ? { error: errorName } : {}), at: new Date().toISOString() });
      if (kind !== 'observer') console.log(`Observed Staff worker: ${kind} ${phase}${errorName ? ` ${errorName}` : ''}`);
    }
    return json(res, 200, { ok: true });
  }
  if (url.pathname === '/api/push-subscriptions') {
    if (req.headers.authorization !== 'Bearer isolated-test') return json(res, 401, { ok: false });
    if (req.method === 'GET') return json(res, 200, { ok: true, configured: true, subscriptions: device ? [{
      id: subscriptionId, endpoint_hash: createHash('sha256').update(device.endpoint).digest('hex'),
    }] : [] });
    const parts = [];
    for await (const part of req) parts.push(part);
    const body = JSON.parse(Buffer.concat(parts).toString());
    if (body.action === 'subscribe') {
      const endpoint = new URL(body.subscription.endpoint);
      const supportedHost = endpoint.hostname === 'fcm.googleapis.com' || endpoint.hostname.endsWith('.notify.windows.com');
      if (endpoint.protocol !== 'https:' || !supportedHost) {
        stages.unexpectedProviderHost = endpoint.hostname;
        return json(res, 400, { ok: false, reason: 'Unsupported Edge Web Push provider' });
      }
      device = body.subscription;
      stages.provider = endpoint.hostname;
      console.log(`Browser PushManager registered with ${endpoint.hostname}.`);
      return json(res, 200, { ok: true });
    }
    if (body.action === 'staff-feedback-status') return json(res, 200, { ok: true, enabled: true });
    return json(res, 400, { ok: false });
  }
  if (url.pathname === '/') {
    if (req.headers['sec-fetch-mode'] === 'navigate') navigations.push(url.pathname + url.search);
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    return res.end(pageHtml);
  }
  res.writeHead(404).end();
}

async function sendChat() {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const target = new URL(input);
    assert.equal(target.origin, dbOrigin, 'Staff push attempted a request outside the fixture database.');
    if (init.method !== 'GET') return Response.json([]);
    if (target.pathname.endsWith('/chat_team_memberships')) return Response.json([{ user_id: staffId, role: 'coach', metadata: {} }]);
    if (target.pathname.endsWith('/chat_push_subscriptions')) return Response.json([{
      id: subscriptionId, user_id: staffId, endpoint: device.endpoint, p256dh_key: device.keys.p256dh,
      auth_key: device.keys.auth, metadata: { notificationLevel: 'all' },
    }]);
    throw new Error('Unexpected Staff push fixture table.');
  };
  try {
    return await notifyChatMessageCreated({ id: senderId, firstName: 'Staff QA' }, {
      thread: { id: threadId, type: 'team', organization_id: orgId, team_id: teamId, title: chatBody, metadata: {} },
      message: { id: messageId, created_at: new Date().toISOString() },
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function sendFeedback() {
  const lease = randomUUID();
  return dispatchStaffPlayerFeedback({ sendNotification: sendStaffPlayerFeedbackPush, rpc: async (name, args) => {
    if (name === 'claim_staff_player_feedback_push') return [{ id: deliveryId, lease_token: lease }];
    assert.equal(args.p_delivery_id, deliveryId);
    assert.equal(args.p_lease_token, lease);
    if (name === 'read_staff_player_feedback_push_target') return device;
    if (name === 'finish_staff_player_feedback_push') {
      assert.equal(args.p_outcome, 'sent');
      return true;
    }
    throw new Error('Unexpected Staff feedback dispatch call.');
  } });
}

async function verifyWindowsNotifications(origin, appClosedAt, snapshot = false) {
  try {
    const { stdout } = await execute('python', [
      join(root, 'qa', 'manual', 'windows-staff-notification-evidence.py'), marker, origin, deliveryId,
      '--not-before-ms', String(appClosedAt),
      ...(snapshot ? ['--snapshot'] : []),
    ], { timeout: 75000, windowsHide: true, maxBuffer: 64000 });
    return JSON.parse(stdout);
  } catch (error) {
    if (error.stdout) {
      try { return JSON.parse(error.stdout); } catch {}
    }
    return { error: 'could-not-query-Windows-notification-history' };
  }
}

async function readLocalControlReceipt(notBefore) {
  const { stdout } = await execute('python', [
    join(root, 'qa', 'manual', 'windows-staff-notification-evidence.py'), marker, origin, deliveryId,
    '--not-before-ms', String(notBefore), '--local-title', localControlTitle,
  ], { timeout: 14000, windowsHide: true });
  return JSON.parse(stdout.trim());
}

async function chromeProcesses() {
  const { stdout } = await execute('tasklist.exe', ['/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 15000 });
  assert.match(stdout, /^"[^"]+","\d+",/m, 'Windows did not return a complete process snapshot.');
  const chromeImage = /^"(chrome|chrome_proxy|chrome_crashpad_handler)\.exe","(\d+)",/gim;
  return Array.from(stdout.matchAll(chromeImage), ([, name, pid]) => ({ name: name.toLowerCase(), pid: Number(pid) }));
}

async function sendBothNotifications() {
  stages.chat = await sendChat();
  assert.equal(stages.chat.sent, 1, 'Staff Chat push provider did not accept the test notification.');
  assert.deepEqual(await chromeProcesses(), [], 'Chrome started during the Chat send.');
  stages.feedback = await sendFeedback();
  assert.equal(stages.feedback.sent, 1, 'IDP feedback push provider did not accept the test notification.');
  console.log('Push provider accepted Staff Chat and IDP feedback.');
}

async function installEdgeApp(app, keepAlive) {
  const install = app.getByRole('button', { name: 'Install Staff QA app', exact: true });
  await install.waitFor({ state: 'visible', timeout: 10000 });
  await install.click({ timeout: 5000 });
  const { stdout } = await execute('python', [join(root, 'qa', 'manual', 'windows-staff-edge-notification-click.py'), '--confirm-install'], {
    timeout: 22000, windowsHide: true, maxBuffer: 64000,
  });
  const installProof = JSON.parse(stdout.trim().split(/\r?\n/).at(-1));
  assert.ok(installProof?.clicked, 'Expected confirmation in the native Edge app installation dialog.');
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    for (const candidate of session.pages().filter(page => page !== keepAlive && page.url().startsWith(`${origin}/`))) {
      if (!await candidate.evaluate(() => matchMedia('(display-mode: standalone)').matches).catch(() => false)) continue;
      if (candidate !== app) await app.close();
      stages.install = installProof;
      return candidate;
    }
    await sleep(250);
  }
  throw new Error('Edge installation was confirmed but no standalone Staff browser context appeared.');
}

async function runNativeUi(...keys) {
  const { stdout } = await execute('python', [join(root, 'qa', 'manual', 'windows-staff-edge-notification-click.py'), ...keys], {
    timeout: 40000, windowsHide: true, maxBuffer: 64000,
  });
  return JSON.parse(stdout.trim().split(/\r?\n/).at(-1));
}

async function clickNativeNotification(label) {
  const proof = await runNativeUi(label);
  assert.ok(proof?.clicked, `Expected a native Windows notification click for ${label}`);
  return proof;
}

async function waitForObservation(predicate, timeout = 10000) {
  const deadline = Date.now() + timeout;
  do {
    const result = predicate();
    if (result) return result;
    await sleep(200);
  } while (Date.now() < deadline);
  return null;
}

const edgePolicyKey = 'HKCU\\SOFTWARE\\Policies\\Microsoft\\Edge';
const qaNotificationPolicyKey = 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge\\NotificationsAllowedForUrls';
let installPolicyWritten = false;
let qaNotificationPolicyWritten = false;

async function allowNotificationsForSyntheticOrigin() {
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d{1,5}$/);
  for (const key of [qaNotificationPolicyKey, qaNotificationPolicyKey.replace('HKLM', 'HKCU')]) {
    const existing = await execute('reg.exe', ['query', key], { windowsHide: true }).then(() => true, error => {
      if (error.code === 1 && /unable to find|could not find|not found/i.test(error.stderr)) return false;
      throw error;
    });
    assert.ok(!existing, 'A pre-existing site notification policy must be preserved.');
  }
  await execute('reg.exe', ['add', qaNotificationPolicyKey, '/v', '1', '/t', 'REG_SZ', '/d', origin, '/f'], { windowsHide: true });
  qaNotificationPolicyWritten = true;
  const { stdout } = await execute('reg.exe', ['query', qaNotificationPolicyKey, '/v', '1'], { windowsHide: true });
  assert.ok(stdout.split(/\s+/).includes(origin), 'The exact loopback site notification permission was not written.');
  stages.syntheticOriginAllowed = true;
}

async function installPolicyForSyntheticApp() {
  const key = 'WebAppInstallForceList';
  for (const hive of ['HKCU', 'HKLM']) {
    const existing = await execute('reg.exe', ['query', `${hive}\\SOFTWARE\\Policies\\Microsoft\\Edge`, '/v', key], {
      windowsHide: true,
    }).then(() => true, error => {
      if (error.code === 1 && /unable to find|could not find|not found/i.test(error.stderr)) return false;
      throw error;
    });
    assert.ok(!existing, 'A pre-existing Edge app install policy must be preserved.');
  }
  const list = [{ url: `${origin}/`, default_launch_container: 'window', create_desktop_shortcut: true, custom_name: installedName }];
  await execute('reg.exe', ['add', edgePolicyKey, '/v', key, '/t', 'REG_SZ', '/d', JSON.stringify(list), '/f'], { windowsHide: true });
  installPolicyWritten = true;
}

async function readInstalledAppRegistration() {
  const command = String.raw`
    $programsPath = [Environment]::GetFolderPath('Programs');
    $dirs = @($programsPath, [Environment]::GetFolderPath('Desktop'));
    $links = @(Get-ChildItem -Path $dirs -Filter '*.lnk' -Recurse -ErrorAction SilentlyContinue | Where-Object { $_.BaseName -eq $env:STAFF_QA_APP_NAME });
    $result = @();
    if ($links.Count) {
      $shortcutTool = New-Object -ComObject WScript.Shell;
      $shell = New-Object -ComObject Shell.Application;
    }
    foreach ($link in $links) {
      $spec = $shortcutTool.CreateShortcut($link.FullName);
      if ($spec.Arguments -notmatch '--app-id[= ]([a-p]{32})') { continue; }
      $appId = $Matches[1];
      $dir = $shell.NameSpace($link.DirectoryName);
      $item = $dir.ParseName($link.Name);
      $aumid = $item.ExtendedProperty('System.AppUserModel.ID');
      $activator = $item.ExtendedProperty('System.AppUserModel.ToastActivatorCLSID');
      $known = @();
      if (-not $aumid) {
        $known = @(Get-StartApps | Where-Object { $_.Name -eq $env:STAFF_QA_APP_NAME });
        if ($known.Count -eq 1) { $aumid = $known[0].AppID; }
      }
      $classActivation = $false;
      if ($activator) { $classActivation = Test-Path "Registry::HKEY_CLASSES_ROOT\CLSID\$activator\LocalServer32"; }
      $startMenuLink = $link.FullName.StartsWith($programsPath + '\', [StringComparison]::OrdinalIgnoreCase);
      $result += [pscustomobject]@{ path = $link.FullName; appId = $appId; aumid = [string]$aumid; hasAumid = [bool]$aumid; startMenuLink = $startMenuLink; shortcutActivator = [bool]$activator; classActivation = $classActivation; proxy = [IO.Path]::GetFileName($spec.TargetPath) };
    }
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent();
    $principal = [Security.Principal.WindowsPrincipal]::new($identity);
    [pscustomobject]@{ links = $result; memberOfElevatedAdministrators = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) } | ConvertTo-Json -Compress -Depth 5;
  `;
  const { stdout } = await execute('pwsh.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    windowsHide: true, timeout: 28000, env: { ...process.env, STAFF_QA_APP_NAME: installedName },
  });
  return JSON.parse(stdout.trim().split(/\r?\n/).at(-1));
}

async function readNativeToastSetting(aumid) {
  const command = String.raw`
    try {
      [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType=WindowsRuntime] > $null;
      $notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($env:STAFF_QA_AUMID);
      [pscustomobject]@{ setting = $notifier.Setting.ToString() } | ConvertTo-Json -Compress;
    } catch {
      [pscustomobject]@{ issue = $_.Exception.GetType().Name; hresult = $_.Exception.HResult } | ConvertTo-Json -Compress;
    }
  `;
  try {
    const { stdout } = await execute('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
      windowsHide: true, timeout: 18000, env: { ...process.env, STAFF_QA_AUMID: aumid },
    });
    return JSON.parse(stdout.trim().split(/\r?\n/).at(-1));
  } catch (error) {
    return { issue: error.code || 'native toast setting unavailable' };
  }
}

async function observeNativeHistograms() {
  const debugFile = join(process.env.LOCALAPPDATA, 'Microsoft', 'Edge', 'User Data', 'DevToolsActivePort');
  try {
    const [port, address] = (await readFile(debugFile, 'utf8')).trim().split(/\r?\n/);
    assert.match(port, /^\d{1,5}$/);
    assert.match(address, /^\/devtools\/browser\/[a-f0-9-]+$/);
    debugBrowser = await chromium.connectOverCDP(`ws://127.0.0.1:${port}${address}`, { timeout: 3000 });
    const cdp = await debugBrowser.newBrowserCDPSession();
    const get = async () => {
      const { histograms } = await cdp.send('Browser.getHistograms', { query: 'Notifications.Windows', delta: false });
      return histograms.map(({ name, buckets }) => ({ name, buckets }));
    };
    stages.nativeHistogramsInitial = await get();
    return get;
  } catch (error) {
    stages.nativeHistogramIssue = error.message.split('\n')[0];
    return async () => [];
  }
}

async function probeInstalledEdgeProfile() {
  assert.equal(process.env.GITHUB_ACTIONS, 'true', 'Normal-profile setup is allowed only inside the disposable Windows guest.');
  stages.browserMode = 'Edge ordinary profile pending installed identity';
  if (verifyBuiltInWnsPolicy) await allowNotificationsForSyntheticOrigin();
  await installPolicyForSyntheticApp();
  const edgePath = join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe');
  const firstPage = verifyBuiltInWnsPolicy ? 'edge://policy' : 'about:blank';
  const proc = spawn(edgePath, ['--no-first-run', '--no-default-browser-check', '--force-renderer-accessibility', '--remote-debugging-port=0', firstPage], { stdio: 'ignore' });
  proc.on('error', error => { stages.browserLaunchError = error.code; });
  proc.unref();

  const registrationDeadline = Date.now() + 65000;
  let registration;
  stages.installLookupFailures = [];
  do {
    const lookupStarted = Date.now();
    try {
      registration = await readInstalledAppRegistration();
      if (registration.links.some(link => link.hasAumid && link.startMenuLink)) break;
    } catch (error) {
      stages.installLookupFailures.push({ elapsedMs: Date.now() - lookupStarted, exitCode: error.code, signal: error.signal, killed: error.killed,
        stderr: error.stderr?.trim().slice(-1000) || '' });
      if (stages.installLookupFailures.length === 2) throw error;
    }
    await sleep(700);
  } while (Date.now() < registrationDeadline);
  const link = registration?.links.find(candidate => candidate.hasAumid && candidate.startMenuLink);
  stages.installRegistration = { links: registration?.links.map(({ path, aumid, ...safe }) => safe), memberOfElevatedAdministrators: registration?.memberOfElevatedAdministrators };
  assert.ok(link, 'No native Staff QA shortcut with Windows AppUserModelID was registered by Edge.');
  if (verifyBuiltInWnsPolicy) {
    stages.builtInWnsPolicy = await runNativeUi('--read-edge-wns-policy').catch(() => ({ observed: false }));
    console.log(`Edge policy UI reported ${JSON.stringify(stages.builtInWnsPolicy)}.`);
  }
  await execute('pwsh.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -FilePath $env:STAFF_QA_SHORTCUT'], {
    windowsHide: true, timeout: 10000, env: { ...process.env, STAFF_QA_SHORTCUT: link.path },
  });
  assert.ok(await waitForObservation(() => pageObservations.some(event => event.workspace === 'home' && event.standalone), 20000), 'Registered Edge shortcut did not launch a standalone Staff window.');
  stages.browserMode = 'Edge ordinary profile installed PWA via Windows shortcut';
  if (verifyBuiltInWnsPolicy) {
    stages.beforeOptInPermission = (await waitForObservation(() => pageDiagnostics.find(event => event.beforeOptInPermission), 6000))?.beforeOptInPermission;
    assert.equal(stages.beforeOptInPermission, 'granted', 'Edge did not grant notifications for the isolated loopback address.');
  }
  const getHistograms = await observeNativeHistograms();
  stages.windowsNotificationState = await runNativeUi('--notification-state');
  stages.entryActivation = await runNativeUi('--edge-click', 'Desktop notifications');
  assert.ok(await waitForObservation(() => pageDiagnostics.some(event => event.action === 'staffDesktopNotificationsButton'), 4000),
    'The isolated Staff entry activation never reached the page.');
  stages.optInActivation = await runNativeUi('--edge-click', 'Enable on this device');
  if (!verifyBuiltInWnsPolicy && !await waitForObservation(() => device, 2500)) {
    try { await runNativeUi('--edge-click', 'Allow'); } catch (error) { stages.permissionPromptIssue = error.stdout?.slice(-400); }
  }
  assert.ok(await waitForObservation(() => device, 22000), 'No installed Edge WNS subscription was registered.');
  if (observeWorker) assert.ok(await waitForObservation(() => workerObservations.some(event => event.kind === 'observer' && event.phase === 'ready'), 6000), 'Worker telemetry did not observe activation.');

  stages.windowsStateAtLocalControl = await runNativeUi('--notification-state');
  const localControlStarted = Date.now();
  localControlArmed = true;
  const localOutcome = await waitForObservation(() => pageDiagnostics.find(event => event.localControl), 8000);
  assert.ok(localOutcome, 'The synthetic body-only local controls did not complete.');
  stages.localControl = { attempts: localOutcome.localControl, receipt: await readLocalControlReceipt(localControlStarted) };
  stages.appToastSetting = await readNativeToastSetting(link.aumid);
  stages.nativeHistogramsAfterLocalControl = await getHistograms().catch(() => []);

  const keepAlive = spawn(edgePath, ['--no-first-run', '--no-default-browser-check', '--new-window', 'about:blank'], { stdio: 'ignore' });
  keepAlive.on('error', error => { stages.keepAliveLaunchIssue = error.code; });
  keepAlive.unref();
  await sleep(1250);
  if (!openControl) {
    const closed = await runNativeUi('--close-staff');
    assert.ok(closed.closed && closed.staffWindowCount === 0, 'Expected every Staff window to close in normal Edge.');
    stages.app = closed;
  }
  stages.edgeRegularWindowBeforeSend = await runNativeUi('--edge-regular-state');
  assert.ok(stages.edgeRegularWindowBeforeSend.regularWindows > 0, 'Independent blank Edge browser window must stay open.');
  assert.ok(openControl ? stages.edgeRegularWindowBeforeSend.staffWindows > 0 : stages.edgeRegularWindowBeforeSend.staffWindows === 0,
    'Installed Staff Windows state did not match the selected test cell.');
  stages.windowsStateAtRemote = await runNativeUi('--notification-state');
  const beforeDelivery = Date.now();
  pageObservations.length = 0;
  assert.deepEqual(await chromeProcesses(), [], 'Chrome started before the installed Edge push test.');
  await sendBothNotifications();
  stages.nativeEvidence = await verifyWindowsNotifications(origin, beforeDelivery);
  stages.edgeRegularWindowAtObservation = await runNativeUi('--edge-regular-state');
  if (!openControl) assert.equal(pageObservations.length, 0, 'A Staff window reopened before the Windows native click.');
  stages.nativeHistogramsAfterRemote = await getHistograms().catch(() => []);
  if (openControl) {
    assert.ok(stages.nativeEvidence.chat && stages.nativeEvidence.idpFeedback, 'Open Staff control did not produce both real Windows toasts.');
    return;
  }
  stages.clicks = {};
  for (const { name, label, path, isView } of [
    { name: 'chat', label: chatBody, path: `/?workspace=home&chatThread=${threadId}&message=${messageId}`, isView: event => event.workspace === 'home' && event.thread === threadId && event.message === messageId },
    { name: 'idp', label: feedbackBody, path: '/?workspace=idp', isView: event => event.workspace === 'idp' },
  ]) {
    navigations.length = 0;
    pageObservations.length = 0;
    try {
      const click = await clickNativeNotification(label);
      const target = await waitForObservation(() => navigations.includes(path) && pageObservations.find(isView));
      stages.clicks[name] = { click, openedProperView: Boolean(target), standalone: target?.standalone };
      await runNativeUi('--close-staff');
    } catch (error) {
      stages.clicks[name] = { clicked: false, diagnostic: error.stdout?.trim().slice(-1000) || error.stderr?.trim().slice(-1000) || error.message.split('\n')[0] };
    }
  }
  stages.chromeProcessCount = (await chromeProcesses()).length;
  assert.equal(stages.chromeProcessCount, 0);
  assert.ok(stages.clicks.chat.openedProperView && stages.clicks.idp.openedProperView, 'Windows native click and Staff destination proof did not pass for both notifications.');
}

async function waitForClickDestination(path, expectedAttributes) {
  const target = new URL(path, origin);
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    if (navigations.includes(path)) {
      for (const page of session.pages()) {
        const url = new URL(page.url());
        if (url.origin !== target.origin || url.searchParams.get('workspace') !== target.searchParams.get('workspace')) continue;
        const valid = await page.evaluate(attributes => Object.entries(attributes).every(([name, value]) => document.body?.dataset[name] === value), expectedAttributes).catch(() => false);
        if (valid) return { navigation: path, activated: expectedAttributes };
      }
    }
    await sleep(250);
  }
  throw new Error(`No matching Staff destination after native click. Loopback navigations: ${JSON.stringify(navigations)}`);
}

const server = createServer((req, res) => {
  serve(req, res).catch(() => { res.writeHead(500).end(); });
});
const profile = await mkdtemp(join(tmpdir(), 'fs-staff-notification-profile-'));
let origin;
try {
  if (observeWorker) {
    const { stdout } = await execute('git', ['cat-file', 'blob', 'HEAD:footballscience-sw.js'], { encoding: 'buffer' });
    originalWorkerSource = stdout;
    stages.workerSourceSha256 = createHash('sha256').update(originalWorkerSource).digest('hex');
  }
  await new Promise((resolveBinding, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolveBinding);
  });
  origin = `http://127.0.0.1:${server.address().port}`;
  assert.deepEqual(await chromeProcesses(), [], 'Expected Chrome and Chrome helpers to be absent in the isolated runner.');
  if (installedProfile) {
    await probeInstalledEdgeProfile();
  } else {
  const preferences = { profile: { content_settings: { exceptions: { notifications: { [`${origin},*`]: { setting: 1 } } } } } };
  await mkdir(join(profile, 'Default'));
  await writeFile(join(profile, 'Default', 'Preferences'), JSON.stringify(preferences));
  session = await chromium.launchPersistentContext(profile, {
    channel: 'msedge', headless: false,
    ignoreDefaultArgs: ['--disable-background-networking'], timeout: 30000,
  });
  const keepAlive = session.pages()[0] || await session.newPage();
  const keepAliveCdp = await session.newCDPSession(keepAlive);
  const keepAliveWindow = (await keepAliveCdp.send('Browser.getWindowForTarget')).windowId;
  stages.browser = (await keepAliveCdp.send('Browser.getVersion')).product;
  stages.edgeBackgroundEvents = [];
  keepAliveCdp.on('BackgroundService.backgroundServiceEventReceived', ({ backgroundServiceEvent: event }) => {
    if ((event.storageKey || event.origin || '').startsWith(`${origin}/`)) {
      stages.edgeBackgroundEvents.push({ service: event.service, event: event.eventName });
    }
  });
  for (const service of ['pushMessaging', 'notifications']) {
    await keepAliveCdp.send('BackgroundService.startObserving', { service }).catch(() => {});
    await keepAliveCdp.send('BackgroundService.setRecording', { service, shouldRecord: true }).catch(() => {});
  }
  const separateWindow = session.waitForEvent('page', { timeout: 10000 });
  await keepAliveCdp.send('Target.createTarget', { url: `${origin}/`, newWindow: true });
  let app = await separateWindow;
  try {
    app = await installEdgeApp(app, keepAlive);
    stages.browserMode = 'installed Edge PWA';
  } catch (error) {
    stages.pwaInstallIssue = error.message.split('\n')[0];
    if (error.stdout) stages.pwaInstallDiagnostic = error.stdout.slice(-1500);
  }
  assert.equal(await app.evaluate(() => Notification.permission), 'granted', 'The test permission must be present in Edge.');
  const appCdp = await session.newCDPSession(app);
  const appWindow = (await appCdp.send('Browser.getWindowForTarget')).windowId;
  assert.notEqual(appWindow, keepAliveWindow, 'The app needs its own window.');
  await app.getByRole('button', { name: 'Desktop notifications', exact: true }).click({ timeout: 15000 });
  await app.getByRole('button', { name: 'Enable on this device', exact: true }).click({ timeout: 15000 });
  const status = app.getByRole('status');
  await expect(status).toHaveText('Enabled on this device.', { timeout: 45000 });
  assert.ok(device, 'Real PushManager subscription did not complete.');
  const feedbackButton = app.getByRole('button', { name: 'Player feedback' });
  await expect(feedbackButton).toHaveAttribute('aria-pressed', 'true');
  const getAppPages = () => session.pages().filter(page => page.url().startsWith(`${origin}/`));
  if (!openControl) {
    await Promise.all(getAppPages().map(page => page.close()));
    assert.ok(app.isClosed() && !keepAlive.isClosed() && getAppPages().length === 0);
  }
  const beforeDelivery = Date.now();
  stages.app = { windowId: appWindow, keepAliveWindow, appPages: getAppPages().length, beforeDelivery: new Date(beforeDelivery).toISOString() };
  console.log(`Staff pages before send: ${getAppPages().length}; browser mode: ${stages.browserMode}`);
  assert.deepEqual(await chromeProcesses(), [], 'Chrome started before the Edge push test.');
  await sendBothNotifications();
  await waitForObservation(() => stages.edgeBackgroundEvents.filter(event => event.event === 'Notification displayed').length === 2, 12000);
  await sleep(750);
  stages.nativeEvidence = await verifyWindowsNotifications(origin, beforeDelivery, true);
  assert.deepEqual(await chromeProcesses(), [], 'Chrome started before the Edge native receipt observation.');
  stages.chromeProcessCount = 0;
  stages.app.appPagesAtEvidence = getAppPages().length;
  if (openControl) {
    assert.ok(stages.app.appPagesAtEvidence > 0, 'The control requires an opened Staff view.');
    await Promise.all(getAppPages().map(page => page.close()));
  } else {
    assert.equal(stages.app.appPagesAtEvidence, 0, 'A Staff app page reopened before both native notifications arrived.');
  }
  console.log(`Windows history Chat: ${stages.nativeEvidence.chat}; IDP: ${stages.nativeEvidence.idpFeedback}; Staff pages: ${stages.app.appPagesAtEvidence}; Chrome processes: 0.`);
  stages.clicks = {};
  for (const { name, label, path, view } of [
    { name: 'chat', label: chatBody, path: `/?workspace=home&chatThread=${threadId}&message=${messageId}`, view: { openWorkspace: 'home', openChat: threadId, openMessage: messageId } },
    { name: 'idp', label: feedbackBody, path: '/?workspace=idp', view: { openWorkspace: 'idp' } },
  ]) {
    navigations.length = 0;
    try {
      const click = await clickNativeNotification(label);
      stages.clicks[name] = { click, ...await waitForClickDestination(path, view) };
      assert.deepEqual(await chromeProcesses(), [], 'Chrome launched instead of Edge following an OS notification.');
    } catch (error) {
      stages.clicks[name] = { error: error.stdout?.trim().slice(-1000) || error.stderr?.trim().slice(-1000) || error.message.split('\n')[0] };
    } finally {
      await Promise.all(getAppPages().map(page => page.close()));
      assert.equal(getAppPages().length, 0);
    }
  }
  assert.ok(stages.clicks.chat.activated && stages.clicks.idp.activated, 'Windows native click and Staff destination proof did not pass for both notifications.');
  }
} catch (error) {
  // For a failed native probe preserve only the verifier's explicit JSON, never Chrome profile data.
  if (error.stdout) stages.clickDiagnostic = error.stdout.slice(-2000);
  if (error.stderr) stages.childError = error.stderr.trim().slice(-1700);
  stages.error = error.message.split('\n')[0];
  console.error(`Windows Staff notification probe failed: ${stages.error}`);
  process.exitCode = 1;
} finally {
  if (installedProfile) stages.pageDiagnostics = pageDiagnostics.slice(-16);
  if (observeWorker) stages.workerObservations = workerObservations;
  if (qaNotificationPolicyWritten) {
    stages.syntheticOriginPolicyRemoved = await execute('reg.exe', ['delete', qaNotificationPolicyKey, '/f'], { windowsHide: true }).then(() => true, () => false);
    if (!stages.syntheticOriginPolicyRemoved) process.exitCode = 1;
  }
  if (installPolicyWritten) {
    stages.policyRemoved = await execute('reg.exe', ['delete', edgePolicyKey, '/v', 'WebAppInstallForceList', '/f'], { windowsHide: true }).then(() => true, () => false);
  }
  await writeFile(output, `${JSON.stringify(stages, null, 2)}\n`);
  console.log(JSON.stringify(stages));
  if (session) {
    const worker = session.serviceWorkers().find(candidate => candidate.url().startsWith(`${origin}/`));
    await worker?.evaluate(async () => (await self.registration.pushManager.getSubscription())?.unsubscribe()).catch(() => false);
    await session.close();
  }
  if (debugBrowser) await debugBrowser.close().catch(() => {});
  await new Promise(resolveClose => server.close(resolveClose));
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 }).catch(() => {});
}
