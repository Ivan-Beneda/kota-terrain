import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { crc32, inflateSync } from 'node:zlib';
import validator from 'gltf-validator';
import { cols, rows, dx, dy, decode, landmarks, projected } from '../web/terrain.js';
import { geometry, asGLB } from '../web/mesh.js';
import {
  tileAt,
  centered,
  neighbour,
  sizes,
  placement,
  survey,
  share,
  point,
} from '../web/tile.js';
import { basename, tilePackage } from '../web/tile-files.js';

const bytes = await readFile(new URL('../web/terrain.bin', import.meta.url));
const grid = await decode(Uint8Array.from(bytes).buffer);
const close = (a, b, tolerance = 1e-8) => assert.ok(Math.abs(a - b) <= tolerance, a + ' vs ' + b);
const dimensions = [...sizes.unreal, ...sizes.unity];

// A strict reader for this four-file, store-only fixture. Check both ZIP
// headers and checksums with Node's native zlib implementation.
function readFiles(payload) {
  const b = Buffer.from(payload),
    end = b.length - 22;
  assert.equal(b.readUInt32LE(end), 0x06054b50);
  assert.equal(b.readUInt16LE(end + 10), 4);
  const files = new Map();
  let pos = b.readUInt32LE(end + 16);
  assert.equal(pos + b.readUInt32LE(end + 12), end);
  for (let i = 0; i < 4; i++) {
    assert.equal(b.readUInt32LE(pos), 0x02014b50);
    const local = b.readUInt32LE(pos + 42);
    assert.equal(b.readUInt32LE(local), 0x04034b50);
    assert.equal(b.readUInt16LE(local + 8), 0);
    const n = b.readUInt16LE(pos + 28);
    assert.deepEqual(b.subarray(pos + 6, pos + 32), b.subarray(local + 4, local + 30));
    const filename = b.toString('ascii', pos + 46, pos + 46 + n);
    assert.match(filename, /^[a-zA-Z0-9-]+\.[a-z]+$/);
    assert.equal(filename, b.toString('ascii', local + 30, local + 30 + n));
    const start = local + 30 + n,
      length = b.readUInt32LE(pos + 24);
    const file = b.subarray(start, start + length);
    assert.equal(crc32(file), b.readUInt32LE(pos + 16));
    files.set(filename, file);
    pos += 46 + n;
  }
  assert.equal(pos, end);
  assert.equal(files.size, 4);
  return files;
}

