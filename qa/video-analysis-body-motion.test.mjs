import assert from "node:assert/strict";
import test from "node:test";
import { bodyMotionAt, validBodyMotionFrames } from "../src/modules/video-analysis/services/bodyMotionContract.mjs";
import { bodyImageBounds, bodyOverlay, bodyReplayFrame } from "../src/modules/video-analysis/services/replayFrames.js";
import { readFileSync } from "node:fs";

test("upper and lower overlays use observed joints and trails never bridge a missing pose", () => {
  const sample = [[11,.4,.4],[12,.45,.4],[13,.32,.5],[23,.4,.6],[24,.45,.6],[25,.4,.7]];
  const frames = [0,60,120,650,710].map(atMs => ({ atMs,joints:sample }));
  assert.deepEqual(bodyOverlay(frames,710,"lower",true).joints.map(p => p[0]),[23,24,25]);
  assert.equal(bodyOverlay(frames,710,"upper",true).trail.length,3);
  assert.equal(bodyOverlay(frames,710,"upper",false).trail.length,0);
  assert.deepEqual(bodyOverlay(frames,400,"full",true),{joints:null,trail:[]});
});

const joints = [[11, .41, .38], [13, .44, .45], [15, .48, .51]];
const frame = { atMs: 1100, joints };

test("only common joints move between two consecutive observations", () => {
  const first = { ...frame, joints:[...joints, [23,.2,.3]] };
  const next = { atMs:1260, joints:joints.map(([id,x,y])=>[id,x+.1,y]) };
  const result = bodyMotionAt([first,next],1180);
  assert.deepEqual(result.map(j => j[0]),[11,13,15]);
  assert.ok(Math.abs(result[0][1]-.46)<1e-6);
  assert.equal(bodyMotionAt([first,{...next,atMs:1420}],1260),null);
});

test("single-player pitch replay needs the matching camera, source, coverage and a visible track", () => {
  const profile = JSON.parse(readFileSync(new URL("../src/modules/video-analysis/calibration/seattle-177515-192515.json",import.meta.url)));
  const state = {video:{id:"video"}};
  const metadata = {angleId:"a",localSourceSha256:profile.sourceSha256};
  const points = [178000,178160].map(atMs=>({atMs,confidence:.9,x:.46,y:.6,width:.02,height:.06}));
  const track = {videoId:"video",metadata,segments:[{points}]};
  const motion = {frames:points.map(({atMs})=>({atMs,joints})),track};
  const view = (angle="a", at=178080) => bodyReplayFrame(state,motion,profile,angle,{videoWidth:1920,videoHeight:1080},at);
  assert.equal(view().positions.length,1);
  assert.equal(view().estimated,true);
  assert.equal(view("b"),null);
  assert.equal(view("a",178161),null);
  metadata.localSourceSha256="b".repeat(64);
  assert.equal(view().positions,undefined);
  assert.deepEqual(view().joints,joints);
  metadata.localSourceSha256=profile.sourceSha256;
  points[0].occluded=true;
  assert.equal(view(),null);
  points[0].occluded=false;
  points[0].identityConfidence=.2;
  assert.equal(view("a",178000),null);
  const crop = bodyImageBounds(state,motion,"a",178000);
  assert.ok(joints.every(([,x,y]) => Math.abs(crop.x-x)<crop.width/2 && Math.abs(crop.y-y)<crop.height/2));
  assert.equal(crop.groundPoint,undefined);
  assert.equal(bodyImageBounds(state,motion,"b",178000),null);
  assert.equal(bodyImageBounds(state,motion,"a",178550),null);
});

test("body results accept only ordered, source-bounded observations and unique visible joints", () => {
  assert.ok(validBodyMotionFrames([frame], 1000, 2000));
  assert.ok(validBodyMotionFrames([], 1000, 2000));
  assert.ok(!validBodyMotionFrames([frame, frame], 1000, 2000));
  assert.ok(!validBodyMotionFrames([frame], 2000, 3000));
  for (const invalid of [[11, .4, .4], [34, .4, .4], [23, -.1, .4], [23, .4, NaN]]) {
    assert.ok(!validBodyMotionFrames([{ ...frame, joints: [...joints, invalid] }], 1000, 2000));
  }
});

test("the overlay does not interpolate across an occlusion or carry joints out of time", () => {
  const frames = [frame, { ...frame, atMs: 1500 }];
  assert.equal(bodyMotionAt(frames, 980), null);
  assert.equal(bodyMotionAt(frames, 1130), joints);
  assert.equal(bodyMotionAt(frames, 1300), null);
  assert.equal(bodyMotionAt(frames, 1450), joints);
  assert.equal(bodyMotionAt(frames, 1600), null);
});
