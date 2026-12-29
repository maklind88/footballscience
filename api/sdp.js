const { guardStaffWorkspace } = require("./_lib/staff-workspace-guard.js");
const { getCurrentActor, parseJsonBody, sendCorsHeaders, sendJson } = require("./_lib/supabase-admin.js");
const { guardApiRequest, enforceApiPermission } = require("./_lib/platform-security.js");
const { attachmentFields, fail, readSnapshot, signEvidence, validId, writeSnapshot } = require("./_lib/sdp-database.js");

const policy = { route: "/api/sdp", moduleId: "sdp" };
const maxBytes = 192 * 1024;

async function requestData(req) {
  if (req.method === "GET") {
    const params = new URL(req.url, "https://footballscience.local").searchParams;
    if (params.getAll("teamId").length > 1) fail(400, "Choose one team.");
    const teamId = params.get("teamId") || null;
    if (teamId && !validId(teamId)) fail(400, "Choose a valid team.");
    return { teamId, staffId: null, reminders: params.get("reminders") === "1" };
  }
  const body = req.body && typeof req.body === "object" ? req.body : await parseJsonBody(req, { maxBytes });
  if (Buffer.byteLength(JSON.stringify(body)) > maxBytes) fail(413);
  const { teamId, command, version } = body || {};
  if (!validId(teamId) || typeof command?.type !== "string") fail(400, "Choose a valid team and action.");
  const staffId = command.type === "library" ? null : body.staffId;
  if (command.type !== "library" && !validId(staffId)) fail(400, "Choose an active staff member.");
  return { teamId, staffId, version, command };
}

function snapshotView(snapshot) {
  const { teamId, actorId, admin, staff, library } = snapshot;
  const plans = {};
  const privateNotes = {};
  const visible = staff.filter(row => row.canManage === true || row.id === actorId);
  for (const row of visible) {
    const doc = snapshot.plans[row.id];
    if (!doc) continue;
    if (row.canManage !== true) {
      plans[row.id] = { sharedFeedback: doc.sharedFeedback || "" };
      continue;
    }
    plans[row.id] = {
      profile: {}, sharedFeedback: "", areas: [], experiments: [], meetings: [], observations: [], commitments: [], history: [], ...doc,
    };
    privateNotes[row.id] = snapshot.privateNotes[row.id] || { version: 0, notes: [] };
  }
  return {
    teamId, actorId, admin, staff: visible, plans, privateNotes,
    library: { departments: [], roles: [], competencies: [], templates: [], ...library },
  };
}

