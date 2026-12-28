import { cols, rows } from './terrain.js';

// Temporary texture in DEM grid coordinates. It belongs to the viewer,
// never to the geometry or the exported vertex colours.
export function sectionInk({ path, selection, cursor }) {
  const layer = document.createElement('canvas');
  layer.width = cols;
  layer.height = rows;
  const c = layer.getContext('2d', { willReadFrequently: true });
  c.translate(0.5, 0.5);
  c.lineCap = c.lineJoin = 'round';
  function stroke(points, colour, weight) {
    c.beginPath();
    for (const p of points) c.lineTo(p.x, p.y);
    c.lineWidth = weight + 5;
    c.strokeStyle = '#fffdf0';
    c.stroke();
    c.strokeStyle = colour;
    c.lineWidth = weight;
    c.stroke();
  }
  stroke(path, selection ? '#835645' : '#c52b0b', 6);
  if (selection) stroke(selection.samples, '#035778', 10);
  if (cursor) {
    c.beginPath();
    c.arc(cursor.x, cursor.y, 13, 0, Math.PI * 2);
    c.fillStyle = '#fffdf0';
    c.fill();
    c.strokeStyle = '#c52b0b';
    c.lineWidth = 6;
    c.stroke();
  }
  return c.getImageData(0, 0, cols, rows).data;
}

