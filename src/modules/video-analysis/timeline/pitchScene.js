import * as THREE from "../../../vendor/three-r180/three.module.min.js";

export function createPitchScene(host, length, width, training=false) {
  const renderer = new THREE.WebGLRenderer({ antialias:true, preserveDrawingBuffer:true });
  renderer.setPixelRatio(Math.min(2, host.ownerDocument.defaultView.devicePixelRatio));
  host.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0d382d);
  const camera = new THREE.OrthographicCamera(-1,1,1,-1,.1,600);
  const sunlight = new THREE.DirectionalLight(0xfff4d8,2);
  sunlight.position.set(4,12,-6);
  scene.add(sunlight, new THREE.HemisphereLight(0xffffff,0xb5eac7,1.9));
  const materials = new Map();
  function mesh(geo, color, x, y, z, parent=scene) {
    if (!materials.has(color)) materials.set(color, new THREE.MeshStandardMaterial({ color, roughness:.94 }));
    const obj = new THREE.Mesh(geo, materials.get(color));
    obj.position.set(x,y,z);
    parent.add(obj);
    return obj;
  }
  const L = length/2, W = width/2;
  const line = (x,z,dx,dz) => mesh(new THREE.BoxGeometry(dx,.025,dz),0xf1ffe7,x,.02,z);
  function ring(x,z,r,thickness,color=0xffffff,parent=scene) {
    const obj = mesh(new THREE.RingGeometry(r-thickness,r,80), color, x,.05,z,parent);
    obj.rotation.x = -Math.PI/2;
    return obj;
  }
  for (let i=0; i<18; i++) {
    mesh(new THREE.BoxGeometry(length/18+.01,.1,width),i%2 ? 0x398654 : 0x418f5b,-L+(i+.5)*length/18,-.05,0);
  }
  if (!training) {
    line(0,0,.18,width);
    ring(0,0,9.15,.18);
    ring(0,0,.28,.28);
  }
  for (const sign of [-1,1]) {
    line(0,sign*W,length,.18);
    line(sign*L,0,.18,width);
    if (training) continue;
    for (const [depth,half] of [[16.5,20.16],[5.5,9.16]]) {
      line(sign*(L-depth),0,.18,half*2);
      for (const side of [-1,1]) line(sign*(L-depth/2),side*half,depth,.18);
    }
    ring(sign*(L-11),0,.25,.25);
    for (const side of [-1,1]) mesh(new THREE.BoxGeometry(.16,2.44,.16),0xffffff,sign*L,1.22,3.66*side);
    mesh(new THREE.BoxGeometry(.16,.16,7.48),0xffffff,sign*L,2.44,0);
  }

  function player(i) {
    const group = new THREE.Group();
    const color = i%2 ? 0xffcc39 : 0x1774fa;
    const pale = i%2 ? 0xffe169 : 0x9adfff;
    ring(0,0,1.12,.16,pale,group);
    mesh(new THREE.CylinderGeometry(.58,.65,.32,24),0x152642,0,.23,0,group);
    mesh(new THREE.CapsuleGeometry(.53,.54,6,16),color,0,1.07,0,group);
    mesh(new THREE.SphereGeometry(.39,16,12),0xffe2bf,0,2.12,0,group);
    scene.add(group);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(3*32),3));
    const trail = new THREE.Line(geo,new THREE.LineBasicMaterial({color:pale}));
    trail.frustumCulled = false;
    scene.add(trail);
    return { group, trail };
  }

  const players = [];
  const badges=[];
  function showIds(w,h) {
    const placed=[];
    for(let i=0;i<players.length;i++){
      const {group}=players[i];
      if(!badges[i]){
        const label=host.ownerDocument.createElement("span");
        label.className="fs-vision-id";
        label.textContent=String.fromCharCode(65+i);
        host.append(label);
        badges.push(label);
      }
      const label=badges[i];
      label.hidden=!group.visible;
      if(label.hidden)continue;
      const p=a.copy(group.position).project(camera);
      const x=Math.round((1+p.x)*w/2);
      let y=Math.round((1-p.y)*h/2)-22;
      while(placed.some(q=>Math.abs(x-q.x)<19 && Math.abs(y-q.y)<19))y-=19;
      placed.push({x,y});
      label.style.transform=`translate(${x-9}px,${y-9}px)`;
    }
  }
  const football=mesh(new THREE.SphereGeometry(.48,16,12),0xffffff,0,.48,0);
  const outline=ring(0,0,.8,.22,0x10232e);
  const link = mesh(new THREE.BoxGeometry(1,.1,.18),0xffffff,0,.15,0);
  const a = new THREE.Vector3();
  function draw(positions, history, { angle, elevation, zoom, distance, pair=[0,1], ball, identities, focusScale, framing }) {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    if (renderer.domElement.clientWidth !== w || renderer.domElement.clientHeight !== h) renderer.setSize(w,h,true);
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const vertical = Math.sin(elevation);
    const extentX = Math.abs(L*cos)+Math.abs(W*sin);
    const extentZ = Math.abs(W*cos)+Math.abs(L*sin);
    const halfH = framing ? Math.max(framing.halfX*h/w,framing.halfZ)/focusScale
      : focusScale ? Math.max(4.6,4.1*h/w)/focusScale
      : Math.max((extentX+4)*h/w, extentZ*vertical+4)/zoom;
    const target = framing ? framing.center : focusScale || zoom>1 ? positions.find(Boolean) || ball || [0,0] : [0,0];
    football.visible=outline.visible=!!ball;
    if(ball){
      football.position.set(ball[0],.48,ball[1]);
      outline.position.set(ball[0],.05,ball[1]);
    }
    const aim = focusScale ? 1 : 0;
    camera.position.set(target[0]+sin*Math.cos(elevation)*220,aim+220*vertical,target[1]+cos*Math.cos(elevation)*220);
    camera.lookAt(target[0],aim,target[1]);
    camera.left = -halfH*w/h; camera.right = -camera.left;
    camera.top = halfH; camera.bottom = -halfH;
    camera.updateProjectionMatrix();
    while (players.length < positions.length) players.push(player(players.length));
    players.forEach(({group,trail},i) => {
      const pos = positions[i];
      group.visible = !!pos;
      trail.visible = !!pos && history.length > 1;
      if (!pos) return;
      group.position.set(pos[0],0,pos[1]);
      const solo = positions.length === 1;
      group.scale.setScalar(solo ? Math.max(1.1,Math.min(3,halfH*18/h)) : Math.max(.8,Math.min(1.8,halfH*10/h)));
      if (trail.visible) {
        const attr = trail.geometry.attributes.position;
        let n=0;
        for(const sample of history){
          if(!sample[i] || n>=attr.count)break;
          attr.setXYZ(n++,sample[i][0],.11,sample[i][1]);
        }
        attr.needsUpdate = true;
        trail.geometry.setDrawRange(0,n);
        trail.visible=n>1;
      }
    });
    const selected=pair.map(id=>positions[id]);
    link.visible = !!distance && selected.every(Boolean);
    if (link.visible) {
      const [[x,z],[u,v]] = selected;
      link.position.set((x+u)/2,.15,(z+v)/2);
      link.rotation.y = -Math.atan2(v-z,u-x);
      link.scale.x = Math.hypot(u-x,v-z);
    }
    renderer.render(scene,camera);
    if(identities || badges.length)showIds(w,h);
    if (!link.visible) return;
    const point = a.copy(link.position).project(camera);
    const x = (point.x+1)*w/2;
    const ys = selected.map(([u,v]) => (1-a.set(u,0,v).project(camera).y)*h/2);
    const top = Math.min(...ys), bottom = Math.max(...ys);
    const y = bottom-top > 90 ? (top+bottom)/2 : top >= 60 ? top-36 : bottom+28;
    return { x, y };
  }
  return { draw, dispose() {
    for(const badge of badges)badge.remove();
    scene.traverse(obj => { obj.geometry?.dispose(); obj.material?.dispose(); });
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
  }};
}
