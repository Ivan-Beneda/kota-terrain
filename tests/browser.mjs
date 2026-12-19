import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { listen } from '../server.mjs';
import { geographic, predefined } from '../web/terrain.js';
import { createHash } from 'node:crypto';

const channel = process.env.CHANNEL ?? 'msedge';
const server = process.env.QA_BASE ? null : await listen();
const root = process.env.QA_BASE ?? `http://127.0.0.1:${server.address().port}/`;
const href = (lang) => {
  const url = new URL(root);
  url.searchParams.set('lang', lang);
  return url.href;
};
const axe = fileURLToPath(import.meta.resolve('axe-core/axe.min.js'));
const errors = [];
const ready = 'body[data-ready=true]';
const mask = 'FixtureTitle-Ignore-93';
const gpxPrefix = '<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1" creator="KotaTest">';
const local = predefined(1)
  .slice(0, 3)
  .map((p, i) => {
    const { lat, lon } = geographic(p.x, p.y);
    return `<trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}"><ele>${1300 + i * 70}</ele><time>2001-01-01T00:00:00Z</time></trkpt>`;
  })
  .join('');
const external =
  '<trkpt lat="48" lon="17"><ele>120</ele></trkpt><trkpt lat="48.03" lon="17.014"><ele>135</ele></trkpt><trkpt lat="48.04" lon="17.019"><ele>133</ele></trkpt>';
const invalid = external.replace('<ele>120</ele>', '');
const fixture =
  gpxPrefix +
  '<trk><name>' +
  mask +
  '</name><trkseg>' +
  local +
  '</trkseg><trkseg>' +
  external +
  '</trkseg></trk><rte><rtept lat="49.14" lon="20.04"/><rtept lat="49.15" lon="20.05"/></rte></gpx>';
function envelope(segment) {
  return '<gpx><trk><trkseg>' + segment + '</trkseg></trk></gpx>';
}
const hash = (data) => createHash('sha256').update(data).digest('hex');
let browser,
  context,
  page,
  checked = 0,
  audits = 0;
