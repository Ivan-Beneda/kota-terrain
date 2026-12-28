import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { listen } from '../server.mjs';
import { decode, landmarks } from '../web/terrain.js';
import { centered, survey, sizes } from '../web/tile.js';
import { tilePackage, basename } from '../web/tile-files.js';
import { asGLB, geometry } from '../web/mesh.js';

const server = await listen();
const root = 'http://127.0.0.1:' + server.address().port;
const axePath = fileURLToPath(import.meta.resolve('axe-core/axe.min.js'));
const grid = await decode(
  Uint8Array.from(await readFile(new URL('../web/terrain.bin', import.meta.url))).buffer
);
const gpx = await readFile(new URL('../docs/porovnanie.gpx', import.meta.url));
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
let browser,
  audits = 0;
const errors = [],
  requests = [];
async function open(lang, phone = false) {
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1400, height: 940 },
    hasTouch: phone,
    isMobile: phone,
    deviceScaleFactor: phone ? 2 : 1,
    locale: lang === 'sk' ? 'sk-SK' : 'en-GB',
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
  });
  await context.addInitScript({ path: axePath });
  await context.route('**/*', async (r) => {
    const url = new URL(r.request().url());
    if (/^https?:$/.test(url.protocol)) {
      if (url.origin !== root || r.request().method() !== 'GET') {
        errors.push('Unexpected request');
        return r.abort();
      }
      requests.push(url.pathname);
    }
    return r.continue();
  });
  const p = await context.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 120));
  });
  await p.goto(root + '/?lang=' + lang + '&view=tile');
  await ready(p);
  return p;
}
async function ready(p) {
  const state = await p.waitForFunction(() => document.body.dataset.ready);
  assert.equal(await state.jsonValue(), 'true');
  await p.locator('#tile-block[data-state=ready]').waitFor();
}
async function audit(p) {
  const list = await p.evaluate(async () => {
    const result = await axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return result.violations.map((v) => [v.id, v.nodes.slice(0, 3).map((n) => n.target)]);
  });
  assert.deepEqual(list, []);
  audits++;
}
async function layout(p) {
  await ready(p);
  const problems = await p.evaluate(() => {
    const root = document.documentElement;
    const bad = root.scrollWidth > root.clientWidth + 1 ? ['root'] : [];
    const selectors =
      'header button,#tile-workspace button,#tile-workspace h2,#tile-workspace strong,#tile-bars > div,#tile-grade';
    for (const e of document.querySelectorAll(selectors)) {
      const box = e.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      if (e.scrollWidth > box.width + 1 || box.x < 0 || box.right > innerWidth + 1)
        bad.push(e.id || e.className);
    }
    return bad;
  });
  assert.deepEqual(problems, []);
}
async function download(p, id) {
  const [file] = await Promise.all([p.waitForEvent('download'), p.click('#tile-' + id)]);
  const chunks = [];
  for await (const part of await file.createReadStream()) chunks.push(part);
  const record = p.locator('#tile-result');
  assert.ok(await record.isVisible());
  assert.ok((await record.textContent()).includes(file.suggestedFilename()));
  return [file.suggestedFilename(), sha(Buffer.concat(chunks))];
}
async function surface(p) {
  await ready(p);
  return p.locator('#tile-block').evaluate((c) => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let hash = 0,
      painted = 0;
    for (let i = 0; i < d.length; i += 124) {
      // Ignore the translucent ground shadow. Its premultiplied channels
      // vary with the browser's GPU/readback path.
      if (d[i + 3] === 255) {
        hash = (hash * 31 + d[i] + d[i + 1] * 7 + d[i + 2] * 11) >>> 0;
        painted++;
      }
    }
    if (painted < (d.length / 124) * 0.1) throw Error('missing terrain');
    return hash;
  });
}
async function drag(p, id, x, y) {
  const c = p.locator('#tile-' + id);
  await c.scrollIntoViewIfNeeded();
  const b = await c.boundingBox(),
    sx = b.x + b.width * 0.48,
    sy = b.y + b.height * 0.46;
  await p.mouse.move(sx, sy);
  await p.mouse.down();
  await p.mouse.move(sx + x, sy + y, { steps: 6 });
  await p.mouse.up();
  await ready(p);
}

