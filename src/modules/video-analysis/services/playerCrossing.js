// Only the small crop already read for tracking is inspected. A kit colour
// separates shirts from turf; it does not distinguish two teammates.
function colour(data,width,x,y,radius) {
  let r=0,g=0,b=0,n=0;
  for(let j=y-radius;j<=y+radius;j++) for(let i=x-radius;i<=x+radius;i++){
    const p=(j*width+i)*4;
    r+=data[p];g+=data[p+1];b+=data[p+2];n++;
  }
  return [r/n,g/n,b/n];
}

function kitProfile(data,w,h,unit) {
  const x=(w-1)/2, y=(h-1)/2;
  const shirt=colour(data,w,x,y-Math.round(unit*.7),2);
  const background=[-1,1].flatMap(a=>[-1,1].map(b=>colour(data,w,x+a*23,y+b*16,3)));
  const turf=shirt.map((_,i)=>{
    const v=background.map(c=>c[i]).sort((a,b)=>a-b);
    return (v[1]+v[2])/2;
  });
  const [r,g,b]=shirt.map((v,i)=>v-turf[i]);
  const norm=r*r+g*g+b*b;
  if (norm<52*52) return null;
  const columns=new Float32Array(w);
  return (pixels,offsetY)=>{
    columns.fill(0);
    const low=Math.round(y+offsetY-1.45*unit), high=Math.round(y+offsetY);
    if(low<2 || high>=h-2) return [];
    for(let j=low;j<=high;j++) for(let i=2;i<w-2;i++){
      const p=4*(j*w+i);
      const dr=pixels[p]-turf[0],dg=pixels[p+1]-turf[1],db=pixels[p+2]-turf[2];
      const dot=dr*r+dg*g+db*b;
      if(dot>.53*norm && dot*dot>.67*norm*(dr*dr+dg*dg+db*db)) columns[i]++;
    }
    const peaks=[];
    const sum=i=>columns[i-2]+2*columns[i-1]+3*columns[i]+2*columns[i+1]+columns[i+2];
    for(let i=3;i<w-3;i++){
      const value=sum(i), density=value/(9*(high-low+1));
      if(density<.22 || value<=sum(i-1)) continue;
      const start=i;
      while(i<w-4 && sum(i+1)===value) i++;
      if(sum(i+1)>value) continue;
      const peak={x:Math.round((start+i)/2)-x,density};
      const last=peaks.at(-1);
      if(last && peak.x-last.x<unit*.85){
        if (density>last.density) peaks[peaks.length-1]=peak;
      } else peaks.push(peak);
    }
    return peaks;
  };
}

function closest(peaks,target,range,minDensity) {
  let best;
  for(const p of peaks) {
    const distance=Math.abs(p.x-target);
    if(p.density>minDensity && distance<range) {
      range=distance;
      best=p;
    }
  }
  return best;
}

// Keep the approach independent of the appearance template. Once two
// shirts merge, matching that template alone can lock onto either player.
export function playerCrossing(w,h,halfH) {
  const unit=Math.max(6,Math.min(9,halfH*.48));
  const path=[];
  let profile, time=0, approach, contact, pending, exit, center;

  function accept(data,x,y,dt) {
    if(!dt) profile=kitProfile(data,w,h,unit);
    time+=dt;
    if(dt>250 || contact?.confirmed) path.length=0;
    if(contact?.confirmed) {
      exit={start:time,vx:contact.vx};
      contact=approach=pending=undefined;
    }
    path.push({x,y,time});
    while (path[0].time<time-380) path.shift();
  }

  // Only arm on lateral convergence observed over several frames, not
  // merely because two teammates are running side by side.
  function observeApproach(peaks,x,dt,now) {
    const first=path[0], last=path.at(-1), span=time-first.time;
    if(span<190 || path.length<3) return;
    const vx=(last.x-first.x)/span, vy=(last.y-first.y)/span;
    const target=last.x+vx*dt, dir=Math.sign(vx);
    center=closest(peaks,target-x,unit*.85,.32)?.x;
    if(Math.abs(vx)<unit*.0024 || Math.abs(vx)<Math.abs(vy)) return;
    const own=peaks.find(p=>Math.abs(x+p.x-target)<unit);
    const ahead=p=>p.density>.32 && (x+p.x-target)*dir>unit;
    const other=dir>0 ? peaks.find(ahead) : peaks.findLast(ahead);
    if(!other) return;
    const gap=(x+other.x-target)*dir;
    if(!approach || approach.dir!==dir || now-approach.time>360 || gap>=approach.gap) {
      approach={time:now,gap,dir};
    } else if(own && gap<unit*2.6 && approach.gap-gap>unit*.65 && now>approach.time) {
      const closing=(approach.gap-gap)/(now-approach.time);
      const meet=now+gap/Math.max(closing,Math.abs(vx));
      contact={time:now,target,vx,vy,y:last.y,meet,dir};
    }
  }

  // Look on either side of the projected meeting point. Different heights
  // let a partially visible shoulder separate from the shirt behind it.
  function resolve(data,x,y,now) {
    contact.confirmed=false;
    const age=now-contact.time, dir=contact.dir;
    const expected=contact.target+contact.vx*age;
    const dy=Math.round(contact.y-y+Math.max(-unit*.35,Math.min(unit*.35,contact.vy*age)));
    const until=contact.meet-now;
    const offset=Math.round(unit*.5);
    const middle=profile(data,dy);
    const rows=[...middle,...profile(data,dy+offset),...profile(data,dy-offset),...profile(data,dy+Math.round(unit*.75))];
    const others=[...middle,...profile(data,dy-Math.round(unit)),...profile(data,dy-Math.round(unit*1.4))];
    const separated=rows.filter(p=>others.some(o=>
      (o.x-p.x)*dir*Math.sign(until)>unit*.65 && o.density>.3));
    const nearest=closest(separated,expected-x,unit*1.35,0);
    if (!nearest || (until<=25 && until>=-120)) {
      pending=null;
      return null;
    }
    if(until<0) {
      const prior=pending;
      pending={x:x+nearest.x,now};
      if(!prior || Math.abs(pending.x-prior.x-contact.vx*(now-prior.now))>unit*.8) return null;
      // Two adjacent frames of a stationary teammate are not a return.
      if((pending.x-prior.x)*dir<=0) return null;
      contact.confirmed=true;
    }
    return {dx:nearest.x,dy};
  }

  // undefined: use the ordinary matcher. null: hold until confirmed.
  // An observed peak guides the matcher only while the crop is crowded.
  function inspect(data,x,y,dt,recovering) {
    center=undefined;
    if(!profile || !path.length) return;
    const now=time+dt;
    if(contact) return resolve(data,x,y,now);
    if(recovering) return;
    const peaks=profile(data,0);
    if(exit && now-exit.start<1600) {
      const last=path.at(-1);
      const predicted=last.x+exit.vx*dt-x;
      const options=[...peaks,...profile(data,Math.round(unit*.55)),...profile(data,Math.round(unit))];
      const best=closest(options,predicted,unit*.85,.22);
      if(best) {
        exit.vx=.8*exit.vx+.2*(best.x+x-last.x)/dt;
        return {dx:best.x,dy:0,guide:true};
      }
    }
    observeApproach(peaks,x,dt,now);
    if(contact) return resolve(data,x,y,now);
  }
  return {accept,inspect,get motion(){return contact?.vx;},get center(){return center;}};
}
