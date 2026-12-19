import { bounds, cols, rows, dx, clip, landmarks } from './terrain.js';
import { heights, steepness, tint } from './raster.js';
import { t, num } from './lang.js';

const sans = '"Plex",sans-serif',
  serif = '"Source",serif';
const ink = '#173a32',
  paper = '#fffdf2',
  orange = '#d83716';
export function context(canvas, print) {
  const w = print?.w ?? canvas.clientWidth,
    h = print?.h ?? canvas.clientHeight;
  const ratio = print?.ratio ?? Math.min(3, Math.max(1, window.devicePixelRatio));
  const pw = Math.round(w * ratio),
    ph = Math.round(h * ratio);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(pw / w, 0, 0, ph / h, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

export function prepareLayers({ relief, slope, minor, major }) {
  function bitmap(pixels) {
    const c = document.createElement('canvas');
    c.width = cols;
    c.height = rows;
    c.getContext('2d').putImageData(new ImageData(pixels, cols, rows), 0, 0);
    return c;
  }
  const contours = document.createElement('canvas');
  contours.width = cols * 2;
  contours.height = rows * 2;
  const pen = contours.getContext('2d');
  pen.scale(2, 2);
  pen.translate(0.5, 0.5);
  pen.lineCap = 'round';
  for (const segments of [minor, major]) {
    pen.strokeStyle = segments === minor ? 'rgba(75,55,36,.40)' : 'rgba(72,52,32,.52)';
    pen.lineWidth = segments === minor ? 0.85 : 1.55;
    pen.beginPath();
    for (let i = 0; i < segments.length; i += 4) {
      pen.moveTo(segments[i], segments[i + 1]);
      pen.lineTo(segments[i + 2], segments[i + 3]);
    }
    pen.stroke();
  }
  return { relief: bitmap(relief), slope: bitmap(slope), contours };
}

export function legend(canvas, layer) {
  const c = canvas.getContext('2d');
  const table = layer === 'slope' ? steepness : heights,
    n = 18;
  for (let i = 0; i < n; i++) {
    const z = table[0][0] + (i / (n - 1)) * (table.at(-1)[0] - table[0][0]);
    c.fillStyle = 'rgb(' + tint(table, z).join(',') + ')';
    c.fillRect(Math.floor((i * canvas.width) / n), 0, Math.ceil(canvas.width / n) + 1, canvas.height);
  }
  return table === heights ? [num(900), num(2670) + ' m'] : ['0°', '75°+'];
}

export function pathBounds(path) {
  let x = Infinity,
    y = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const p of path) {
    x = Math.min(x, p.x);
    x1 = Math.max(x1, p.x);
    y = Math.min(y, p.y);
    y1 = Math.max(y1, p.y);
  }
  return { x, y, width: x1 - x, height: y1 - y };
}
export function camera(local, path) {
  const b = local ? bounds : pathBounds(path);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, zoom: 1, b };
}
export function constrain(view, dimension, span, size) {
  const half = size / 2;
  const min = view.b[dimension],
    max = min + view.b[span];
  if (max - min <= size) return (min + max) / 2;
  return clip(view[dimension], min + half, max - half);
}
export function transform(w, h, local, view) {
  const b = view.b;
  const scale = local
    ? Math.max(w / b.width, h / b.height)
    : Math.min((w - 52) / Math.max(0.0001, b.width), (h - 52) / Math.max(0.0001, b.height));
  const k = scale * view.zoom;
  const cx = constrain(view, 'x', 'width', w / k),
    cy = constrain(view, 'y', 'height', h / k);
  const x = (v) => (v - cx) * k + w / 2;
  const y = (v) => (v - cy) * k + h / 2;
  const inverse = (u, v) => ({ x: (u - w / 2) / k + cx, y: (v - h / 2) / k + cy });
  return { cx, cy, k, x, y, inverse, w, h, mpp: (local ? dx : 1) / k };
}

