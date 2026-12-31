import assert from "node:assert/strict";
import test from "node:test";
import contacts from "../api/_lib/player-staff-contacts.js";

const { attachPlayerStaff } = contacts;
const origin = "https://staff.example.test";
const binding = { p_user_id: "f87dbdf4-5ad3-4c72-adf7-3ea107a768aa", p_player_id: "test" };
const staff = (name, userId) => ({
  name, userId, photoUrl: origin + "/storage/v1/object/public/footballscience-profile-images/users/" +
    userId + "/avatar-migrated-1234567890123-abc123.webp?v=1234567890123",
});
const idp = staff("Focus Coach", "f876bdf4-5ad3-4c72-adf7-3ea107a768aa");
const leadership = staff("Leadership Coach", "f876bdf4-5ad3-4c72-adf7-3ea107a768ab");
const bytes = Buffer.from("524946460001020357454250", "hex");
const response = data => new Response(data, { headers: { "content-type": "image/webp" } });
const dataUrl = "data:image/webp;base64," + bytes.toString("base64");

test("only the two assigned portraits reach the correct cards, without leaking staff IDs, URLs or repeated images", async () => {
  const calls = [], seen = [];
  const sharing = { coach: { name: idp.name }, goals: Array.from({ length: 48 }, () =>
    ({ isLeadership: true, leadershipCoach: { name: leadership.name } })) };
  const extra = Buffer.concat([bytes, Buffer.from("x")]);
  await attachPlayerStaff({ developmentSharing: sharing }, "idp", binding, {
    origin, rpc: async (method, params) => {
      calls.push({ method, params });
      return { idp, leadership, nutrition: idp };
    },
    get: async (url, options) => {
      seen.push({ url, ...options, signal: !!options.signal });
      return response(url === idp.photoUrl ? bytes : extra);
    },
  });
  assert.deepEqual(calls, [{ method: "read_player_staff_contacts", params: { ...binding, p_area: "idp" } }]);
  assert.deepEqual(seen, [idp, leadership].map(({ photoUrl }) =>
    ({ url: photoUrl, credentials: "omit", signal: true, redirect: "error" })));
  assert.deepEqual(sharing.coach, { name: idp.name, photoUrl: dataUrl });
  assert.deepEqual(sharing.leadershipCoach, { name: leadership.name, photoUrl: "data:image/webp;base64," + extra.toString("base64") });
  assert.equal(JSON.stringify(sharing).split("data:image").length, 3);
  assert.doesNotMatch(JSON.stringify(sharing), /userId|https:|nutrition/);
});

test("no fallback to the assigner, a different account, an external host or an arbitrary object", async () => {
  let gets = 0;
  for (const photoUrl of ["", idp.photoUrl, "data:image/svg+xml;base64,AAAA", leadership.photoUrl.replace(origin, "https://other.test"),
    leadership.photoUrl + "&other=1", leadership.photoUrl.replace("avatar-", "../avatar-")]) {
    const sharing = { goals: [{ isLeadership: true, leadershipCoach: { name: leadership.name }, assignedBy: { name: idp.name } }] };
    await attachPlayerStaff({ developmentSharing: sharing }, "idp", binding, {
      origin, rpc: async () => ({ idp, leadership: { ...leadership, photoUrl } }),
      get: async () => { gets++; },
    });
    assert.equal(sharing.leadershipCoach, undefined);
  }
  assert.equal(gets, 0);
});

test("a nutrition contact keeps their name without a valid image, and no contact is invented on failure", async () => {
  const api = { origin, rpc: async () => ({ nutrition: idp }) };
  for (const get of [async () => response("invalid"), async () => response(Buffer.alloc(1024 * 1024 + 1)),
    async () => { throw new Error("unavailable"); }, async () => Response.redirect(origin)]) {
    const view = { plan: {} };
    await attachPlayerStaff(view, "nutrition", binding, { ...api, get });
    assert.deepEqual(view.nutritionist, { name: idp.name });
  }
  const view = { messages: [{}] };
  await attachPlayerStaff(view, "nutrition", binding, { rpc: async () => { throw new Error("timeout"); } });
  assert.equal(view.nutritionist, undefined);
  await attachPlayerStaff(view, "nutrition", binding, { ...api, get: async () => response(bytes) });
  assert.deepEqual(view.nutritionist, { name: idp.name, photoUrl: dataUrl });
});
