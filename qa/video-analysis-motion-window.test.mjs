import assert from "node:assert/strict";
import test from "node:test";
import { alignBodySamples } from "../desktop/local-video-app/local-video-server/body-motion-engine.mjs";
import { videoMotionWindow } from "../src/modules/video-analysis/timeline/videoMotion.js";
import { clipPreviewRange } from "../src/modules/video-analysis/timeline/timeline.clip-preview.controller.js";
import { lockMotionPlane, motionLandmarks, solveMotionPlane } from "../src/modules/video-analysis/services/motionCalibration.js";
import { activeVideoTimeFromMatchMs } from "../src/modules/video-analysis/services/mediaProductionService.js";

test("both tracking and pose use decoded source timestamps, including drift and duplicated frames", () => {
  const prompt = {startMs:6180000,endMs:6183003,sourceStartMs:0,sourceEndMs:3000};
  const artifact = {segments:[{points:[0,1,2,3].map(frameIndex=>({frameIndex}))}]};
  alignBodySamples(artifact,prompt,"0 67 1/1000\n1 234 1/1000\n2 234 1/1000\n3 534 1/1000\n");
  assert.deepEqual(artifact.segments[0].points.map(p=>p.atMs),[6180067,6180234,6180535]);
  assert.equal(artifact.segments[0].startMs,6180067);
  assert.equal(artifact.segments[0].endMs,6180535);
  assert.throws(()=>alignBodySamples(artifact,prompt,"0 67 1/1000"),/source frame time/);
});

test("full source clock covers a short training video and late match windows without truncation", () => {
  for (const duration of [1890, 7167228, 10123567]) {
    for (const at of [0, Math.floor(duration/2), duration-1, duration]) {
      const range = videoMotionWindow({},at,duration,3000);
      assert.equal(range.startMs, Math.max(0,Math.min(at,duration-3000)));
      assert.equal(range.endMs, Math.min(duration,at+3000));
    }
  }
  assert.equal(videoMotionWindow({},0,Infinity,5000),null);
  assert.equal(videoMotionWindow({},NaN,5000,5000),null);
});

test("motion windows round trip through offset and drift without exceeding either clock limit", () => {
  for (const driftPpm of [-1000,0,1000]) for (const syncOffsetMs of [-10000,10000]) {
    const state = {video:{id:"video"},mediaProduction:{activeAngleId:"wide",
      angles:[{id:"wide",primary:true,syncOffsetMs,driftPpm}]}};
    const duration = 7167228;
    for (const at of [0,1220000,6180000,duration]) {
      const range = videoMotionWindow(state,at,duration,30000);
      const source = clipPreviewRange(state,range.startMs,range.endMs,duration);
      assert.ok(source && source.start>=0 && source.end<=duration+1);
      assert.ok(source.duration<=30000 && source.end-source.start<=30000);
      if (at && at<duration) assert.ok(Math.abs(source.start-at)<=1);
      if (at===duration) assert.ok(Math.abs(activeVideoTimeFromMatchMs(state,range.endMs)-duration)<=1);
    }
  }
});

const size={length:30,width:20,training:true};
const points=motionLandmarks(30,20,true).map(([,xM,yM])=>({xM,yM,x:xM ? .8:.2,y:yM ? .8:.2}));
const at=(x,y)=>({groundPoint:{x,y}});
test("estimates stay inside measured ground, reject folded or mirrored correspondences", () => {
  const plane=solveMotionPlane(points,size);
  const result=plane.project([at(.5,.5),at(.7,.5)]);
  assert.equal(result.estimated,true);
  assert.ok(Math.abs(result.positions[0][0])<.001);
  assert.ok(Math.abs(result.positions[1][0]-10)<.001);
  assert.equal(plane.project([at(.5,.5),at(.9,.5)]),null);
  assert.equal(plane.project([{}]),null);
  assert.equal(solveMotionPlane(points.slice(1),size),null);
  assert.equal(solveMotionPlane(points.map(p=>({...p,x:1-p.x})),size),null);
  assert.equal(solveMotionPlane(points.map(p=>({...p,y:.5})),size),null);
  assert.equal(solveMotionPlane(points.map((p,i)=>({...p,y:i<2 ? p.y:points[0].y})),size),null);
});

test("camera registration accepts a small common pan, rejects a cut, missing landmark and flat ground", () => {
  const w=180,h=120;
  const frame=(dx=0,skip=0)=>{
    const image=new Uint8Array(w*h);
    for (const {x,y} of points.slice(skip)) {
      for(let i=-8;i<9;i++) {
        image[(y*h+i)*w+x*w+dx]=200;
        image[y*h*w+x*w+i+dx]=200;
      }
    }
    return image;
  };
  const locate=lockMotionPlane(frame(),w,h,points,size);
  const pos=locate(frame(3)).project([at(.5+3/w,.5)]);
  assert.ok(Math.abs(pos.positions[0][0])<.001);
  assert.equal(locate(frame(0,1)),null);
  assert.equal(locate(frame(18)),null);
  assert.equal(locate(new Uint8Array(w*h)),null);
  assert.equal(lockMotionPlane(new Uint8Array(w*h),w,h,points,size),null);
  const extra = {x:.5,y:.5,xM:15,yM:10};
  const image = frame();
  for(let i=-8;i<=8;i++) image[(60+i)*w+90]=240;
  const redundant=lockMotionPlane(image,w,h,[...points,extra],size);
  assert.ok(redundant(frame()));
  assert.equal(redundant(frame(0,1)),null);
});
