import { expect, test } from "@playwright/test";
import { matchSamples } from "../src/modules/video-analysis/services/matchVision/matchSamples.js";
import { nearestSample, packMatch, readMatch, summary } from "../src/modules/video-analysis/services/matchVision/matchFile.js";
import { mediaStart, sampleBounds } from "../src/modules/video-analysis/services/matchVision/decodeMatch.js";
import { taggedClips, folderSource } from "../src/modules/video-analysis/services/matchVision/taggedClips.js";
import { remainingRanges, sourceFile } from "../src/modules/video-analysis/services/matchVision/taggedWorker.js";
import { connectMatchAnalysis } from "../src/modules/video-analysis/services/matchVision/playbackAnalysis.js";

function field(){
  const data=new Uint8ClampedArray(640*360*4);
  for(let i=0;i<data.length;i+=4)data.set([99,142,54,255],i);
  for(let y=60;y<74;y++)for(let x=140;x<147;x++)data.set([32,45,95,255],(y*640+x)*4);
  for(let y=98;y<101;y++)for(let x=182;x<185;x++)data.set([225,244,240,255],(y*640+x)*4);
  return {data,width:640,height:360};
}

test("local candidates can link across adjacent playback frames but not skipped time",()=>{
  const observe=matchSamples({training:true}),image=field();
  const [,boxes,ball]=observe(200,image);
  expect(boxes).toHaveLength(1);
  expect(boxes[0].slice(5)).toEqual([null,null,null]);
  expect(ball).toEqual([183,99]);
  expect(observe(400,image)[1][0][5]).toBe(1);
  expect(observe(5500,image)[1][0][5]).toBeNull();
  expect(observe(10,image)[1][0][5]).toBeNull();
});

test("local analysis remains bound to original bytes; reject invalid positions and duplicate time",async()=>{
  const source={size:100};
  const meta={digest:"test",sourceBytes:100,width:1280,height:720,duration:5100};
  const rows=[[200,[],null],[2400,[[90,90,4,7,1,null,null,null]],[23,14]]];
  const packed=packMatch(meta,"playback",rows);
  expect(nearestSample(rows,2380)).toBe(1);
  expect(nearestSample(rows,203)).toBe(0);
  const open=(p,digest="test")=>readMatch(p.blob,source,async()=>digest);
  expect(summary(await open(packed))).toMatchObject({samples:2,players:1,linked:0,ball:1});
  await expect(open(packed,"other")).rejects.toThrow();
  await expect(open(packMatch(meta,"motion",[rows[0],rows[0]]))).rejects.toThrow();
  await expect(open(packMatch(meta,"motion",[[0,[],[1200,12]]]))).rejects.toThrow();
});

test("source clock includes the initial empty edit and skips invalid speed edits",()=>{
  const edits=[{media_time:-1,segment_duration:33},{media_time:512}].map(e=>({...e,media_rate_integer:1,media_rate_fraction:0}));
  expect(mediaStart({timescale:15360,edits},1000)).toBeCloseTo(.033-1/30,6);
  edits[1].media_rate_integer=2;
  expect(()=>mediaStart({timescale:15360,edits},1000)).toThrow();
});

test("a playback session cannot follow a replacement video, a proxy or loss of edit access",()=>{
  const state={canEdit:true,video:{id:"a"},videoRef:{file:new File(["test"],"sample.mp4"),objectUrl:"blob:original"}};
  const run={store:{getState:()=>state}};
  const video={src:state.videoRef.objectUrl,paused:true,isConnected:true};
  const bind=()=>connectMatchAnalysis(run,video,()=>true);
  const session=bind();
  expect(session.current()).toBe(true);
  expect(bind()).toBe(session);
  state.video.id="b";
  expect(bind()).not.toBe(session);
  expect(session.current()).toBe(false);
  state.videoRef.playbackProxy=true;
  expect(bind()).toBeUndefined();
  state.videoRef.playbackProxy=false;
  state.canEdit=false;
  expect(bind()).toBeUndefined();
});

test("the automatic plan scopes visible tags to the original match and active camera clock",()=>{
  const clip={id:"one",matchId:"m",videoId:"v",ownerId:"me",visibility:"private",startMs:600,endMs:1200};
  const state={video:{id:"v"},match:{id:"m"},staff:{viewerId:"me"},
    mediaProduction:{activeAngleId:"b",angles:[{id:"b",syncOffsetMs:-300}]},
    clips:[clip,{...clip,id:"two",startMs:1000,endMs:1400},
      {...clip,id:"another",visibility:"staff",ownerId:"you",startMs:1700,endMs:2500},
      {...clip,id:"private",ownerId:"you",startMs:0},
      {...clip,id:"other video",videoId:"z",startMs:0},
      {...clip,id:"other match",matchId:"old",startMs:0},
      {...clip,id:"outside",startMs:0,endMs:200},
      {...clip,id:"invalid",startMs:NaN},{...clip,archived:true,startMs:0}]};
  expect(taggedClips(state,1800)).toEqual({count:3,ranges:[[300,1100],[1400,1800]]});
  expect(taggedClips({...state,clips:[]},1800)).toEqual({count:0,ranges:[]});
});

test("extending, trimming, splitting and joining tags preserve only relevant measurements",()=>{
  const covered=[[100,400],[700,1200]];
  const ranges=[[0,200],[300,800],[1000,1500]];
  const missing=remainingRanges(ranges,covered);
  expect(missing).toEqual([[0,100],[400,700],[1200,1500]]);
  expect(remainingRanges(ranges,missing)).toEqual([[100,200],[300,400],[700,800],[1000,1200]]);
  expect(remainingRanges([[100,200],[300,400]],covered)).toEqual([]);
});

test("selected MP4 decoding starts at a preceding keyframe and respects reordered frames",()=>{
  const frames=[0,100,300,200,400,600,500,700,800].map(ms=>({ms,is_sync:ms%400===0}));
  const window=(from,to)=>sampleBounds(frames,s=>s.ms*1000,from,to).map(f=>f.ms);
  expect(window(500,600)).toEqual([400,600,500]);
  expect(window(200,300)).toEqual([0,100,300,200]);
  expect(window(720,800)).toEqual([]);
});

test("Companion reads use the active loopback grant and require exact partial responses",async()=>{
  const ref={folderPlayback:true,fileSizeBytes:200,
    objectUrl:"http://127.0.0.1:47831/folder/"+"a".repeat(36)+"/video?access="+"b".repeat(43)};
  expect(folderSource({...ref,objectUrl:ref.objectUrl.replace("127.0.0.1","example.com")})).toBeUndefined();
  expect(folderSource({...ref,folderPlayback:false})).toBeUndefined();
  const file=sourceFile(folderSource(ref));
  const previous=globalThis.fetch;
  try{
    globalThis.fetch=async(url,opts)=>{
      expect(url).toBe(ref.objectUrl);
      expect(opts).toMatchObject({credentials:"omit",redirect:"error",headers:{Range:"bytes=100-199"}});
      return new Response(new Uint8Array(100),{status:206,headers:{"content-range":"bytes 100-199/200"}});
    };
    expect((await file.slice(100,300).arrayBuffer()).byteLength).toBe(100);
    globalThis.fetch=async()=>new Response(new Uint8Array(200));
    await expect(file.slice(100,200).arrayBuffer()).rejects.toThrow(/Reconnect/);
  }finally{globalThis.fetch=previous;}
});
