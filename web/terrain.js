// Public, cropped ÚGKK SR DMR 5.0 overview. Coordinates in the UI refer to
// pixel centres. x increases east, y south. Elevations use Bpv metres.
export const cols = 1473,
  rows = 897;
export const east = -353260.9286926795,
  north = -1184312.7319551003;
export const dx = 7.999869668009307,
  dy = 7.999804946538825;
export const digest = '09cf726f9adaf6c174af106cf623e844f29a597ca384c24ec4c10bb2b072ae74';
export const bounds = { x: 0, y: 0, width: cols - 1, height: rows - 1 };
export const clip = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const inside = (x, y) => x >= 0 && y >= 0 && x < cols - 1 + 1e-8 && y < rows - 1 + 1e-8;
export const projected = (x, y) => ({ east: east + x * dx, north: north - y * dy });

export async function decode(buffer) {
  if (buffer.byteLength !== cols * rows * 2) throw Error('grid-length');
  if (globalThis.crypto?.subtle) {
    const hash = await crypto.subtle.digest('SHA-256', buffer);
    const hex = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (hex !== digest) throw Error('grid-digest');
  }
  const view = new DataView(buffer);
  const data = new Int16Array(cols * rows);
  for (let i = 0; i < data.length; i++) {
    const n = view.getInt16(i * 2, true);
    if (n < 9492 || n > 26533) throw Error('grid-value');
    data[i] = n;
  }
  return data;
}

export function elevation(grid, x, y) {
  if (!inside(x, y)) throw Error('outside');
  const i = Math.min(Math.floor(x), cols - 2),
    j = Math.min(Math.floor(y), rows - 2);
  const a = x - i,
    b = y - j,
    k = i + j * cols;
  return (
    ((grid[k] * (1 - a) + grid[k + 1] * a) * (1 - b) +
      (grid[k + cols] * (1 - a) + grid[k + cols + 1] * a) * b) /
    10
  );
}

// Local cubic approximation of EPSG:8353 -> EPSG:4326. These coefficients
// apply only to this crop. tools/registration.py reproduces and checks them.
const lonFit = [
  20.066829786486657, 0.08054668856890967, 0.0030538223538583665, 5.211832564105956e-6,
  -5.1514649787952904e-5, -1.9310131328317826e-6, -3.018921007385043e-8, -5.2175487726088455e-9,
  3.3555702531072754e-8, 6.444060040931447e-10,
];
const latFit = [
  49.143158733636994, 0.0032914654379112636, -0.03216522479731974, -2.7871657831173707e-5,
  -2.013869666254507e-6, -2.1298132878979845e-7, -1.929937010960142e-11, 1.8302400755305995e-8,
  -1.1291959063324722e-9, 1.6236838288542953e-9,
];
function evalFit(c, u, v) {
  return (
    c[0] +
    c[1] * u +
    c[2] * v +
    c[3] * u * u +
    c[4] * u * v +
    c[5] * v * v +
    c[6] * u * u * u +
    c[7] * u * u * v +
    c[8] * u * v * v +
    c[9] * v * v * v
  );
}
export function geographic(x, y) {
  const u = x / 736 - 1,
    v = y / 448 - 1;
  return { lon: evalFit(lonFit, u, v), lat: evalFit(latFit, u, v) };
}

export function locate(lon, lat) {
  if (
    !Number.isFinite(lon) ||
    !Number.isFinite(lat) ||
    lon < 19.97 ||
    lon > 20.16 ||
    lat < 49.1 ||
    lat > 49.19
  )
    return null;
  let x = 736,
    y = 448;
  // Newton iteration, using one-pixel finite differences as the Jacobian.
  for (let step = 0; step < 4; step++) {
    const p = geographic(x, y),
      q = geographic(x + 1, y),
      r = geographic(x, y + 1);
    const a = q.lon - p.lon,
      b = r.lon - p.lon,
      c = q.lat - p.lat,
      d = r.lat - p.lat;
    const ex = lon - p.lon,
      ey = lat - p.lat;
    const det = a * d - b * c;
    x += (ex * d - ey * b) / det;
    y += (ey * a - ex * c) / det;
  }
  if (x < -1e-6 || x > cols - 1 + 1e-6 || y < -1e-6 || y > rows - 1 + 1e-6) return null;
  return { x: clip(x, 0, cols - 1), y: clip(y, 0, rows - 1) };
}

// Label seeds from GKÚ Bratislava, INSPIRE GN. They mark names, not
// survey benchmarks. Example traverses use the model's grid coordinates.
export const landmarks = [
  ['Kriváň', 19.9999702, 49.1626878, 'peak', 1],
  ['Gerlachovský štít', 20.1338407, 49.1640269, 'peak', -1],
  ['Štrbské pleso', 20.0579005, 49.1225585, 'water', -1],
  ['Popradské pleso', 20.0799598, 49.153551, 'water', -1],
  ['Predné Solisko', 20.036622, 49.1516129, 'peak', -1],
  ['Vysoká', 20.0942163, 49.1726461, 'peak', 1],
  ['Batizovské pleso', 20.1296988, 49.1521053, 'water', -1],
  ['Ostrva', 20.0898506, 49.1499432, 'peak', 1],
  ['Patria', 20.0582736, 49.1522472, 'peak', 1],
  ['Pleso nad Skokom', 20.0454495, 49.1550927, 'water', 1],
  ['Malý Kriváň', 20.001243, 49.1588267, 'peak', 1],
].map(([name, lon, lat, type, side]) => ({ name, type, side, ...locate(lon, lat) }));

export const sections = [
  {
    name: 'Kriváň – Gerlachovský štít',
    points: [
      [147, 138],
      [387, 420],
      [468, 314],
      [865, 311],
      [953, 368],
      [1146, 497],
      [1365, 193],
    ],
  },
  {
    name: 'Štrbské pleso – Predné Solisko',
    points: [
      [637, 729],
      [526, 623],
      [469, 486],
      [468, 314],
    ],
  },
  {
    name: 'Popradské pleso – Batizovské pleso',
    points: [
      [864, 311],
      [953, 368],
      [1127, 313],
      [1316, 359],
    ],
  },
];
export const predefined = (i) => sections[i].points.map(([x, y]) => ({ x, y }));
