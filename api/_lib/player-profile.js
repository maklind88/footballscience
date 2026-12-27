const { projectActuals } = require("./performance-gps-actuals.js");
const { projectIdpPlayerSharing } = require("./idp-player-sharing.js");

const text = (value, limit) => typeof value === "string" ? value.trim().slice(0, limit) : "";

function httpsPhotoUrl(value, limit) {
  if (typeof value !== "string") return "";
  const url = value.trim();
  if (url.length > limit || !/^https:\/\//i.test(url) || /[\s\u0000-\u001f\u007f]/.test(url)) return "";
  try {
    const { username, password, hostname, pathname } = new URL(url);
    // FS Player clients also consume this projection outside the staff web app.
    if (hostname === "images.nccourage.com" && /\/players\/Roster%20Graphics\//i.test(pathname)) return "";
    return username || password ? "" : url;
  } catch {
    return "";
  }
}

function squadPhotoUrl(value) {
  if (typeof value !== "string") return "";
  const url = value.trim();
  // Squad uploads use canvas data URLs capped at 900,000 characters.
  if (url.length > 900_000) return "";
  if (!/^data:/i.test(url)) return httpsPhotoUrl(url, 1800);
  const image = /^data:image\/(jpeg|jpg|png|webp);base64,([a-z0-9+/]+={0,2})$/i.exec(url);
  if (!image || image[2].length % 4 !== 0) return "";
  const signature = Buffer.from(image[2].slice(0, 16), "base64").toString("hex");
  switch (image[1].toLowerCase()) {
    case "jpeg":
    case "jpg":
      return signature.startsWith("ffd8ff") ? url : "";
    case "png":
      return signature.startsWith("89504e470d0a1a0a") ? url : "";
    case "webp":
      return signature.startsWith("52494646") && signature.slice(16) === "57454250" ? url : "";
    default:
      return "";
  }
}

function projectPlayerProfile(actor, player) {
  const firstName = text(actor.firstName, 80);
  const lastName = text(actor.lastName, 80);
  const accountName = [firstName, lastName].filter(Boolean).join(" ");
  return {
    id: actor.id,
    firstName,
    lastName,
    name: accountName && accountName !== "New User" ? accountName : text(player?.name, 160) || accountName,
    email: text(actor.email, 254),
    imageUrl: httpsPhotoUrl(actor.profileImageUrl, 1000) || squadPhotoUrl(player?.photoUrl),
    team: player ? "North Carolina Courage" : "",
  };
}

function projectPlayerModules(data, playerId, activities) {
  if (data?.playerId !== playerId || !Array.isArray(data.gps)) return null;
  const focus = text(data.development?.focus, 180);
  const nextStep = text(data.development?.nextStep, 800);
  const development = focus && nextStep ? {
    focus, nextStep, feedback: text(data.development.feedback, 1200),
    publishedAt: text(data.development.publishedAt, 40),
  } : null;
  const gps = projectActuals(data.gps, [playerId], activities.keys()).flatMap(({ activityId, metrics }) => {
    const { date, title } = activities.get(activityId);
    const values = Object.fromEntries(["distance", "hsr", "maxSpeed"]
      .filter((key) => Object.hasOwn(metrics, key)).map((key) => [key, metrics[key]]));
    return Object.keys(values).length ? [{
      activityId, date, title: text(title, 160) || "Activity", ...values,
    }] : [];
  }).sort((a, b) => b.date.localeCompare(a.date));
  if (!Object.hasOwn(data, "developmentSharing")) return { development, gps };
  const developmentSharing = projectIdpPlayerSharing(data.developmentSharing);
  // A cached client must not fall back to an old text-only plan after Staff
  // have started controlling the player's focus through structured sharing.
  return { development: developmentSharing.useLegacyFocus ? development : null, gps, developmentSharing };
}

module.exports = { projectPlayerProfile, projectPlayerModules };
