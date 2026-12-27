import { test, expect } from "@playwright/test";
import feedbackVideo from "../api/_lib/idp-staff-feedback-video.js";
import database from "../api/_lib/idp-database.js";
import portable from "../api/_lib/video-analysis-portable-contracts.js";

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const actor = { role: "coach", status: "active", id: id(1), ...portable.PLAYER_CLIP_SCOPE };
const playerId = "player-1";
const query = new URLSearchParams({ action: "player-feedback-video", playerId });
const scope = { ...portable.PLAYER_CLIP_SCOPE, actorId: actor.id };
const body = { id: id(2) };
const context = { kind: "video", available: true, clipId: id(3), sharedAt: "2026-12-01T14:00:00.456Z", offsetMs: 14460 };
const target = { target_id: playerId, target_type: "player", asset_id: id(3), status: "active",
  access_level: "view", team_id: scope.teamId, organization_id: scope.organizationId };
const asset = {
  id: id(3), clip_id: id(4), owner_id: actor.id, export_manifest_id: id(5), targets: [target],
  organization_id: scope.organizationId, team_id: scope.teamId, storage_bucket: portable.PORTABLE_MEDIA_BUCKET,
  storage_path: portable.portableStoragePath(scope, id(3)), status: "ready", visibility: "targets",
  published_at: "2026-12-01T14:00:00.456123+00:00",
  manifest: { delivery: "player-clip", range: { startMs: 31000, endMs: 56000 } },
};
const approved = { ok: true, scope, rosterIds: new Set([playerId]) };
const playback = "https://media.invalid/test.mp4";

async function attempt({ feedback = context, media = asset, access = approved, request = {} } = {}) {
  const calls = [];
  const result = await feedbackVideo.handleStaffFeedbackVideo({ actor, query, body, ...request }, {
    readFeedback: async (input) => {
      calls.push([input.actor, input.query.toString()]);
      return { status: 200, payload: { feedback: [{ id: id(2), context: feedback }] } };
    },
    readAccess: async (...args) => { calls.push(args); return access; },
    readRows: async (table, params) => {
      calls.push([table, params.get("id"), params.get("organization_id"), params.get("team_id")]);
      return { ok: true, payload: [media] };
    },
    sign: async (...args) => { calls.push(["signed", ...args]); return { ok: true, payload: { url: playback } }; },
  });
  return { calls, ...result };
}

test("Staff opens only the authorized published moment, relative to the exported clip", async () => {
  expect(await attempt()).toEqual({
    status: 200, payload: { ok: true, url: playback, offsetMs: 14460 },
    calls: [
      [actor, "action=player-feedback&playerId=player-1"],
      [actor, { includeTeamShared: true, requirePrimaryTeam: true }],
      ["video_portable_media_assets", `eq.${context.clipId}`, "eq.club-ncc", "eq.team-ncc-first"],
      ["signed", asset.storage_path, 300, false],
    ],
  });
});

test("Staff never signs revoked, republished, foreign or ungranted feedback video", async () => {
  for (const changes of [
    { request: { body: { ...body, assetId: asset.id } } },
    { request: { body: { id: id(22) } } },
    { request: { query: new URLSearchParams(`${query}&teamId=other`) } },
    { access: { ok: false, status: 403 } }, { access: { ...approved, rosterIds: new Set() } },
    ...[{ available: false }, { kind: "goal" }, { offsetMs: -1 }, { offsetMs: 25001 }, { sharedAt: "2026-12-01T14:00:00.455Z" }]
      .map(delta => ({ feedback: { ...context, ...delta } })),
    ...[{ id: id(5) }, { owner_id: id(9) }, { status: "revoked" }, { storage_path: "other" }, { visibility: "team" },
      { organization_id: "outside" }, { team_id: "outside" }, { targets: [] },
      { targets: [{ ...target, status: "archived" }] }, { targets: [{ ...target, target_id: "other" }] },
      { targets: [{ ...target, organization_id: "outside" }] }].map(delta => ({ media: { ...asset, ...delta } })),
  ]) {
    const result = await attempt(changes);
    expect([400, 403, 404]).toContain(result.status);
    expect(result.calls.some(call => call[0] === "signed")).toBe(false);
    expect(result.payload.url).toBeUndefined();
  }
});

test("Staff playback route refuses GET and non-JSON bodies, never caches", async () => {
  for (const [method, expected] of [["GET", 405], ["POST", 415]]) {
    const headers = {};
    const res = { setHeader: (name, value) => { headers[name.toLowerCase()] = value; }, end() {} };
    await database.handleIdpRequest({ method, url: `/api/idp?${query}` }, res, actor);
    expect(res.statusCode).toBe(expected);
    expect(headers["cache-control"]).toBe("private, no-store");
  }
});

test("Staff maps exact feedback publications to original clips once, without disclosing video credentials", async () => {
  const calls = [];
  const read = (media, access = approved, replying = false) => feedbackVideo.handleProfileFeedback({
    actor, query: new URLSearchParams({ action: replying ? "player-feedback-reply" : "player-feedback", playerId }),
  }, {
    readFeedback: async () => {
      const entry = { id: id(2), context: { ...context } };
      return { status: 200, payload: replying ? { entry } : { feedback: [
        entry, { context: { ...context, offsetMs: 0 } }, { context: { ...context, offsetMs: 25001 } },
        { context: { ...context, available: false } }, { context: { kind: "goal", goalId: id(9), available: true } },
        { context: { ...context, sharedAt: "2026-12-02T14:00:00.456Z" } }, { message: "General" },
      ] } };
    },
    readAccess: async () => access,
    readRows: async (table, params) => {
      calls.push([table, params.get("id"), params.get("organization_id"), params.get("team_id")]);
      if (!media) throw new Error("Unavailable");
      return { ok: true, payload: [media] };
    },
  });
  const { payload } = await read(asset);
  expect(calls).toEqual([["video_portable_media_assets", `in.(${context.clipId})`, "eq.club-ncc", "eq.team-ncc-first"]]);
  expect(payload.feedback.map(item => item.context?.clipInstanceId)).toEqual([id(4), id(4), undefined, undefined, undefined, undefined, undefined]);
  expect(payload.feedback[0].context).toEqual({ ...context, clipInstanceId: id(4) });
  expect((await read(asset, approved, true)).payload.entry.context.clipInstanceId).toBe(id(4));
  for (const media of [null, { ...asset, owner_id: id(10) }, { ...asset, status: "revoked" },
    { ...asset, targets: [{ ...target, target_id: "other" }] }, { ...asset, team_id: "foreign" }]) {
    expect((await read(media)).payload.feedback[0].context).toEqual(context);
  }
  const before = calls.length;
  expect((await read(asset, { ok: false })).payload.feedback[0].context).toEqual(context);
  expect((await read(asset, { ...approved, rosterIds: new Set() })).payload.feedback[0].context).toEqual(context);
  expect(calls).toHaveLength(before);
});
