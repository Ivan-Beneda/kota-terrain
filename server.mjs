import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const root = new URL('./web/', import.meta.url);
const types = {
  html: 'text/html;charset=UTF-8',
  js: 'text/javascript;charset=UTF-8',
  css: 'text/css;charset=UTF-8',
  svg: 'image/svg+xml',
  bin: 'application/octet-stream',
  woff2: 'font/woff2',
  txt: 'text/plain;charset=UTF-8',
};
const names = new Set(
  (await readdir(root, { withFileTypes: true }))
    .filter(
      (e) => e.isFile() && /^[a-zA-Z0-9._-]+$/.test(e.name) && Object.hasOwn(types, e.name.split('.').at(-1))
    )
    .map((e) => e.name)
);
const policy = [
  "default-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
  "worker-src 'self'",
  "connect-src 'self'",
].join('; ');

export async function listen(port = 0) {
  const server = createServer(async (req, res) => {
    try {
      if (!['GET', 'HEAD'].includes(req.method)) {
        res.writeHead(405, { Allow: 'GET, HEAD' });
        res.end();
        return;
      }
      const name = new URL(req.url, 'http://127.0.0.1/').pathname.slice(1) || 'index.html';
      if (!names.has(name)) {
        res.writeHead(404);
        res.end();
        return;
      }
      const content = await readFile(new URL(name, root));
      res.writeHead(200, {
        'Content-Type': types[name.split('.').at(-1)],
        'Content-Length': content.length,
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-cache',
        'Content-Security-Policy': policy,
      });
      res.end(req.method === 'HEAD' ? undefined : content);
    } catch {
      res.writeHead(400);
      res.end();
    }
  });
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => ok(server));
  });
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const server = await listen(Number(process.env.PORT ?? 4205));
  console.log('http://127.0.0.1:' + server.address().port + '/');
}
