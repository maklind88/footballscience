// FS Player's software rasterizer for devices without WebGL. Staff only
// displays reports, so picking and the player editor's depth queries are omitted.
export const renderWidth = 392;

export function modelFromBytes(bytes) {
  const count = new Uint16Array(bytes, 0, 1)[0];
  const vertices = Float32Array.from(new Int16Array(bytes, 2, count * 3), n => n / 48);
  const faces = new Uint16Array(bytes, 2 + count * 6);
  if (!count || !faces.length || faces.length % 3 || faces.some(value => value >= count)) throw new Error("Invalid mesh");
  const normals = new Float32Array(vertices.length);
  for (let i = 0; i < faces.length; i += 3) {
    const a = faces[i] * 3, b = faces[i+1] * 3, c = faces[i+2] * 3;
    const u = vertices[b] - vertices[a], v = vertices[b+1] - vertices[a+1], w = vertices[b+2] - vertices[a+2];
    const p = vertices[c] - vertices[a], q = vertices[c+1] - vertices[a+1], r = vertices[c+2] - vertices[a+2];
    for (const n of [a, b, c]) {
      normals[n] += v*r - w*q;
      normals[n+1] += w*p - u*r;
      normals[n+2] += u*q - v*p;
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const length = Math.hypot(normals[i], normals[i+1], normals[i+2]) || 1;
    normals[i] /= length;
    normals[i+1] /= length;
    normals[i+2] /= length;
  }
  return { vertices, faces, normals };
}

function palette(low, high) {
  return Uint32Array.from({ length: 256 }, (_, i) => {
    const channel = j => Math.round(low[j] + (high[j] - low[j]) * i / 255);
    return (255 << 24) | (channel(2) << 16) | (channel(1) << 8) | channel(0);
  });
}
const pearl = palette([65, 94, 130], [216, 231, 249]);
const jersey = palette([22, 58, 113], [103, 157, 211]);
const cuff = palette([37, 96, 171], [136, 196, 251]);
const shorts = palette([10, 28, 61], [55, 93, 147]);

const hair = palette([19, 39, 73], [74, 108, 152]);
function material(x, y, z, female) {
  const lateral = Math.abs(x);
  if (female && y < 117) {
    const edge = 106 - .4 * (z + Math.sqrt(z*z + 40)) + Math.max(0, lateral - 11) * .25;
    if (y < edge - 4) return hair;
    return y < edge ? cuff : pearl;
  }
  if (y < 136 || y > 373) return pearl;
  const curve = Math.max(0, 1 - lateral*lateral/425);
  const neck = female ? 138 + curve * (z > 0 ? 11 : 4) : 139 + curve * (z > 0 ? 8 : 3);
  if (y < neck - 3) return pearl;
  if (y < neck && (female || lateral < 22)) return cuff;
  if (lateral > 56 && y > 170 && y < 309) {
    const sleeve = y + lateral * .57;
    if (sleeve > 224) return pearl;
    if (sleeve > 220) return cuff;
  }
  if (y > 280) return y < 369 ? shorts : jersey;
  return jersey;
}

export function createSurface({ vertices, faces, normals }, pixels, pixelWidth, female) {
  const scale = pixelWidth / renderWidth;
  const pixelHeight = pixels.length / pixelWidth;
  const depth = new Float32Array(pixels.length);
  const view = new Float32Array(vertices.length), light = new Float32Array(vertices.length / 3);
  function draw(angle) {
    const c = Math.cos(angle), s = Math.sin(angle);
    depth.fill(-Infinity);
    pixels.fill(0);
    for (let i = 0; i < vertices.length; i += 3) {
      const x = vertices[i], z = vertices[i+2];
      view[i] = (renderWidth/2 + x*c + z*s) * scale - .5;
      view[i+1] = vertices[i+1] * scale - .5;
      view[i+2] = z*c - x*s;
      const nx = normals[i]*c + normals[i+2]*s, nz = normals[i+2]*c - normals[i]*s;
      const k = nz < 0 ? -1 : 1;
      const lit = Math.max(0, k * (-.46*nx - .62*normals[i+1] + .64*nz));
      light[i/3] = Math.min(255, 48 + lit*187 + 25*Math.abs(nz));
    }
    for (let i = 0; i < faces.length; i += 3) {
      const a = faces[i] * 3, b = faces[i+1] * 3, d = faces[i+2] * 3;
      const ax = view[a], ay = view[a+1], az = view[a+2];
      const bx = view[b], by = view[b+1], dx = view[d], dy = view[d+1];
      const u = bx - ax, v = by - ay, m = dx - ax, n = dy - ay;
      const det = u*n - v*m;
      if (Math.abs(det) < 1e-6) continue;
      const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, dx)));
      const x1 = Math.min(pixelWidth - 1, Math.max(ax, bx, dx));
      const y0 = Math.max(0, Math.ceil(Math.min(ay, by, dy)));
      const y1 = Math.min(pixelHeight - 1, Math.max(ay, by, dy));
      for (let y = y0; y <= y1; y++) {
        const worldY = (y + .5) / scale;
        for (let x = x0; x <= x1; x++) {
          const f = ((x-ax)*n - (y-ay)*m) / det;
          const g = ((y-ay)*u - (x-ax)*v) / det;
          if (f < -.00001 || g < -.00001 || f+g > 1.00001) continue;
          const h = 1 - f - g;
          const z = h*az + f*view[b+2] + g*view[d+2];
          const offset = y * pixelWidth + x;
          if (depth[offset] >= z) continue;
          depth[offset] = z;
          const tx = (x + .5) / scale - renderWidth/2;
          const colors = material(tx*c - z*s, worldY, z*c + tx*s, female);
          pixels[offset] = colors[Math.round(h*light[a/3] + f*light[b/3] + g*light[d/3])];
        }
      }
    }
  }
  return draw;
}
