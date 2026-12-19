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

// Distances stay in the coordinate system of the original section. Preserve
// interior samples so cutting a line cannot silently smooth its ascent.
export function interval(profile, from, to) {
  if (!profile || !Number.isFinite(from) || !Number.isFinite(to) ||
      from < 0 || to > profile.length || to - from < 0.01 - 1e-9) return null;
  const start = at(profile, from), end = at(profile, to);
  const samples = [start];
  let gain = 0, loss = 0, surface = 0, low = start, high = start;
  const visit = p => {
    const prev = samples.at(-1), dz = p.z - prev.z;
    surface += Math.hypot(dz, p.d - prev.d);
    if (dz > 0) gain += dz;
    else loss -= dz;
    if (p.z < low.z) low = p;
    if (p.z > high.z) high = p;
    samples.push(p);
  };
  for (const p of profile.samples) {
    if (p.d >= to) break;
    if (p.d > from) visit(p);
  }
  visit(end);
  const length = to - from, net = end.z - start.z;
  return { from, to, length, gain, loss, surface, low, high, net, grade: 100 * net / length,
    samples, source: profile.source, local: profile.local };
}

// The fixed-width difference z(s + w) - z(s) is linear between events.
// Its extrema occur when either end meets a sample. Two monotone passes
// cover every event without rounding to a grid or searching all pairs.
export function extremeWindows(profile, width) {
  if (!profile || !Number.isFinite(width) || width < 0.01 || width > profile.length) return null;
  const { samples, length } = profile;
  const best = { rise: null, fall: null };
  function track(from, to, net) {
    if (Math.abs(net) < 1e-8) return;
    const sign = Math.sign(net), key = net > 0 ? 'rise' : 'fall', current = best[key];
    const improvement = current && sign * (net - current.net);
    if (!current || improvement > 1e-8 || (Math.abs(improvement) <= 1e-8 && from < current.from))
      best[key] = { from, to, net };
  }
  for (const direction of [1, -1]) {
    let i = 1;
    for (const p of samples) {
      const d = p.d + direction * width;
      if (d < 0) continue;
      if (d > length) break;
      while (i < samples.length - 1 && samples[i].d < d) i++;
      const a = samples[i - 1], b = samples[i];
      const z = a.z + (b.z - a.z) * ((d - a.d) / (b.d - a.d));
      if (direction > 0) track(p.d, d, z - p.z);
      else track(d, p.d, p.z - z);
    }
  }
  return best;
}

// Only real GPX vertices have a value from the recording. Compare the DEM
// at these locations without treating interpolated points as observations.
export function compareHeights(grid, profile, path, selection) {
  if (!grid || !profile?.local || profile.anchors.length !== path.length) return null;
  const from = selection?.from ?? 0, to = selection?.to ?? profile.length;
  const pairs = [];
  let largest;
  for (let i = 0; i < path.length; i++) {
    const point = path[i], d = profile.anchors[i];
    if (d < from || d > to || !Number.isFinite(point.z)) continue;
    if (i && d === profile.anchors[i - 1]) continue;
    const dem = elevation(grid, point.x, point.y);
    const diff = point.z - dem;
    const pair = { d, dem, gpx: point.z, diff };
    pairs.push(pair);
    if (!largest || Math.abs(diff) > Math.abs(largest.diff)) largest = pair;
  }
  if (!pairs.length) return null;
  const values = pairs.map(p => p.diff).sort((a, b) => a - b);
  const n = values.length;
  const median = (values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2;
  return { pairs, median, largest };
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
      (profile.from != null ? ',interval_distance_m' : '') +
      (profile.local ? ',easting_8353_m,northing_8353_m' : '') +
      (terrain ? ',source,licence' : ''),
  ];
  for (const p of profile.samples) {
    const { lon, lat } = locationOf(profile, p);
    const cells = [p.d.toFixed(3), p.z.toFixed(3), p.grade.toFixed(2), lat.toFixed(7), lon.toFixed(7)];
    if (profile.from != null) cells.push((p.d - profile.from).toFixed(3));
    if (profile.local) {
      const pos = projected(p.x, p.y);
      cells.push(pos.east.toFixed(3), pos.north.toFixed(3));
    }
    if (terrain) cells.push(credit, 'CC BY 4.0 https://creativecommons.org/licenses/by/4.0/');
    lines.push(cells.join(','));
  }
  return lines.join('\r\n') + '\r\n';
}
