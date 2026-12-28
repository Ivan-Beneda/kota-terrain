import { dx, dy, projected } from './terrain.js';
import { levelsPerMetre } from './tile.js';
import { importNote } from './tile-note.js';

const text = (s) => new TextEncoder().encode(s);
const source = 'https://www.skgeodesy.sk/geoportal/zbgis/lls/poskytovanie/';
const licence = 'https://creativecommons.org/licenses/by/4.0/';
export const credit =
  'DMR 5.0 © ÚGKK SR · High Tatras overview, cropped, rounded to 0.1 m and converted by Kóta · CC BY 4.0 ' +
  licence +
  ' · ' +
  source;

function join(parts) {
  const result = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let i = 0;
  for (const part of parts) {
    result.set(part, i);
    i += part.length;
  }
  return result;
}

const crcTable = Uint32Array.from({ length: 256 }, (_, k) => {
  for (let i = 0; i < 8; i++) k = (k >>> 1) ^ (k & 1 ? 0xedb88320 : 0);
  return k;
});
function crc32(data) {
  let k = 0xffffffff;
  for (let i = 0; i < data.length; i++) k = (k >>> 8) ^ crcTable[(k ^ data[i]) & 255];
  return (k ^ 0xffffffff) >>> 0;
}

// A deterministic four-file ZIP32. STORE avoids compression libraries and
// keeps the same download path in browsers with no CompressionStream.
function archive(entries) {
  const files = [],
    directory = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const file = text(name);
    const header = new Uint8Array(30);
    const local = new DataView(header.buffer);
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(12, 33, true); // DOS epoch, unrelated to acquisition date
    local.setUint32(14, crc32(data), true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, file.length, true);
    const record = new Uint8Array(46);
    const central = new DataView(record.buffer);
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    record.set(header.subarray(4), 6);
    central.setUint32(42, offset, true);
    files.push(header, file, data);
    directory.push(record, file);
    offset += header.length + file.length + data.length;
  }
  const index = join(directory),
    end = new Uint8Array(22),
    view = new DataView(end.buffer);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(8, entries.length, true);
  view.setUint16(10, entries.length, true);
  view.setUint32(12, index.length, true);
  view.setUint32(16, offset, true);
  return join([...files, index, end]);
}

function u32be(n) {
  const data = new Uint8Array(4);
  new DataView(data.buffer).setUint32(0, n);
  return data;
}

function chunk(name, data) {
  const body = join([text(name), data]);
  return join([u32be(data.length), body, u32be(crc32(body))]);
}

function zlibStored(data) {
  const blocks = [Uint8Array.of(0x78, 0x01)];
  let a = 1,
    b = 0;
  for (let start = 0; start < data.length; start += 65535) {
    const block = data.subarray(start, start + 65535);
    const n = block.length;
    blocks.push(Uint8Array.of(start + n === data.length ? 1 : 0, n, n >>> 8, ~n, ~n >>> 8), block);
    for (let i = 0; i < n; i++) {
      a = (a + block[i]) % 65521;
      b = (b + a) % 65521;
    }
  }
  return join([...blocks, u32be((b << 16) | a)]);
}

function heightmap({ engine, n, dm }) {
  const png = engine === 'unreal';
  // PNG requires a filter byte for each row and big-endian samples. The
  // Windows RAW importer expects tight rows and little-endian samples.
  const data = new Uint8Array(n * (2 * n + Number(png)));
  const view = new DataView(data.buffer);
  let pos = 0;
  for (let j = 0; j < n; j++) {
    if (png) pos++; // None
    for (let i = 0; i < n; i++, pos += 2)
      view.setUint16(pos, dm[j * n + i] * (levelsPerMetre / 10), !png);
  }
  if (!png) return data;
  return join([
    Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
    chunk('IHDR', join([u32be(n), u32be(n), Uint8Array.of(16, 0, 0, 0, 0)])),
    chunk('iTXt', text('Copyright\0\0\0\0\0' + credit)),
    chunk('IDAT', zlibStored(data)),
    chunk('IEND', new Uint8Array()),
  ]);
}

