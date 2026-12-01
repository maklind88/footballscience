import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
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
const marker = randomUUID().slice(0, 12);
const chatBody = `Synthetic Desktop push check ${marker}`;
const feedbackBody = 'New player feedback is available.';
const testKey = webPush.generateVAPIDKeys();
const dbOrigin = 'https://staff-push-fixture.example.test';
const args = process.argv.slice(2);
const fullyExited = args.includes('--fully-exited');
const output = resolve(args.find(arg => !arg.startsWith('--')) || join(tmpdir(), 'fs-windows-staff-notification-result.json'));
const stages = { isolated: true, browserMode: 'Chrome app window', marker, os: process.platform, architecture: process.arch };
const execute = promisify(execFile);
let device;
let session;

// These values are used only by this isolated process and can never reach a real database.
Object.assign(process.env, {
  SUPABASE_URL: dbOrigin,
  SUPABASE_SECRET_KEY: 'synthetic-local-fixture',
  CHAT_PUSH_VAPID_PUBLIC_KEY: testKey.publicKey,
  CHAT_PUSH_VAPID_PRIVATE_KEY: testKey.privateKey,
  CHAT_PUSH_VAPID_SUBJECT: 'mailto:staff-qa@footballscience.xyz',
});

const pageHtml = `<!DOCTYPE html><meta charset="utf-8"><title>Staff Desktop QA · isolated</title>
<button id="profileMenuButton">Account</button><button id="staffDesktopNotificationsButton">Desktop notifications</button>
<script type="module">
import { createChatPushClient } from '/src/modules/chat/chat-push-client.mjs';
import { bindStaffDesktopNotifications } from '/src/core/staff-desktop-notifications.mjs';
const userId = ${JSON.stringify(staffId)};
const push = createChatPushClient({win:window, getAuthStore:()=>({getAccessToken:async()=>"isolated-test",getCurrentUser:()=>({id:userId})})});
bindStaffDesktopNotifications({documentRef:document,win:window,push,getStaffUserId:()=>userId,closeAccountMenu(){},getChatLevel:()=>"all"});
</script>`;
const assets = new Set([
  '/footballscience-sw.js', '/src/core/sessions-offline-code-worker.js', '/src/modules/chat/chat-push-client.mjs',
  '/src/core/staff-desktop-notifications.mjs', '/assets/football-science-mark.png',
]);

function json(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

async function serve(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (assets.has(url.pathname)) {
    const data = await readFile(join(root, url.pathname.slice(1)));
    res.writeHead(200, { 'Content-Type': url.pathname.endsWith('.png') ? 'image/png' : 'text/javascript', 'Cache-Control': 'no-store' });
    return res.end(data);
  }
  if (url.pathname === '/api/client-config') return json(res, 200, { chatPush: { enabled: true, publicKey: testKey.publicKey } });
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
      assert.equal(endpoint.origin, 'https://fcm.googleapis.com', 'Expected a real Chrome FCM subscription.');
      device = body.subscription;
      stages.provider = endpoint.hostname;
      console.log(`Browser PushManager registered with ${endpoint.hostname}.`);
      return json(res, 200, { ok: true });
    }
    if (body.action === 'staff-feedback-status') return json(res, 200, { ok: true, enabled: true });
    return json(res, 400, { ok: false });
  }
  if (url.pathname === '/') {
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
      thread: { id: threadId, type: 'team', organization_id: orgId, team_id: teamId, title: chatBody, metadata: { legacyThreadId: 'team' } },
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

async function confirmChromeNotifications(origin) {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    const worker = session.serviceWorkers().find(candidate => candidate.url().startsWith(`${origin}/`));
    const notifications = worker ? await worker.evaluate(async () => (
      await self.registration.getNotifications()
    ).map(({ title, body, tag }) => ({ title, body, tag }))).catch(() => []) : [];
    const chat = notifications.find(n => n.title === 'New message from Staff QA' && n.body === chatBody && n.tag === `footballscience-chat-${threadId}`);
    const feedback = notifications.find(n => n.title === 'Football Science' && n.body === feedbackBody && n.tag === `footballscience-staff-feedback-${deliveryId}`);
    stages.browserNotifications = { chat: Boolean(chat), feedback: Boolean(feedback) };
    if (chat && feedback) return;
    await sleep(400);
  }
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

async function chromeProcesses() {
  const command = 'ConvertTo-Json -Compress -InputObject @(Get-Process -Name chrome,chrome_proxy,notification_helper,chrome_crashpad_handler -ErrorAction SilentlyContinue | Select-Object ProcessName,Id)';
  const { stdout } = await execute('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    windowsHide: true, timeout: 5000,
  });
  const processes = JSON.parse(stdout);
  assert.ok(Array.isArray(processes), 'Windows did not return a complete process snapshot.');
  return processes;
}

