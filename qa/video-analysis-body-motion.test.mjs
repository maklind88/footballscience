import assert from "node:assert/strict";
import test from "node:test";
import { bodyMotionAt, validBodyMotionFrames } from "../src/modules/video-analysis/services/bodyMotionContract.mjs";
import { bodyOverlay } from "../src/modules/video-analysis/services/replayFrames.js";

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
