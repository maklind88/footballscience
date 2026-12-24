// Orthographic sections in the 344 x 640 reporting frame. Each row is
// [height from top, horizontal centre, depth, half width, half depth].
// The figure is a fixed mannequin, never built from a player's demographics.
const ceramic = 0x9dbdd0;
const parts = [];
function part(sections, side = 1) {
  const rows = sections.map(([y, x, z, w, d]) => [y, side * x, z, w, d]);
  parts.push(rows);
  return rows;
}

// Featureless oval and a continuous neck-to-hip surface. Preserve the reporting
// landmarks in both axes: depth becomes horizontal position in the side views.
part([
  [51,0,16,1,1], [52,0,16,9,11], [55,0,16,16,19], [60,0,16,21,25],
  [67,0,16,25,29], [76,0,16,27,31], [85,0,17,27,31], [94,0,19,25,29],
  [103,0,22,22,25], [111,0,25,18,20], [117,0,27,12,14], [120,0,28,6,7], [121,0,28,1,1],
]);
const trunk = part([
  [92,0,11,15,16], [112,0,9,14,16], [122,0,7,14,16], [128,0,6,16,18],
  [133,0,6,22,21], [139,0,6,37,25], [145,0,6,52,29], [152,0,6,57,31],
  [162,0,7,58,32], [179,0,8,56,33], [203,0,9,53,33], [226,0,10,51,32],
  [244,0,10,53,32], [262,0,10,56,34], [283,0,10,60,36], [300,0,11,61,37],
  [310,0,12,60,36], [318,0,12,53,31], [323,0,12,40,23], [326,0,12,16,12], [327,0,12,1,1],
]);
for (const sign of [-1, 1]) {
  const limb = rows => part(rows, sign);
  limb([
    [145,47,5,4,6], [148,51,5,11,13], [154,55,5,15,17], [163,60,6,17,19],
    [176,68,8,17,18], [190,77,11,15,16], [204,85,16,13,14], [214,92,21,13,14],
    [222,100,27,14,14], [232,111,36,13,13], [246,126,51,10,10], [258,137,63,8,8],
    [264,141,67,8,8], [271,145,72,10,9], [279,148,75,10,8], [285,149,76,9,5],
  ]);
  limb([[267,147,68,2,2],[272,152,67,4,4],[280,157,66,3,3],[282,157,66,1,1]]);
  for (let i = 0; i < 4; i++) {
    const x = 142 + i * 4;
    limb([[280,x,75,2.6,4],[288,x+1,77,2.3,3],[298-Math.abs(i-1)*2,x+2,78,1.5,1.5]]);
  }
  limb([
    [284,27,10,20,22], [302,29,11,30,30], [318,31,13,31,34], [332,33,14,31,34],
    [350,35,17,30,32], [366,38,19,27,29], [390,42,21,23,25], [410,46,22,19,22],
    [424,48,23,17,20], [436,48,22,17,19], [449,49,19,16,19], [465,51,12,18,21],
    [481,53,9,19,22], [497,54,7,17,20], [519,55,6,13,16], [540,56,7,10,13],
    [551,56,8,10,13], [560,56,11,11,16], [566,56,16,12,21], [572,57,24,14,29],
    [577,58,26,15,32], [582,58,26,14,31], [585,58,26,11,29],
  ]);
}

// Blend the trunk and thighs into one matte surface at their shared outline.
// Only normals change, so the four calibrated projections stay intact.
function smoothHipJoin(THREE, geometry) {
  const { position, normal } = geometry.attributes;
  const surface = new THREE.Vector3(), direction = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = 320 - position.getY(i), z = position.getZ(i);
    if (Math.abs(x) > 65 || y < 280 || y > 350) continue;
    const blend = THREE.MathUtils.smoothstep(y, 280, 302) * (1 - THREE.MathUtils.smoothstep(y, 324, 350));
    surface.set(x * .37, (300 - y) * .45, z - 12).normalize();
    direction.fromBufferAttribute(normal, i).lerp(surface, blend).normalize();
    normal.setXYZ(i, direction.x, direction.y, direction.z);
  }
}

// A subtle centre line distinguishes the back without facial or clothing cues.
function drawBackLine(context, angle) {
  const facing = -Math.cos(angle);
  if (facing <= 0) return;
  context.save();
  context.beginPath();
  for (const [y, , z, , depth] of trunk) {
    if (y >= 139 && y <= 262) context.lineTo(172 + (z - depth) * Math.sin(angle), y);
  }
  context.strokeStyle = `rgba(255, 255, 255, ${.56 * facing})`;
  context.lineWidth = 2.5;
  context.lineCap = "round";
  context.stroke();
  context.restore();
}

// Build the scene once on first use. Only the neutral body is drawn on the
// shared surface. Report pins and clinical data stay in the individual view.
export function createAthletePainter(THREE) {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-172, 172, 320, -320, 1, 1000);
  camera.position.z = 500;
  const player = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: ceramic, roughness: .78 });
  for (const sections of parts) {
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
    smoothHipJoin(THREE, geometry);
    player.add(new THREE.Mesh(geometry, material));
  }
  scene.add(player, new THREE.HemisphereLight(0xf3f8ff, 0x91aecf, 1.4));
  const light = new THREE.DirectionalLight(0xffffff, 2.4);
  light.position.set(-4, 4, 5);
  const rim = new THREE.DirectionalLight(0xdbeeff, 2.5);
  rim.position.set(4, 2, -4);
  scene.add(light, rim);
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
  renderer.setSize(688, 1280, false);
  return (context, angle) => {
    if (renderer.getContext().isContextLost()) return drawSilhouette(context, angle);
    player.rotation.y = angle;
    renderer.render(scene, camera);
    context.clearRect(0, 0, 344, 640);
    context.drawImage(renderer.domElement, 0, 0, 344, 640);
    drawBackLine(context, angle);
  };
}

// Project the same sections while Three loads or if the device lacks WebGL.
export function drawSilhouette(context, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  context.clearRect(0, 0, 344, 640);
  context.fillStyle = "#" + ceramic.toString(16);
  for (const sections of parts) {
    context.beginPath();
    for (const sign of [-1, 1]) {
      const edge = sign < 0 ? sections : [...sections].reverse();
      for (const [y, x, z, w, d] of edge) {
        context.lineTo(172 + x * c + z * s + sign * Math.hypot(w * c, d * s), y);
      }
    }
    context.fill();
  }
  drawBackLine(context, angle);
}
