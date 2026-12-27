// A click often spans several players. Match the compact shirt inside it,
// not the grass, advertising or another player near the edge of the ring.
function shirtMask(pixels, w, center) {
  let blue = 0, light = 0, dark = 0;
  for (let y = -7; y <= 5; y++) for (let x = -4; x <= 4; x++) {
    const i = 4 * (center + y*w + x);
    const r = pixels[i], g = pixels[i+1], b = pixels[i+2];
    const weight = 1 / (1 + (x*x+y*y*.4)/9);
    if (b > Math.max(r,g)+14 && g < 175) blue += weight;
    if (g > 163 && r > 160 && b > 135 && g-b < 50) light += weight;
    if (g < 95 && r < 98 && b > g-5 && b > r-7) dark += weight;
  }
  // A click on a bright squad number can miss the surrounding kit.
  // Check the upper back only when the central light patch is weak.
  if (blue<3 && light>=6 && light<18) {
    let upper=0;
    for(let y=-14;y<=-5;y++) for(let x=-4;x<=4;x++){
      const i=4*(center+y*w+x), r=pixels[i],g=pixels[i+1],b=pixels[i+2];
      if(b>Math.max(r,g)+18 && g<175) upper++;
    }
    if(upper>=12) blue+=upper/2;
  }
  if (blue >= 3 && blue*2.6+dark > light) {
    return (r,g,b) => {
      const contrast=b-Math.max(r,g);
      const shade=Math.min(.6,(101-Math.max(r,g))/50,(contrast+20)/32);
      return Math.max(0, shade, Math.min(1,(contrast+5)/28,(179-g)/65));
    };
  }
  if (light >= 6) return lightKit;
  if (dark >= 6) {
    return (r,g,b) => Math.min(1, Math.max(0,(115-Math.max(r,g))/50), Math.max(0,(b-g+12)/16));
  }
}

function lightKit(r,g,b) {
  return Math.min(1, Math.max(0,(Math.min(r,g,b+24)-145)/53), Math.max(0,(55-Math.abs(g-b))/22));
}