// Orthographic, depth-tested software preview of the same mesh that is
// exported. It also works when the embedding browser disables WebGL.
export function preview(canvas, mesh, angle = 21, tilt = 36, ink) {
  const W = canvas.width,
    H = canvas.height;
  const plate = mesh.plate;
  const ctx = canvas.getContext('2d', { alpha: !!plate });
  const image = ctx.createImageData(W, H),
    rgb = image.data;
  const depth = new Float32Array(W * H).fill(-Infinity);
  const { positions: p, normals, colors, indices } = mesh;
  const points = new Float32Array(p.length),
    shades = new Uint8ClampedArray(p.length);
  const ca = Math.cos((angle * Math.PI) / 180),
    sa = Math.sin((angle * Math.PI) / 180);
  const ct = Math.cos((tilt * Math.PI) / 180),
    st = Math.sin((tilt * Math.PI) / 180);
  const gamma = Uint8Array.from({ length: 256 }, (_, i) =>
    Math.round((i <= 0.8 ? (12.92 * i) / 255 : 1.055 * (i / 255) ** (1 / 2.4) - 0.055) * 255)
  );
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (let k = 0, j = 0; k < p.length; k += 3, j += 4) {
    const right = ca * p[k] + sa * p[k + 2],
      forward = ca * p[k + 2] - sa * p[k];
    const down = st * forward - ct * p[k + 1];
    points[k] = right;
    points[k + 1] = down;
    points[k + 2] = ct * forward + st * p[k + 1];
    x0 = Math.min(x0, right);
    x1 = Math.max(x1, right);
    y0 = Math.min(y0, down);
    y1 = Math.max(y1, down);
    if (plate) {
      for (let c = 0; c < 3; c++) shades[k + c] = plate.ink[k + c];
      continue;
    }
    const light = Math.max(
      0.31,
      0.43 + 0.84 * (-0.52 * normals[k] + 0.69 * normals[k + 1] - 0.5 * normals[k + 2])
    );
    for (let c = 0; c < 3; c++)
      shades[k + c] = gamma[colors[j + c]] * light + Math.max(0, 1 - light) * c * 9;
  }
  let scale = Math.min((W * 0.956) / (x1 - x0), (H * (plate ? 0.88 : 0.925)) / (y1 - y0));
  if (plate) scale = plate.fit(canvas, points, (x0 + x1) / 2, (y0 + y1) / 2, scale);
  for (let k = 0; k < points.length; k += 3) {
    points[k] = W / 2 + (points[k] - (x0 + x1) / 2) * scale;
    points[k + 1] = H / 2 + (points[k + 1] - (y0 + y1) / 2) * scale;
  }
  if (!plate) {
    for (let q = 0; q < rgb.length; q += 4) {
      rgb[q] = 238;
      rgb[q + 1] = 239;
      rgb[q + 2] = 230;
      rgb[q + 3] = 255;
    }
  }
  const stride = ((mesh.tile?.n ?? cols) - 1) / mesh.step + 1;
  const samples = plate ? new Int32Array(W * H).fill(-1) : null;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3,
      b = indices[i + 1] * 3,
      c = indices[i + 2] * 3;
    const ax = points[a],
      ay = points[a + 1],
      bx = points[b],
      by = points[b + 1],
      cx = points[c],
      cy = points[c + 1];
    const determinant = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(determinant) < 0.00001) continue;
    const au = (indices[i] % stride) * mesh.step,
      av = Math.floor(indices[i] / stride) * mesh.step;
    const bu = (indices[i + 1] % stride) * mesh.step,
      bv = Math.floor(indices[i + 1] / stride) * mesh.step;
    const cu = (indices[i + 2] % stride) * mesh.step,
      cv = Math.floor(indices[i + 2] / stride) * mesh.step;
    const wall = plate && i >= plate.surface;
    const dzA = p[a + 1] - p[c + 1],
      dzB = p[b + 1] - p[c + 1];
    // Elevation change across one screen pixel, for even contour weights.
    const delta =
      plate && (wall || plate.lines)
        ? Math.hypot((by - cy) * dzA + (cy - ay) * dzB, (cx - bx) * dzA + (ax - cx) * dzB) /
          Math.abs(determinant)
        : 0;
    const left = Math.ceil(Math.min(ax, bx, cx)),
      right = Math.floor(Math.max(ax, bx, cx));
    const top = Math.ceil(Math.min(ay, by, cy)),
      bottom = Math.floor(Math.max(ay, by, cy));
    for (let y = top; y <= bottom; y++)
      for (let x = left; x <= right; x++) {
        const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / determinant;
        const v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / determinant;
        const w = 1 - u - v;
        if (Math.min(u, v, w) < -1e-6) continue;
        const z = u * points[a + 2] + v * points[b + 2] + w * points[c + 2],
          index = y * W + x;
        if (z <= depth[index]) continue;
        depth[index] = z;
        for (let f = 0; f < 3; f++)
          rgb[index * 4 + f] = u * shades[a + f] + v * shades[b + f] + w * shades[c + f];
        if (plate) {
          samples[index] = wall
            ? -1
            : Math.round(u * au + v * bu + w * cu) +
              mesh.tile.n * Math.round(u * av + v * bv + w * cv);
          rgb[index * 4 + 3] = 255;
          if (delta > 0) plate.contour(rgb, index * 4, u * dzA + v * dzB + p[c + 1], delta, wall);
        }
        if (ink) {
          const column = Math.round(u * au + v * bu + w * cu);
          const row = Math.round(u * av + v * bv + w * cv);
          const pixel = (column + row * cols) * 4;
          const alpha = ink[pixel + 3] / 255;
          if (alpha)
            for (let f = 0; f < 3; f++)
              rgb[index * 4 + f] = (1 - alpha) * rgb[index * 4 + f] + alpha * ink[pixel + f];
        }
      }
  }
  ctx.putImageData(image, 0, 0);
  if (!plate) return;
  plate.shadow(ctx, points, W, H);
  // Project a sample independently of the temporary interactive LOD.
  return {
    scale,
    north: Math.atan2(-sa, st * ca),
    pick(x, y) {
      const col = Math.floor(x * W),
        row = Math.floor(y * H);
      if (col < 0 || row < 0 || col >= W || row >= H) return -1;
      return samples[col + row * W];
    },
    project(x, y, z) {
      const f = ca * z - sa * x;
      const sx = W / 2 + (ca * x + sa * z - (x0 + x1) / 2) * scale;
      const sy = H / 2 + (st * f - ct * y - (y0 + y1) / 2) * scale;
      const hidden = depth[Math.round(sy) * W + Math.round(sx)] - (ct * f + st * y) > 5 / scale;
      return { x: sx / W, y: sy / H, hidden };
    },
  };
}