function line(c, a, b, x, y) {
  c.beginPath();
  c.moveTo(a, b);
  c.lineTo(x, y);
  c.stroke();
}
function disk(c, x, y, r, fill, border, width = 1.5) {
  c.beginPath();
  c.arc(x, y, r, 0, 2 * Math.PI);
  c.fillStyle = fill;
  c.fill();
  if (border) {
    c.strokeStyle = border;
    c.lineWidth = width;
    c.stroke();
  }
}
function scaleBar(c, f, local) {
  const goal = (f.w < 430 ? 60 : 108) * f.mpp;
  const power = 10 ** Math.floor(Math.log10(goal));
  const units = [5, 2, 1].find((i) => power * i <= goal) * power;
  const px = units / f.mpp;
  const left = f.w < 430 ? 10 : 17,
    base = f.h - left;
  c.textAlign = 'left';
  c.textBaseline = 'middle';
  c.font = '600 ' + (f.w < 430 ? 10 : 12) + 'px ' + sans;
  const text =
    (!local ? '≈ ' : '') +
    (units >= 1000
      ? num(units / 1000) + ' km'
      : num(units, units < 1 ? Math.ceil(-Math.log10(units)) : 0) + ' m');
  const size = Math.max(c.measureText(text).width, px);
  c.fillStyle = 'rgba(255,253,244,.91)';
  c.fillRect(left - 5, base - 22, size + 11, 27);
  c.fillStyle = ink;
  c.fillText(text, left, base - 13);
  c.fillRect(left, base - 5, px, 5);
  c.fillStyle = paper;
  c.fillRect(left + px / 2, base - 4, Math.max(0, px / 2 - 1), 3);
}
function north(c, f, local) {
  const compact = f.w <= 610;
  const r = compact ? 10 : 15,
    x = f.w - (compact ? 20 : 32),
    y = compact ? f.h - 23 : 42;
  c.save();
  c.translate(x, y);
  if (local) c.rotate(0.062);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = 'bold ' + (compact ? 11 : 14) + 'px ' + sans;
  c.lineWidth = 3.5;
  c.strokeStyle = paper;
  c.strokeText(t('S', 'N'), 0, -r - 9);
  c.fillStyle = ink;
  c.fillText(t('S', 'N'), 0, -r - 9);
  c.lineJoin = 'round';
  c.beginPath();
  c.moveTo(0, -r);
  c.lineTo(0.64 * r, r);
  c.lineTo(0, r * 0.58);
  c.lineTo(-0.64 * r, r);
  c.closePath();
  c.lineWidth = 3;
  c.strokeStyle = paper;
  c.stroke();
  c.fill();
  c.beginPath();
  c.moveTo(0, -r * 0.55);
  c.lineTo(0.45 * r, 0.77 * r);
  c.lineTo(0, 0.45 * r);
  c.fillStyle = paper;
  c.fill();
  c.restore();
}
function canvasGrid(c, f) {
  c.fillStyle = '#efece1';
  c.fillRect(0, 0, f.w, f.h);
  c.strokeStyle = '#cbd1c6';
  c.lineWidth = 1;
  const step = 10 ** Math.floor(Math.log10(f.mpp * 240)) / f.mpp;
  if (!Number.isFinite(step) || step <= 0) return;
  for (let x = f.x(0) % step; x < f.w; x += step) line(c, x, 0, x, f.h);
  for (let y = f.y(0) % step; y < f.h; y += step) line(c, 0, y, f.w, y);
}