async function sendBothNotifications() {
  stages.chat = await sendChat();
  assert.equal(stages.chat.sent, 1, 'Staff Chat push provider did not accept the test notification.');
  if (fullyExited) assert.deepEqual(await chromeProcesses(), [], 'Chrome started during the Chat send.');
  stages.feedback = await sendFeedback();
  assert.equal(stages.feedback.sent, 1, 'IDP feedback push provider did not accept the test notification.');
  console.log('Push provider accepted Staff Chat and IDP feedback.');
}

function launchChrome(profile, appUrl) {
  return chromium.launchPersistentContext(profile, {
    channel: 'chrome', headless: false,
    args: appUrl ? [`--app=${appUrl}`] : [],
    ignoreDefaultArgs: ['--disable-background-networking'],
    timeout: 30000,
  });
}

async function probeWhileChromeIsExited(origin, profile) {
  const running = await chromeProcesses();
  assert.ok(running.some(process => process.ProcessName === 'chrome'), 'Chrome process monitor did not detect the running browser.');
  await session.close();
  session = null;
  assert.deepEqual(await chromeProcesses(), [], 'Chrome or a Chrome helper remained after browser exit.');
  const exitedAt = Date.now();
  console.log('Windows process snapshot confirms Chrome and its helpers have exited.');
  const beforeSend = await verifyWindowsNotifications(origin, exitedAt, true);
  assert.ok(beforeSend.source && !beforeSend.chat && !beforeSend.idpFeedback, 'Windows notification baseline unavailable.');
  await sendBothNotifications();
  const acceptedAt = Date.now();
  let processChecks = 0;
  do {
    assert.deepEqual(await chromeProcesses(), [], 'Chrome restarted during the closed-browser observation.');
    processChecks++;
    await sleep(2000);
  } while (Date.now() - acceptedAt < 60000);
  const beforeRelaunch = await verifyWindowsNotifications(origin, exitedAt, true);
  assert.ok(beforeRelaunch.source, 'Windows notification history could not be read before relaunch.');
  assert.deepEqual(await chromeProcesses(), [], 'Chrome started before the final closed-browser snapshot.');
  const relaunchAt = Date.now();
  stages.fullyExited = { exitedAt: new Date(exitedAt).toISOString(), acceptedAt: new Date(acceptedAt).toISOString(),
    relaunchAt: new Date(relaunchAt).toISOString(), observationMs: relaunchAt - acceptedAt, processChecks, beforeRelaunch };
  console.log('Windows notification evidence while Chrome was exited:', JSON.stringify(stages.fullyExited));

  session = await launchChrome(profile);
  const [nativeEvidence] = await Promise.all([
    verifyWindowsNotifications(origin, relaunchAt), confirmChromeNotifications(origin),
  ]);
  assert.equal(session.pages().filter(page => page.url().startsWith(`${origin}/`)).length, 0, 'Staff app reopened during the restart control.');
  stages.afterRelaunch = nativeEvidence;
  assert.ok(nativeEvidence.source, 'Windows notification history could not be read after relaunch.');
}

