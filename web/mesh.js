import { cols, rows, dx, dy } from './terrain.js';
import { heights, tint } from './raster.js';
import { placement, datum } from './tile.js';

export const copyright =
  'DMR 5.0 © ÚGKK SR · High Tatras crop, decimetre quantisation, mesh and colours by Kóta · CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ · https://www.skgeodesy.sk/geoportal/zbgis/lls/poskytovanie/';
function linear(value) {
  const t = value / 255;
  return Math.round(255 * (t <= 0.04045 ? t / 12.92 : ((t + 0.055) / 1.055) ** 2.4));
}
export function geometry(grid, step = 4, tile) {
  if (grid.length !== cols * rows) throw Error('mesh');
  if (tile ? ![1, 2].includes(step) : ![2, 4, 8].includes(step)) throw Error('mesh-step');
  const center = tile ? placement(tile).centre : { x: (cols - 1) / 2, y: (rows - 1) / 2 };
  const width = ((tile?.n ?? cols) - 1) / step + 1,
    height = ((tile?.n ?? rows) - 1) / step + 1;
  const n = width * height;
  const positions = new Float32Array(3 * n),
    normals = new Float32Array(3 * n);
  const colors = new Uint8Array(4 * n);
  const indices = new (n <= 65535 ? Uint16Array : Uint32Array)(6 * (width - 1) * (height - 1));
  const palette = Array.from({ length: 2701 }, (_, i) => tint(heights, i).map(linear));
  let lowest = Infinity,
    highest = -Infinity,
    k = 0;
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const p = j * width + i,
        x = (tile?.x ?? 0) + i * step,
        y = (tile?.y ?? 0) + j * step;
      const h = grid[x + y * cols] / 10;
      positions[p * 3] = (x - center.x) * dx;
      positions[p * 3 + 1] = h - datum;
      positions[p * 3 + 2] = (y - center.y) * dy;
      lowest = Math.min(lowest, positions[p * 3 + 1]);
      highest = Math.max(highest, positions[p * 3 + 1]);
      const l = Math.max(0, x - step),
        r = Math.min(cols - 1, x + step);
      const a = Math.max(0, y - step),
        b = Math.min(rows - 1, y + step);
      const gx = (grid[r + cols * y] - grid[l + cols * y]) / (10 * dx * (r - l));
      const gy = (grid[x + cols * b] - grid[x + cols * a]) / (10 * dy * (b - a));
      const norm = Math.hypot(gx, 1, gy);
      normals[3 * p] = -gx / norm;
      normals[3 * p + 1] = 1 / norm;
      normals[3 * p + 2] = -gy / norm;
      colors.set(palette[Math.round(h)], 4 * p);
      colors[4 * p + 3] = 255;
      if (i < width - 1 && j < height - 1) {
        indices[k++] = p;
        indices[k++] = p + width;
        indices[k++] = p + 1;
        indices[k++] = p + 1;
        indices[k++] = p + width;
        indices[k++] = p + width + 1;
      }
    }
  return {
    positions,
    normals,
    colors,
    indices,
    step,
    tile: tile ? { x: tile.x, y: tile.y, n: tile.n } : null,
    min: [positions[0], lowest, positions[2]],
    max: [positions.at(-3), highest, positions.at(-1)],
  };
}

export function asGLB(mesh) {
  const { positions, normals, colors, indices, min, max } = mesh;
  const arrays = [positions, normals, colors, indices];
  const vertices = positions.length / 3;
  let offset = 0;
  const views = arrays.map((values, i) => {
    const view = {
      buffer: 0,
      byteOffset: offset,
      byteLength: values.byteLength,
      target: i === 3 ? 34963 : 34962,
    };
    offset += values.byteLength;
    return view;
  });
  const data = {
    asset: { version: '2.0', generator: 'Kóta', copyright },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'Vysoké Tatry · X east, Y elevation minus 900 m Bpv, Z south' +
      (mesh.tile ? ' · tile ' + mesh.tile.x + ', ' + mesh.tile.y + ' · ' + mesh.tile.n : '') }],
    meshes: [
      { primitives: [{ attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 }, indices: 3, material: 0 }] },
    ],
    materials: [{ name: 'Hypsometry', pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 1 } }],
    buffers: [{ byteLength: offset }],
    bufferViews: views,
    accessors: [
      { bufferView: 0, componentType: 5126, count: vertices, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5126, count: vertices, type: 'VEC3' },
      { bufferView: 2, componentType: 5121, count: vertices, type: 'VEC4', normalized: true },
      {
        bufferView: 3,
        componentType: indices.BYTES_PER_ELEMENT === 4 ? 5125 : 5123,
        count: indices.length,
        type: 'SCALAR',
        min: [0],
        max: [vertices - 1],
      },
    ],
  };
  const json = new TextEncoder().encode(JSON.stringify(data));
  const jsonSize = (json.length + 3) & ~3;
  const size = 28 + jsonSize + offset,
    output = new Uint8Array(size);
  const view = new DataView(output.buffer);
  const put = (where, value) => view.setUint32(where, value, true);
  put(0, 0x46546c67);
  put(4, 2);
  put(8, size);
  put(12, jsonSize);
  put(16, 0x4e4f534a);
  output.fill(32, 20, 20 + jsonSize);
  output.set(json, 20);
  put(20 + jsonSize, offset);
  put(24 + jsonSize, 0x004e4942);
  let cursor = 28 + jsonSize;
  for (const values of arrays) {
    output.set(new Uint8Array(values.buffer, values.byteOffset, values.byteLength), cursor);
    cursor += values.byteLength;
  }
  return output;
}
