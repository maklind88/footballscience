// Store geometry in percentages of the decoded image. Distances and angles
// are screen-space so handles stay usable when the player resizes.
const bound = (n, min = 0, max = 100) => Math.max(min, Math.min(max, n));
const distance = (a,b,rect) => Math.hypot((a.x-b.x)*rect.width/100,(a.y-b.y)*rect.height/100);
const vertex = (g,i) => ({ x:g["x"+i], y:g["y"+i] });
export const isLine = tool => tool === "arrow" || tool === "line";

function corners(g) {
  return { x3:g.x2, y3:g.y1, x4:g.x1, y4:g.y2, ...g };
}

export function zoneVertices(g) {
  const full = corners(g);
  return [1,3,2,4].map(i => vertex(full,i));
}

export function curvePoint(g,t) {
  const at = k => (1-t)**2*g[k+"1"] + 2*(1-t)*t*g["q"+k] + t*t*g[k+"2"];
  return { x:at("x"), y:at("y") };
}

export function lineVertices(g) {
  return g.qx == null ? [vertex(g,1),vertex(g,2)]
    : Array.from({length:33},(_,i)=>curvePoint(g,i/32));
}

export function bow(g, rect) {
  const sign = g.x2 >= g.x1 ? 1 : -1;
  const dx = .45*sign*(g.y2-g.y1)*rect.height/rect.width;
  const dy = -.45*sign*(g.x2-g.x1)*rect.width/rect.height;
  const x = (g.x1+g.x2)/2, y = (g.y1+g.y2)/2;
  const side = x+dx<0 || x+dx>100 || y+dy<0 || y+dy>100 ? -1 : 1;
  return { ...g, qx:bound(x + side*dx), qy:bound(y + side*dy) };
}

export function snapEnd(a,b,rect) {
  const angle = Math.atan2((b.y-a.y)*rect.height,(b.x-a.x)*rect.width);
  const snapped = Math.round(angle/(Math.PI/4))*Math.PI/4;
  const length = distance(a,b,rect)*100;
  const dx = Math.cos(snapped)*length/rect.width, dy = Math.sin(snapped)*length/rect.height;
  const limit = (start,d) => Math.abs(d)<1e-8 ? 1 : ((d>0 ? 100 : 0)-start)/d;
  const scale = Math.min(1,limit(a.x,dx),limit(a.y,dy));
  return { x:bound(a.x+dx*scale), y:bound(a.y+dy*scale) };
}

export function handles({tool,geometry:g}) {
  if (isLine(tool)) {
    const mid = g.qx == null ? {x:(g.x1+g.x2)/2, y:(g.y1+g.y2)/2} : curvePoint(g,.5);
    return [{id:1,...vertex(g,1)}, {id:2,...vertex(g,2)}, {id:"bend",...mid}];
  }
  if (tool==="area") return [1,3,2,4].map(id=>({id,...vertex(corners(g),id)}));
  return [{id:"w",x:g.cx-g.rx,y:g.cy}, {id:"e",x:g.cx+g.rx,y:g.cy},
    {id:"n",x:g.cx,y:g.cy-g.ry}, {id:"s",x:g.cx,y:g.cy+g.ry}];
}

function nearSegment(p,a,b,rect) {
  const x = (b.x-a.x)*rect.width, y = (b.y-a.y)*rect.height;
  const dot = (p.x-a.x)*rect.width*x+(p.y-a.y)*rect.height*y;
  const t = bound(dot/(x*x+y*y || 1),0,1);
  return distance(p,{x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t},rect) <= 9;
}

function contains({tool,geometry:g},p,rect) {
  if (isLine(tool)) {
    const line=lineVertices(g);
    return line.some((b,i)=>i && nearSegment(p,line[i-1],b,rect));
  }
  if (tool!=="area") {
    return Math.hypot((p.x-g.cx)/(g.rx+500/rect.width),(p.y-g.cy)/(g.ry+500/rect.height))<=1;
  }
  const points=zoneVertices(g);
  let inside=false;
  for (const [i,a] of points.entries()) {
    const b=points[(i+1)%4];
    if (nearSegment(p,a,b,rect)) return true;
    if ((a.y>p.y)!==(b.y>p.y) && p.x<a.x+(p.y-a.y)*(b.x-a.x)/(b.y-a.y)) inside=!inside;
  }
  return inside;
}

export function pickShape(items, selected, point, rect) {
  if (selected) {
    const knob = handles(selected).sort((a,b)=>distance(a,point,rect)-distance(b,point,rect))[0];
    if (distance(knob,point,rect)<=12) return {item:selected, handle:knob.id};
  }
  const item = items.findLast(item => item.tool!=="track" && contains(item,point,rect));
  return item && {item,handle:"move"};
}

export function moveShape(item, dx, dy) {
  const g=item.geometry;
  if (g.cx!=null) {
    const center=(v,d,r)=>v+bound(d,Math.min(0,r-v),Math.max(0,100-r-v));
    return {...g,cx:center(g.cx,dx,g.rx),cy:center(g.cy,dy,g.ry)};
  }
  const axis = key=>key.includes("x") ? "x" : "y";
  const delta = (k,d) => {
    const values=Object.keys(g).filter(key=>axis(key)===k).map(key=>g[key]);
    return bound(d,-Math.min(...values),100-Math.max(...values));
  };
  const shift={x:delta("x",dx),y:delta("y",dy)};
  return Object.fromEntries(Object.keys(g).map(key=>[key,bound(g[key]+shift[axis(key)])]));
}

function validZone(g) {
  const points=zoneVertices(g);
  const cross=points.map((a,i)=>{
    const b=points[(i+1)%4],c=points[(i+2)%4];
    return (b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x);
  });
  return cross.every(n=>n>.01) || cross.every(n=>n<-.01);
}

export function editShape({item,handle,start}, p, rect, snap) {
  const g=item.geometry;
  if (handle==="move") return moveShape(item,p.x-start.x,p.y-start.y);
  if (handle==="bend") {
    const {x1,y1,x2,y2}=g;
    const middle={x:(x1+x2)/2,y:(y1+y2)/2};
    if (distance(p,middle,rect)<4) return {x1,y1,x2,y2};
    return {...g,qx:bound(2*p.x-middle.x),qy:bound(2*p.y-middle.y)};
  }
  if (item.tool==="area") {
    const next={...corners(g),["x"+handle]:p.x,["y"+handle]:p.y};
    return validZone(next) ? next : null;
  }
  if (isLine(item.tool)) {
    const opposite=vertex(g,handle===1 ? 2 : 1);
    if (distance(p,opposite,rect)<5) return null;
    const end=snap ? snapEnd(opposite,p,rect) : p;
    return {...g,["x"+handle]:end.x,["y"+handle]:end.y};
  }
  if (handle==="w" || handle==="e") return {...g,rx:Math.max(.4,Math.abs(p.x-g.cx))};
  return {...g,ry:Math.max(.6,Math.abs(p.y-g.cy))};
}
