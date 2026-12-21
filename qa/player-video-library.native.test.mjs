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
async function list({ row = video, record = clip, query = "", key = "a".repeat(64) } = {}) {
  const handler = createVideoHandler({
    config: () => ({url:"https://sample.invalid"}), secret: () => "a".repeat(64),
    bind: async () => ({ actor: { id: uuid(5), playerOnly: true }, playerId }),
    readRoster: async () => [{id:playerId}],
    queryRows: async table => ({ ok: true, payload: table === "video_portable_media_assets" ? [row] :
      table === "video_clip_instances" ? [record] : [] }),
  });
  let data;
  const res = {setHeader(){},end(body){ data=JSON.parse(body); }};
  await handler({method:"GET",headers:{"x-football-science-session-relay":key},
    url:"/api/player-app?operation=videos&library=1"+query},res);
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
