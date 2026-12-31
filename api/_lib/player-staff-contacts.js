const { readConfig } = require("./supabase-admin.js");
const { isUuid } = require("./leaderboard-contract.js");
const { callCheckinRpc } = require("./performance-checkins.js");

const maxBytes = 1024 * 1024; // Matches the Staff profile upload limit.
const image = /^avatar-(?:migrated-)?\d{10,16}-[a-z0-9]{1,12}\.(?:jpg|jpeg|png|webp)(?:\?v=\d{10,16})?$/;

function imageType(buffer) {
  const signature = buffer.subarray(0, 12).toString("hex");
  if (signature.startsWith("ffd8ff")) return "jpeg";
  if (signature.startsWith("89504e470d0a1a0a")) return "png";
  if (signature.startsWith("52494646") && signature.endsWith("57454250")) return "webp";
}

// Metadata is editable. Only load a file belonging to this verified Staff ID
// from our own public bucket. Do not forward credentials or expose its URL.
async function portrait({ userId, photoUrl }, { origin, get, signal }) {
  if (typeof userId !== "string" || userId.length !== 36 || !isUuid(userId) ||
      typeof photoUrl !== "string" || !origin?.startsWith("https://")) return;
  const prefix = origin.replace(/\/$/, "") + "/storage/v1/object/public/footballscience-profile-images/users/" + userId + "/";
  if (!photoUrl.startsWith(prefix) || !image.test(photoUrl.slice(prefix.length))) return;
  try {
    const response = await get(photoUrl, { signal, redirect: "error", credentials: "omit" });
    if (response.status !== 200 || Number(response.headers.get("content-length")) > maxBytes) {
      await response.body?.cancel();
      return;
    }
    const parts = [];
    let bytes = 0;
    for await (const chunk of response.body) {
      bytes += chunk.length;
      if (bytes > maxBytes) return;
      parts.push(chunk);
    }
    const buffer = Buffer.concat(parts);
    const type = imageType(buffer);
    if (type && response.headers.get("content-type")?.split(";")[0] === "image/" + type) {
      return "data:image/" + type + ";base64," + buffer.toString("base64");
    }
  } catch {
    // Initials remain available if Storage is slow or a photo was removed.
  }
}

// Only enrich already-authorized, projected responses. No roster, sender ID,
// storage path or editable profile field other than the image leaves the server.
async function attachPlayerStaff(view, area, binding, {
  rpc = callCheckinRpc, get = fetch, origin = readConfig().url,
} = {}) {
  const nutrition = area === "nutrition";
  const sharing = view.developmentSharing;
  const goals = sharing?.goals?.filter(g => g.isLeadership && g.leadershipCoach) || [];
  if (!nutrition && !sharing?.coach && !goals.length) return;
  if (nutrition && !view.plan && !view.messages?.length && !view.days?.some(d => d.meals?.length)) return;
  const signal = AbortSignal.timeout(1800);
  try {
    const contacts = await rpc("read_player_staff_contacts", { ...binding, p_area: area }, { signal });
    const options = { origin, get, signal };
    if (nutrition) {
      const staff = contacts?.nutrition;
      const name = staff?.name;
      if (typeof name !== "string" || !name.trim() || name.length > 128 || name.includes("@") || !isUuid(staff.userId)) return;
      const photoUrl = await portrait(staff, options);
      view.nutritionist = { name: name.trim(), ...(photoUrl && { photoUrl }) };
      return;
    }
    const lead = contacts?.leadership;
    const [focusPhoto, leadPhoto] = await Promise.all([
      sharing.coach && sharing.coach.name === contacts?.idp?.name && portrait(contacts.idp, options),
      lead && goals.some(g => g.leadershipCoach.name === lead.name) && portrait(lead, options),
    ]);
    if (focusPhoto) sharing.coach.photoUrl = focusPhoto;
    // Share the same portrait once, even across a full season of challenges.
    if (leadPhoto) sharing.leadershipCoach = { name: lead.name, photoUrl: leadPhoto };
  } catch {
    // An unavailable contact must never block check-ins, plans or messages.
  }
}

module.exports = { attachPlayerStaff };