try {
  const channel = process.env.CHANNEL ?? 'msedge';
  browser = await chromium.launch({
    channel: channel === 'chromium' ? undefined : channel,
    headless: true,
  });
  console.log(channel, browser.version());
  const p = await open('sk'),
    at = (k) => p.locator('#tile-' + k);
  const input = (k) => at(k).inputValue(),
    click = (k) => at(k).click();
  const value = (k) => at(k).textContent();
  await layout(p);
  await p.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const first = await surface(p);
  await audit(p);
  assert.equal(await value('title'), 'Popradské pleso');
  assert.equal(await input('x'), '738');
  assert.equal(await input('y'), '185');
  assert.match(await value('share'), /^33,2/);
  await click('slope');
  assert.notEqual(first, await surface(p));
  const muted = await surface(p);
  await at('limit').selectOption('40');
  assert.notEqual(muted, await surface(p));
  await click('lines');
  await click('top');
  assert.equal(await input('tilt'), '90');
  await at('block').press('PageUp');
  assert.ok((await value('height')).includes(await value('max')));
  await at('block').press('PageDown');
  assert.ok((await value('height')).includes(await value('min')));
  await click('centre');
  const start = await value('coords');
  await at('block').press('Shift+ArrowLeft');
  assert.notEqual(start, await value('coords'));
  await at('block').press('Home');
  await drag(p, 'block', 73, 35);
  assert.notEqual(await input('turn'), '28');
  await click('reset');
  await click('relief');
  await click('lines');
  await at('limit').selectOption('20');
  assert.equal(await surface(p), first);
  console.log('ok · rendering, tilt, contour, threshold, pointer drag and keyboard measurements');

  await click('pin');
  await click('east');
  assert.equal(await input('x'), '990');
  assert.match(await value('delta'), /-20,5/);
  await click('swap');
  assert.equal(await input('x'), '738');
  await at('map').press('Shift+ArrowLeft');
  assert.equal(await input('x'), '722');
  await at('map').press('ArrowDown');
  assert.equal(await input('y'), '186');
  await drag(p, 'map', 35, 22);
  assert.notEqual(await input('x'), '722');
  await at('x').fill('99999');
  await click('apply');
  assert.ok(await value('invalid'));
  await at('x').fill('0');
  await at('y').fill('0');
  await at('y').press('Enter');
  assert.ok(await at('west').isDisabled());
  assert.ok(await at('north').isDisabled());
  await click('unpin');
  await at('place').selectOption('3');
  await p.click('#help');
  assert.ok(await p.locator('#tile-help[open]').isVisible());
  await audit(p);
  await p.keyboard.press('Escape');
  console.log('ok · adjacent rows, swapping, exact indices, bad integers, map gestures and help');

  const network = requests.length;
  await click('quick');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'tile-engine');
  for (const engine of ['unreal', 'unity']) {
    await at('engine').selectOption(engine);
    for (const n of sizes[engine]) {
      await at('size').selectOption(String(n));
      await ready(p);
      const tile = survey(grid, centered(landmarks[3], n)),
        name = basename(tile);
      assert.deepEqual(await download(p, 'zip'), [name + '.zip', sha(tilePackage(tile))]);
      assert.deepEqual(await download(p, 'glb'), [
        name + '.glb',
        sha(asGLB(geometry(grid, 1, tile))),
      ]);
    }
  }
  await click('back');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'tile-block');
  assert.equal(requests.length, network);
  console.log('ok · six ZIP and six GLB downloads match checked Node buffers');

  const saved = await download(p, 'zip');
  const paper = () =>
    p.evaluate(() => {
      window.dispatchEvent(new Event('beforeprint'));
      const record = document.getElementById('paper').textContent;
      window.dispatchEvent(new Event('afterprint'));
      return record;
    });
  const clean = await paper();
  await p.click('#mode-profile');
  await p
    .locator('#file')
    .setInputFiles({ name: 'Ignore-Me.gpx', mimeType: 'application/gpx+xml', buffer: gpx });
  await p.locator('#recorded').waitFor();
  await p.click('#mode-tile');
  await ready(p);
  assert.deepEqual(await download(p, 'zip'), saved);
  assert.equal(await paper(), clean);
  const pdf = await p.pdf({ printBackground: true, preferCSSPageSize: true });
  assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length, 1);
  await p.click('#mode-profile');
  assert.ok(await p.locator('#recorded').isVisible());
  await p.click('#forget');
  await p.click('#new');
  await p.click('#mode-tile');
  await p.keyboard.press('Escape');
  await p.click('#mode-profile');
  assert.ok(await p.locator('#editor').isVisible());
  await p.click('#cancel');
  await p.click('#mode-tile');
  assert.equal(
    await p.evaluate(
      async () => localStorage.length + sessionStorage.length + (await indexedDB.databases()).length
    ),
    0
  );
  assert.equal(requests.length, network);
  console.log(
    'ok · public data only, same package and print with GPX, A4, draft preserved, no storage or HTTP'
  );

  await p.click('#en');
  await at('place').selectOption('1');
  await click('pin');
  await click('top');
  await p.locator('#tile-details summary').click();
  await audit(p);
  assert.match(await value('readme'), /First sample column/);
  assert.equal(new URL(p.url()).searchParams.get('lang'), 'en');
  assert.equal(new URL(p.url()).searchParams.get('view'), 'tile');
  for (const w of [
    288, 320, 374, 390, 470, 610, 700, 711, 735, 736, 820, 960, 1120, 1121, 1280, 1440, 1920,
  ]) {
    await p.setViewportSize({ width: w, height: 820 });
    await layout(p);
    if ([288, 390, 736, 1121, 1920].includes(w)) await audit(p);
  }
  await p.context().close();
  console.log('ok · English and Slovak, 17 widths, expanded import guide and comparison');
  const phone = await open('en', true);
  await phone.tap('#tile-top');
  await ready(phone);
  const old = await phone.locator('#tile-coords').textContent();
  const box = await phone.locator('#tile-block').boundingBox();
  await phone
    .locator('#tile-block')
    .tap({ position: { x: box.width * 0.56, y: box.height * 0.56 } });
  assert.notEqual(await phone.locator('#tile-coords').textContent(), old);
  await phone.locator('#tile-map').tap({ position: { x: 25, y: 28 } });
  await ready(phone);
  assert.notEqual(await phone.locator('#tile-x').inputValue(), '738');
  await phone.tap('#tile-pin');
  await phone.tap('#tile-east');
  await phone.tap('#tile-slope');
  await phone.tap('#sk');
  await layout(phone);
  await audit(phone);
  await phone.tap('#tile-quick');
  await phone.locator('#tile-engine').selectOption('unity');
  await phone.locator('#tile-size').selectOption('513');
  await ready(phone);
  await phone.tap('#tile-back');
  await surface(phone);
  await phone.setViewportSize({ width: 844, height: 390 });
  await layout(phone);
  await audit(phone);
  await phone.context().close();
  console.log('ok · touch probe, map tap, comparison, rotation, Unity 513 and landscape');
  console.log(audits + ' axe audits · ' + errors.length + ' browser errors');
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
}