const server = createServer((req, res) => {
  serve(req, res).catch(() => { res.writeHead(500).end(); });
});
const profile = await mkdtemp(join(tmpdir(), 'fs-staff-notification-profile-'));
let origin;
try {
  await new Promise((resolveBinding, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolveBinding);
  });
  origin = `http://127.0.0.1:${server.address().port}`;
  if (fullyExited) {
    const preferences = { profile: { content_settings: { exceptions: { notifications: { [`${origin},*`]: { setting: 1 } } } } } };
    await mkdir(join(profile, 'Default'));
    await writeFile(join(profile, 'Default', 'Preferences'), JSON.stringify(preferences));
  }
  session = await launchChrome(profile, `${origin}/`);
  if (!fullyExited) await session.grantPermissions(['notifications'], { origin });
  const app = session.pages().find(page => page.url().startsWith(`${origin}/`)) || await session.waitForEvent('page', {
    predicate: page => page.url().startsWith(`${origin}/`), timeout: 20000,
  });
  const appCdp = await session.newCDPSession(app);
  if (fullyExited) assert.equal(await app.evaluate(() => Notification.permission), 'granted', 'The test permission must persist across Chrome restarts.');
  const appWindow = (await appCdp.send('Browser.getWindowForTarget')).windowId;
  stages.browser = (await appCdp.send('Browser.getVersion')).product;
  const keepAliveOpened = session.waitForEvent('page', { timeout: 10000 });
  await appCdp.send('Target.createTarget', { url: 'about:blank', newWindow: true });
  const keepAlive = await keepAliveOpened;
  const keepAliveCdp = await session.newCDPSession(keepAlive);
  const keepAliveWindow = (await keepAliveCdp.send('Browser.getWindowForTarget')).windowId;
  assert.notEqual(appWindow, keepAliveWindow, 'The app needs its own window.');
  stages.chromeBackgroundEvents = [];
  keepAliveCdp.on('BackgroundService.backgroundServiceEventReceived', ({ backgroundServiceEvent: event }) => {
    if ((event.storageKey || event.origin || '').startsWith(`${origin}/`)) {
      stages.chromeBackgroundEvents.push({ service: event.service, event: event.eventName });
    }
  });
  for (const service of ['pushMessaging', 'notifications']) {
    await keepAliveCdp.send('BackgroundService.startObserving', { service });
    await keepAliveCdp.send('BackgroundService.setRecording', { service, shouldRecord: true });
  }
  await app.getByRole('button', { name: 'Desktop notifications', exact: true }).click({ timeout: 15000 });
  await app.getByRole('button', { name: 'Enable on this device', exact: true }).click({ timeout: 15000 });
  const status = app.getByRole('status');
  await expect(status).toHaveText('Enabled on this device.', { timeout: 45000 });
  assert.ok(device, 'Real PushManager subscription did not complete.');
  const feedbackButton = app.getByRole('button', { name: 'Player feedback' });
  await expect(feedbackButton).toHaveAttribute('aria-pressed', 'true');
  await app.close();

  const getAppPages = () => session.pages().filter(page => page.url().startsWith(`${origin}/`));
  assert.ok(app.isClosed() && !keepAlive.isClosed() && getAppPages().length === 0);
  const appClosedAt = Date.now();
  stages.appClosed = { windowId: appWindow, keepAliveWindow, appPages: 0, beforeDelivery: new Date(appClosedAt).toISOString() };
  console.log('QA app window closed before sending both pushes.');
  if (fullyExited) {
    await probeWhileChromeIsExited(origin, profile);
  } else {
    await sendBothNotifications();
    assert.equal(getAppPages().length, 0, 'An app page reopened during push delivery.');
    const [nativeEvidence] = await Promise.all([
      verifyWindowsNotifications(origin, appClosedAt), confirmChromeNotifications(origin),
    ]);
    stages.nativeEvidence = nativeEvidence;
    assert.ok(stages.nativeEvidence.chat && stages.nativeEvidence.idpFeedback, 'Windows notification history must contain both test events.');
    assert.equal(getAppPages().length, 0, 'An app page reopened before Windows notification evidence was captured.');
    stages.appClosed.appPagesAtEvidence = 0;
  }
} catch (error) {
  // For a failed native probe preserve only the verifier's explicit JSON, never Chrome profile data.
  if (error.stdout) {
    try { stages.nativeEvidence = JSON.parse(error.stdout); } catch {}
  }
  stages.error = error.message.split('\n')[0];
  console.error(`Windows Staff notification probe failed: ${stages.error}`);
  process.exitCode = 1;
} finally {
  await writeFile(output, `${JSON.stringify(stages, null, 2)}\n`);
  console.log(JSON.stringify(stages));
  if (session) {
    const worker = session.serviceWorkers().find(candidate => candidate.url().startsWith(`${origin}/`));
    await worker?.evaluate(async () => (await self.registration.pushManager.getSubscription())?.unsubscribe()).catch(() => false);
    await session.close();
  }
  await new Promise(resolveClose => server.close(resolveClose));
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 }).catch(() => {});
}
