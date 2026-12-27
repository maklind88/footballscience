import { playerCrossing } from "./playerCrossing.js";
import { shirtTrack } from "./shirtTrack.js";
import { shirtRecovery } from "./jointShirts.js";
import { localFrames, readPixels } from "./fsVisionEngine.js";
import { kitMotion } from "./kitMotion.js";
import { visionRecovery } from "./visionRecovery.js";
import { MAX_TRACK_GAP_MS, MAX_REACQUIRE_MS } from "./occlusionReturn.js";

export { MAX_TRACK_GAP_MS };
const normalRate=2.5, maxRetries=3;

// Short, coach-seeded image track. No identity inference or pitch calibration.
// Search a small crop around the previous observation, not the entire frame.
export function playerPatch(width, height, geometry) {
  const scale = Math.min(1, 1120 / width);
  const w = Math.round(width * scale), h = Math.round(height * scale);
  const halfW = Math.max(5, Math.min(14, Math.round(geometry.rx * w * .008)));
  const halfH = Math.max(7, Math.min(23, Math.round(geometry.ry * h * .008)));
  const padding = 34;
  const cropWidth = 2*(padding+halfW)+3, cropHeight = 2*(padding+halfH)+3;
  const crossing=playerCrossing(cropWidth,cropHeight,halfH);
  const offsets = [];
  for (let y = -halfH; y <= halfH; y += Math.ceil(halfH/8)) {
    for (let x = -halfW; x <= halfW; x += Math.ceil(halfW/5)) {
      const i = 4*((y+halfH+padding+1)*cropWidth + x+halfW+padding+1);
      offsets.push(i, i+1, i+2);
    }
  }
  let cx = Math.round(geometry.cx*w/100), cy = Math.round(geometry.cy*h/100);
  let vx = 0, vy = 0, anchor, recent, uncertain = 0, pending;
  let originalColor, recentColor, shirtTracker, confirmed;
  const n = offsets.length;
  const smoothed = new Uint8Array(cropHeight*cropWidth*4);
  const candidates = new Float32Array((padding+1)**2 * 3);

  // Defocus single-pixel noise and jersey details without blurring the entire video.
  function smooth(pixels) {
    const row = 4*cropWidth;
    for (let i=row+4; i<pixels.length-row-4; i++) {
      smoothed[i] = (pixels[i]*4 + pixels[i-4] + pixels[i+4] + pixels[i-row] + pixels[i+row]) >> 3;
    }
    return smoothed;
  }

  function sample(data, offset) {
    const values = Float32Array.from(offsets, i => data[i+offset]);
    const mean = [0,0,0];
    for (let i=0; i<n; i++) mean[i%3] += values[i]*3/n;
    let variance = 0;
    for (let i=0; i<n; i++) {
      values[i] -= mean[i%3];
      variance += values[i]*values[i];
    }
    if (variance/n < 64) return null;
    const length = Math.sqrt(variance);
    for (let i=0; i<n; i++) values[i] /= length;
    return values;
  }

  function shirt(data,x,y) {
    const center=4*(((cropHeight-1)/2+y)*cropWidth+(cropWidth-1)/2+x);
    const rgb=[0,0,0];
    for (let j=-2;j<=2;j++) for (let i=-1;i<=1;i++) {
      const offset=center+4*(Math.round(j*halfH/5)*cropWidth+Math.round(i*halfW/3));
      for (let k=0;k<3;k++) rgb[k]+=data[offset+k]/15;
    }
    return rgb;
  }
  function difference(rgb,ref) {
    return Math.hypot(rgb[0]-ref[0],rgb[1]-ref[1],rgb[2]-ref[2]);
  }

  function observe(data,dt,recovering,shiftX,shiftY) {
    if (!anchor) {
      anchor = recent = sample(data, 0);
      shirtTracker=shirtTrack(data,cropWidth,cropHeight,halfH);
      originalColor = recentColor = shirt(data,0,0);
      return Boolean(anchor);
    }
    if(shirtTracker) {
      const move=shirtTracker.next(data,dt,recovering,prior=>{
        const x=cx+prior.dx, y=cy+prior.dy;
        if(x>=0 && x<w && y>=0 && y<h) confirmed={dt:prior.dt,position:[x*100/w,y*100/h]};
      });
      if(!move || cx+move.dx<0 || cy+move.dy<0 || cx+move.dx>=w || cy+move.dy>=h) return false;
      cx+=move.dx;
      cy+=move.dy;
      return true;
    }
    const match=crossing.inspect(data,cx+shiftX,cy+shiftY,dt,recovering);
    if(match===null) return false;
    const range = recovering ? Math.min(padding,halfW*2+6) : Math.min(padding, Math.max(12, Math.ceil(dt*.22)));
    const predictedX = vx*dt-shiftX, predictedY = vy*dt-shiftY;
    let best = .32, dx, dy, used = 0;
    // Normalised correlation: update the short-term appearance, but keep
    // the original shirt as a reference to reduce drift during crossings.
    function score(x,y) {
      const u=cx+shiftX+x, v=cy+shiftY+y;
      if (Math.abs(x)>range || Math.abs(y)>range || u<halfW || v<halfH
        || u>=w-halfW || v>=h-halfH) return;
      let r=0, g=0, b=0, squares=0, first=0, last=0;
      const base = 4*(y*cropWidth+x);
      for (let i=0; i<n; i+=3) {
        const k = base+offsets[i];
        const red=data[k], green=data[k+1], blue=data[k+2];
        r+=red; g+=green; b+=blue;
        squares+=red*red+green*green+blue*blue;
        first+=anchor[i]*red+anchor[i+1]*green+anchor[i+2]*blue;
        last+=recent[i]*red+recent[i+1]*green+recent[i+2]*blue;
      }
      // Remove the mean per channel; even a uniformly green patch has
      // high apparent variance when all RGB samples share a single mean.
      const length = Math.sqrt(Math.max(0,squares-3*(r*r+g*g+b*b)/n));
      if (length < 8*Math.sqrt(n)) return;
      const distance = Math.hypot(x-predictedX, y-predictedY);
      if (recovering && (first < .42*length || last < .48*length || distance>halfW*1.7)) return;
      // A turn may hide the original shirt pattern. Allow a strong recent
      // match only inside the predicted player's body, never across a jump.
      const nearby = distance <= halfW*.4 && last >= .55*length;
      if (first < .12*length && !nearby) return;
      const similarity = Math.max(.32*first+.68*last, nearby ? .78*last : 0);
      const quality = similarity/length - .12*distance/range;
      if (quality > .32 && quality >= best-.065 && used < candidates.length) {
        candidates[used++] = x;
        candidates[used++] = y;
        candidates[used++] = quality;
      }
      if (quality > best) { best = quality; dx=x; dy=y; }
    }
    if(match) {
      const x=match.dx, y=match.dy;
      const u=cx+shiftX+x, v=cy+shiftY+y;
      if(Math.abs(x)>padding || Math.abs(y)>padding || u<halfW || v<halfH || u>=w-halfW || v>=h-halfH) return false;
      // Keep matching vertical motion while the shirt fixes the horizontal
      // coordinate. Do not train the template on the intervening frames.
      if(match.guide) for(let j=-3;j<=3;j++) score(x,j);
      const row=best>.55 ? dy : y;
      const next=sample(data,4*(row*cropWidth+x));
      if(!next) return false;
      recent=next;
      recentColor=shirt(data,x,row);
      uncertain=0;
      vx=(x+shiftX)/dt;
      vy=(row+shiftY)/dt;
      cx+=x+shiftX;
      cy+=row+shiftY;
      return true;
    }
    for (let y=-range;y<=range;y+=2) for (let x=-range;x<=range;x+=2) score(x,y);
    // The coarse grid can miss the centre on odd-sized frame steps.
    const px = Math.round(predictedX), py = Math.round(predictedY);
    for (let y=py-4;y<=py+4;y++) for (let x=px-4;x<=px+4;x++) score(x,y);
    if (dx === undefined) return false;
    const bx=dx, by=dy;
    for (let y=by-1;y<=by+1;y++) for (let x=bx-1;x<=bx+1;x++) score(x,y);
    // Two distinct, equally plausible shirts at a crossing are not evidence
    // of identity. Stop before switching players unless motion breaks the tie.
    if (recovering || Math.hypot(dx-predictedX,dy-predictedY) > halfW*.35) {
      for (let i=0;i<used;i+=3) {
        if (candidates[i+2] >= best-(recovering ? .065 : .035) &&
          Math.hypot((dx-candidates[i])/halfW,(dy-candidates[i+1])/halfH) > 1.12) return false;
      }
    }
    if(!recovering && crossing.center!==undefined && Math.abs(dx-crossing.center)<halfW*.8)
      dx=Math.round((dx+2*crossing.center)/3);
    const color=shirt(data,dx,dy);
    if (difference(color,originalColor)>110 && difference(color,recentColor)>90) return false;
    if (recovering) {
      if (best<.58 || difference(color,originalColor)>95 || difference(color,recentColor)>85) return false;
      // A possible return isn't evidence yet. Confirm the same motion in
      // the next observation before changing the template or emitting a point.
      const prior=pending;
      pending={dx,dy};
      if (!prior || Math.hypot(dx-prior.dx,dy-prior.dy)>halfW*.8) return false;
    }
    // A turning player can look different for a few frames. Only tolerate
    // a weaker match close to the predicted motion, never across a jump.
    if (best < .48) {
      if (best < .35 || uncertain >= 3 || Math.hypot(dx-predictedX,dy-predictedY) > halfW*.55) return false;
    }
    const next = sample(data,4*(dy*cropWidth+dx));
    if (!next) return false;
    uncertain = best < .48 ? uncertain+1 : 0;
    recent = next;
    recentColor=color;
    dx+=shiftX;
    dy+=shiftY;
    vx = .35*vx+.65*dx/dt;
    vy = .35*vy+.65*dy/dt;
    cx+=dx;
    cy+=dy;
    return true;
  }

  return {
    cropWidth, cropHeight,
    get confirmed(){return confirmed;},
    get crossing(){return shirtTracker?.crossing ?? (crossing.motion!==undefined);},
    read(ctx, video, dt, recovering=false, observeCrop, elapsed=0) {
      confirmed=undefined;
      const shiftX=recovering ? Math.round((crossing.motion??vx)*dt) : 0;
      const shiftY=recovering ? Math.round(vy*dt) : 0;
      const left=cx+shiftX-(cropWidth-1)/2,top=cy+shiftY-(cropHeight-1)/2;
      const pixels=readPixels(ctx,video,-left,-top,w,h,cropWidth,cropHeight);
      observeCrop?.(pixels,left,top,elapsed,video);
      const prior=pending;
      const found=observe(smooth(pixels),dt,recovering,shiftX,shiftY);
      if(found && !shirtTracker) crossing.accept(smoothed,cx,cy,dt);
      if (found || pending===prior) pending=undefined;
      return found ? [cx*100/w, cy*100/h] : null;
    },
  };
}

