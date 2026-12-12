import { cols, rows, dx, dy, clip, landmarks } from './terrain.js';

// Custom hypsometric and slope inks. Hillshade is only a display effect.
export const heights = [
  [900, 61, 106, 88],
  [1120, 99, 141, 106],
  [1350, 159, 179, 128],
  [1540, 202, 198, 144],
  [1750, 226, 204, 147],
  [1940, 206, 169, 116],
  [2070, 193, 155, 117],
  [2220, 188, 166, 146],
  [2370, 209, 196, 177],
  [2520, 234, 228, 215],
  [2670, 251, 249, 242],
];
export const steepness = [
  [0, 241, 239, 210],
  [10, 211, 217, 160],
  [20, 228, 197, 110],
  [30, 229, 149, 67],
  [40, 193, 93, 51],
  [50, 141, 51, 45],
  [60, 96, 44, 55],
  [75, 59, 39, 52],
];
export function tint(table, height) {
  let i = 1;
  while (i < table.length - 1 && height > table[i][0]) i++;
  const a = table[i - 1],
    b = table[i];
  const f = clip((height - a[0]) / (b[0] - a[0]), 0, 1);
  return [1, 2, 3].map((channel) => Math.round(a[channel] + (b[channel] - a[channel]) * f));
}

function waterMask(grid) {
  const water = new Uint8Array(grid.length);
  // Delineate only near-level pixels connected to one of the gazetteer
  // lake labels. This approximation is used for orientation, never heights.
  for (const lake of landmarks.filter((p) => p.type === 'water')) {
    const ix = Math.round(lake.x),
      iy = Math.round(lake.y),
      center = ix + iy * cols;
    const stack = [center],
      base = grid[center];
    while (stack.length) {
      const p = stack.pop();
      if (water[p] || Math.abs(grid[p] - base) > 4) continue;
      if (Math.hypot((p % cols) - ix, Math.floor(p / cols) - iy) > 72) continue;
      water[p] = 1;
      stack.push(p + 1, p - 1, p + cols, p - cols);
    }
  }
  return water;
}

// Horn's 3 x 3 operator, converting the stored decimetres to metres.
// Keep one destination buffer during a full grid pass.
function gradient(grid, x, y, out) {
  const t = Math.max(0, y - 1) * cols,
    b = Math.min(rows - 1, y + 1) * cols,
    m = y * cols;
  const l = x === 0 ? 0 : x - 1,
    r = x === cols - 1 ? x : x + 1;
  out[0] =
    (grid[t + r] + 2 * grid[m + r] + grid[b + r] - grid[t + l] - 2 * grid[m + l] - grid[b + l]) / (80 * dx);
  out[1] =
    (grid[b + l] + 2 * grid[b + x] + grid[b + r] - grid[t + l] - 2 * grid[t + x] - grid[t + r]) / (80 * dy);
}
export function slopeAt(grid, x, y) {
  const g = [0, 0];
  gradient(grid, Math.round(x), Math.round(y), g);
  return (Math.atan(Math.hypot(g[0], g[1])) * 180) / Math.PI;
}

export function paintRaster(grid) {
  const pixels = grid.length;
  const relief = new Uint8ClampedArray(pixels * 4),
    slope = new Uint8ClampedArray(pixels * 4);
  const palette = Array.from({ length: 2701 }, (_, i) => tint(heights, i));
  const angles = Array.from({ length: 901 }, (_, i) => tint(steepness, i / 10));
  const mask = waterMask(grid);
  const g = [0, 0];
  for (let y = 0; y < rows; y++) {
    const m = y * cols;
    const up = Math.max(0, y - 7) * cols,
      down = Math.min(rows - 1, y + 7) * cols;
    for (let x = 0; x < cols; x++) {
      const k = y * cols + x,
        z = grid[k],
        p = 4 * k;
      gradient(grid, x, y, g);
      const gx = g[0],
        gy = g[1];
      const squared = gx * gx + gy * gy;
      const lx = grid[m + Math.max(0, x - 7)],
        rx = grid[m + Math.min(cols - 1, x + 7)];
      const bx = (rx - lx) / (140 * dx),
        by = (grid[down + x] - grid[up + x]) / (140 * dy);
      // North-west key light with a wider-scale fill to retain ridge detail.
      const primary = (0.55 * gx + 0.61 * gy + 0.57) / Math.sqrt(1 + squared);
      const broad = (0.76 * bx + 0.38 * by + 0.53) / Math.sqrt(1 + bx * bx + by * by);
      const ridge = clip((4 * z - lx - rx - grid[up + x] - grid[down + x]) / 1100, -0.07, 0.08);
      const sun = clip(0.51 + 0.57 * primary + 0.34 * broad + ridge, 0.25, 1.3);
      const cool = 1 - Math.min(sun, 1);
      const base = palette[Math.round(z / 10)];
      relief[p] = base[0] * sun + 4 * cool;
      relief[p + 1] = base[1] * sun + 23 * cool;
      relief[p + 2] = base[2] * sun + 43 * cool;
      if (mask[k]) {
        relief[p] = 42;
        relief[p + 1] = 117;
        relief[p + 2] = 140;
      }
      const deg = (Math.atan(Math.sqrt(squared)) * 180) / Math.PI;
      const color = angles[Math.round(deg * 10)],
        shade = 0.86 + 0.14 * sun;
      for (let c = 0; c < 3; c++) slope[p + c] = color[c] * shade;
      relief[p + 3] = 255;
      slope[p + 3] = 255;
    }
  }
  return { relief, slope };
}

// Marching squares at 100 m. Coordinates are sub-pixel intersections
// between adjacent cell centres. Split ambiguous saddles at their mean.
export function isolines(grid, w = cols, h = rows, interval = 1000) {
  const minor = [],
    major = [];
  for (let y = 0; y < h - 1; y++)
    for (let x = 0; x < w - 1; x++) {
      const i = x + y * w;
      const a = grid[i],
        b = grid[i + 1],
        c = grid[i + 1 + w],
        d = grid[i + w];
      const bottom = Math.min(a, b, c, d),
        top = Math.max(a, b, c, d);
      for (let v = (Math.floor(bottom / interval) + 1) * interval; v <= top; v += interval) {
        const edges = [];
        if (a >= v !== b >= v) edges.push(x + (v - a) / (b - a), y);
        if (b >= v !== c >= v) edges.push(x + 1, y + (v - b) / (c - b));
        if (c >= v !== d >= v) edges.push(x + (v - d) / (c - d), y + 1);
        if (d >= v !== a >= v) edges.push(x, y + (v - a) / (d - a));
        const target = v % (5 * interval) === 0 ? major : minor;
        if (edges.length === 8 && a + b + c + d >= 4 * v !== a >= v)
          target.push(edges[0], edges[1], edges[6], edges[7], edges[2], edges[3], edges[4], edges[5]);
        else target.push(...edges);
      }
    }
  return { minor: new Float32Array(minor), major: new Float32Array(major) };
}