function pass(name) {
  checked++;
  console.log('ok ' + checked + ' · ' + name);
}
async function audit(target = page) {
  const results = await target.evaluate(async () => {
    const report = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return report.violations.map((v) => [v.id, v.nodes.slice(0, 4).map((n) => n.target)]);
  });
  assert.deepEqual(results, []);
  audits++;
}
async function layout(target = page) {
  await target.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const result = await target.evaluate(() => {
    const root = document.documentElement;
    const dialog = document.querySelector('dialog[open]');
    return [
      root.scrollWidth <= root.clientWidth + 1,
      !dialog || dialog.scrollWidth <= dialog.clientWidth + 1,
    ];
  });
  assert.deepEqual(result, [true, true]);
}
async function download(id) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.click(id)]);
  const stream = await file.createReadStream();
  const parts = [];
  for await (const part of stream) parts.push(part);
  return { bytes: Buffer.concat(parts), name: file.suggestedFilename() };
}
async function raster(target = page, id = 'map') {
  return target.evaluate((id) => {
    const c = document.getElementById(id);
    const bytes = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let hash = 0,
      painted = 0;
    for (let i = 0; i < bytes.length; i += 100) {
      hash = (hash * 31 + bytes[i] + bytes[i + 1] * 5 + bytes[i + 2] * 11) >>> 0;
      painted += bytes[i + 3] === 255 ? 1 : 0;
    }
    return { hash, coverage: painted / Math.ceil(bytes.length / 100) };
  }, id);
}
async function assertMap(target = page) {
  const pixels = await raster(target);
  assert.ok(pixels.coverage > 0.95, 'missing map coverage ' + pixels.coverage);
  return pixels.hash;
}
async function go(lang = 'sk') {
  await page.goto(href(lang));
  await page.waitForSelector(ready);
  assert.equal(await page.locator('html').getAttribute('lang'), lang);
  await layout();
}
const select = (id) => page.selectOption('#path', id);
const text = (id) => page.locator('#' + id).innerText();
const value = () => page.locator('#chart').evaluate((el) => Number(el.getAttribute('aria-valuenow')));
const button = (id) => page.locator('#' + id);
async function drop(xml) {
  await page.evaluate((xml) => {
    const file = new File([typeof xml === 'number' ? new Uint8Array(xml) : xml], 'test.gpx', {
      type: 'application/gpx+xml',
    });
    const data = new DataTransfer();
    data.items.add(file);
    for (const name of ['dragenter', 'dragover', 'drop'])
      document.body.dispatchEvent(
        new DragEvent(name, { bubbles: true, cancelable: true, dataTransfer: data })
      );
  }, xml);
  await page.waitForFunction(() => !document.getElementById('open').disabled);
}
async function pdf() {
  const result = await page.pdf({ printBackground: true, preferCSSPageSize: true });
  assert.equal(result.subarray(0, 4).toString(), '%PDF');
  assert.equal(result.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length, 1);
  await layout();
  await assertMap();
}
async function dragMap(a, b) {
  const map = await button('map').boundingBox();
  const pos = (p) => [map.x + map.width * p[0], map.y + map.height * p[1]];
  await page.mouse.move(...pos(a));
  await page.mouse.down();
  await page.mouse.move(...pos(b), { steps: 5 });
  await page.mouse.up();
}
try {
  browser = await chromium.launch({ channel: channel === 'chromium' ? undefined : channel, headless: true });
  context = await browser.newContext({
    viewport: { width: 1400, height: 940 },
    locale: 'sk-SK',
    timezoneId: 'Europe/Bratislava',
    acceptDownloads: true,
  });
  await context.addInitScript({ path: axe });
  context.on('page', (p) => {
    p.setDefaultTimeout(25000);
    p.on('pageerror', (error) => errors.push(String(error).slice(0, 200)));
  });
  page = await context.newPage();
  console.log(channel, browser.version());
  await go();
  await audit();
  const original = await assertMap();
  assert.match(await text('region'), /Vysoké Tatry/);
  assert.equal((await text('distance')).replace(/\s/g, ''), '12,90km');
  assert.equal((await text('sampling')).replace(/\s/g, ''), 'DMR5.0·1617vzoriek');
  const originalAscent = await text('gain');
  await page.click('#reverse');
  assert.equal(await text('loss'), originalAscent);
  await page.click('#en');
  assert.equal(await text('region'), 'High Tatras');
  assert.equal(new URL(page.url()).searchParams.get('lang'), 'en');
  assert.match((await text('distance')).replace(/\s/g, ''), /^12\.90km$/);
  await page.click('#slope');
  await layout();
  assert.notEqual(await assertMap(), original);
  const slopes = await assertMap();
  const slopeExtent = await button('map').boundingBox();
  await page.mouse.move(slopeExtent.x + slopeExtent.width * 0.43, slopeExtent.y + slopeExtent.height * 0.73);
  assert.match(await text('probe'), /°/);
  await page.uncheck('#iso');
  await layout();
  assert.notEqual(await assertMap(), slopes);
  await page.uncheck('#labels');
  await page.click('#in');
  await layout();
  const beforeDrag = await assertMap();
  await dragMap([0.5, 0.5], [0.6, 0.6]);
  assert.notEqual(await assertMap(), beforeDrag);
  await page.click('#fit');
  assert.equal(await button('out').isDisabled(), true);
  await page.check('#labels');
  await page.check('#iso');
  await page.click('#relief');
  await page.click('#reverse');
  await audit();
  pass('atlas, translation, direction, slope, contours and pan');
  await page.focus('#chart');
  await page.keyboard.press('Home');
  assert.equal(await value(), 0);
  await page.keyboard.press('ArrowRight');
  assert.ok((await value()) > 0);
  await page.keyboard.press('End');
  const len = await value();
  assert.ok(len > 12890);
  await page.click('#lowest');
  assert.ok((await value()) > 0 && (await value()) < len);
  await page.click('#highest');
  assert.ok(Math.abs((await value()) - len) < 10);
  const chart = await button('chart').boundingBox();
  await page.mouse.move(chart.x + chart.width * 0.4, chart.y + chart.height * 0.5);
  assert.ok((await value()) > len * 0.25 && (await value()) < len * 0.5);
  const point = await button('map').boundingBox();
  await page.mouse.move(point.x + (point.width * 147) / 1472, point.y + (point.height * 138) / 896);
  assert.ok((await value()) < 60);
  await page.mouse.move(point.x + point.width * 0.5, point.y + point.height * 0.75);
  assert.ok(await button('probe').isVisible());
  await page.click('#help');
  await audit();
  await page.keyboard.press('Escape');
  await page.click('#sources');
  assert.equal(await button('method').evaluate((el) => el.open), true);
  await page.click('#close');
  pass('synchronised chart, map probe, keyboard, extrema and help');
  await button('fall').press('Enter');
  assert.match(await text('range-stats'), /-629\.6/);
  assert.equal((await text('distance')).replace(/\s/g, ''), '1.00km');
  const currentGain = await text('gain');
  await audit();
  await button('reverse').press('Enter');
  assert.equal(await text('loss'), currentGain);
  await button('reverse').press('Enter');
  await pdf();
  await page.click('#csv');
  const selectedFile = await download('#save-csv');
  assert.equal(selectedFile.name, 'kota-interval.csv');
  const records = selectedFile.bytes.toString().trim().split('\r\n').map(line => line.split(','));
  assert.equal(records[0][5], 'interval_distance_m');
  assert.equal(records[1][0], '5609.618');
  assert.equal(records[1][5], '0.000');
  assert.equal(records.at(-1)[0], '6609.618');
  assert.equal(records.at(-1)[5], '1000.000');
  await button('from-m').fill('1510');
  await button('to-m').fill('1200');
  await button('to-m').press('Enter');
  assert.ok(await text('range-invalid'));
  await button('to-m').fill('2000,5');
  await button('to-m').press('Enter');
  assert.equal(await text('range-invalid'), '');
  assert.equal(await button('to-m').inputValue(), '2000.5');
  await button('chart').press('Home');
  await button('chart').press('Enter');
  assert.equal(await button('from-m').inputValue(), '0');
  await button('edit').press('Enter');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'edit');
  assert.equal(await button('to-m').inputValue(), '2000.5');
  await button('chart').press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'measure');
  assert.ok(await button('range-form').isHidden());
  pass('exact interval extrema, reverse, CSV, A4, manual and keyboard limits, editor cancellation');

  await page.click('#new');
  assert.ok(await button('done').isDisabled());
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Enter');
  assert.ok(await button('done').isEnabled());
  assert.match(await text('vertex'), /2 \/ 2/);
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Space');
  const moved = await text('distance');
  await page.keyboard.press('Control+z');
  assert.notEqual(await text('distance'), moved);
  await page.keyboard.press('Delete');
  assert.ok(await button('done').isDisabled());
  await page.keyboard.press('Escape');
  assert.equal(await button('path').inputValue(), 'preset-0');
  await page.click('#new');
  await audit();
  const clickMap = async (x, y) => {
    const box = await button('map').boundingBox();
    await button('map').click({ position: { x: box.width * x, y: box.height * y } });
  };
  await clickMap(0.25, 0.55);
  await clickMap(0.65, 0.55);
  await clickMap(0.45, 0.55);
  assert.match(await text('vertex'), /2 \/ 3/);
  const flat = await text('distance');
  await dragMap([0.45, 0.55], [0.43, 0.25]);
  assert.notEqual(await text('distance'), flat);
  await page.click('#prev');
  assert.match(await text('vertex'), /1 \/ 3/);
  await page.click('#next');
  await page.click('#delete');
  assert.match(await text('vertex'), /2 \/ 2/);
  await page.click('#undo');
  await page.click('#done');
  assert.equal(await button('path').inputValue(), 'custom-0');
  const custom = await text('distance');
  await page.click('#edit');
  await page.click('#delete');
  await page.click('#cancel');
  assert.equal(await text('distance'), custom);
  await select('preset-1');
  await select('custom-0');
  assert.equal(await text('distance'), custom);
  pass('new, insert, drag, undo, cancel and fully keyboard-based drawing');
  await select('preset-0');
  await page.click('#model');
  await audit();
  const preview = await raster(page, 'preview');
  assert.equal(await button('model-path').isChecked(), true);
  await page.uncheck('#model-path');
  await layout();
  assert.notEqual((await raster(page, 'preview')).hash, preview.hash);
  await page.check('#model-path');
  await page.click('#model-top');
  await layout();
  assert.equal(await button('tilt').inputValue(), '90');
  assert.notEqual((await raster(page, 'preview')).hash, preview.hash);
  await page.click('#model-reset');
  await layout();
  assert.equal((await raster(page, 'preview')).hash, preview.hash);
  await button('yaw').focus();
  await page.keyboard.press('ArrowRight');
  await page.selectOption('#resolution', '8');
  await layout();
  assert.notEqual((await raster(page, 'preview')).hash, preview.hash);
  assert.match((await text('counts')).replace(/\D/g, ''), /^41216$/);
  const model = await download('#save-model');
  assert.equal(model.name, 'kota-tatry-64m.glb');
  assert.equal(model.bytes.subarray(0, 4).toString(), 'glTF');
  assert.equal(model.bytes.readUInt32LE(8), model.bytes.length);
  const modelInfo = JSON.parse(model.bytes.subarray(20, 20 + model.bytes.readUInt32LE(12)).toString());
  assert.match(modelInfo.asset.copyright, /ÚGKK SR/);
  await page.click('#close');
  pass('3D preview, resolution and GLB download');
  await page.click('#csv');
  await audit();
  const csv = await download('#save-csv');
  assert.equal(csv.name, 'kota-profile.csv');
  const rows = csv.bytes.toString().trimEnd().split('\r\n');
  assert.equal(rows.length, 1618);
  assert.match(rows[1], /ÚGKK SR/);
  assert.equal(rows.at(-1).split(',')[0], '12898.774');
  await pdf();
  await page.evaluate(() => (document.getElementById('workspace').hidden = true));
  await layout();
  await page.evaluate(() => (document.getElementById('workspace').hidden = false));
  await layout();
  await assertMap();
  pass('attributed CSV, one-page field card and restoration after a hidden resize');
  const traffic = [];
  const monitor = (req) => {
    if (/^https?:/.test(req.url())) traffic.push(req.resourceType());
  };
  context.on('request', monitor);
  await button('file').setInputFiles({
    name: mask + '.gpx',
    mimeType: 'application/gpx+xml',
    buffer: Buffer.from(fixture),
  });
  await page.waitForFunction(() => !document.getElementById('open').disabled);
  assert.equal(await button('path').inputValue(), 'file-0');
  assert.equal(await button('source').inputValue(), 'file');
  assert.equal((await text('gain')).replace(/\s/g, ''), '140m');
  assert.equal(await button('path').locator('option[value^="file-"]').count(), 3);
  assert.ok(!(await page.locator('body').innerText()).includes(mask));
  assert.equal(await button('file').inputValue(), '');
  await page.selectOption('#source', 'dem');
  assert.match(await text('sampling'), /DMR/);
  await page.selectOption('#source', 'file');
  await page.click('#csv');
  const recorded = (await download('#save-csv')).bytes.toString();
  assert.ok(recorded.startsWith('distance_m,height_GPX_m'));
  assert.ok(!recorded.includes(mask) && !recorded.includes('2001-01-01'));
  assert.equal(recorded.trimEnd().split('\r\n').length, 4);
  await page.click('#model');
  assert.equal(await button('model-path').isChecked(), false);
  await page.check('#model-path');
  await page.selectOption('#resolution', '8');
  const secondModel = await download('#save-model');
  assert.equal(hash(model.bytes), hash(secondModel.bytes));
  await page.click('#close');
  await select('file-2');
  assert.equal(await button('source').isVisible(), false);
  assert.match(await text('sampling'), /DMR/);
  await select('file-1');
  assert.equal(await button('model').isVisible(), false);
  assert.equal(await button('outside').isVisible(), true);
  assert.equal((await text('gain')).replace(/\s/g, ''), '15m');
  await audit();
  await pdf();
  await page.setViewportSize({ width: 288, height: 750 });
  await layout();
  await audit();
  await pdf();
  await page.setViewportSize({ width: 1210, height: 875 });
  await layout();
  await page.click('#forget');
  assert.equal(await button('path').inputValue(), 'preset-0');
  assert.equal(await button('path').locator('option[value^="file-"]').count(), 0);
  pass('separate GPX track segments and routes, heights, external grid, print and GLB privacy');
  const synthetic = await readFile(new URL('../docs/porovnanie.gpx', import.meta.url), 'utf8');
  await drop(synthetic);
  assert.match(await text('compare'), /\+4\.0 m/);
  await button('compare').press('Enter');
  assert.match(await text('dialog'), /\+8\.0 m/);
  assert.equal(await page.locator('[data-pair]').count(), 4);
  await audit();
  await page.locator('[data-pair]').first().press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'chart');
  assert.ok((await value()) > 3850);
  await button('measure').press('Enter');
  const from = await button('from-m').inputValue();
  await page.selectOption('#source', 'dem');
  assert.equal(await button('from-m').inputValue(), from);
  await button('whole').press('Enter');
  assert.match(await text('compare'), /\+4\.0 m/);
  await button('forget').press('Enter');
  assert.equal(await text('compare'), '');
  assert.equal(await button('from-m').inputValue(), '');
  pass('matched GPX heights, direct profile jump, stable boundaries across data sources and clearing');
  const example = await readFile(new URL('../docs/example.gpx', import.meta.url), 'utf8');
  await drop(example);
  assert.equal(await button('path').inputValue(), 'file-0');
  assert.equal((await text('distance')).replace(/\s/g, ''), '3.86km');
  assert.match(await text('sampling'), /DMR/);
  await drop(envelope(local));
  const prior = await text('distance');
  const rejected = [
    envelope(invalid),
    '<gpx><wpt lat="0" lon="0"/></gpx>',
    '<gpx><trk>',
    '<html><body></body></html>',
    '<!DOCTYPE gpx SYSTEM "https://example.invalid/gpx.dtd"><gpx/>',
    '<' + '?xml-stylesheet href="https://example.invalid/style.css"?><gpx/>',
    '<gpx><img src="https://example.invalid/image"/></gpx>',
    envelope('<trkpt lat="95" lon="5"/>' + local),
    envelope('<trkpt lat="0" lon="5"><ele>NaN</ele></trkpt>' + local),
    envelope('<trkpt lat="0" lon="5"><ele>1</ele><ele>2</ele></trkpt>' + local),
    envelope('<trkpt lat="0" lon="5"/>'.repeat(40001)),
    '<gpx><trk>' + ('<trkseg>' + local + '</trkseg>').repeat(513) + '</trk></gpx>',
    6 * 1024 * 1024 + 1,
  ];
  for (const item of rejected) {
    await drop(item);
    assert.ok(await button('status').evaluate((el) => el.classList.contains('error')));
    assert.equal(await text('distance'), prior);
  }
  await drop('<gpx><trk><trkseg>' + invalid + '</trkseg><trkseg>' + external + '</trkseg></trk></gpx>');
  assert.equal(await button('path').inputValue(), 'file-1');
  await select('file-0');
  assert.equal(await button('path').inputValue(), 'file-1');
  await page.click('#forget');
  await layout();
  context.off('request', monitor);
  assert.deepEqual(traffic, []);
  assert.deepEqual(
    await page.evaluate(async () => [
      localStorage.length,
      sessionStorage.length,
      (await indexedDB.databases()).length,
    ]),
    [0, 0, 0]
  );
  pass(
    'local-only file input and drag/drop, ' +
      rejected.length +
      ' invalid fixtures, no HTTP or browser storage'
  );

  await go('en');
  for (const width of [1440, 1260, 1120, 961, 960, 760, 611, 610, 440, 390, 360, 320, 288]) {
    await page.setViewportSize({ width, height: 800 });
    await layout();
    await assertMap();
    if (width === 288 || width === 390) {
      await audit();
      await button('rise').press('Enter');
      await layout();
      await audit();
      await pdf();
      await page.keyboard.press('Escape');
      assert.ok(await button('range-form').isHidden());
      await page.click('#model');
      await layout();
      await audit();
      await page.click('#close');
      await page.click('#new');
      await layout();
      await audit();
      await page.click('#cancel');
    }
  }
  pass('responsive layout at 13 widths, down to 288 px');
  const touch = await context.newPage();
  await touch.setViewportSize({ width: 346, height: 680 });
  const sampleURL = new URL('./kota-qa-frame.html', root).href;
  const parentBody = `<!DOCTYPE html><html lang="en"><title>Embed check</title>
  <body style="margin:0"><div style="height:270px"></div>
  <iframe title="Test" style="border:0;width:288px;display:block;height:500px"></iframe>
  <script>
   const target=document.querySelector('iframe');
   addEventListener('message',e=>{
    if(e.origin===location.origin&&e.source===target.contentWindow&&e.data.kind==='lab-height'){
     const n=e.data.value;
     if(!Number.isInteger(n)||n<0||n>5000)throw Error('height');
     document.body.dataset.height=String(n);
     target.style.height=n+'px';
    }
   });
   target.src=${JSON.stringify(href('sk')).replaceAll('<', '\\u003c')};
  </script></body></html>`;
  await touch.route(sampleURL, (r) => r.fulfill({ contentType: 'text/html', body: parentBody }));
  await touch.goto(sampleURL);
  const box = touch.frameLocator('iframe');
  await box.locator(ready).waitFor();
  const frame = touch.frames().find((f) => f.parentFrame());
  await layout(frame);
  await assertMap(frame);
  await touch.waitForFunction(() => {
    const el = document.querySelector('iframe'),
      app = el.contentDocument.getElementById('app');
    return app && Math.abs(el.clientHeight - Math.ceil(app.getBoundingClientRect().height)) < 2;
  });
  await box.locator('#model').click();
  await box.locator('#dialog[open]').waitFor();
  await layout(frame);
  const modal = await box.locator('#dialog').boundingBox();
  assert.ok(modal.y >= -1 && modal.y + modal.height <= 682, 'modal is outside the visible iframe portion');
  await box.locator('#close').click();
  await box.locator('#en').click();
  assert.equal(await box.locator('html').getAttribute('lang'), 'en');
  await touch.close();
  pass('same-origin embedded bridge, height updates and on-screen dialogs');
  const mobile = await browser.newContext({
    hasTouch: true,
    viewport: { width: 320, height: 680 },
    deviceScaleFactor: 2,
    isMobile: true,
  });
  const phone = await mobile.newPage();
  phone.on('pageerror', (e) => errors.push(String(e)));
  await phone.goto(href('sk'));
  await phone.waitForSelector(ready);
  await phone.tap('#new');
  const m = await phone.locator('#map').boundingBox();
  await phone.tap('#map', { position: { x: m.width * 0.28, y: m.height * 0.62 } });
  await phone.tap('#map', { position: { x: m.width * 0.68, y: m.height * 0.45 } });
  await phone.tap('#done');
  assert.equal(await phone.locator('#path').inputValue(), 'custom-0');
  await phone.tap('#in');
  await layout(phone);
  await assertMap(phone);
  await mobile.close();
  pass('touch drawing and high-density phone zoom');
  const broken = await context.newPage();
  const binURL = new URL('./terrain.bin', root).href;
  await broken.route(binURL, (r) =>
    r.fulfill({ contentType: 'application/octet-stream', body: Buffer.from('bad') })
  );
  await broken.goto(href('en'));
  await broken.waitForSelector('body[data-ready=error]');
  assert.equal(await broken.locator('#open').isDisabled(), true);
  assert.match(await broken.locator('#status').innerText(), /Unable/);
  await broken.click('#sk');
  assert.match(await broken.locator('#status').innerText(), /nenačítal/);
  await broken.close();
  pass('corrupt local terrain is rejected with a bilingual error');
  assert.deepEqual(errors, []);
  console.log(checked + ' scenarios, ' + audits + ' axe audits, 0 uncaught page errors');
} finally {
  await browser?.close();
  server?.close();
}