// A label can only occupy a rectangle that does not cross the route.
// Reject on either axis or on the line normal (separating axis test).
function occluder(path, f) {
  const points = [];
  for (const point of path) {
    const x = f.x(point.x),
      y = f.y(point.y),
      last = points.at(-1);
    if (!last || point === path.at(-1) || Math.abs(last.x - x) + Math.abs(last.y - y) > 1.5)
      points.push({ x, y });
  }
  return ([l, t, r, b]) => {
    const x = (l + r) / 2,
      y = (t + b) / 2,
      w = (r - l) / 2,
      h = (b - t) / 2;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        z = points[i];
      if (
        Math.min(a.x, z.x) > r ||
        Math.max(a.x, z.x) < l ||
        Math.min(a.y, z.y) > b ||
        Math.max(a.y, z.y) < t
      )
        continue;
      const ex = z.x - a.x,
        ey = z.y - a.y;
      if (Math.abs(ex * (y - a.y) - ey * (x - a.x)) <= Math.abs(ex) * h + Math.abs(ey) * w) return true;
    }
    return false;
  };
}
function placeNames(c, f, path, print) {
  c.save();
  c.lineJoin = 'round';
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  const compact = f.w < 520,
    mid = f.w < 750;
  const size = compact ? 12 : mid ? 13 : 15;
  const blocked =
    f.w <= 610
      ? [
          [f.w - 42, f.h - 60, f.w, f.h],
          [0, f.h - 42, 95, f.h],
        ]
      : [
          [f.w - 55, 0, f.w, 64],
          [0, f.h - 45, 158, f.h],
        ];
  const crossed = occluder(path, f);
  if (!print && window.innerWidth > 610) {
    const l = f.w < 780 ? f.w / 2 - 100 : 0;
    blocked.push([l, 0, l + 201, 60], [f.w - 65, f.h - 149, f.w, f.h]);
  }
  for (const p of [path[0], path.at(-1)].filter(Boolean)) {
    const x = f.x(p.x),
      y = f.y(p.y);
    const r = compact ? 10 : 13;
    blocked.push([x - r, y - r, x + r, y + r]);
  }
  const hits = ([l, t, r, b], [x, y, u, v]) => l < u && r > x && t < v && b > y;
  const avoid = (box) =>
    box[0] < 5 ||
    box[1] < 4 ||
    box[2] > f.w - 5 ||
    box[3] > f.h - 5 ||
    blocked.some((b) => hits(box, b)) ||
    crossed(box);
  const labels = [];
  for (const point of compact && f.k < 0.42 ? landmarks.slice(0, 5) : landmarks) {
    const x = f.x(point.x),
      y = f.y(point.y);
    if (x < 0 || y < 0 || x > f.w || y > f.h) continue;
    const water = point.type === 'water';
    const color = water ? '#064666' : '#232f2a';
    const font = (water ? '520 ' : '665 ') + (water ? size - 0.5 : size) + 'px ' + serif;
    c.font = font;
    const width = c.measureText(point.name).width;
    let candidate;
    const a = point.side,
      b = -a;
    const endpoint = [path[0], path.at(-1)].some(
      (p) => p && Math.abs(f.x(p.x) - x) + Math.abs(f.y(p.y) - y) < 12
    );
    for (const [side, v] of [
      [a, 0],
      [b, 0],
      [a, -1],
      [b, -1],
      [a, 1],
      [b, 1],
      [0, -1],
      [0, 1],
      [a, -1.7],
      [b, -1.7],
      [a, 1.7],
      [b, 1.7],
    ]) {
      const gap = endpoint ? (compact ? 15 : 19) : 10;
      const left = side === 0 ? x - width / 2 : side === 1 ? x + gap : x - gap - width;
      const cy = y + (side === 0 ? (compact ? 22 : 28) : size * 1.25) * v;
      const box = [left - 4, cy - size * 0.62 - 3, left + width + 4, cy + size * 0.62 + 3];
      if (avoid(box)) continue;
      candidate = { font, color, left, cy, name: point.name };
      blocked.push(box);
      break;
    }
    if (!candidate) continue;
    blocked.push([x - 6, y - 6, x + 6, y + 6]);
    labels.push(candidate);
    if (water) disk(c, x, y, 3.8, '#236785', paper);
    else {
      c.beginPath();
      c.moveTo(x, y - 6);
      c.lineTo(x + 5, y + 4);
      c.lineTo(x - 5, y + 4);
      c.closePath();
      c.strokeStyle = paper;
      c.lineWidth = 2.8;
      c.stroke();
      c.fillStyle = color;
      c.fill();
    }
  }
  for (const p of labels) {
    c.font = p.font;
    c.fillStyle = p.color;
    c.strokeStyle = 'rgba(255,252,239,.94)';
    c.lineWidth = 3.4;
    c.strokeText(p.name, p.left, p.cy);
    c.fillText(p.name, p.left, p.cy);
  }
  c.restore();
}