function readPNG(file, n) {
  assert.deepEqual([...file.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  let pos = 8,
    pixels;
  for (const name of ['IHDR', 'iTXt', 'IDAT', 'IEND']) {
    const next = pos + 8 + file.readUInt32BE(pos);
    assert.equal(file.toString('ascii', pos + 4, pos + 8), name);
    assert.equal(file.readUInt32BE(next), crc32(file.subarray(pos + 4, next)));
    const block = file.subarray(pos + 8, next);
    if (name === 'IHDR') {
      assert.equal(block.readUInt32BE(), n);
      assert.equal(block.readUInt32BE(4), n);
      assert.deepEqual([...block.subarray(8)], [16, 0, 0, 0, 0]);
    }
    if (name === 'iTXt') assert.match(block.toString(), /DMR 5.0 © ÚGKK SR/);
    if (name === 'IDAT') pixels = inflateSync(block);
    pos = next + 4;
  }
  assert.equal(pos, file.length);
  assert.equal(pixels.length, n * (1 + 2 * n));
  const unpacked = new Uint16Array(n * n);
  for (let j = 0; j < n; j++) {
    const row = j * (2 * n + 1);
    assert.equal(pixels[row], 0);
    for (let i = 0; i < n; i++) unpacked[j * n + i] = pixels.readUInt16BE(row + 1 + i * 2);
  }
  return unpacked;
}

test('Coverage, integer rounding, axis directions and whole-neighbour bounds', () => {
  assert.throws(() => tileAt(0, 1, 100), /tile-size/);
  assert.throws(() => tileAt(Infinity, 1, 253), /tile-coordinate/);
  assert.throws(() => placement({ x: 1.2, y: 0, n: 253 }), /tile-outside/);
  assert.throws(() => placement({ x: cols - 126, y: 0, n: 127 }), /tile-outside/);
  assert.throws(() => survey([], tileAt(0, 0, 127)), /tile-grid/);
  for (const n of dimensions) {
    const box = tileAt(0, 0, n),
      far = tileAt(1e6, 1e6, n),
      info = placement(far);
    assert.deepEqual(centered({ x: -2, y: -2 }, n), box);
    assert.equal(neighbour(box, -1, 0), null);
    assert.equal(neighbour(far, 0, 1), null);
    assert.equal(neighbour(far, 1, 0), null);
    assert.deepEqual(info.se, projected(cols - 1, rows - 1));
    assert.ok(info.nw.east < info.se.east && info.nw.north > info.se.north);
    close(info.width, (n - 1) * dx);
    close(info.length, (n - 1) * dy);
  }
});

test('Horn samples exclude the border and classify an analytical ramp in degrees', () => {
  const ramp = Int16Array.from(
    { length: cols * rows },
    (_, i) => 2000 + 6 * (i % cols) + 15 * Math.floor(i / cols)
  );
  const box = survey(ramp, tileAt(300, 200, 127));
  const expected = (Math.atan(Math.hypot(0.6 / dx, 1.5 / dy)) * 180) / Math.PI;
  assert.equal(box.count, 125 * 125);
  assert.equal(
    box.counts.reduce((a, b) => a + b),
    box.count
  );
  close(box.mean, expected, 1e-6);
  close(box.angles[0], expected, 1e-6);
  assert.equal(share(box, 10), 0);
  assert.equal(share(box, 20), 100);
  assert.equal(point(box, 0).slope, null);
  assert.equal(point(box, box.n + 1).slope, box.angles[0]);
  assert.equal(point(box, box.n * box.n - 1).slope, null);
  assert.throws(() => point(box, -1), /tile-index/);
  assert.throws(() => share(box, 7), /tile-threshold/);
});

test('Shared edges have identical integer heights, normals and global world positions', () => {
  for (const n of dimensions) {
    const first = tileAt(20, 25, n),
      m = geometry(grid, 1, first),
      base = placement(first);
    for (const [x, y] of [
      [1, 0],
      [0, 1],
    ]) {
      const box = neighbour(first, x, y);
      if (!box) {
        assert.ok(n > rows / 2 && y);
        continue;
      }
      const shifted = geometry(grid, 1, box),
        frame = placement(box);
      for (let i = 0; i < n; i++) {
        const left = x ? i * n + n - 1 : (n - 1) * n + i,
          right = x ? i * n : i;
        assert.equal(m.positions[3 * left + 1], shifted.positions[3 * right + 1]);
        for (let d = 0; d < 3; d++)
          assert.equal(m.normals[3 * left + d], shifted.normals[3 * right + d]);
        close(
          m.positions[3 * left] + base.centreX,
          shifted.positions[3 * right] + frame.centreX,
          0.0003
        );
        close(
          m.positions[3 * left + 2] + base.centreZ,
          shifted.positions[3 * right + 2] + frame.centreZ,
          0.0003
        );
      }
    }
  }
});

for (const n of dimensions)
  test('Tile ' + n + ' · lossless engine map, point rasters and Khronos GLB', async () => {
    const tile = survey(grid, centered(landmarks[3], n));
    const archive = tilePackage(tile),
      files = readFiles(archive),
      name = basename(tile);
    assert.deepEqual(archive, tilePackage(tile));
    const notes = files.get('README.txt').toString();
    assert.match(notes, /DMR 5.0 © ÚGKK SR/);
    assert.match(notes, /CC BY 4.0/);
    assert.match(notes, /EPSG:8353/);
    assert.match(notes, /EPSG:8357/);
    assert.doesNotMatch(notes, /GPX|[A-Za-z]:\\/);
    const unreal = tile.engine === 'unreal';
    const height = files.get(name + '-height.tif'),
      slope = files.get(name + '-slope.tif');
    const heights = height.subarray(-n * n * 4),
      angles = slope.subarray(-((n - 2) ** 2) * 4);
    for (const file of [height, slope]) {
      assert.equal(file.readUInt32LE(0), 0x002a4949);
      assert.ok(file.includes('ÚGKK SR'));
    }
    const map = unreal ? readPNG(files.get(name + '.png'), n) : files.get(name + '.raw');
    if (!unreal) assert.equal(map.length, n * n * 2);
    for (let k = 0; k < tile.dm.length; k++) {
      const value = grid[tile.x + (k % n) + (tile.y + Math.floor(k / n)) * cols];
      const q = unreal ? map[k] : map.readUInt16LE(2 * k);
      assert.equal(q, 2 * value);
      assert.equal(heights.readFloatLE(4 * k), Math.fround(value / 10));
      const up = unreal
        ? (((q - 32768) * tile.unrealScaleZ) / 128 + tile.unrealLocationZ) / 100
        : (q / 65536) * tile.unityHeight + tile.unityLocationY;
      close(up, value / 10 - 900);
    }
    for (let k = 0; k < tile.angles.length; k++)
      assert.equal(angles.readFloatLE(4 * k), tile.angles[k]);
    const mesh = geometry(grid, 1, tile);
    assert.equal(mesh.positions.length, 3 * n * n);
    assert.equal(mesh.indices.length, 6 * (n - 1) ** 2);
    const glb = asGLB(mesh);
    const result = await validator.validateBytes(glb);
    assert.equal(result.issues.numErrors, 0);
    assert.equal(result.issues.numWarnings, 0);
  });
