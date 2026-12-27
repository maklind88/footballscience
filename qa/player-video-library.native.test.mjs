import assert from "node:assert/strict";
import test from "node:test";
import playerApp from "../api/player-app.js";
import { playerConfig } from "../apps/player/server/player-access.cjs";
import { createVideoHandler } from "../apps/player/server/video.cjs";

const uuid = n => "829a87bc-9a8d-4205-966e-fccaa83b624" + n;
test("library routing preserves strict parameter and relay checks", async () => {
  const missingRelay = playerConfig() ? 403 : 503;
  for (const [suffix,expected] of [["&library=1",missingRelay],["&library=1&id="+uuid(2),missingRelay],
    ["&library=1&library=1",400],["&library=0",400],["&id="+uuid(2),400],["&library=1&user=a",400]]) {
    const res = { setHeader(){}, end(){} };
    await playerApp({method:"GET",headers:{},url:"/api/player-app?operation=videos"+suffix},res);
    assert.equal(res.statusCode,expected);
  }
});
const scope = { organization_id: "club-ncc", team_id: "team-ncc-first" };
const playerId = "player-a";
const sharedAt = "2026-12-10T14:20:00.000Z";
const grant = { ...scope, asset_id: uuid(1), target_type: "player", status: "active", target_id: playerId, access_level: "view" };
const video = {
  ...scope, id: uuid(1), title: "Run", status: "ready", visibility: "targets", published_at: sharedAt,
  clip_id: uuid(2), export_manifest_id: uuid(3), match_id: uuid(4),
  manifest: { delivery: "player-clip", range: { startMs: 151000, endMs: 168000 } },
  recipient: [{ ...grant, target_id: "other", player_viewed_at: sharedAt }, grant],
};
const live = { ...scope, status: "active", archived_at: null };
const clip = { ...live, id: uuid(2), match_id: uuid(4), start_ms: 156000,
  match: { ...live, id: uuid(4), type: "training" } };
async function list({ row = video, rows = [row], record = clip, query = "", key = "a".repeat(64),
  library = true, profiles = [], reads = [] } = {}) {
  const handler = createVideoHandler({
    config: () => ({url:"https://sample.invalid"}), secret: () => "a".repeat(64),
    bind: async () => ({ actor: { id: uuid(5), playerOnly: true }, playerId }),
    readRoster: async () => [{id:playerId}],
    queryRows: async (table, params) => {
      reads.push({ table, params });
      return { ok: true, payload: table === "video_portable_media_assets" ? rows :
        table === "video_clip_instances" ? [record] : table === "platform_user_profiles" ? profiles : [] };
    },
  });
  let data;
  const res = {setHeader(){},end(body){ data=JSON.parse(body); }};
  await handler({method:"GET",headers:{"x-football-science-session-relay":key},
    url:"/api/player-app?operation=videos"+(library ? "&library=1" : "")+query},res);
  return {status:res.statusCode, ...data};
}
test("relay rechecks clip scope and only returns an authorized recipient's own receipt", async ()=>{
  assert.equal((await list({key:"bad"})).status,403);
  const ok = await list();
  assert.deepEqual(ok.videoOwner,{accountId:uuid(5),playerId});
  assert.deepEqual(ok.videos,[{id:uuid(1),title:"Run",sharedAt,durationSeconds:17,kind:"training",cueSeconds:5}]);
  assert.deepEqual((await list({row:{...video,recipient:[{...grant,status:"archived"}]}})).videos,[]);
  assert.deepEqual((await list({query:"&id="+uuid(9)})).videos,[]);
  assert.equal((await list({query:"&id=bogus"})).status,400);
  assert.equal((await list({row:{...video,recipient:[{...grant,player_viewed_at:sharedAt}]}})).videos[0].viewedAt,sharedAt);
});
test("each player video credits its own publisher, even for the same source clip", async () => {
  const rows = [1, 2, 3, 4].map(n => ({
    ...video, id: uuid(n), owner_id: uuid(n + 5), manifest: { ...video.manifest, coachName: "Wrong Coach" },
    recipient: [{ ...grant, asset_id: uuid(n), target_id: n === 4 ? "other" : playerId }],
  }));
  const active = { status: "active", deleted_at: null };
  const profiles = [
    { ...active, user_id: uuid(7), first_name: "Pat", last_name: "West" },
    { ...active, user_id: uuid(6), display_name: "Sam Lee" },
    { ...active, user_id: uuid(8), display_name: "Former Coach", status: "inactive" },
    { ...active, user_id: uuid(9), display_name: "Other Coach" },
  ];
  for (const library of [true, false]) {
    const reads = [];
    const result = await list({ rows, profiles, library, reads });
    assert.deepEqual(result.videos.map(v => v.coachName), ["Sam Lee", "Pat West", undefined]);
    assert.equal(Boolean(result.videoOwner), library);
    assert.ok(reads[0].params.get("select").split(",").includes("owner_id"));
    const lookups = reads.filter(r => r.table === "platform_user_profiles");
    assert.deepEqual(lookups.map(r => r.params.get("user_id")), [`in.(${uuid(6)},${uuid(7)},${uuid(8)})`]);
    for (const profile of profiles) assert.ok(!JSON.stringify(result).includes(profile.user_id));
  }
});
test("cue is relative to the clip, bounded, and respects a coach override",async ()=>{
  const row={...video,manifest:{...video.manifest,coachMessage:"0:04 Change direction"}};
  assert.equal((await list({row})).videos[0].cueSeconds,4);
  for (const [coachMessage, expected] of [["0:02–Turn",2],["0:02 pm later",5],["0:20",undefined]]) {
    const response = await list({row:{...video,manifest:{...video.manifest,coachMessage}}});
    assert.equal(response.videos[0].cueSeconds,expected);
  }
  for(const source of [{...clip,start_ms:168000},{...clip,team_id:"outside"},{...clip,match:{...clip.match,status:"archived"}}]){
    assert.equal((await list({record:source})).videos[0].cueSeconds,undefined);
  }
  assert.equal((await list({record:{...clip,team_id:"outside"}})).videos[0].kind,undefined);
});
