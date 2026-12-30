const { createHash, createHmac, randomBytes, createCipheriv, createDecipheriv, randomInt } = require("node:crypto");
const { setTimeout: wait } = require("node:timers/promises");
const { readConfig, buildSupabaseKeyHeaders } = require("./supabase-admin.js");

const recoveryPage = "https://footballscience.xyz/?recovery=code";
const ok = { status: 200, data: { ok: true } };
const fail = (status, reason) => ({ status, data: { ok: false, reason } });
const invalid = fail(400, "That code is incorrect or expired.");
const expired = fail(410, "Request a new code to continue.");
const limited = fail(429, "Too many attempts. Please try again later.");
const unavailable = fail(503, "Password reset is temporarily unavailable. Try again.");
const digest = key => createHash("sha256").update(key).digest("hex");

function cleanEmail(value) {
  if (typeof value !== "string" || value.length > 254) return "";
  const email = value.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

// The browser holds a random, short-lived capability only in memory. The DB
// can atomically consume its digest, but cannot decrypt the session alone.
function seal(key, id, access) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(id));
  const encrypted = Buffer.concat([cipher.update(access, "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString("base64url");
}

function unseal(key, id, value) {
  const bytes = Buffer.from(value, "base64url");
  const cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(id));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString("utf8");
}

function transport(req) {
  const { url, anonKey, serviceRoleKey } = readConfig();
  if (!url || !anonKey || !serviceRoleKey) throw Error("Missing auth configuration.");
  const ip = (req.headers?.["x-vercel-forwarded-for"] || req.headers?.["x-forwarded-for"] ||
    req.socket?.remoteAddress || "unknown").split(",")[0].trim().slice(0, 80);
  const network = createHmac("sha256", serviceRoleKey).update("recovery:" + ip).digest("hex");

  async function state(action, params) {
    const result = await fetch(url + "/rest/v1/rpc/staff_password_recovery", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
      headers: buildSupabaseKeyHeaders(serviceRoleKey, { contentType: "application/json" }),
      body: JSON.stringify({ p_action: action, p_network: network, ...params }),
    });
    if (!result.ok) throw Error("Recovery state unavailable.");
    const row = await result.json();
    if (!["invalid", "blocked", "limited", "ok"].includes(row?.status) ||
        (row.status === "ok" && !row.user_id)) throw Error("Unknown recovery state.");
    return row;
  }

  function auth(path, body, token) {
    const headers = buildSupabaseKeyHeaders(anonKey, { contentType: "application/json" });
    if (token) headers.Authorization = "Bearer " + token;
    return fetch(url + "/auth/v1/" + path, {
      method: path === "user" ? "PUT" : "POST", headers, redirect: "error",
      body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
    });
  }
  return { state, auth };
}

async function issueCode(api, email, expectedId) {
  const start = Date.now();
  const account = await api.state("request", { p_address: email, p_user: expectedId || null });
  if (account.status === "blocked") return limited;
  let result = account.status === "limited" ? limited : fail(409, "Check the saved email and account status.");
  if (account.status === "ok" && (!expectedId || account.user_id === expectedId)) {
    try {
      const sent = await api.auth("recover?redirect_to=" + encodeURIComponent(recoveryPage), { email });
      result = sent.ok ? ok : sent.status === 429 ? limited : unavailable;
    } catch {
      result = unavailable;
    }
    if (result === unavailable) console.warn("staff.recovery.mail_unavailable");
  }
  // A scoped administrator has already loaded this account. Anonymous
  // requests must not distinguish unknown, paused or player-only identities.
  if (expectedId) return result;
  await wait(Math.max(0, 1700 + randomInt(300) - (Date.now() - start)));
  return ok;
}

async function verifyCode(api, email, code) {
  if (typeof code !== "string" || !/^[0-9]{8}$/.test(code)) return invalid;
  const account = await api.state("verify", { p_address: email });
  if (["blocked", "limited"].includes(account.status)) return limited;
  if (account.status !== "ok") return invalid;
  const checked = await api.auth("verify", { type: "recovery", email, token: code });
  if (!checked.ok) return checked.status >= 500 ? unavailable : checked.status === 429 ? limited : invalid;
  const { user, access_token: access } = await checked.json();
  if (!access || user?.id !== account.user_id || cleanEmail(user?.email) !== email) return invalid;
  const key = randomBytes(32);
  const row = await api.state("issue", {
    p_user: user.id, p_address: email, p_ticket: digest(key), p_session: seal(key, user.id, access),
  });
  if (row.status !== "ok" || row.user_id !== user.id) return invalid;
  return { status: 200, data: { ok: true, ticket: key.toString("base64url") } };
}

async function complete(api, ticket, password) {
  if (typeof ticket !== "string" || !/^[\w-]{43}$/.test(ticket)) return expired;
  if (typeof password !== "string" || Array.from(password).length < 12 || Buffer.byteLength(password, "utf8") > 72 ||
      password !== password.trim()) return fail(422, "Use 12–72 characters without outer spaces.");
  const key = Buffer.from(ticket, "base64url");
  if (key.toString("base64url") !== ticket) return expired;
  const row = await api.state("consume", { p_ticket: digest(key) });
  if (row.status === "blocked") return limited;
  if (row.status !== "ok" || !row.session) return expired;
  const access = unseal(key, row.user_id, row.session);
  // Use only the verified user's own session so password policy, MFA and
  // revocations are enforced by the auth service. Never create a browser login.
  const saved = await api.auth("user", { password }, access);
  if (!saved.ok) {
    if ([401, 403].includes(saved.status)) return expired;
    return saved.status >= 500 ? unavailable : fail(409, "Request another code and choose a different password.");
  }
  const updated = await saved.json();
  if ((updated?.user || updated)?.id !== row.user_id) return unavailable;
  try {
    const revoked = await api.auth("logout?scope=global", {}, access);
    if (!revoked.ok && revoked.status !== 401) console.warn("staff.recovery.logout_unconfirmed");
  } catch {
    console.warn("staff.recovery.logout_unconfirmed");
  }
  return ok;
}

async function recover(req, body, target) {
  const api = transport(req);
  if (target) {
    const email = cleanEmail(target.email);
    if (!email || email !== cleanEmail(body.expectedEmail) || target.status !== "active") {
      return fail(409, "Check the saved email and account status.");
    }
    return issueCode(api, email, target.id);
  }
  if (body.action === "complete") return complete(api, body.ticket, body.password);
  const email = cleanEmail(body.email);
  if (!email) return fail(400, "Enter a valid Staff email address.");
  if (body.action === "request") return issueCode(api, email);
  if (body.action === "verify") return verifyCode(api, email, body.code);
  return fail(400, "Unknown request.");
}

module.exports = { recover, unavailable };