function shirtAppearance(pixels, w, h, halfH) {
  if (halfH < 14) return null;
  const mid = (w*h-1)/2;
  const mask = shirtMask(pixels, w, mid);
  if (!mask) return null;
  // White lines and advertising reach full density. For light kits
  // prefer texture; for darker kits give the shirt core more weight.
  const light=mask===lightKit;
  const weight=light ? .38 : .42;
  const densityCap=light ? .65 : .82;
  const sums = new Float32Array(w*h);
  const scores = new Float32Array(w*h);
  const x0 = (w-1)/2, y0 = (h-1)/2;
  let anchor, recent;
  const indexes=[];
  for(let y=-10;y<=10;y+=2)for(let x=-6;x<=6;x+=2)indexes.push(mid+y*w+x);
  const values=new Float32Array(w*h);

  // Summed-area table keeps the cost independent of the size of the shirt.
  function scan(data) {
    for (let y=1; y<h; y++) {
      let row=0;
      for (let i=y*w+1; i<(y+1)*w; i++) {
        const p=i*4;
        values[i]=(data[p]+data[p+1]+data[p+2])/3;
        row += mask(data[p], data[p+1], data[p+2]);
        sums[i]=sums[i-w]+row;
      }
    }
    for (let y=10; y<h-10; y++) for (let x=7; x<w-7; x++) {
      const i=y*w+x;
      scores[i]=area(i,3,5)*.65+area(i,5,8)*.35;
    }
  }
  function area(i,a,b) {
    const top=i-(b+1)*w, bot=i+b*w;
    return (sums[bot+a]-sums[bot-a-1]-sums[top+a]+sums[top-a-1])/((2*a+1)*(2*b+1));
  }
  function template(i) {
    const v=Float32Array.from(indexes,k=>values[k+i]);
    const mean=v.reduce((a,b)=>a+b,0)/v.length;
    let norm=0;
    for(let j=0;j<v.length;j++){v[j]-=mean;norm+=v[j]*v[j];}
    norm=Math.sqrt(norm)||1;
    for(let j=0;j<v.length;j++)v[j]/=norm;
    return v;
  }
  function similarity(i) {
    let sum=0,squares=0,first=0,last=0;
    for(let j=0;j<indexes.length;j++){
      const v=values[indexes[j]+i];
      sum+=v;squares+=v*v;first+=anchor[j]*v;last+=recent[j]*v;
    }
    const len=Math.sqrt(Math.max(1,squares-sum*sum/indexes.length));
    return (.3*first+.7*last)/len;
  }
  function locate(px,py,range,side,fast=false,centerOnly=false) {
    let best;
    const sx=Math.max(7,Math.ceil(x0+px-range)), ex=Math.min(w-8,Math.floor(x0+px+range));
    const sy=Math.max(10,Math.ceil(y0+py-range)), ey=Math.min(h-11,Math.floor(y0+py+range));
    for (let j=sy;j<=ey;j++) for(let i=sx;i<=ex;i++) {
      const density=scores[j*w+i];
      if (density<.08) continue;
      const x=i-x0, y=j-y0, d=(x-px)**2+(y-py)**2;
      if(side && (x-side.x)*side.dir < 6) continue;
      const fit=recent&&!centerOnly?similarity(j*w+i-mid):0;
      const score=recent&&!centerOnly
        ? weight*Math.min(densityCap,density)+(1-weight)*fit-(fast ? .005 : .015)*Math.sqrt(d)-(fast ? .00035 : .00125)*d
        : density-.018*Math.sqrt(d);
      if(!best || score>best.score)best={x,y,density,score};
    }
    return best;
  }
  scan(pixels);
  const seed=locate(0,0,5);
  if(!seed || seed.density<.15 || seed.density>.99) return null;
  const offsetX=seed.x, offsetY=seed.y;
  anchor=recent=template(offsetX+offsetY*w);
  const minimum=Math.max(.095,seed.density*.19);
  function accept(point) {
    recent=template(point.x+point.y*w);
  }

  function match(px,py,side,fast,recenter) {
    // A still shirt already matches both templates. Don't let a denser
    // stripe on the same shirt pull the centre away from the click.
    if (recenter && Math.abs(px-offsetX)<.5 && Math.abs(py-offsetY)<.5) {
      const offset=offsetX+offsetY*w;
      const density=scores[mid+offset];
      if (density>=seed.density*.9 && similarity(offset)>.995) {
        return {x:offsetX,y:offsetY,density,score:1};
      }
    }
    const candidate=locate(px,py,side ? 12 : 20,side,fast);
    if(!candidate)return null;
    // A narrow visible shoulder can pull the template onto a background
    // edge. Only recenter on strong, adjacent foreground, never across a gap.
    if(recenter && candidate.density < seed.density*(light ? .56 : .8)){
      const core=locate(candidate.x,candidate.y,5,null,false,true);
      if(core && core.density>candidate.density+(light ? .21 : .13) && core.density>seed.density*(light ? .65 : .46)){
        candidate.x=Math.round((candidate.x+core.x)/2);
        candidate.y=Math.round((candidate.y+core.y)/2);
        candidate.density=scores[mid+candidate.y*w+candidate.x];
      }
    }
    if(candidate.density<minimum || (candidate.density<seed.density*.28 && candidate.score<.36))return null;
    return candidate;
  }

  // Compare independent shirt centres along the direction of travel.
  // Measure closing speed rather than assuming both players are moving.
  function peaks(px,py) {
    const row=Math.round(y0+py), centre=Math.round(x0+px);
    const list=[];
    for(let i=Math.max(8,centre-31);i<=Math.min(w-9,centre+31);i++){
      let density=Math.max(.18,minimum),best;
      for(let j=Math.max(10,row-7);j<=Math.min(h-11,row+7);j++){
        const v=scores[j*w+i]-.008*Math.abs(j-row);
        if(v>density){density=v;best=j;}
      }
      if(!best)continue;
      const previous=list.at(-1);
      if(previous && i-x0-previous.x<8) {
        if(density<=previous.density)continue;
        list.pop();
      }
      list.push({x:i-x0,y:best-y0,density});
    }
    return list;
  }
  return {scan, match, peaks, accept, offsetX, offsetY};
}

