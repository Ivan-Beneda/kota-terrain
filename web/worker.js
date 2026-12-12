import { decode } from './terrain.js';
import { paintRaster, isolines } from './raster.js';

try {
  const response = await fetch('./terrain.bin', { credentials: 'omit' });
  if (!response.ok) throw Error('dataset');
  const grid = await decode(await response.arrayBuffer());
  const layers = { grid, ...paintRaster(grid), ...isolines(grid) };
  self.postMessage(
    layers,
    Object.values(layers).map((v) => v.buffer)
  );
} catch {
  self.postMessage({ failure: true });
}
