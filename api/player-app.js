const { guardApiRequest } = require("./_lib/platform-security.js");
const { sendJson } = require("./_lib/supabase-admin.js");
const { createInvitationRegistrationHandler, createInvitationActivationHandler } =
  require("../apps/player/server/invitation.cjs");

const { listPlayerVideos, openPlayerVideo } = require("../apps/player/server/video.cjs");
const { recordPlayerVideoViewed } = require("../apps/player/server/video-viewed.cjs");
const idpPitch = require("../apps/player/server/idp-pitch.cjs");
const rpeReminders = require("../apps/player/server/rpe-reminders.cjs");
const oura = require("../apps/player/server/oura-pilot.cjs");

const route = "/api/player-app";
const operations = new Map([
  ["session", { methods: ["POST"], handler: require("../apps/player/server/session.cjs") }],
  ["session-relay", { methods: ["POST"], handler: require("../apps/player/server/session-relay.cjs") }],
  ["account-request", { methods: ["POST"], handler: require("../apps/player/server/account-request.cjs") }],
  ["account-registration", { methods: ["POST"], handler: require("../apps/player/server/registration.cjs") }],
  ["account-invite", { methods: ["POST"], handler: createInvitationRegistrationHandler() }],
  ["account-invite-activation", { methods: ["POST"], handler: createInvitationActivationHandler() }],
  ["account-setup", { methods: ["PATCH"], handler: require("../apps/player/server/account-setup.cjs") }],
  ["checkins", { methods: ["GET", "POST"], handler: require("../apps/player/server/checkins.cjs") }],
  ["rpe-reminder-status", { methods: ["POST"], handler: rpeReminders.status }],
  ["wellness-reminder-status", { methods: ["POST"], handler: require("../apps/player/server/wellness-reminders.cjs").status }],
  ["rpe-reminder-dispatch", { methods: ["GET"], handler: rpeReminders.dispatch }],
  ["gps-latest", { methods: ["GET"], handler: require("../apps/player/server/gps-latest.cjs") }],
  ["phone-sleep", { methods: ["GET", "POST"], handler: require("../apps/player/server/phone-sleep.cjs") }],
  ["oura-pilot", { methods: ["GET"], handler: oura.pilot, logLifecycle: false }],
  ["oura-background", { methods: ["GET"], handler: oura.background, logLifecycle: false }],
  ["oura-staff", { methods: ["GET"], handler: oura.staff, logLifecycle: false }],
  ["wellness", { methods: ["GET", "POST"], handler: require("../apps/player/server/wellness.cjs") }],
  ["position-focus", { methods: ["GET"], handler: require("../apps/player/server/position-focus.cjs") }],
  ["medical-participation", { methods: ["GET"], handler: require("../apps/player/server/medical-participation.cjs") }],
  ["rehab", { methods: ["GET", "POST"], handler: require("./_lib/medical-rehab.cjs").player, logLifecycle: false }],
  ["nutrition", { methods: ["GET", "POST"], handler: require("../apps/player/server/nutrition.cjs"), logLifecycle: false }],
  ["nutrition-notification-status", { methods: ["POST"], handler: require("../apps/player/server/nutrition-notification-status.cjs").status, logLifecycle: false }],
  ["lift", { methods: ["GET", "POST"], handler: require("./_lib/performance-lift.cjs").player, logLifecycle: false }],
  ["idp-feedback", { methods: ["GET", "POST"], handler: require("../apps/player/server/idp-feedback.cjs") }],
  ["archive", { methods: ["GET"], handler: require("../apps/player/server/archive.cjs") }],
  ["idp-goal-attempts", { methods: ["GET", "POST"], handler: require("../apps/player/server/idp-goal-attempts.cjs") }],
  ["idp-goal-seen", { methods: ["POST"], handler: require("../apps/player/server/idp-goal-seen.cjs") }],
  ["idp-exercise-seen", { methods: ["POST"], handler: require("../apps/player/server/idp-exercise-seen.cjs") }],
  ["idp-observation-seen", { methods: ["POST"], handler: require("../apps/player/server/idp-observation-seen.cjs") }],
  ["idp-pitch", { methods: ["GET"], handler: idpPitch }],
  ["idp-pitch-links", { methods: ["GET"], handler: idpPitch.listIdpPitchLinks }],
  ["videos", { methods: ["GET"], handler: listPlayerVideos }],
  ["video-playback", { methods: ["GET"], handler: openPlayerVideo }],
  ["video-viewed", { methods: ["POST"], handler: recordPlayerVideoViewed }],
  ["video-notification-status", { methods: ["POST"], handler: require("../apps/player/server/video-notification-status.cjs").status }],
  ["development-notification-status", { methods: ["POST"], handler: require("../apps/player/server/development-notification-status.cjs").status }],
  ["account", { methods: ["PATCH"], handler: require("../apps/player/server/account.cjs") }],
  ["photo", { methods: ["POST"], handler: require("../apps/player/server/photo.cjs") }],
]);

module.exports = async function playerApp(req, res) {
  res.setHeader("X-Football-Science-Player-Api", "1");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Referrer-Policy", "no-referrer");

  const params = new URL(req.url, "http://localhost").searchParams;
  const operation = params.get("operation");
  const endpoint = operations.get(operation);
  if (!endpoint) return sendJson(res, 404, { ok: false, reason: "Player operation not found." });

  if (!endpoint.methods.includes(req.method)) {
    res.setHeader("Allow", endpoint.methods.join(", "));
    return sendJson(res, 405, { ok: false, reason: "Method not allowed." });
  }
  if (!guardApiRequest(req, res, { route, logLifecycle: endpoint.logLifecycle }).ok) return;

  const allowedParams = operation === "checkins" ? ["operation", "view", "week"]
    : ["lift", "rehab", "nutrition"].includes(operation) && req.method === "GET" ? ["operation", "week"]
    : operation === "archive" ? ["operation", "offset"]
    : operation === "idp-feedback" && req.method === "GET" ? ["operation", "clipId", "sharedAt", "goalId"]
    : operation === "videos" && params.get("library") === "1" ? ["operation", "library", "id"]
    : operation === "video-playback" ? ["operation", "id"] : ["operation"];
  const keys = [...params.keys()];
  if (keys.some((key) => !allowedParams.includes(key)) || keys.length !== new Set(keys).size ||
      (params.has("view") && params.get("view") !== "profile")) {
    return sendJson(res, 400, { ok: false, reason: "Invalid player request parameters." });
  }

  if (req.method !== "GET") {
    const type = String(req.headers?.["content-type"] || "").split(";", 1)[0].trim().toLowerCase();
    if (type !== "application/json") {
      return sendJson(res, 415, { ok: false, reason: "Send the request as JSON." });
    }
  }

  // Keep the original request stream and validated query for the player handler.
  return endpoint.handler(req, res);
};
