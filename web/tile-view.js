import { cols, dx, dy, rows, clip, landmarks } from './terrain.js';
import { t } from './lang.js';
import { geometry } from './mesh.js';
import { context } from './map.js';
import { tint } from './raster.js';
import { preview } from './preview.js';

// Display ink only. Exported GLB colours use the same height stops as
// Kóta's whole-region mesh. Neither format contains skirt geometry.
const pigment = [
  [900, 45, 98, 79],
  [1230, 76, 131, 98],
  [1410, 140, 171, 120],
  [1620, 196, 197, 138],
  [1840, 232, 198, 129],
  [2000, 207, 165, 114],
  [2220, 190, 166, 145],
  [2400, 220, 210, 192],
  [2550, 247, 241, 220],
  [2670, 255, 254, 250],
];
const heightInk = Array.from({ length: 2701 }, (_, h) => tint(pigment, h));
const slopeInk = Array.from({ length: 901 }, (_, i) =>
  tint(
    [
      [0, 242, 223, 172],
      [35, 229, 174, 99],
      [55, 199, 101, 57],
      [90, 96, 42, 48],
    ],
    i / 10
  )
);

export function sunlight(grid) {
  // A diagonal sweep from grid north-west. The soft transition is a
  // drawing convention, independent of the slope or exported elevations.
  const sun = new Uint8Array(grid.length).fill(255);
  const horizon = new Float32Array(cols + 1).fill(-Infinity);
  const fall = 10 * Math.hypot(dx, dy) * 0.84;
  for (let y = 0; y < rows; y++)
    for (let x = cols - 1; x >= 0; x--) {
      const k = x + y * cols;
      const h = horizon[x] - fall;
      horizon[x + 1] = Math.max(h, grid[k]);
      sun[k] = 255 - clip((h - grid[k]) / 10, 0, 85);
    }
  return sun;
}

function contour(rgb, k, value, delta, wall) {
  const dist = Math.abs(value - Math.round(value / 100) * 100);
  const major = Math.round(value / 100) % 5 === 1; // local height 100 is 1000 m Bpv
  const alpha = clip((major ? 1.32 : 0.93) - dist / delta, 0, 1) * clip(23 / delta, 0, 1);
  if (wall) {
    const light = alpha * (major ? 88 : 56);
    rgb[k] += light;
    rgb[k + 1] += light;
    rgb[k + 2] += light * 0.9;
  } else {
    const shade = 1 - alpha * (major ? 0.46 : 0.3);
    rgb[k] *= shade;
    rgb[k + 1] *= shade;
    rgb[k + 2] *= shade;
  }
}

// Each corner carries a real label, compass or scale. Constrain the
// projection to miss those rectangles, even in a narrow plan view.
function fit(canvas, points, cx, cy, scale) {
  const ratio = canvas.width / canvas.clientWidth,
    w = canvas.width / 2,
    h = canvas.height / 2;
  const title = canvas.parentElement.querySelector('.tile-id');
  const top = h - (title.offsetTop + title.offsetHeight + 9) * ratio;
  const left = w - (title.offsetLeft + title.offsetWidth + 10) * ratio;
  const compass = w - 61 * ratio,
    compassBottom = h - 69 * ratio;
  const bottom = h - 42 * ratio,
    lower = w - 126 * ratio;
  for (let k = 0; k < points.length; k += 3) {
    const x = points[k] - cx,
      y = points[k + 1] - cy;
    if (y < 0) {
      if (-y * scale > top && (left <= 0 || -x * scale > left))
        scale = Math.min(scale, Math.max(left <= 0 ? 0 : left / -x, top / -y));
      if (-y * scale > compassBottom && x * scale > compass)
        scale = Math.min(scale, Math.max(compass / x, compassBottom / -y));
    }
    if (y * scale > bottom && (lower <= 0 || Math.abs(x) * scale > lower))
      scale = Math.min(scale, Math.max(lower <= 0 ? 0 : lower / Math.abs(x), bottom / y));
  }
  return scale;
}