// Use the extra frames for matching, but keep the normal saved cadence.
// Never thin the endpoints of an occlusion or create a gap over 250 ms.
function appendObservation(points,elapsed,position,hidden) {
  const previous=points.at(-1), before=points.at(-2);
  if (before && !hidden && !previous[3] && previous[0]-before[0]<60 && elapsed-before[0]<=250) {
    points.pop();
  }
  points.push([elapsed,...position,...(hidden ? [1] : [])]);
}

// Local originals and Companion support random access. Seek the paused
// decoder to a source-clock grid instead of sampling display callbacks.
// 15 Hz leaves room for the endpoints within the 120-point save limit.
export async function fixedFrames(scan,src,atMs,durationMs,signal,read) {
  const steps=Math.ceil(durationMs*15/1000);
  let step=0,timeout,deadline,abort;
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const fail=()=>reject(new Error("Unable to read video frames. Check the original file."));
    abort=()=>reject(signal.reason);
    // Seeking long GOPs can take >12s in total even when each frame
    // arrives promptly. Bound both a stalled decoder and the entire job.
    deadline=setTimeout(fail,35000);
    timeout=setTimeout(fail,12000);
    signal.addEventListener("abort",abort,{once:true});
    scan.onerror=fail;
    const seek=()=>{
      const elapsed=Math.round(++step*durationMs/steps);
      const target=(atMs+elapsed)/1000;
      scan.onseeked=()=>{
        if(signal.aborted || scan.seeking)return;
        if(scan.readyState<2 || Math.abs(scan.currentTime-target)>.002)return fail();
        try {
          if(!read(elapsed) || signal.aborted || step===steps)return resolve();
          clearTimeout(timeout);
          timeout=setTimeout(fail,12000);
          seek();
        } catch(error){reject(error);}
      };
      scan.currentTime=target;
    };
    scan.onloadedmetadata=()=>{
      try {seek();} catch(error){reject(error);}
    };
    scan.src=src;
  }).finally(()=>{
    clearTimeout(timeout);
    clearTimeout(deadline);
    signal.removeEventListener("abort",abort);
    scan.onseeked=scan.onloadedmetadata=scan.onerror=null;
  });
}

