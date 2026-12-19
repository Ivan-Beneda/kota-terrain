import { context } from './map.js';
import { clip } from './terrain.js';
import { num, t, distance } from './lang.js';

const sans = '"Plex",sans-serif',
  ink = '#17473a',
  muted = '#465951';
function tick(span, count) {
  const step = span / count;
  const power = 10 ** Math.floor(Math.log10(step));
  return [1, 2, 2.5, 5, 10].find((u) => u * power >= step) * power;
}

function line(c, a, b, x, y) {
  c.beginPath();
  c.moveTo(a, b);
  c.lineTo(x, y);
  c.stroke();
}
export function paintChart(canvas, profile, print, selection) {
  const { ctx: c, w, h } = context(canvas, print);
  const compact = w < 530;
  c.save();
  c.font = '500 ' + (compact ? 11 : 12) + 'px ' + sans;
  c.textBaseline = 'middle';
  c.fillStyle = muted;
  if (!profile) {
    c.textAlign = 'center';
    c.fillText(t('Pridajte aspoň dva rôzne body.', 'Place at least two distinct points.'), w / 2, h / 2);
    c.restore();
    return null;
  }
  const { length, low, high, samples } = profile;
  const span = Math.max(2, high.z - low.z);
  const margin = Math.max(1, span * 0.05);
  const floor = low.z - margin,
    ceil = high.z + margin;
  const ystep = tick(ceil - floor, compact ? 3 : 4);
  const km = length >= 1000,
    unit = km ? 1000 : 1;
  const step = tick(length, Math.max(2, Math.floor(w / (compact ? 56 : 90))));
  const digits = (value) => {
    let position = 0;
    while (position < 8 && Math.abs(value - Math.round(value)) > 1e-8) {
      value *= 10;
      position++;
    }
    return position;
  };
  const decimals = digits(step / unit);
  const xLabel = (d) => (d === 0 ? '0' : num(d / unit, decimals));
  const yLabel = (z) => num(z, digits(ystep)) + ' m';
  const left =
    Math.ceil(Math.max(c.measureText(yLabel(high.z)).width, c.measureText(yLabel(low.z)).width)) +
    (compact ? 6 : 14);
  const right = w - 10,
    base = h - 27,
    top = 13;
  const x = (d) => left + (d / length) * (right - left);
  const y = (z) => base - ((z - floor) / (ceil - floor)) * (base - top);
  c.strokeStyle = '#c2cdc1';
  c.lineWidth = 1;
  c.textAlign = 'right';
  for (let i = Math.ceil(floor / ystep); i <= Math.floor(ceil / ystep); i++) {
    const z = i * ystep;
    const py = Math.round(y(z)) + 0.5;
    c.fillText(yLabel(z), left - (compact ? 5 : 12), py);
    line(c, left, py, right, py);
  }
  const unitText = km ? 'km' : 'm';
  c.textAlign = 'center';
  for (let i = 0; i * step <= length; i++) {
    const d = i * step,
      px = Math.round(x(d)) + 0.5;
    const label = xLabel(d);
    if (i === 0 || px + c.measureText(label).width * 0.5 < right - 23) c.fillText(label, px, base + 17);
    c.setLineDash([2, 4]);
    line(c, px, base, px, top);
    c.setLineDash([]);
    line(c, px, base, px, base + 4);
  }
  c.textAlign = 'right';
  c.fillText(unitText, right, base + 17);
  const outline = new Path2D();
  for (let i = 0; i < samples.length; i++) {
    const p = samples[i],
      u = x(p.d),
      v = y(p.z);
    if (i) outline.lineTo(u, v);
    else outline.moveTo(u, v);
  }
  const area = new Path2D(outline);
  area.lineTo(right, base);
  area.lineTo(left, base);
  area.closePath();
  c.save();
  c.clip(area);
  c.fillStyle = '#b8cdbb';
  c.fillRect(left, top, right - left, base - top);
  c.strokeStyle = 'rgba(53,99,76,.17)';
  c.lineWidth = 1;
  c.beginPath();
  for (let i = left; i < right + (base - top); i += 5) {
    c.moveTo(i, top);
    c.lineTo(i - (base - top), base);
  }
  c.stroke();
  c.restore();
  c.strokeStyle = '#839d8b';
  line(c, left, base + 0.5, right, base + 0.5);
  c.strokeStyle = ink;
  c.lineWidth = 2;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.stroke(outline);
  if (profile.anchors.length <= 20) {
    c.fillStyle = '#fbfaf3';
    c.lineWidth = 1.5;
    for (const d of profile.anchors) {
      let lo = 0,
        hi = samples.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (samples[mid].d < d) lo = mid + 1;
        else hi = mid;
      }
      c.beginPath();
      c.arc(x(d), y(samples[lo].z), 3, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }
  }
  if (selection) {
    const start = x(selection.from), end = x(selection.to);
    c.fillStyle = 'rgba(248,247,239,.58)';
    c.fillRect(left, top - 4, start - left, base - top + 4);
    c.fillRect(end, top - 4, right - end, base - top + 4);
    c.fillStyle = 'rgba(88,162,210,.16)';
    c.fillRect(start, top - 4, end - start, base - top + 4);
    c.save();
    c.beginPath();
    c.rect(start, top - 4, end - start, base - top + 6);
    c.clip();
    c.strokeStyle = '#09526b';
    c.lineWidth = 2.4;
    c.stroke(outline);
    c.restore();
    c.strokeStyle = c.fillStyle = '#09526b';
    c.lineWidth = 1.6;
    line(c, start, 8, end, 8);
    for (const u of [start, end]) {
      c.setLineDash([4, 3]);
      line(c, u, 8, u, base);
      c.setLineDash([]);
      c.beginPath();
      c.roundRect(u - 4.5, 2, 9, 13, 2);
      c.fill();
      c.fillStyle = '#fff';
      c.fillRect(u - 0.75, 4, 1.5, 9);
      c.fillStyle = '#09526b';
    }
  }
  c.restore();
  return { x, y, left, right, base, top, at: (u) => clip(((u - left) / (right - left)) * length, 0, length) };
}

export function paintProbe(canvas, layout, point) {
  const { ctx: c, w } = context(canvas);
  if (!layout || !point) return;
  const x = layout.x(point.d),
    y = layout.y(point.z);
  c.save();
  c.lineWidth = 1.7;
  c.strokeStyle = '#be3413';
  c.setLineDash([4, 3]);
  line(c, x, 4, x, layout.base);
  c.setLineDash([]);
  c.fillStyle = '#d83716';
  c.beginPath();
  c.arc(x, y, 5.5, 0, 2 * Math.PI);
  c.fill();
  c.strokeStyle = '#fffef6';
  c.lineWidth = 2;
  c.stroke();
  c.font = '600 12px ' + sans;
  const text = distance(point.d);
  const size = c.measureText(text).width + 14;
  const x0 = clip(x - size / 2, layout.left - 4, w - size);
  const y0 = y < 40 ? y + 12 : y - 33;
  c.fillStyle = '#a92f14';
  c.beginPath();
  c.roundRect(x0, y0, size, 22, 3);
  c.fill();
  c.fillStyle = '#fffdf2';
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  c.fillText(text, x0 + size / 2, y0 + 11);
  c.restore();
}
