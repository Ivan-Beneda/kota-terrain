import { dx, dy, elevation, geographic, projected, clip } from './terrain.js';
import { spherical } from './gpx.js';

export const limit = 120000;
export function section(grid, path, { local = true, source = 'dem' } = {}) {
  if (!Array.isArray(path) || path.length < 2) throw Error('empty');
  if (!local && source !== 'file') throw Error('outside');
  const samples = [],
    anchors = [];
  let length = 0,
    gain = 0,
    loss = 0,
    surface = 0;
  let low, high;
  const add = (p, d) => {
    const z = source === 'dem' ? elevation(grid, p.x, p.y) : p.z;
    if (![z, p.x, p.y, d].every(Number.isFinite)) throw Error('coordinates');
    const previous = samples.at(-1);
    if (previous) {
      const diff = z - previous.z;
      if (diff > 0) gain += diff;
      else loss -= diff;
      surface += Math.hypot(diff, d - previous.d);
    }
    const sample = { x: p.x, y: p.y, d, z, grade: 0 };
    if (!local) {
      sample.lat = p.lat;
      sample.lon = p.lon;
    }
    samples.push(sample);
    if (!low || z < low.z) low = sample;
    if (!high || z > high.z) high = sample;
  };
  add(path[0], 0);
  anchors.push(0);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i];
    const distance = local ? Math.hypot((b.x - a.x) * dx, (b.y - a.y) * dy) : spherical(a, b);
    if (!Number.isFinite(distance)) throw Error('coordinates');
    if (distance < 1e-6) {
      anchors.push(length);
      continue;
    }
    const n = source === 'dem' ? Math.ceil(distance / 8) : 1;
    if (samples.length + n > limit) throw Error('complex');
    for (let j = 1; j <= n; j++) {
      const k = j / n;
      const p = j === n ? b : { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
      add(p, length + k * distance);
    }
    length += distance;
    anchors.push(length);
  }
  if (length < 0.01) throw Error('empty');
  const result = { samples, low, high, length, gain, loss, surface, anchors, source, local };
  for (const p of samples) {
    const start = Math.max(p.d - 25, 0),
      end = Math.min(p.d + 25, length);
    p.grade = (100 * (at(result, end).z - at(result, start).z)) / (end - start);
  }
  return result;
}

export function at(profile, distance) {
  const { samples, length, local } = profile;
  const d = clip(distance, 0, length);
  let lo = 0,
    hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].d > d) hi = mid;
    else lo = mid;
  }
  const a = samples[lo],
    b = samples[hi];
  const f = (d - a.d) / (b.d - a.d);
  const result = {
    d,
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    z: a.z + (b.z - a.z) * f,
    grade: a.grade + (b.grade - a.grade) * f,
  };
  if (!local) {
    const delta = ((b.lon - a.lon + 540) % 360) - 180;
    result.lon = ((a.lon + f * delta + 540) % 360) - 180;
    result.lat = a.lat + (b.lat - a.lat) * f;
  }
  return result;
}

export function locationOf(profile, p) {
  return profile.local ? geographic(p.x, p.y) : { lon: p.lon, lat: p.lat };
}

export function nearest(profile, x, y) {
  let square = Infinity,
    d = 0;
  const s = profile.samples;
  for (let i = 1; i < s.length; i++) {
    const a = s[i - 1],
      b = s[i],
      vx = b.x - a.x,
      vy = b.y - a.y;
    const f = clip(((x - a.x) * vx + (y - a.y) * vy) / (vx * vx + vy * vy || 1), 0, 1);
    const gap = (x - a.x - f * vx) ** 2 + (y - a.y - f * vy) ** 2;
    if (gap < square) {
      square = gap;
      d = a.d + (b.d - a.d) * f;
    }
  }
  return { d, gap: Math.sqrt(square) };
}

export function profileCSV(profile) {
  const h = profile.source === 'dem' ? 'height_Bpv_m' : 'height_GPX_m';
  const terrain = profile.source === 'dem';
  const credit =
    'DMR 5.0 © ÚGKK SR · Kóta profile · https://www.skgeodesy.sk/geoportal/zbgis/lls/poskytovanie/';
  const lines = [
    'distance_m,' +
      h +
      ',grade_pct,latitude_WGS84,longitude_WGS84' +
      (profile.local ? ',easting_8353_m,northing_8353_m' : '') +
      (terrain ? ',source,licence' : ''),
  ];
  for (const p of profile.samples) {
    const { lon, lat } = locationOf(profile, p);
    const cells = [p.d.toFixed(3), p.z.toFixed(3), p.grade.toFixed(2), lat.toFixed(7), lon.toFixed(7)];
    if (profile.local) {
      const pos = projected(p.x, p.y);
      cells.push(pos.east.toFixed(3), pos.north.toFixed(3));
    }
    if (terrain) cells.push(credit, 'CC BY 4.0 https://creativecommons.org/licenses/by/4.0/');
    lines.push(cells.join(','));
  }
  return lines.join('\r\n') + '\r\n';
}