export async function followPlayer(video, geometry, atMs, durationMs, signal, progress, group, vision) {
  const doc = video.ownerDocument;
  const canvas = doc.createElement("canvas");
  let patch = playerPatch(video.videoWidth,video.videoHeight,geometry);
  canvas.width = patch.cropWidth;
  canvas.height = patch.cropHeight;
  const ctx = canvas.getContext("2d",{willReadFrequently:true});
  const local=localFrames(video.currentSrc);
  const scale=Math.min(1,1120/video.videoWidth);
  const w=Math.round(video.videoWidth*scale),h=Math.round(video.videoHeight*scale);
  const motion=local ? kitMotion(w,h) : null;
  const nearby=local ? visionRecovery(w,h,patch.cropWidth,patch.cropHeight) : null;
  const observeCrop=local ? (data,x,y,ms,frame)=>{
    motion.observe(data,patch.cropWidth,patch.cropHeight,x,y,ms);
    if(nearby.atEdge(x,y))nearby.search(ctx,frame,ms);
    else nearby.observe(data,x,y,ms);
  } : null;
  const anchor = patch.read(ctx,video,0,false,observeCrop);
  if (!anchor) throw new Error("Select a clearer view of the player.");
  const points = [[0, ...anchor]];
  const scan = doc.createElement("video");
  scan.muted = scan.playsInline = true;
  if (video.crossOrigin) scan.crossOrigin = video.crossOrigin;
  if (!local && !scan.requestVideoFrameCallback) throw new Error("Tracking requires video frame access in this browser.");
  let callback, timer;
  try {
    if(local){
      let hidden=false,previous=0;
      const recovery=shirtRecovery(video,anchor);
      const consume=(elapsed,frame)=>{
        group?.read(frame,elapsed);
        const last=points.at(-1)[0],dt=elapsed-last;
        if(dt>MAX_TRACK_GAP_MS){
          nearby.search(ctx,frame,elapsed);
          const confirmed=recovery.recover(frame,elapsed,points,group?.peers);
          if(confirmed){
            const [,cx,cy]=confirmed.at(-1);
            const next=playerPatch(video.videoWidth,video.videoHeight,{...geometry,cx,cy});
            if(next.read(ctx,frame,0)){
              patch=next;
              points.push(...confirmed);
              previous=elapsed;
              hidden=false;
            }
          }
          progress(elapsed);
          return dt<MAX_REACQUIRE_MS || !hidden || Boolean(group) || nearby.recent(elapsed);
        }
        const position=patch.read(ctx,frame,dt,hidden,observeCrop,elapsed);
        motion.check(elapsed,position);
        if(position && hidden && patch.confirmed && last+patch.confirmed.dt===previous){
          appendObservation(points,previous,patch.confirmed.position,true);
          hidden=false;
        }
        if(position){
          appendObservation(points,elapsed,position,hidden);
          if(!hidden && !patch.crossing)recovery.observe(frame,elapsed,position);
        }
        hidden=!position;
        previous=elapsed;
        progress(elapsed);
        return true;
      };
      if(vision?.replay)await vision.replay(signal,consume);
      else await fixedFrames(scan,video.currentSrc,atMs,durationMs,signal,elapsed=>{
        vision?.capture(scan,elapsed,points.at(-1));
        return consume(elapsed,scan);
      });
      const checked=motion.verify(points);
      const result=hidden ? nearby.extend(checked,durationMs,group?.peers) : checked;
      if(result.at(-1)[0]<200)throw new Error("Track lost. Select a clearer frame or a tighter area.");
      return {points:result,lost:hidden && result===checked};
    }
    // Streamed sources may not support repeated short range seeks.
    return await new Promise((resolve,reject) => {
      signal.throwIfAborted();
      const fail = () => reject(new Error("Unable to follow this video. Check the original file."));
      const finish = lost => points.length > 1 && points.at(-1)[0] >= 200
        ? resolve({ points, lost }) : reject(new Error("Track lost. Select a clearer frame or a tighter area."));
      let lastSample=0, hidden=false, fineUntil=0, retries=0;
      function retry() {
        // Only the private decoder seeks. A missed match never updates the
        // reference patch. Preserve the two-observation rule after occlusion.
        retries++;
        fineUntil=lastSample+650;
        progress(lastSample,true);
        scan.pause();
        scan.currentTime = (atMs+lastSample)/1000;
      }
      function step(_, info) {
        if (signal.aborted) return;
        const elapsed = Math.round(info.mediaTime*1000)-atMs;
        const dt = elapsed-points.at(-1)[0];
        if (elapsed-lastSample > 250) return retries<maxRetries ? retry() : finish(true);
        if (elapsed > durationMs) return finish(hidden);
        if (dt > MAX_TRACK_GAP_MS && !group) return finish(true);
        // Take an actual frame near the end instead of extending the
        // last known position when the fast decoder skips the boundary.
        const nearEnd = durationMs-elapsed<=250;
        if (nearEnd && scan.playbackRate!==1) scan.playbackRate=1;
        if (elapsed-lastSample >= (fineUntil || nearEnd ? 30 : 60)) {
          let position;
          try {
            group?.read(scan,elapsed);
            if(dt<=MAX_TRACK_GAP_MS)position = patch.read(ctx,scan,dt,hidden);
          } catch { return fail(); }
          if (!position && !hidden && !fineUntil) {
            if (patch.crossing) {
              // Sample the separation densely without seeking back into
              // the overlap or slowing the coach's visible video.
              fineUntil=elapsed;
              scan.playbackRate=1;
            } else if(retries<maxRetries) return retry();
          }
          if (position && hidden && patch.confirmed && points.at(-1)[0]+patch.confirmed.dt===lastSample) {
            appendObservation(points,lastSample,patch.confirmed.position,true);
            hidden=false;
          }
          lastSample=elapsed;
          if (position) appendObservation(points,elapsed,position,hidden);
          hidden=!position;
          if (fineUntil && elapsed>=fineUntil && !hidden) {
            fineUntil=0;
            scan.playbackRate=nearEnd ? 1 : normalRate;
          }
          if (!fineUntil) progress(elapsed);
        }
        callback = scan.requestVideoFrameCallback(step);
      }
      timer = setTimeout(fail, 12000);
      signal.addEventListener("abort", () => reject(signal.reason), {once:true});
      scan.onerror = fail;
      scan.onended = () => finish(hidden);
      scan.onloadedmetadata = () => { scan.currentTime = atMs/1000; };
      scan.onseeked = () => {
        scan.playbackRate = fineUntil ? 1 : normalRate;
        callback = scan.requestVideoFrameCallback(step);
        scan.play().catch(fail);
      };
      scan.src = video.currentSrc;
    });
  } finally {
    clearTimeout(timer);
    scan.onerror = scan.onended = scan.onloadedmetadata = scan.onseeked = null;
    if (callback != null) scan.cancelVideoFrameCallback(callback);
    scan.pause();
    scan.removeAttribute("src");
    scan.load();
    canvas.width = canvas.height = 0;
  }
}
