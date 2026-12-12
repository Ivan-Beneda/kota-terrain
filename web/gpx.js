import { locate, clip } from './terrain.js';

export const fileLimit = 6 * 1024 * 1024;
const maximumPoints = 40000;
const rad = Math.PI / 180;
const radius = 6371008.8;
const shortest = (delta) => ((delta + 540) % 360) - 180;

export function spherical(a, b) {
  const s =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((shortest(b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * radius * Math.asin(Math.sqrt(clip(s, 0, 1)));
}

function decimal(value, min, max) {
  const raw = String(value ?? '').trim();
  if (raw.length > 35 || !/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) throw Error('coordinates');
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) throw Error('coordinates');
  return n;
}
export function readGPX(raw) {
  if (!raw || raw.length > fileLimit) throw Error('size');
  // Parse detached XML only. Reject entity declarations, processing
  // instructions and embedded active vocabularies before invoking a parser.
  const text = raw.replace(/^\uFEFF/, '').trimStart();
  const content = text.replace(/^<\?xml\s[^?]{1,250}\?>/i, '');
  if (
    /<!\s*(?:DOCTYPE|ENTITY)|<\?|<\s*(?:[\w.-]+:)?(?:script|iframe|html|img|svg|image|object|embed)\b/i.test(
      content
    )
  )
    throw Error('unsafe');
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  const root = xml.documentElement;
  const ns = root.namespaceURI;
  if (
    root.localName !== 'gpx' ||
    xml.getElementsByTagNameNS('*', 'parsererror').length ||
    (ns && !/^https?:\/\/www\.topografix\.com\/GPX\/1\/[01]$/.test(ns))
  )
    throw Error('xml');
  const children = (node, kind) =>
    Array.from(node.children).filter((el) => el.namespaceURI === ns && el.localName === kind);
  const segments = [];
  let total = 0;
  function add(node, kind, label, index, part) {
    const vertices = [];
    for (const item of children(node, kind)) {
      if (++total > maximumPoints) throw Error('size');
      const lon = decimal(item.getAttribute('lon'), -180, 180);
      const lat = decimal(item.getAttribute('lat'), -90, 90);
      const heights = children(item, 'ele');
      if (heights.length > 1 || heights[0]?.childElementCount) throw Error('coordinates');
      const z = heights.length ? decimal(heights[0].textContent, -12000, 12000) : null;
      const prev = vertices.at(-1);
      if (!prev || prev.lon !== lon || prev.lat !== lat) vertices.push({ lon, lat, z });
    }
    if (vertices.length > 1) segments.push({ vertices, label, index, part });
    if (segments.length > 512) throw Error('size');
  }
  children(root, 'trk').forEach((track, i) =>
    children(track, 'trkseg').forEach((seg, j) => add(seg, 'trkpt', 'track', i + 1, j + 1))
  );
  children(root, 'rte').forEach((route, i) => add(route, 'rtept', 'route', i + 1, 1));
  if (!segments.length) throw Error('empty');
  return segments;
}

export async function readLocalFile(file) {
  if (!file || file.size < 1 || file.size > fileLimit) throw Error('size');
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    throw Error('xml');
  }
  return readGPX(text);
}

export function prepareSegment(segment) {
  const vertices = segment.vertices;
  const pixels = vertices.map((p) => locate(p.lon, p.lat));
  const local = pixels.every(Boolean);
  const heights = vertices.every((p) => Number.isFinite(p.z));
  if (!local && !heights) throw Error('no-heights');
  if (local) return { local, heights, path: vertices.map((p, i) => ({ ...p, ...pixels[i] })) };
  // For an out-of-area file, only plot its shape. Do not fetch a basemap.
  // Unwrap longitude along the path to avoid jumping at the date line.
  const mean = vertices.reduce((s, p) => s + p.lat, 0) / vertices.length;
  const factor = radius * rad * Math.cos(mean * rad);
  let last = vertices[0].lon,
    x = 0;
  const path = vertices.map((p) => {
    x += shortest(p.lon - last) * factor;
    last = p.lon;
    return { ...p, x, y: (mean - p.lat) * radius * rad };
  });
  return { local, heights, path };
}
