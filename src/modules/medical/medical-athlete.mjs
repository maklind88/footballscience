// Orthographic sections in the 344 x 640 reporting frame. Each row is
// [height from top, horizontal centre, depth, half width, half depth].
// The figure is a fixed mannequin, never built from a player's demographics.
const porcelain = 0xbfcddd;
const shirt = 0x477bb4;
const trim = 0xa6d8ef;
const shorts = 0x28415e;
const parts = [];
function part(color, sections, side = 1) {
  parts.push({ color, sections: sections.map(([y, x, z, w, d]) => [y, side * x, z, w, d]) });
}

part(porcelain, [
  [52,0,16,1,1], [53,0,16,9,11], [56,0,16,16,20], [61,0,16,21,26],
  [68,0,16,24,29], [77,0,16,25,30], [88,0,17,24,28], [96,0,19,23,25],
  [105,0,25,20,18], [114,0,31,14,12], [119,0,34,8,8], [120,0,35,1,1],
]);
part(porcelain, [[81,0,43,1,1],[94,0,44,4,6],[97,0,43,3,4],[98,0,43,1,1]]);
part(porcelain, [[87,0,12,16,19],[112,0,9,16,17],[125,0,7,18,18],[143,0,6,30,23]]);
part(shirt, [
  [131,0,6,21,21],[137,0,6,41,25],[143,0,6,60,29],[155,0,7,66,32],
  [177,0,8,61,34],[198,0,8,56,32],[224,0,9,51,30],[248,0,10,52,32],
  [268,0,10,56,34],[275,0,10,55,33],
]);
part(shorts, [[129,0,6,21,20],[133,0,6,28,24],[135,0,6,31,25]]);
part(trim, [[134,0,6,31,25],[136,0,6,34,26]]);
part(shorts, [[268,0,10,54,34],[280,0,10,57,35],[301,0,11,61,37],
  [314,0,12,62,35],[322,0,12,59,31],[326,0,12,30,23],[327,0,12,8,15]]);
for (const sign of [-1, 1]) {
  const limb = (color, rows) => part(color, rows, sign);
  limb(porcelain, [[83,24,13,1,1],[86,24,13,3,5],[95,24,14,3,4],[100,23,15,1,1]]);
  limb(shirt, [
    [142,52,5,5,9],[145,55,5,12,16],[151,58,5,16,20],[163,63,6,17,21],
    [176,71,8,17,19],[186,77,10,16,17],
  ]);
  limb(trim, [[182,75,9,17,18],[186,77,10,16.5,17.5]]);
  limb(porcelain, [
    [177,72,9,14,15],[187,78,10,15,16],[197,84,13,13,14],[210,90,17,12,13],
    [218,97,24,14,13],[228,107,33,14,13],[243,121,47,11,11],[259,137,62,8,8],
    [264,141,67,8,7],[273,149,74,10,8],[281,154,79,9,7],[286,155,81,6,4],
  ]);
  limb(porcelain, [[268,153,76,2,3],[274,160,74,4,4],[280,166,72,2,2]]);
  for (let i = 0; i < 4; i++) {
    const x = 147 + i * 4;
    limb(porcelain, [[279,x,81,2.6,4],[290,x+3,87,2.3,3],[299-Math.abs(i-1)*2,x+5,88,1,1]]);
  }
  limb(shorts, [
    [296,28,10,26,26],[310,30,11,30,31],[322,32,13,31,33],
    [346,35,16,30,32],[365,38,19,27,29],
  ]);
  limb(shirt, [[361,37,18,28,30],[365,38,19,27.5,29.5]]);
  limb(porcelain, [
    [355,37,18,24,26],[370,39,20,25,27],[393,43,21,22,24],[414,46,22,17,20],
    [427,48,23,16,19],[436,48,22,16,19],[448,49,19,15,18],[465,51,12,18,21],
    [480,53,9,19,22],[496,54,7,16,20],[519,55,6,11,15],[541,56,7,9,12],
    [551,56,8,10,12],[563,56,9,10,13],[572,56,9,9,11],
  ]);
  limb(porcelain, [
    [551,56,9,9,11],[558,56,12,10,15],[565,56,17,11,21],
    [572,57,25,13,30],[577,58,26,14,32],[583,58,26,13,31],[585,58,26,10,29],
  ]);
}

// Build the scene once on first use. Only the neutral body is drawn on the
// shared surface. Report pins and clinical data stay in the individual view.
export function createAthletePainter(THREE) {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-172, 172, 320, -320, 1, 1000);
  camera.position.z = 500;
  const player = new THREE.Group();
  const materials = new Map();
  for (const { color, sections } of parts) {
    const positions = [], indices = [];
    const steps = 32;
    for (const [y, x, z, w, d] of sections) {
      const offset = positions.length / 3;
      for (let i = 0; i < steps; i++) {
        const angle = 2 * Math.PI * i / steps;
        positions.push(x + Math.cos(angle) * w, 320 - y, z + Math.sin(angle) * d);
        if (!offset) continue;
        const a = offset + i, b = offset + (i + 1) % steps;
        indices.push(a - steps, b - steps, a, a, b - steps, b);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    if (!materials.has(color)) materials.set(color, new THREE.MeshStandardMaterial({ color, roughness: .82 }));
    player.add(new THREE.Mesh(geometry, materials.get(color)));
  }
  scene.add(player, new THREE.HemisphereLight(0xf3f8ff, 0xb3c4df, 1.55));
  const light = new THREE.DirectionalLight(0xffffff, 2.15);
  light.position.set(-3, 4, 5);
  const rim = new THREE.DirectionalLight(0xdbeeff, 2.3);
  rim.position.set(3, 2, -3);
  scene.add(light, rim);
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
  renderer.setSize(688, 1280, false);
  return (context, angle) => {
    if (renderer.getContext().isContextLost()) return drawSilhouette(context, angle);
    player.rotation.y = angle;
    renderer.render(scene, camera);
    context.clearRect(0, 0, 344, 640);
    context.drawImage(renderer.domElement, 0, 0, 344, 640);
  };
}

// Project the same sections while Three loads or if the device lacks WebGL.
export function drawSilhouette(context, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  context.clearRect(0, 0, 344, 640);
  const depth = ({ sections: [[, x, z]] }) => z * c - x * s;
  for (const part of [...parts].sort((a, b) => depth(a) - depth(b))) {
    context.fillStyle = "#" + part.color.toString(16).padStart(6, "0");
    context.beginPath();
    for (const sign of [-1, 1]) {
      const edge = sign < 0 ? part.sections : [...part.sections].reverse();
      for (const [y, x, z, w, d] of edge) {
        context.lineTo(172 + x * c + z * s + sign * Math.hypot(w * c, d * s), y);
      }
    }
    context.fill();
  }
}
