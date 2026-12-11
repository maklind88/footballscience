const { readConfig, buildSupabaseKeyHeaders } = require("./supabase-admin.js");
const { randomUUID } = require("node:crypto");

const bucket = "footballscience-sdp-evidence";
const formats = new Map([
  ["application/pdf", /\.pdf$/i],
  ["image/jpeg", /\.jpe?g$/i],
  ["image/png", /\.png$/i],
  ["image/webp", /\.webp$/i],
  ["video/mp4", /\.mp4$/i],
  ["video/quicktime", /\.mov$/i],
  ["video/webm", /\.webm$/i],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", /\.docx$/i],
]);

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function validId(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);
}

async function post(path, body) {
  const { url, serviceRoleKey } = readConfig();
  if (!url || !serviceRoleKey) fail(503);
  const response = await fetch(url + path, {
    method: "POST", headers: buildSupabaseKeyHeaders(serviceRoleKey, { contentType: "application/json" }),
    body: JSON.stringify(body), signal: AbortSignal.timeout(10000), redirect: "error",
  });
  const result = await response.json();
  if (!response.ok) {
    // Never forward database details or field values to the client or request logs.
    if (result?.code === "42501") fail(403);
    if (["23505", "40001"].includes(result?.code)) fail(409);
    if (result?.code === "22023") fail(400, body?.p_action === "assign"
      ? "A manager cannot report to themselves, directly or indirectly."
      : "Check the details and upload the attachment again.");
    fail(503);
  }
  return result;
}

function attachmentFields(input) {
  const { id, mime, size, name } = input;
  if (!validId(id) || !Number.isSafeInteger(size) || size <= 0 || size > 52428800 ||
      typeof name !== "string" || name.length > 200 || /[\x00-\x1f\x7f/\\]/.test(name) ||
      !formats.get(mime)?.test(name.trim())) {
    fail(400, "Choose a PDF, DOCX, JPEG, PNG, WebP, MP4, MOV or WebM file up to 50 MB.");
  }
  return { id, name: name.trim(), mime, size };
}

async function signEvidence(teamId, staffId, command, plan) {
  const upload = command.type === "upload";
  const id = upload ? randomUUID() : command.id;
  if (!validId(teamId) || !validId(staffId) || !validId(id)) fail(400, "Choose a valid attachment.");
  if (!upload && !plan.observations.some(item => item.attachment?.id === id)) fail(403);
  const attachment = upload ? attachmentFields({ ...command, id }) : null;
  const path = "/" + bucket + "/" + teamId + "/" + staffId + "/" + id;
  const action = upload ? "/object/upload/sign" : "/object/sign";
  const signed = await post("/storage/v1" + action + path, upload ? {} : { expiresIn: 60 });
  const raw = signed?.signedURL || signed?.signedUrl || signed?.url;
  if (typeof raw !== "string") fail(503);
  const origin = new URL(readConfig().url).origin;
  const url = new URL(raw.startsWith("/object/") ? "/storage/v1" + raw : raw, origin);
  if (url.origin !== origin || url.protocol !== "https:" || url.pathname !== "/storage/v1" + action + path ||
      !url.searchParams.get("token")) fail(503);
  if (!upload) url.searchParams.set("download", plan.observations.find(item => item.attachment?.id === id).attachment.name);
  return upload ? { url: url.href, attachment } : { url: url.href };
}

async function readSnapshot(actorId, teamId, staffId) {
  const state = await post("/rest/v1/rpc/sdp_read", { p_actor: actorId, p_team: teamId, p_staff: staffId });
  if (state?.actorId !== actorId || !validId(state?.teamId) || (teamId && state.teamId !== teamId)) fail(403);
  return state;
}

async function writeSnapshot({ actorId, teamId, staffId, command, version, document }) {
  const next = await post("/rest/v1/rpc/sdp_write", {
    p_actor: actorId, p_team: teamId, p_staff: staffId, p_action: command.type,
    p_version: version, p_document: document, p_attachment: command.attachment || null,
  });
  if (next !== version + 1) fail(503);
}

module.exports = { attachmentFields, fail, readSnapshot, signEvidence, validId, writeSnapshot };