function pathLine(c, f, path, editing, selected, interval) {
  if (!path.length) return;
  c.save();
  const compact = f.w < 520;
  const size = compact ? 9 : 11.5;
  const first = path[0],
    last = path.at(-1);
  const joined = !editing && Math.hypot(last.x - first.x, last.y - first.y) * f.k < 2 * size + 4;
  c.beginPath();
  c.moveTo(f.x(path[0].x), f.y(path[0].y));
  for (let i = 1; i < path.length; i++) c.lineTo(f.x(path[i].x), f.y(path[i].y));
  c.lineCap = c.lineJoin = 'round';
  c.lineWidth = compact ? 5.2 : 7;
  c.strokeStyle = 'rgba(255,253,237,.94)';
  c.stroke();
  c.lineWidth = compact ? 2.8 : 4;
  c.strokeStyle = interval ? '#90584b' : orange;
  c.stroke();
  if (interval) {
    const points = interval.samples;
    c.beginPath();
    for (const p of points) c.lineTo(f.x(p.x), f.y(p.y));
    c.strokeStyle = paper;
    c.lineWidth = compact ? 7 : 10;
    c.stroke();
    c.strokeStyle = '#09526b';
    c.lineWidth = compact ? 4.2 : 6;
    c.stroke();
  }
  for (let i = 0; i < path.length; i++) {
    const p = path[i],
      x = f.x(p.x),
      y = f.y(p.y);
    if (x < -20 || y < -20 || x > f.w + 20 || y > f.h + 20) continue;
    if (editing || (i > 0 && i !== path.length - 1)) {
      if (!editing && path.length > 26) continue;
      if (editing && i === selected) disk(c, x, y, 10.5, ink, paper, 2);
      disk(c, x, y, editing ? 6 : compact ? 3 : 4, paper, orange, editing ? 2.8 : 2);
      continue;
    }
    if (joined) {
      if (i === 0) continue;
      const midX = clip((x + f.x(first.x)) / 2, 20, f.w - 20);
      const midY = clip((y + f.y(first.y)) / 2, size + 2, f.h - size - 2);
      c.beginPath();
      c.roundRect(midX - 19, midY - size, 38, size * 2, size);
      c.fillStyle = ink;
      c.fill();
      c.strokeStyle = paper;
      c.lineWidth = 2;
      c.stroke();
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = paper;
      c.font = '700 12px ' + sans;
      c.fillText('A/B', midX, midY);
      continue;
    }
    disk(c, x, y, size, ink, paper, 2.4);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '700 ' + (compact ? 11 : 14) + 'px ' + sans;
    c.fillStyle = paper;
    c.fillText(i === 0 ? 'A' : 'B', x, y + 0.4);
  }
  if (interval) {
    for (const p of [interval.samples[0], interval.samples.at(-1)]) {
      if ([first, last].some(v => Math.hypot(p.x - v.x, p.y - v.y) * f.k < size + 8)) continue;
      const x = f.x(p.x), y = f.y(p.y), r = compact ? 5 : 6;
      c.beginPath();
      c.roundRect(x - r, y - r, 2 * r, 2 * r, 2);
      c.fillStyle = '#09526b';
      c.fill();
      c.strokeStyle = paper;
      c.lineWidth = 2;
      c.stroke();
    }
  }
  c.restore();
}

export function paintMap(canvas, options, print) {
  const { ctx: c, w, h } = context(canvas, print);
  const { layers, mode, local, path, view, labels, iso, editing, selected } = options;
  const f = transform(w, h, local, view);
  c.save();
  if (!local) canvasGrid(c, f);
  else {
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    const args = [f.x(-0.5), f.y(-0.5), cols * f.k, rows * f.k];
    c.drawImage(layers[mode], ...args);
    if (iso) c.drawImage(layers.contours, ...args);
    if (labels) placeNames(c, f, path, print);
  }
  pathLine(c, f, path, editing, selected, options.interval);
  scaleBar(c, f, local);
  north(c, f, local);
  c.restore();
  return f;
}
export function paintCursor(canvas, f, p, crosshair) {
  const { ctx: c } = context(canvas);
  if (!p && !crosshair) return;
  const x = f.x((p ?? crosshair).x),
    y = f.y((p ?? crosshair).y);
  if (crosshair) {
    for (const [color, width] of [
      [paper, 4],
      [ink, 2],
    ]) {
      c.lineWidth = width;
      c.strokeStyle = color;
      line(c, x - 12, y, x + 12, y);
      line(c, x, y - 12, x, y + 12);
    }
    return;
  }
  c.save();
  c.shadowColor = 'rgba(33,24,17,.4)';
  c.shadowBlur = 6;
  c.shadowOffsetY = 2;
  disk(c, x, y, 8.5, orange, paper, 3);
  c.restore();
  disk(c, x, y, 2.8, paper);
}
