import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import validator from 'gltf-validator';
import { listen } from '../server.mjs';
import {
  cols,
  rows,
  dx,
  dy,
  digest,
  decode,
  projected,
  geographic,
  locate,
  predefined,
  elevation,
} from '../web/terrain.js';
import { prepareSegment, spherical, readLocalFile, fileLimit } from '../web/gpx.js';
import { section, at, nearest, locationOf, profileCSV, interval, extremeWindows, compareHeights } from '../web/profile.js';
import { paintRaster, isolines, slopeAt } from '../web/raster.js';
import { camera, transform } from '../web/map.js';
import { geometry, asGLB } from '../web/mesh.js';

const root = new URL('../web/', import.meta.url);
const buffer = await readFile(new URL('terrain.bin', root));
const source = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
const grid = await decode(source);
function close(actual, expected, tolerance = 1e-7) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance, actual + ' vs ' + expected);
}

test('terrain length, pinned SHA-256, little-endian data and corruption handling', async () => {
  assert.equal(createHash('sha256').update(buffer).digest('hex'), digest);
  assert.equal(grid.length, cols * rows);
  assert.equal(grid[734], buffer.readInt16LE(734 * 2));
  await assert.rejects(decode(source.slice(2)), /grid-length/);
  const copy = source.slice(0);
  new Uint8Array(copy)[453] ^= 16;
  await assert.rejects(decode(copy), /grid-digest/);
});

test('bilinear sampler includes boundary centres and rejects outside positions', () => {
  for (const [x, y] of [
    [0, 0],
    [1472, 0],
    [0, 896],
    [1472, 896],
    [622, 18],
  ])
    close(elevation(grid, x, y), grid[x + cols * y] / 10);
  const plane = new Int16Array(rows * cols);
  plane[0] = 100;
  plane[1] = 130;
  plane[cols] = 210;
  plane[1 + cols] = 240;
  close(elevation(plane, 0.25, 0.5), 16.25);
  for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) plane[x + y * cols] = 100 + 30 * x + 110 * y;
  close(slopeAt(plane, 1, 1), (Math.atan(Math.hypot(3 / dx, 11 / dy)) * 180) / Math.PI);
  assert.throws(() => elevation(grid, -0.3, 124), /outside/);
  assert.throws(() => elevation(grid, 25, 897), /outside/);
  assert.throws(() => elevation(grid, 20, NaN), /outside/);
});

test('grid to geographic round trip, official projection sign convention and off-sheet rejection', () => {
  for (let x = 0; x <= 1472; x += 46)
    for (let y = 0; y <= 896; y += 56) {
      const pt = geographic(x, y),
        q = locate(pt.lon, pt.lat);
      close(q.x, x);
      close(q.y, y);
    }
  const origin = projected(0, 0);
  close(origin.east, -353260.9286926795);
  close(origin.north, -1184312.7319551003);
  close(projected(6, 0).east - origin.east, dx * 6);
  close(projected(0, 2).north - origin.north, -2 * dy);
  assert.equal(locate(17.5, 48.5), null);
  assert.equal(locate(20.159, 49.12), null);
  assert.equal(locate(NaN, 49.15), null);
});

test('three sections agree with independent NumPy measurements', () => {
  const expected = [
    [1617, 12898.774, 14716.136, 3041.753, 2881.453],
    [476, 3790.878, 3937.782, 795.604, 20.404],
    [485, 3861.463, 4385.43, 1059.281, 676.681],
  ];
  for (const [i, [n, length, surface, gain, loss]] of expected.entries()) {
    const p = section(grid, predefined(i));
    assert.equal(p.samples.length, n);
    close(p.length, length, 0.001);
    close(p.gain, gain, 0.001);
    close(p.loss, loss, 0.001);
    close(p.surface, surface, 0.001);
    assert.ok(p.surface >= p.length);
    close(p.gain - p.loss, p.samples.at(-1).z - p.samples[0].z);
    for (let j = 1; j < n; j++) assert.ok(p.samples[j].d - p.samples[j - 1].d <= 8.000001);
    const reverse = section(grid, predefined(i).reverse());
    close(reverse.length, p.length);
    close(reverse.loss, p.gain);
    close(reverse.surface, p.surface);
    for (const fraction of [0.05, 0.4, 0.89]) {
      const point = at(p, p.length * fraction);
      const other = at(reverse, p.length * (1 - fraction));
      close(point.z, other.z);
      close(point.grade, -other.grade);
      const pick = nearest(p, point.x, point.y);
      close(pick.gap, 0);
      close(pick.d, point.d);
    }
  }
});