function shadow(ctx, points, w, h) {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-over';
  ctx.beginPath();
  for (let i = points.length - 12; i < points.length; i += 3) ctx.lineTo(points[i], points[i + 1]);
  ctx.closePath();
  ctx.shadowColor = 'rgba(20,46,46,0.28)';
  ctx.shadowOffsetY = h * 0.018;
  ctx.shadowOffsetX = w * 0.008;
  ctx.shadowBlur = h * 0.032;
  ctx.fillStyle = '#243f43';
  ctx.fill();
  ctx.restore();
}

export function block(grid, tile, sun, step, slope, limit, lines) {
  const core = geometry(grid, step, tile);
  const width = (tile.n - 1) / step + 1;
  const last = width - 1;
  const count = width * width;
  const positions = new Float32Array((count + width * 8 + 4) * 3);
  const ink = new Uint8ClampedArray(positions.length);
  positions.set(core.positions);
  const indices = new Uint32Array(core.indices.length + 24 * last);
  indices.set(core.indices);
  const base = Math.floor((core.min[1] - tile.width * 0.045) / 20) * 20;

  for (let j = 0; j < width; j++)
    for (let i = 0; i < width; i++) {
      const u = i * step,
        v = j * step,
        k = 3 * (i + j * width),
        x = u + tile.x,
        y = v + tile.y;
      const h = tile.dm[u + v * tile.n] / 10;
      const nx = core.normals[k],
        ny = core.normals[k + 1],
        nz = core.normals[k + 2];
      const light = Math.max(0, -nx * 0.53 + ny * 0.73 - nz * 0.43);
      const cast = sun[x + y * cols] / 255;
      const angle =
        slope && u && v && i < last && j < last ? tile.angles[(v - 1) * (tile.n - 2) + u - 1] : 0;
      const edge = !i || !j || i === last || j === last;
      const color = slope ? slopeInk[Math.round(angle * 10)] : heightInk[Math.round(h)];
      const shade = slope ? 0.65 + 0.48 * light * cast : 0.38 + 0.84 * light * cast;
      const stone = slope ? 0 : clip((0.89 - ny) * 1.5, 0, 0.71);
      for (let c = 0; c < 3; c++) {
        const value = slope && edge ? 176 : slope && angle < limit ? [59, 148, 167][c] : color[c];
        ink[k + c] = ((1 - stone) * value + stone * (189 - c * 5)) * shade + (1 - shade) * c * 17;
      }
    }

  const corners = [0, last, count - 1, width * last];
  const steps = [1, width, -1, -width];
  const swatches = [
    [56, 78, 79],
    [82, 103, 103],
    [52, 77, 80],
    [72, 94, 98],
  ];
  let index = core.indices.length;
  for (let edge = 0; edge < 4; edge++) {
    const start = count + edge * 2 * width;
    for (let i = 0; i < width; i++) {
      const top = start + i,
        bottom = top + width;
      const src = (corners[edge] + i * steps[edge]) * 3;
      for (let d = 0; d < 3; d++) {
        const c = swatches[edge][d];
        positions[top * 3 + d] = positions[src + d];
        positions[bottom * 3 + d] = d === 1 ? base : positions[src + d];
        ink[top * 3 + d] = c + 13;
        ink[bottom * 3 + d] = c - 14;
      }
      if (i === 0)
        positions.set(
          positions.subarray(bottom * 3, bottom * 3 + 3),
          positions.length - 12 + edge * 3
        );
      if (i === last) continue;
      indices.set([top, bottom, top + 1, top + 1, bottom, bottom + 1], index);
      index += 6;
    }
  }
  return {
    positions,
    indices,
    step,
    tile,
    plate: { ink, surface: core.indices.length, contour, shadow, lines, fit },
  };
}

export function renderBlock(canvas, mesh, angle, tilt, quick) {
  const ratio = Math.max(1.25, Math.min(2, window.devicePixelRatio));
  const w = Math.min(quick ? 660 : 1600, Math.round(canvas.clientWidth * ratio));
  const h = Math.round((canvas.clientHeight * w) / canvas.clientWidth);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  return preview(canvas, mesh, angle, tilt);
}