export function shirtTrack(pixels, w, h, halfH) {
  const appearance=shirtAppearance(pixels,w,h,halfH);
  if(!appearance)return null;
  const {offsetX, offsetY, peaks}=appearance;
  const history=[];
  let contact, pending, x=0, age=0, vx=0, vy=0;

  function approach(px,py,now) {
    const list=peaks(px,py);
    let own;
    for(const p of list){
      if(Math.abs(p.x-px)<=5 && (!own || Math.abs(p.x-px)<Math.abs(own.x-px))) own=p;
    }
    while(history.length && now-history[0].time>500)history.shift();
    if(!own)return;
    for(const p of list){
      const distance=p.x-own.x, dir=Math.sign(distance), gap=Math.abs(distance);
      // A peak clipped at the search boundary underestimates closing speed.
      const depth=Math.abs(p.y-own.y);
      if(gap<8 || Math.abs(p.x-px)>29 || depth>12)continue;
      // A fast pass may only have three distinct observations before
      // overlap. Require a shrinking gap on both intervals in that case.
      const prev=history.find(item=>{
        if(item.dir!==dir || item.gap<gap+5 || now-item.time<125) return false;
        if(item.gap>gap+6 && now-item.time>=175) return true;
        return history.some(m=>m.time>item.time && m.time<now && m.dir===dir &&
          m.gap>=gap+2 && m.gap<item.gap);
      });
      if(prev && gap<=21 && depth<=8){
        const span=now-prev.time;
        const speed=(x+own.x-prev.x)/span;
        const closing=(prev.gap-gap)/span;
        if(closing>.021 && speed*dir>=0 && closing>Math.abs(speed)*.7 && gap/closing<610){
          contact={dir,meet:now+gap/closing,vx:speed,time:now,x:x+own.x};
          return;
        }
      }
      history.push({dir,gap,time:now,x:x+own.x});
    }
  }

  function next(data,dt,recovering,confirm) {
    appearance.scan(data);
    let px=offsetX+vx*dt;
    const py=offsetY+vy*dt;
    const now=age+dt;
    if(!contact&&!recovering)approach(px,py,now);
    let side;
    if(contact){
      px=contact.x+contact.vx*(now-contact.time)-x;
      if(now>=contact.meet-90){
        if(now<contact.meet+80){
          pending=undefined;
          return null;
        }
        const list=peaks(px,py);
        const other=list.find(p=>(px-p.x)*contact.dir>4 && Math.abs(px-p.x)<26);
        if(!other || !list.some(p=>(p.x-other.x)*contact.dir>=8 && Math.abs(p.x-px)<12)) {
          pending=undefined;
          return null;
        }
        side={dir:contact.dir,x:other.x};
      }
    }
    const fast=age<140 || Math.abs(vx)>.06 || Math.abs(vy)>.04;
    const candidate=appearance.match(px,py,side,fast,!contact&&!recovering);
    if(!candidate || candidate.score<(recovering ? .17 : .11)){
      pending=undefined;
      return null;
    }
    const dx=candidate.x-offsetX, dy=candidate.y-offsetY;
    if(recovering) {
      // At a fork a second plausible shirt on the other side of the
      // prediction invalidates both observations, even if they repeat.
      if(!side && Math.abs(candidate.x-px)>4){
        const other=appearance.match(px,py,{dir:Math.sign(px-candidate.x),x:px},fast,false);
        if(other && other.score>=candidate.score-.05){
          pending=undefined;
          return null;
        }
      }
      const prior=pending;
      pending={dx,dy,dt,score:candidate.score};
      if(!prior || dt<=prior.dt || dt-prior.dt>180)return null;
      const residual=Math.hypot(dx-prior.dx-vx*(dt-prior.dt),dy-prior.dy-vy*(dt-prior.dt));
      if(residual>4)return null;
      // Recover the first observation only after the second confirms it.
      // Never create points inside the preceding occlusion.
      if(residual<=3 && Math.min(prior.score,candidate.score)>=.28)confirm?.(prior);
      pending=undefined;
    }
    if(side){contact=undefined;history.length=0;}
    if(!contact && candidate.density>.16)appearance.accept(candidate);
    const gain=age<100 ? .85 : .32;
    age+=dt;
    x+=dx;
    vx=(1-gain)*vx+gain*dx/dt;
    vy=(1-gain)*vy+gain*dy/dt;
    return {dx,dy};
  }
  return {next, get crossing(){return Boolean(contact);}};
}
