import { createSurface, modelFromBytes, renderWidth } from "./athlete-surface.mjs";

// FS Player's kit, material boundaries and light in the original 344 x 640
// atlas. Y grows downwards. The same coordinates are used for report pins.
const vertexShader = `
  varying vec3 atlas;
  varying float light;
  void main() {
    atlas = position;
    vec3 n = normalMatrix * normal;
    if (n.z < 0.) n = -n;
    float lit = max(0., dot(n, vec3(-.46, -.62, .64)));
    light = min(1., (48. + 187. * lit + 25. * n.z) / 255.);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }`;

const fragmentShader = `
  uniform bool female;
  varying vec3 atlas;
  varying float light;
  vec3 material() {
    float x = abs(atlas.x), y = atlas.y, z = atlas.z;
    vec3 pearl = mix(vec3(65,94,130), vec3(216,231,249), light);
    vec3 cuff = mix(vec3(37,96,171), vec3(136,196,251), light);
    if (female && y < 117.) {
      float edge = 106. - .4 * (z + sqrt(z*z + 40.)) + max(0., x - 11.) * .25;
      if (y < edge - 4.) return mix(vec3(19,39,73), vec3(74,108,152), light);
      return y < edge ? cuff : pearl;
    }
    if (y < 136. || y > 373.) return pearl;
    float curve = max(0., 1. - x*x/425.);
    float neck = female ? 138. + curve * (z > 0. ? 11. : 4.) : 139. + curve * (z > 0. ? 8. : 3.);
    if (y < neck - 3.) return pearl;
    if (y < neck && (female || x < 22.)) return cuff;
    if (x > 56. && y > 170. && y < 309.) {
      float sleeve = y + x * .57;
      if (sleeve > 224.) return pearl;
      if (sleeve > 220.) return cuff;
    }
    if (y > 280. && y < 369.) return mix(vec3(10,28,61), vec3(55,93,147), light);
    return mix(vec3(22,58,113), vec3(103,157,211), light);
  }
  void main() { gl_FragColor = vec4(material() / 255., 1.); }`;

function createRenderer(THREE) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
  renderer.setSize(renderWidth * 2, 1280, false);
  const camera = new THREE.OrthographicCamera(-renderWidth / 2, renderWidth / 2, 0, 640, 1, 1000);
  camera.position.z = 500;
  return ({ vertices, faces, normals }, female) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(vertices, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    geometry.setIndex(new THREE.BufferAttribute(faces, 1));
    const athlete = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      uniforms: { female: { value: female } }, vertexShader, fragmentShader, side: THREE.DoubleSide,
    }));
    const scene = new THREE.Scene();
    scene.add(athlete);
    return angle => {
      if (renderer.getContext().isContextLost()) return null;
      athlete.rotation.y = angle;
      renderer.render(scene, camera);
      return renderer.domElement;
    };
  };
}

function softwareRenderer(model, female) {
  const image = document.createElement("canvas");
  image.width = renderWidth * 2;
  image.height = 1280;
  const context = image.getContext("2d");
  const frame = context.createImageData(image.width, image.height);
  const paint = createSurface(model, new Uint32Array(frame.data.buffer), image.width, female);
  return angle => {
    paint(angle);
    context.putImageData(frame, 0, 0);
    return image;
  };
}

// Only the public models share a WebGL context. No user or report state is cached.
const models = new Map();
let renderer;
async function loadModel(variant) {
  renderer ??= import("../../vendor/three-r180/three.module.min.js").then(createRenderer).catch(() => null);
  const female = variant === "female";
  const url = female ? "/assets/wellness/player-v1.mesh" : "/assets/wellness/player-neutral-v1.mesh";
  const response = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw Error("Body map unavailable");
  const model = modelFromBytes(await response.arrayBuffer());
  const draw = (await renderer)?.(model, female);
  let fallback;
  return (context, angle) => {
    const image = draw?.(angle);
    if (!image) fallback ??= softwareRenderer(model, female);
    const { canvas } = context;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image || fallback(angle), 0, 0, canvas.width, canvas.height);
    canvas.dataset.renderer = image ? "three" : "software";
  };
}

export function athletePainter(variant) {
  if (!models.has(variant)) {
    models.set(variant, loadModel(variant).catch(error => {
      models.delete(variant);
      throw error;
    }));
  }
  return models.get(variant);
}
