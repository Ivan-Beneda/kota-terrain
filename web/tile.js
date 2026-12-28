import { clip, cols, dx, dy, projected, rows } from './terrain.js';
import { slopeAt } from './raster.js';

// Dimensions count samples, including both ends. Adjacent tiles share one line.
export const sizes = {
  unreal: [127, 253, 505],
  unity: [129, 257, 513],
};
export const datum = 900;
export const levelsPerMetre = 20;
export const bands = [0, 10, 20, 30, 40, 50, 60];

function target(n) {
  if (sizes.unreal.includes(n)) return 'unreal';
  if (sizes.unity.includes(n)) return 'unity';
  throw Error('tile-size');
}

export function tileAt(x, y, n) {
  target(n);
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw Error('tile-coordinate');
  return {
    x: clip(Math.round(x), 0, cols - n),
    y: clip(Math.round(y), 0, rows - n),
    n,
  };
}

export function centered(point, n) {
  return tileAt(point.x - (n - 1) / 2, point.y - (n - 1) / 2, n);
}

export function neighbour(tile, horizontal, vertical) {
  const { x, y, n } = tile;
  const u = x + (n - 1) * horizontal,
    v = y + (n - 1) * vertical;
  const next = tileAt(u, v, n);
  return u === next.x && v === next.y ? next : null;
}

export function placement({ x, y, n }) {
  const engine = target(n);
  const box = tileAt(x, y, n);
  if (box.x !== x || box.y !== y) throw Error('tile-outside');
  const end = n - 1;
  const centre = { x: x + end / 2, y: y + end / 2 };
  return {
    engine,
    centre,
    nw: projected(x, y),
    se: projected(x + end, y + end),
    width: end * dx,
    length: end * dy,
    originX: x * dx,
    originZ: y * dy,
    centreX: centre.x * dx,
    centreZ: centre.y * dy,
    unrealScaleZ: (128 * 100) / levelsPerMetre,
    unrealLocationZ: (32768 / levelsPerMetre - datum) * 100,
    unityHeight: 65536 / levelsPerMetre,
    unityLocationY: -datum,
  };
}

// A tile can only address public DEM samples. No profile, GPX or user
// attributes enter the calculations or the exported buffers.
export function survey(grid, box) {
  const frame = placement(box);
  const { x, y, n } = box;
  if (grid.length !== cols * rows) throw Error('tile-grid');
  const dm = new Int16Array(n * n);
  const angles = new Float32Array((n - 2) ** 2);
  const counts = bands.map(() => 0);
  let min = Infinity,
    max = -Infinity,
    lowest,
    highest,
    k = 0,
    sum = 0;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const u = x + i,
        v = y + j;
      const value = grid[u + v * cols];
      const index = i + j * n;
      if (!Number.isInteger(value) || value < 0 || value > 32767) throw Error('tile-height');
      dm[index] = value;
      if (value < min) {
        min = value;
        lowest = index;
      }
      if (value > max) {
        max = value;
        highest = index;
      }
      // Only sites with a full 3x3 neighbourhood *within this tile*. Bin the
      // Float32 samples written to the GIS layer so the report is reproducible.
      if (i === 0 || j === 0 || i === n - 1 || j === n - 1) continue;
      const angle = Math.fround(slopeAt(grid, u, v));
      counts[Math.min(Math.floor(angle / 10), bands.length - 1)]++;
      angles[k++] = angle;
      sum += angle;
    }
  return {
    ...box,
    ...frame,
    dm,
    angles,
    min: min / 10,
    max: max / 10,
    lowest,
    highest,
    count: angles.length,
    counts,
    mean: sum / angles.length,
  };
}

export function share(tile, threshold) {
  const stop = bands.indexOf(threshold);
  if (stop < 1) throw Error('tile-threshold');
  return (100 * tile.counts.slice(0, stop).reduce((a, b) => a + b, 0)) / tile.count;
}

export function point(tile, index) {
  const { x, y, n, dm, angles } = tile;
  if (!Number.isInteger(index) || index < 0 || index >= n * n) throw Error('tile-index');
  const i = index % n,
    j = Math.floor(index / n),
    height = dm[index] / 10;
  return {
    i,
    j,
    height,
    ...projected(x + i, y + j),
    eastM: (x + i) * dx,
    southM: (y + j) * dy,
    upM: height - datum,
    slope: i && j && i < n - 1 && j < n - 1 ? angles[(j - 1) * (n - 2) + i - 1] : null,
  };
}
