const { randomUUID } = require("node:crypto");
const { day, mediaScope } = require("./presentation-access.js");
const { parseJsonBody, sendJson } = require("./supabase-admin.js");
const storage = require("./presentation-media-storage.js");

const freshId = () => "shared-v1-" + randomUUID();
const fields = {
  upload: ["kind", "mime", "size"],
  verify: ["mediaId", "kind", "mime", "size"],
  copy: ["mediaId", "targetDate"],
};

function validFields(action, body) {
  const allowed = fields[action];
  return body && typeof body === "object" && !Array.isArray(body) &&
    Object.keys(body).length === allowed.length && allowed.every(name => Object.hasOwn(body, name));
}

function reference(deck, mediaId) {
  const file = (item, kind) => ({ mediaId, kind, mime: item.mediaMimeType, size: item.mediaSize });
  for (const slide of Array.isArray(deck.infoSlides) ? deck.infoSlides : []) {
    if (slide?.mediaId === mediaId) return file(slide, slide.mediaKind);
  }
  for (const boxes of Object.values(deck.textBoxes || {})) {
    if (!Array.isArray(boxes)) continue;
    const box = boxes.find(item => item?.mediaId === mediaId && !item.playerId);
    if (box) return file(box, box.kind);
  }
  return null;
}

// This route never handles a file body, storage path, team selector or ACL
// from the browser. Central state keeps stable IDs, not signed capabilities.
async function servePresentationMedia(req, res, actor, params, { databaseEnabled, readStateObject }) {
  const fail = (status, reason) => sendJson(res, status, { ok: false, reason });
  const ok = data => sendJson(res, 200, { ok: true, ...data });
  const unavailable = "Presentation media is unavailable. Try again.";
  const denied = "You do not have access to this presentation.";
  const action = params.get("presentationMedia");
  const write = action !== "read";
  const date = params.get("date");
  const type = params.get("meetingType");
  if (!day(date) || !["team", "technical"].includes(type) ||
      (write ? params.size !== 3 || !Object.hasOwn(fields, action) :
        params.size !== 4 || !storage.validId(params.get("mediaId")))) {
    return fail(400, "Check the presentation and file.");
  }
  if (req.method !== (write ? "POST" : "GET")) return fail(405, "Method not allowed.");
  if (!databaseEnabled) return fail(503, unavailable);
  try {
    let body;
    if (write) {
      if (!/^application\/json(?:;|$)/i.test(req.headers?.["content-type"] || "")) return fail(415, "Expected JSON.");
      if (Number(req.headers?.["content-length"]) > 1024) return fail(413, "Request too large.");
      body = req.body ?? await parseJsonBody(req, { maxBytes: 1024 });
      if (!validFields(action, body) || (action !== "upload" && !storage.validId(body.mediaId))) {
        return fail(400, "Check the file.");
      }
      if (action === "copy") {
        if (typeof body.targetDate !== "string" || !day(body.targetDate) || body.targetDate === date)
          return fail(400, "Choose another presentation date.");
      } else {
        if (body.size > storage.maxSize) return fail(413, "Choose a file up to 50 MB.");
        if (!storage.validFile(body)) return fail(400, "Choose a supported image or video.");
      }
    }
    const targetDate = body?.targetDate;
    const scope = await mediaScope(actor, { date, type, targetDate, write }, readStateObject);
    if (!scope) return fail(403, denied);
    if (action === "upload") {
      await storage.checkUploadBucket(body);
      const mediaId = freshId();
      return ok({ mediaId, url: await storage.sign(scope, mediaId, true) });
    }
    const mediaId = write ? body.mediaId : params.get("mediaId");
    const file = action === "verify" ? body : reference(scope.deck, mediaId);
    if (!file || !storage.validFile(file)) return fail(404, "File not found in this presentation.");
    if (!await storage.verify(scope, file)) return fail(422, "The file could not be verified. Upload it again.");
    if (action === "verify") return ok({});
    if (action === "copy") {
      await storage.checkUploadBucket(file);
      const nextId = freshId();
      await storage.copy(scope, mediaId, targetDate, nextId);
      return ok({ mediaId: nextId });
    }
    return ok({ url: await storage.sign(scope, mediaId), kind: file.kind, expiresIn: storage.expiresIn });
  } catch (error) {
    if (error?.code === "BODY_TOO_LARGE") return fail(413, "Request too large.");
    return fail(503, unavailable);
  }
}

module.exports = { servePresentationMedia };
