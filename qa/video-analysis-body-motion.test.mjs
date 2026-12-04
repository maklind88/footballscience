import assert from "node:assert/strict";
import test from "node:test";
import { bodyMotionAt, validBodyMotionFrames } from "../src/modules/video-analysis/services/bodyMotionContract.mjs";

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
