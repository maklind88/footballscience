import { test, expect } from "@playwright/test";
import { lockMotionPlane } from "../src/modules/video-analysis/services/motionCalibration.js";

const w=960,h=540;
const size={length:105,width:68,training:false,circle:true,automatic:true};
const auto=frame=>lockMotionPlane(frame,w,h,null,size);
const blank=()=>new Uint8Array(w*h).fill(106);
const foot=([x,y])=>({groundPoint:{x:x/w,y:y/h}});

function stroke(frame,a,b) {
  const n=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])*2);
  for(let i=0;i<=n;i++){
    const x=Math.round(a[0]+(b[0]-a[0])*i/n),y=Math.round(a[1]+(b[1]-a[1])*i/n);
    if (x>=0 && y>=0 && x<w && y<h) frame[y*w+x]=218;
  }
}

// Known oblique camera. d = depth from goal, v = signed lateral metres.
function end(sign,markings=true,{dx=0,dy=0,zoom=1}={}) {
  const frame=blank();
  const point=(d,v)=>{
    const z=1-.0098*d-.0094*v;
    const x=(521-17.06*d+8.29*v)/z;
    const u=sign===1 ? x : w-x, y=(235-.58*d-.445*v)/z;
    return [w/2+(u-w/2)*zoom+dx,h/2+(y-h/2)*zoom+dy];
  };
  function box(d,v) {
    stroke(frame,point(0,-v),point(d,-v));
    stroke(frame,point(d,-v),point(d,v));
    stroke(frame,point(d,v),point(0,v));
  }
  stroke(frame,point(0,-34),point(0,34));
  box(16.5,20.16);
  if(markings) box(5.5,9.16);
  return {frame,point};
}

function wide({circle=true,halfway=true,touch=true}={}) {
  const frame=blank();
  const point=(u,v)=>{
    const z=1-.019*v;
    return [480+(14*u-1.8*v)/z,207+3.2*v/z];
  };
  if (touch) stroke(frame,point(-20,34),point(20,34));
  if (halfway) stroke(frame,point(0,-34),point(0,34));
  if (circle) {
    const arc=t=>point(9.15*Math.cos(t),9.15*Math.sin(t));
    for(let i=1;i<=360;i++) stroke(frame,arc((i-1)*Math.PI/180),arc(i*Math.PI/180));
  }
  return {frame,point};
}

test("a cut between goals revalidates the box, orientation and distance on every frame",()=>{
  const locate=auto(end(1).frame);
  expect(locate).toBeTruthy();
  for (const sign of [1,-1,1]) {
    const {frame,point}=end(sign);
    const plane=locate(frame);
    expect(plane?.landmark).toBe("Penalty area");
    const [a,b]=plane.project([foot(point(11,0)),foot(point(14,4))]).positions;
    expect(Math.abs(a[0]-sign*41.5)).toBeLessThan(.6);
    expect(Math.abs(a[1])).toBeLessThan(.6);
    expect(Math.abs(Math.hypot(a[0]-b[0],a[1]-b[1])-5)).toBeLessThan(.35);
    expect(plane.project([foot(point(42,0))])).toBeNull();
    expect(locate(blank())).toBeNull();
  }
});

test("a touchline and centre markings project both wings and survive a seek",()=>{
  const {frame,point}=wide();
  const locate=auto(frame);
  expect(locate).toBeTruthy();
  for (const v of [-26,26]){
    const plane=locate(frame);
    expect(plane?.landmark).toBe("Touchline");
    const [a,b]=plane.project([foot(point(-5,v)),foot(point(5,v))]).positions;
    expect(Math.abs(a[1]-v)).toBeLessThan(1);
    expect(Math.abs(b[0]-a[0]-10)).toBeLessThan(.65);
    expect(locate(wide({circle:false}).frame)).toBeNull();
  }
});

test("an unconfirmed rectangle, lone stripe or incomplete marking supplies no full plane",()=>{
  expect(auto(end(1,false).frame)).toBeNull();
  expect(auto(wide({circle:false,halfway:false}).frame)).toBeNull();
  expect(auto(wide({halfway:false}).frame)).toBeNull();
  const {frame,point}=wide({touch:false});
  expect(auto(frame)?.(frame)?.project([foot(point(0,26))]) ?? null).toBeNull();
});

test("pan and zoom follow painted lines when the goal area disappears, not stale metres",()=>{
  for(const sign of [1,-1]) {
    const {frame}=end(sign);
    const locate=auto(frame);
    expect(locate(frame,0).landmark).toBe("Penalty area");
    // The canvas reader overwrites its pixel buffer on each frame.
    for(let i=1;i<=4;i++) {
      const moved=end(sign,false,{dx:sign*i*17,dy:-i*5,zoom:1+sign*.022*i});
      frame.set(moved.frame);
      const plane=locate(frame,100*i);
      expect(plane?.landmark).toBe("Camera tracking");
      const [a,b]=plane.project([foot(moved.point(11,0)),foot(moved.point(11,4+i))]).positions;
      expect(Math.abs(a[0]-sign*41.5)).toBeLessThan(.65);
      expect(Math.abs(a[1])).toBeLessThan(.7);
      expect(Math.abs(Math.hypot(a[0]-b[0],a[1]-b[1])-(4+i))).toBeLessThan(.45);
      expect(plane.project([foot(moved.point(42,0))])).toBeNull();
      expect(plane.project([foot([-1,100])])).toBeNull();
    }
    expect(locate(end(-sign).frame,500).landmark).toBe("Penalty area");
  }
});

test("a temporary loss of the touchline retains the wing but cannot extend its own timeout",()=>{
  const {frame,point}=wide();
  const locate=auto(frame), cropped=wide({touch:false}).frame;
  const pair=[foot(point(-5,26)),foot(point(5,26))];
  expect(locate(frame,0).landmark).toBe("Touchline");
  for(let ms=100;ms<=800;ms+=100) {
    const plane=locate(cropped,ms);
    expect(plane?.landmark).toBe("Camera tracking");
    const [a,b]=plane.project(pair).positions;
    expect(Math.abs(b[0]-a[0]-10)).toBeLessThan(.65);
  }
  expect(locate(cropped,801)?.project(pair) ?? null).toBeNull();
  expect(locate(frame,900).landmark).toBe("Touchline");
});

test("cuts, weak evidence, short seeks, jumps and rewinding discard the motion reference",()=>{
  const {frame}=end(1), partial=end(1,false).frame;
  const locate=auto(frame);
  const grating=blank();
  for(let y=0;y<h;y+=3) grating.fill(218,y*w,(y+1)*w);
  for(const cut of [blank(),grating,wide({halfway:false,circle:false}).frame,end(-1,false).frame]) {
    locate(frame,0);
    expect(locate(cut,40)).toBeNull();
    expect(locate(partial,80)).toBeNull();
  }
  for(const ms of [0,500,undefined]) {
    locate(frame,100);
    expect(locate(partial,ms)).toBeNull();
  }
  locate(frame,0);
  locate.reset();
  expect(locate(partial,40)).toBeNull();
});