test('constant grade, sample interpolation, clipped endpoints and duplicate vertices', () => {
  const path = [
    { x: 0, y: 0, z: 100 },
    { x: 0, y: 0, z: 100 },
    { x: 100, y: 0, z: 100 + 10 * dx },
  ];
  const p = section(grid, path, { source: 'file' });
  assert.equal(p.samples.length, 2);
  close(at(p, -1).z, 100);
  close(at(p, 1e9).z, 100 + 10 * dx);
  close(at(p, 125).z, 112.5);
  close(at(p, 100).grade, 10);
  close(p.surface, Math.hypot(p.length, 10 * dx));
  close(nearest(p, 23, 6).gap, 6);
  assert.throws(() => section(grid, path.slice(0, 2)), /empty/);
});

test('out-of-area GPX uses all recorded heights and the short arc across the date line', () => {
  const p = { lon: 179.9, lat: 0, z: -5 },
    q = { lon: -179.9, lat: 0, z: 40 };
  const a = prepareSegment({ vertices: [p, q] });
  assert.equal(a.local, false);
  assert.equal(a.heights, true);
  const s = section(grid, a.path, { ...a, source: 'file' });
  close(s.length, (6371008.8 * Math.PI) / 900, 0.0001);
  close(s.length, spherical(q, p));
  close(s.gain, 45);
  close(s.loss, 0);
  const middle = locationOf(s, at(s, s.length / 2));
  close(Math.abs(middle.lon), 180);
  close(middle.lat, 0);
  assert.ok(Math.abs(a.path[1].x) < 23000);
  assert.throws(() => prepareSegment({ vertices: [p, { ...q, z: null }] }), /no-heights/);
  assert.throws(() => section(grid, a.path, { local: false, source: 'dem' }), /outside/);
});

test('in-area GPX without heights can sample DMR and exports fixed, attributed CSV fields', () => {
  const a = prepareSegment({
    vertices: [
      { ...geographic(101, 201), z: null },
      { ...geographic(114, 307), z: 0 },
    ],
  });
  assert.equal(a.local, true);
  assert.equal(a.heights, false);
  const p = section(grid, a.path, a);
  const csv = profileCSV(p),
    rows = csv.trimEnd().split('\r\n');
  assert.equal(rows.length, p.samples.length + 1);
  assert.ok(csv.endsWith('\r\n'));
  assert.match(
    rows[0],
    /^distance_m,height_Bpv_m,grade_pct,latitude_WGS84,longitude_WGS84,easting_8353_m,northing_8353_m,source,licence$/
  );
  for (const row of rows.slice(1)) {
    const fields = row.split(',');
    assert.equal(fields.length, 9);
    assert.ok(fields.slice(0, 7).every((value) => Number.isFinite(Number(value))));
    assert.match(fields[7], /DMR 5.0 © ÚGKK SR/);
    assert.match(fields[8], /creativecommons\.org/);
  }
});

test('oversize, invalid byte sequences and excessive resampling fail predictably', async () => {
  await assert.rejects(readLocalFile({ size: fileLimit + 1 }), /size/);
  await assert.rejects(readLocalFile(new Blob([new Uint8Array([0xc3, 0x28])])), /xml/);
  const extremes = Array.from({ length: 80 }, (_, i) => (i % 2 ? { x: 1472, y: 896 } : { x: 0, y: 0 }));
  assert.throws(() => section(grid, extremes), /complex/);
});

