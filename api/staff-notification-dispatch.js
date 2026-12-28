const { timingSafeEqual } = require("node:crypto");
const { guardApiRequest } = require("./_lib/platform-security.js");
const { sendJson } = require("./_lib/supabase-admin.js");
const { isChatPushConfigured, sendStaffPlayerFeedbackPush } = require("./_lib/chat-push-notifications.js");
const { dispatchStaffPlayerFeedback } = require("./_lib/staff-player-feedback-notifications.js");
const { dispatchStaffReminders } = require("./_lib/staff-reminder-push.js");

function authorized(req, env) {
  const secret = String(env.CRON_SECRET || "").trim();
  if (!secret || env.VERCEL_ENV !== "production") return false;
  const actual = Buffer.from(String(req.headers?.authorization || req.headers?.Authorization || ""));
  const expected = Buffer.from(`Bearer ${secret}`);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function createStaffNotificationDispatch({ env = process.env, dispatch = dispatchStaffPlayerFeedback,
  reminders = dispatchStaffReminders, configured = isChatPushConfigured } = {}) {
  return async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "GET") return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
    if (!authorized(req, env)) return sendJson(res, 401, { ok: false, reason: "Scheduled Staff dispatch authorization is required." });
    const security = guardApiRequest(req, res, {
      route: "/api/staff-notification-dispatch", moduleId: "chat", actor: { id: "staff-notification-cron", role: "admin" },
    });
    if (!security.ok) return;
    try {
      if (!configured()) return sendJson(res, 503, { ok: false, reason: "Staff push is unavailable." });
      const transport = { sendNotification: sendStaffPlayerFeedbackPush };
      const [feedback, updates] = await Promise.allSettled([dispatch(transport), reminders(transport)]);
      if (feedback.status === "rejected" || updates.status === "rejected") throw new Error("Staff dispatch unavailable");
      if (Object.values(updates.value).some(n => n > 0)) console.info("[staff-reminders]", updates.value);
      return sendJson(res, 200, { ok: true, ...feedback.value, reminders: updates.value });
    } catch {
      return sendJson(res, 503, { ok: false, reason: "Staff push dispatch is unavailable." });
    }
  };
}

module.exports = createStaffNotificationDispatch();
module.exports.createStaffNotificationDispatch = createStaffNotificationDispatch;
