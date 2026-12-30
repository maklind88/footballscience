const {
  getCurrentActor,
  parseJsonBody,
  sendCorsHeaders,
  sendJson,
} = require("./_lib/supabase-admin.js");
const { guardApiRequest } = require("./_lib/platform-security.js");
const {
  readChatPushSubscriptionStatus,
  revokeChatPushSubscription,
  scheduleDeviceTest,
  sendChatPushTest,
  upsertChatPushSubscription,
} = require("./_lib/chat-push-notifications.js");
const {
  getStaffPlayerFeedbackOptIn,
  setStaffPlayerFeedbackOptIn,
} = require("./_lib/staff-player-feedback-notifications.js");
const { staffReminderPreference } = require("./_lib/staff-reminder-push.js");

function actionFromBody(body = {}) {
  return String(body.action || body.intent || "").trim().toLowerCase();
}

module.exports = async (req, res) => {
  sendCorsHeaders(res);

  if (req.method === "OPTIONS") {
    res.statusCode = 200;
    res.end();
    return;
  }

  const actor = await getCurrentActor(req.headers?.authorization || req.headers?.Authorization);
  if (!actor) {
    return sendJson(res, 401, { ok: false, reason: "You must be signed in." });
  }

  const security = guardApiRequest(req, res, {
    route: "/api/push-subscriptions",
    moduleId: "chat",
    actor,
  });
  if (!security.ok) {
    return;
  }

  try {
    if (req.method === "GET") {
      const result = await readChatPushSubscriptionStatus(actor);
      return sendJson(res, result.ok ? 200 : result.status || 400, {
        ...result,
        staffReminders: true,
        delayedDeviceTest: true,
        schema: "footballscience-chat-push-subscriptions-v1",
      });
    }

    if (req.method === "DELETE") {
      const body = await parseJsonBody(req).catch(() => ({}));
      const result = await revokeChatPushSubscription(actor, body);
      return sendJson(res, result.ok ? 200 : result.status || 400, {
        ...result,
        schema: "footballscience-chat-push-subscriptions-v1",
      });
    }

    if (req.method !== "POST") {
      return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    }

    const body = await parseJsonBody(req);
    const action = actionFromBody(body);
    if (action === "test-device-delayed") {
      const { waitUntil } = require("@vercel/functions");
      const result = await scheduleDeviceTest(actor, body, { waitUntil });
      return sendJson(res, result.status, result);
    }
    if (action === "staff-reminders-status" || action === "staff-reminders-opt-in") {
      const result = await staffReminderPreference(actor, body, action === "staff-reminders-status" ? null : body.enabled);
      return sendJson(res, result.ok ? 200 : result.status, result);
    }
    if (action === "staff-feedback-status" || action === "staff-feedback-opt-in") {
      const result = action === "staff-feedback-status" ? await getStaffPlayerFeedbackOptIn(actor, body)
        : await setStaffPlayerFeedbackOptIn(actor, body);
      return sendJson(res, result.ok ? 200 : result.status, result);
    }
    const result = action === "test" || action === "test-device"
      ? await sendChatPushTest(actor, body, { deviceOnly: action === "test-device" })
      : action === "unsubscribe" || action === "revoke"
        ? await revokeChatPushSubscription(actor, body)
        : await upsertChatPushSubscription(actor, body, req);

    return sendJson(res, result.ok ? 200 : result.status || 400, {
      ...result,
      schema: "footballscience-chat-push-subscriptions-v1",
    });
  } catch (error) {
    if (error?.code === "BODY_TOO_LARGE") {
      return sendJson(res, 413, { ok: false, reason: error.message || "Request body is too large." });
    }
    return sendJson(res, 500, { ok: false, reason: error?.message || "Push subscription API failed." });
  }
};