export function drawMarks(canvas, projection, tile, sample) {
  const { ctx: c, w, h } = context(canvas);
  const dark = '#163932',
    paper = '#fffdf2';
  c.save();
  c.translate(w - 31, 34);
  c.textAlign = 'center';
  c.lineWidth = 3;
  c.strokeStyle = paper;
  c.fillStyle = dark;
  c.font = '600 13px Plex';
  const north = t('S', 'N');
  c.strokeText(north, 0, -12);
  c.fillText(north, 0, -12);
  c.translate(0, 10);
  c.rotate(projection.north);
  c.beginPath();
  c.moveTo(0, -16);
  c.lineTo(8, 12);
  c.lineTo(0, 7);
  c.lineTo(-8, 12);
  c.closePath();
  c.stroke();
  c.fill();
  c.beginPath();
  c.moveTo(0, -9);
  c.lineTo(4.5, 8);
  c.lineTo(0, 5);
  c.closePath();
  c.fillStyle = paper;
  c.fill();
  c.restore();

  const x = (sample.i - (tile.n - 1) / 2) * dx,
    z = (sample.j - (tile.n - 1) / 2) * dy;
  const position = projection.project(x, sample.upM, z);
  c.save();
  c.translate(position.x * w, position.y * h);
  c.lineWidth = 2;
  c.strokeStyle = paper;
  c.fillStyle = '#b13918';
  if (position.hidden) c.setLineDash([4, 3]);
  c.beginPath();
  c.arc(0, 0, position.hidden ? 7 : 5, 0, Math.PI * 2);
  if (!position.hidden) c.fill();
  c.stroke();
  c.beginPath();
  c.moveTo(0, -(position.hidden ? 10 : 6));
  c.lineTo(0, -19);
  c.stroke();
  c.lineWidth = 1;
  c.strokeStyle = '#762613';
  c.stroke();
  c.setLineDash([]);
  c.lineWidth = 1.5;
  c.strokeStyle = paper;
  c.beginPath();
  c.moveTo(0, -11);
  c.lineTo(0, -25);
  c.lineTo(15, -21);
  c.lineTo(0, -17);
  c.fill();
  c.stroke();
  c.restore();
  return position.hidden;
}

export function locator(canvas, relief, tile, pinned) {
  const { ctx: c, w, h } = context(canvas);
  const sx = w / (cols - 1),
    sy = h / (rows - 1);
  c.drawImage(relief, -sx / 2, -sy / 2, sx * cols, sy * rows);
  const box = ({ x, y, n }) => [x * sx, y * sy, (n - 1) * sx, (n - 1) * sy];
  c.fillStyle = 'rgba(23,51,48,0.4)';
  c.beginPath();
  c.rect(0, 0, w, h);
  c.rect(...box(tile));
  c.fill('evenodd');
  if (pinned) {
    c.save();
    c.setLineDash([5, 4]);
    c.lineWidth = 2;
    c.strokeStyle = '#fffef9';
    c.strokeRect(...box(pinned));
    c.restore();
  }
  c.save();
  for (const p of landmarks) {
    c.beginPath();
    c.arc(p.x * sx, p.y * sy, 2.4, 0, Math.PI * 2);
    c.fillStyle = p.type === 'water' ? '#14607a' : '#153a33';
    c.fill();
    c.strokeStyle = '#fffdf2';
    c.lineWidth = 1;
    c.stroke();
  }
  c.restore();
  const [x, y, a, b] = box(tile);
  c.strokeStyle = '#fffdf2';
  c.lineWidth = 4;
  c.strokeRect(x, y, a, b);
  c.strokeStyle = '#96381b';
  c.lineWidth = 2;
  c.strokeRect(x, y, a, b);
  c.beginPath();
  for (const i of [1, -1])
    for (const j of [1, -1]) {
      const u = i === 1 ? x : x + a,
        v = j === 1 ? y : y + b;
      c.moveTo(u + i * 6, v);
      c.lineTo(u, v);
      c.lineTo(u, v + j * 6);
    }
  c.lineWidth = 4;
  c.stroke();
  c.fillStyle = '#fffdf2';
  c.font = '600 12px Plex';
  c.strokeStyle = '#153a33';
  c.lineWidth = 2.5;
  c.strokeText(t('S ↑', 'N ↑'), 8, 17);
  c.fillText(t('S ↑', 'N ↑'), 8, 17);
}