test('marching squares resolves saddle connectivity and separates 500 m contours', () => {
  const saddle = isolines([0, 15, 15, 0], 2, 2, 10).minor;
  assert.equal(saddle.length, 8);
  [2 / 3, 0, 1, 1 / 3, 1 / 3, 1, 0, 2 / 3].forEach((value, i) => close(saddle[i], value));
  const crossing = isolines([4500, 5500, 4500, 5500], 2, 2);
  assert.deepEqual([...crossing.major], [0.5, 0, 0.5, 1]);
  assert.equal(crossing.minor.length, 0);
  const actual = isolines(grid);
  assert.equal(actual.minor.length / 4, 59254);
  assert.equal(actual.major.length / 4, 13098);
});

test('raster layers are fully opaque, distinct and stable at steep and flat pixels', () => {
  const result = paintRaster(grid);
  for (const key of ['relief', 'slope']) {
    const pixels = result[key];
    assert.equal(pixels.length, cols * rows * 4);
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] !== 255) assert.fail('alpha ' + i);
  }
  assert.notDeepEqual(result.relief.slice(0, 12), result.slope.slice(0, 12));
});

test('map transforms are reversible and scale follows the zoom level', () => {
  const path = predefined(0);
  const view = camera(true, path);
  const f = transform(736, 448, true, view);
  close(f.mpp, dx * 2);
  view.zoom = 2;
  const g = transform(736, 448, true, view);
  close(g.mpp, dx);
  const p = g.inverse(g.x(path[3].x), g.y(path[3].y));
  close(p.x, path[3].x);
  close(p.y, path[3].y);
  const b = camera(false, [
    { x: 7, y: 21 },
    { x: 34, y: 21 },
  ]);
  close(transform(400, 200, false, b).y(21), 100);
});

for (const [step, count] of [
  [8, 41216],
  [4, 164864],
  [2, 659456],
]) {
  test(
    'GLB ' +
      step * 8 +
      ' m passes Khronos validation with metre coordinates, unit normals and upward winding',
    async () => {
      const mesh = geometry(grid, step),
        blob = asGLB(mesh);
      const { positions: p, normals: n, indices: t } = mesh;
      close(p[1], grid[0] / 10 - 900, 0.0001);
      close(p[3] - p[0], dx * step, 0.001);
      assert.equal(t.length / 3, count);
      for (let i = 0; i < t.length; i += 3 * 101) {
        const a = t[i] * 3,
          b = t[i + 1] * 3,
          c = t[i + 2] * 3;
        assert.ok((p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]) > 0);
        close(Math.hypot(n[a], n[a + 1], n[a + 2]), 1, 0.00001);
        assert.ok(n[a + 1] > 0);
      }
      const header = new DataView(blob.buffer);
      assert.equal(header.getUint32(0, true), 0x46546c67);
      assert.equal(header.getUint32(8, true), blob.length);
      const def = JSON.parse(new TextDecoder().decode(blob.subarray(20, 20 + header.getUint32(12, true))));
      assert.match(def.asset.copyright, /ÚGKK SR/);
      assert.equal(def.accessors[0].count, p.length / 3);
      assert.equal(def.accessors[3].count, t.length);
      assert.equal(def.buffers[0].uri, undefined);
      const result = await validator.validateBytes(blob);
      assert.deepEqual([result.issues.numErrors, result.issues.numWarnings], [0, 0]);
    }
  );
}

test('flat public files below 3 MB, loopback HTTP read-only and no repository internals', async (t) => {
  const server = await listen();
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const html = await fetch(url + '?lang=sk');
  assert.equal(html.status, 200);
  assert.match(html.headers.get('content-security-policy'), /connect-src 'self'/);
  assert.match(await html.text(), /<main id="app">/);
  for (const name of await readdir(root)) {
    const info = await stat(new URL(name, root));
    assert.ok(info.isFile() && info.size < 3_000_000, name);
    const check = await fetch(url + name, { method: 'HEAD' });
    assert.equal(check.status, 200);
    assert.equal(+check.headers.get('content-length'), info.size);
    assert.equal((await check.arrayBuffer()).byteLength, 0);
  }
  for (const name of [
    'package.json',
    'server.mjs',
    'tools/bake.py',
    '.git/config',
    'docs/preview.webp',
    'unavailable',
  ])
    assert.equal((await fetch(url + name)).status, 404);
  assert.equal((await fetch(url, { method: 'POST' })).status, 405);
});

