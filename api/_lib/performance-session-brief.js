const { callCheckinRpc } = require("./performance-checkins.js");
const owners = new Set(["performance", "head-coach", "assistant-coach"]);
const editors = new Set(["admin", "club-admin", "team-admin", "performance"]);

async function sessionBrief({ scope, sources, params, body, write, reply, fail, rpc = callCheckinRpc }) {
  const receipt = params.get("view") === "coach-receipt";
  const publish = write && !receipt;
  const role = scope.actor.role;
  if ((receipt && (!write || role !== "coach")) ||
      (publish && (!scope.canEdit || !editors.has(role))) ||
      (!editors.has(role) && role !== "coach")) return fail(403, "Briefing access denied.");
  const keys = ["week", "activityId", "date", "revision", ...(publish ? ["owner","message"] : [])];
  if (write ? params.size !== 1 || !body || Object.keys(body).length !== keys.length ||
      !keys.every(key => Object.hasOwn(body,key)) || !Number.isSafeInteger(body.revision) ||
      body.revision < Number(receipt) || body.revision > 2147483646 :
      params.size !== 4 || !["view","week","activityId","date"].every(k => params.getAll(k).length === 1)) {
    return fail(400, "Invalid briefing request.");
  }
  const { activityId, date } = write ? body : Object.fromEntries(params);
  const event = sources.activities.find(item => item.id === activityId && item.date === date);
  if (!event) return fail(409, "This session changed. Reload Schedule.");
  if (publish && (!owners.has(body.owner) || typeof body.message !== "string" || !body.message.trim() ||
      body.message.length > 400 || /[\x00-\x09\x0b-\x1f]/.test(body.message))) return fail(400, "Choose a lead and write a short message.");
  const result = await rpc("performance_session_brief", {
    p_actor: scope.actor.id, p_org: scope.organizationId, p_team: scope.teamId,
    p_activity: activityId, p_date: date, p_action: receipt ? "ack" : publish ? "publish" : "read",
    p_expected: write ? body.revision : null, p_owner: publish ? body.owner : null, p_message: publish ? body.message.trim() : null,
  });
  if (!result) return fail(403, "Briefing access denied.");
  if (result.conflict) return fail(409, "The briefing changed. Refresh before continuing.");
  if (!Number.isSafeInteger(result.revision)) return fail(503, "Briefing unavailable.");
  return reply(200, { ok:true, activityId, date, brief:{ ...result,
    canPublish: result.canPublish === true && scope.canEdit && editors.has(role),
    canAck: result.canAck === true && role === "coach",
  } });
}
module.exports = { sessionBrief };