function numbers(data, bytes) {
  const buffer = new Uint8Array(data.length * bytes);
  const view = new DataView(buffer.buffer);
  data.forEach((value, k) => {
    if (bytes === 8) view.setFloat64(k * bytes, value, true);
    else view.setUint16(k * bytes, value, true);
  });
  return buffer;
}

// GeoTIFF 1.1, PixelIsPoint. (0,0) is the centre of the north-west
// sample. The slope raster starts one sample in from each outside edge.
function geoTIFF(tile, slope) {
  const n = tile.n - (slope ? 2 : 0);
  const { east, north } = slope ? projected(tile.x + 1, tile.y + 1) : tile.nw;
  const keys = [1024, 0, 1, 1, 1025, 0, 1, 2, 3072, 0, 1, 8353, 3076, 0, 1, 9001];
  if (!slope) keys.push(4096, 0, 1, 8357, 4099, 0, 1, 9001);
  const description = slope
    ? 'Horn 3x3 slope in degrees, interior samples only'
    : 'Elevation in metres, Baltic 1957 (Bpv)';
  const xmp =
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:rights><rdf:Alt><rdf:li xml:lang="x-default">' +
    credit +
    ' · ' +
    description +
    '</rdf:li></rdf:Alt></dc:rights></rdf:Description></rdf:RDF></x:xmpmeta>';
  const entries = [
    [256, 4, n],
    [257, 4, n],
    [258, 3, 32],
    [259, 3, 1],
    [262, 3, 1],
    [270, 2, text(description + '\0')],
    [273, 4, 0],
    [277, 3, 1],
    [278, 4, n],
    [279, 4, n * n * 4],
    [284, 3, 1],
    [305, 2, text('Kota\0')],
    [339, 3, 3],
    [700, 1, text(xmp)],
    [33432, 2, text('DMR 5.0 (c) UGKK SR, CC BY 4.0 ' + licence + ' ' + source + '\0')],
    [33550, 12, numbers([dx, dy, 0], 8)],
    [33922, 12, numbers([0, 0, 0, east, north, 0], 8)],
    [34735, 3, numbers([1, 1, 1, keys.length / 4, ...keys], 2)],
  ];
  const align = (v) => (v + 7) & ~7;
  const valueSize = { 1: 1, 2: 1, 3: 2, 4: 4, 12: 8 };
  const start = align(8 + 2 + entries.length * 12 + 4);
  const pixels = entries.reduce(
    (p, [, , v]) => p + (typeof v === 'number' ? 0 : align(v.length)),
    start
  );
  const data = new Uint8Array(pixels + n * n * 4),
    view = new DataView(data.buffer);
  data.set([73, 73, 42, 0, 8, 0, 0, 0]);
  view.setUint16(8, entries.length, true);
  let offset = start;
  entries.forEach(([tag, type, v], i) => {
    const p = 10 + 12 * i;
    view.setUint16(p, tag, true);
    view.setUint16(p + 2, type, true);
    if (typeof v === 'number') {
      view.setUint32(p + 4, 1, true);
      view.setUint32(p + 8, tag === 273 ? pixels : v, true);
    } else {
      view.setUint32(p + 4, v.length / valueSize[type], true);
      view.setUint32(p + 8, offset, true);
      data.set(v, offset);
      offset += align(v.length);
    }
  });
  for (let i = 0; i < n * n; i++)
    view.setFloat32(pixels + i * 4, slope ? tile.angles[i] : tile.dm[i] / 10, true);
  return data;
}

export function basename({ x, y, n }) {
  return 'kota-' + x + '-' + y + '-' + n;
}

export function tilePackage(tile) {
  const name = basename(tile);
  return archive([
    [name + (tile.engine === 'unreal' ? '.png' : '.raw'), heightmap(tile)],
    [name + '-height.tif', geoTIFF(tile, false)],
    [name + '-slope.tif', geoTIFF(tile, true)],
    ['README.txt', text(importNote(tile, credit))],
  ]);
}