test('Intervals retain interpolated boundaries, interior extrema, ascent, loss and CSV stationing', () => {
  const path = [10, 30, 20, 25].map((z, i) => ({ x: i * 100 / dx, y: 1, z }));
  const p = section(grid, path, { source: 'file' });
  const result = interval(p, 50, 250);
  close(result.gain, 12.5);
  close(result.loss, 10);
  close(result.net, 2.5);
  close(result.grade, 1.25);
  close(result.high.z, 30);
  close(result.low.z, 20);
  close(result.surface, Math.hypot(50, 10) + Math.hypot(100, 10) + Math.hypot(50, 2.5));
  assert.equal(result.samples.length, 4);
  const csv = profileCSV(result).trim().split('\r\n').map(line => line.split(','));
  assert.equal(csv[0][5], 'interval_distance_m');
  assert.equal(csv[1][0], '50.000');
  assert.equal(csv[1][5], '0.000');
  assert.equal(csv.at(-1)[0], '250.000');
  assert.equal(csv.at(-1)[5], '200.000');
  for (const [a, b] of [[-1, 200], [2, 1], [1, 1], [100, 301], [NaN, 1], [0, Infinity]])
    assert.equal(interval(p, a, b), null);
  const whole = interval(p, 0, p.length);
  for (const key of ['gain', 'loss', 'surface']) close(whole[key], p[key]);
});

test('Linear window search agrees with all breakpoint pairs, including off-grid optima and reversal', () => {
  const p = section(grid, predefined(0));
  for (const width of [25, 100, 256.75, 1000, 10000]) {
    const values = p.samples.flatMap(({d}) => [d, d - width])
      .filter(x => x >= 0 && x + width <= p.length)
      .map(x => at(p, x + width).z - at(p, x).z);
    const best = extremeWindows(p, width);
    close(best.rise?.net ?? 0, Math.max(0, ...values));
    close(best.fall?.net ?? 0, Math.min(0, ...values));
  }
  const best = extremeWindows(p, 1000);
  close(best.rise.net, 710.774851, 1e-5);
  close(best.fall.net, -629.631224, 1e-5);
  close(best.fall.from, 5609.61828, 1e-5);
  const rev = extremeWindows(section(grid, [...predefined(0)].reverse()), 1000);
  close(rev.rise.net, -best.fall.net);
  close(rev.fall.net, -best.rise.net);
  close(rev.fall.from, p.length - best.rise.to);
  for (const width of [NaN, 0, -1, 1e9]) assert.equal(extremeWindows(p, width), null);
  const constant = [{ x: 300, y: 300, z: 1200 },{ x: 415, y: 300, z: 1200 }];
  const flat = section(grid, constant, { source: 'file' });
  assert.deepEqual(extremeWindows(flat, 100), { rise: null, fall: null });
});

test('GPX comparison uses only observed elevations at matched vertices, independent of sampling density', () => {
  const path = predefined(0).slice(0, 5).map((p, i) => ({ ...p, z: i === 4 ? null : elevation(grid, p.x, p.y) + [-5, 6, 8, 9][i] }));
  const dem = section(grid, path);
  const recorded = section(grid, path.slice(0, 4), { source: 'file' });
  const a = compareHeights(grid, dem, path);
  const b = compareHeights(grid, recorded, path.slice(0, 4));
  assert.equal(a.pairs.length, 4);
  assert.deepEqual(a, b);
  close(a.largest.d, dem.anchors[3]);
  close(a.median, 7);
  close(compareHeights(grid, dem, path, interval(dem, 1, dem.length)).median, 8);
  assert.equal(compareHeights(grid, dem, path, interval(dem, 10, 11)), null);
  assert.equal(compareHeights(grid, { ...dem, local: false }, path), null);
});
