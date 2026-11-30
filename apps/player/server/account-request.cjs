const { parseJsonBody, sendJson } = require("../../../api/_lib/supabase-admin.js");
const { callPlayerRequestRpc } = require("../../../api/_lib/player-account-requests.js");
const { playerRoute } = require("./player-access.cjs");

function requestFields(body) {
  if (!body || Object.keys(body).length !== 3) return null;
  const firstName = typeof body.firstName === "string" ? body.firstName.trim() : "";
  const lastName = typeof body.lastName === "string" ? body.lastName.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!firstName || !lastName || firstName.length > 80 || lastName.length > 80 ||
      /\p{Cc}/u.test(firstName + lastName) || email.length > 180 ||
      /\p{Cc}/u.test(email) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return { p_first_name: firstName, p_last_name: lastName, p_email: email };
}

function createAccountRequestHandler({ config, rpc = callPlayerRequestRpc } = {}) {
  return playerRoute(["POST"], async (req, res, target) => {
    const fields = requestFields(await parseJsonBody(req, { maxBytes: 2048 }));
    if (!fields) return sendJson(res, 400, { ok: false, reason: "Enter your first name, last name and email." });
    if (await rpc(target, "submit_player_account_request", fields) !== true) {
      return sendJson(res, 503, { ok: false, reason: "Account requests are temporarily unavailable. Try again." });
    }
    return sendJson(res, 202, { ok: true });
  }, { config });
}

module.exports = createAccountRequestHandler();
module.exports.createAccountRequestHandler = createAccountRequestHandler;
module.exports.requestFields = requestFields;