async function executeCommand(input, state, services) {
  const { staffId, command, version } = input;
  const { admin, library, teamId, actorId } = state;
  const staff = state.staff.find(row => row.id === staffId);
  const plan = state.plans[staffId];
  if (["assign", "library", "deleteMeeting"].includes(command.type) && !admin) fail(403);
  if (command.type === "deleteMeeting" && !validId(command.id)) fail(400, "Choose a saved conversation.");
  if (command.type !== "library" && (!staff?.canManage || !plan)) fail(403);
  if (command.type === "assign" && staffId === command.managerId) fail(400, "Choose a different manager.");
  if (command.type === "upload" || command.type === "download") {
    return (services.signEvidence || signEvidence)(teamId, staffId, command, plan);
  }
  if (command.type === "prepare") {
    const suggest = services.suggest || require("./_lib/sdp-guidance.js").suggest;
    const { meetingId, templateId, areaId } = command;
    if (areaId && !plan.areas.some(a => a.id === areaId && !a.archivedAt)) fail(400, "Choose an active focus for this person.");
    if (meetingId && !plan.meetings.some(item => item.id === meetingId)) fail(400, "Choose a meeting for this person.");
    return suggest({ plan, library, staff, teamId, command: { type: "prepare", meetingId, templateId, areaId } });
  }
  if (command.attachment) {
    if (command.type !== "observation") fail(400, "Attach evidence to an observation.");
    command.attachment = attachmentFields(command.attachment);
  }
  if (command.type === "meeting" && command.bookingId) {
    const reserved = state.privateNotes[staffId]?.notes?.some(n => n.kind === "preparation" && !n.meetingId &&
      n.bookingId === command.bookingId && n.templateId === command.templateId && n.areaId === (command.areaId || ""));
    if (!reserved || !validId(command.bookingId)) fail(400, "Reopen the preparation for this meeting.");
  }
  if (command.type === "private" && command.kind === "leadershipFocus" && staffId !== actorId) fail(403);
  if (command.type === "private" && command.meetingId &&
      !plan.meetings.some(item => item.id === command.meetingId)) fail(400, "Choose a meeting for this person.");
  const current = command.type === "library" ? library
    : command.type === "private" ? state.privateNotes[staffId] : plan;
  if (!Number.isSafeInteger(version) || current.version !== version) fail(409);
  const { applyCommand } = await import("../src/modules/sdp/domain.mjs");
  const document = applyCommand({
    document: current, command, actorId, library, now: new Date().toISOString(), staffIds: state.staff.map(row => row.id),
  });
  await (services.writeSnapshot || writeSnapshot)({ actorId, teamId, staffId, command, version, document });
  if (command.type === "private") {
    const { id, createdAt, bookingId } = document.notes.at(-1);
    return { noteId: id, createdAt, bookingId };
  }
  return {};
}

function createSdpHandler(services = {}) {
  return async (req, res) => {
    sendCorsHeaders(res);
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method === "OPTIONS") {
      res.statusCode = 200;
      return res.end();
    }
    try {
      const actor = await (services.getCurrentActor || getCurrentActor)(req.headers?.authorization || req.headers?.Authorization);
      if (!guardApiRequest(req, res, { ...policy, actor, enforcePermission: false, requireAuth: true }).ok) return;
      if (actor.playerOnly || actor.status !== "active" || !validId(actor.id)) fail(403);
      const input = await requestData(req);
      if (!await guardStaffWorkspace(req, res, actor, "sdp", { readAccess: services.readAccess })) return;
      // The More grant comes only from the authenticated platform owner's app metadata and server configuration.
      if (input.command?.type === "deleteMeeting" &&
          (actor.canPreviewWorkspaces !== true || actor.appMetadataRole !== "admin")) fail(403);
      // sdp_read binds this authenticated ID to the active canonical team and role in one snapshot.
      const snapshot = await (services.readSnapshot || readSnapshot)(actor.id, input.teamId, input.staffId);
      const scopedActor = { id: actor.id, role: snapshot.actorRole };
      if (!enforceApiPermission(req, res, { ...policy, actor: scopedActor, enforcePermission: true }).ok) return;
      const state = snapshotView(snapshot);
      if (input.reminders) {
        const { selectStaff } = await import("../src/modules/sdp/selectors.mjs");
        const { dueSoon } = await import("../src/modules/sdp/reminders.mjs");
        return sendJson(res, 200, { ok: true, actorId: actor.id,
          dueSoon: dueSoon(selectStaff(state, new Date().toISOString().slice(0, 10))) });
      }
      const result = input.command ? await executeCommand(input, state, services) : state;
      return sendJson(res, 200, { ...result, ok: true });
    } catch (error) {
      const status = error?.code === "BODY_TOO_LARGE" ? 413 : error?.status;
      const messages = {
        400: error.message || "Check the details and try again.",
        403: "You do not have access to this development record.",
        409: error.message || "This record has changed. Refresh before saving again.",
        413: "This entry is too large.",
      };
      if (Object.hasOwn(messages, status)) return sendJson(res, status, { ok: false, reason: messages[status] });
      return sendJson(res, 503, { ok: false, reason: "Staff Development is unavailable. Please try again." });
    }
  };
}

module.exports = createSdpHandler();
module.exports.createSdpHandler = createSdpHandler;
