import { clip, cols, rows, landmarks } from './terrain.js';
import { t, num } from './lang.js';
import { context } from './map.js';
import { download } from './panels.js';
import { geometry, asGLB } from './mesh.js';
import { bands, sizes, centered, tileAt, neighbour, point, survey } from './tile.js';
import { basename, tilePackage } from './tile-files.js';
import { block, renderBlock, drawMarks, locator, sunlight } from './tile-view.js';
import { printTile, readout, presetIndex, report, settings } from './tile-info.js';

const $ = (id) => document.getElementById('tile-' + id);
const directions = { west: [-1, 0], north: [0, -1], south: [0, 1], east: [1, 0] };
const keys = { ArrowUp: 'north', ArrowDown: 'south', ArrowRight: 'east', ArrowLeft: 'west' };
const centre = (n) => (n * n - 1) / 2;
const wrap = (angle) => ((((angle + 180) % 360) + 360) % 360) - 180;
const near = (canvas, e) => {
  const area = canvas.getBoundingClientRect();
  return { x: (e.clientX - area.left) / area.width, y: (e.clientY - area.top) / area.height };
};

function ruler(projection, canvas) {
  const { ctx: c, w, h } = context($('ruler'));
  const k = (projection.scale * canvas.clientWidth) / canvas.width;
  const length = [500, 250, 100, 50, 25, 10].find((v) => v * k < w - 2) ?? 10;
  c.fillStyle = '#153a33';
  c.font = '600 12px Plex';
  c.fillText(length + ' m', 2, h - 9);
  c.fillRect(1, h - 6, length * k, 5);
  c.fillStyle = '#fffef9';
  c.fillRect(2, h - 5, (length * k) / 2 - 1, 3);
}

export function createTileDesk(grid, relief) {
  const canvas = $('block'),
    map = $('map'),
    turn = $('turn'),
    tilt = $('tilt');
  const sun = sunlight(grid);
  let tile = survey(grid, centered(landmarks[3], 253)),
    reference = null,
    index = centre(tile.n);
  let slope = false,
    limit = 20,
    projection = null,
    mesh = null,
    scheduled = 0,
    quick = false,
    settle = 0;
  let dragging = null,
    moving = null,
    liveTimer = 0;
  const announce = (message) => {
    clearTimeout(liveTimer);
    liveTimer = setTimeout(() => {
      $('live').textContent = message;
    }, 130);
  };
  function sample() {
    const current = point(tile, index);
    const hidden = projection && drawMarks($('marks'), projection, tile, current);
    readout(tile, current, hidden);
  }

  function paint() {
    if (!canvas.clientWidth || !map.clientWidth) return;
    const step = quick && tile.n > 200 ? 2 : 1;
    if (!mesh || mesh.step !== step)
      mesh = block(grid, tile, sun, step, slope, limit, $('lines').checked);
    const angle = Number(turn.value),
      elevation = Number(tilt.value);
    $('bearing').textContent = angle + '°';
    $('alt').textContent = elevation + '°';
    projection = renderBlock(canvas, mesh, angle, elevation, quick);
    locator(map, relief, tile, reference);
    ruler(projection, canvas);
    sample();
    canvas.dataset.state = quick ? 'preview' : 'ready';
  }
  function schedule(fast = false) {
    quick = fast;
    clearTimeout(settle);
    if (fast) settle = setTimeout(() => schedule(), 150);
    canvas.dataset.state = 'pending';
    if (scheduled) return;
    scheduled = requestAnimationFrame(() => {
      scheduled = 0;
      paint();
    });
  }
  function stats() {
    report(tile, reference, limit);
    $('relief').setAttribute('aria-pressed', String(!slope));
    $('slope').setAttribute('aria-pressed', String(slope));
    $('block-help').textContent = slope
      ? t('Modrá označuje sklon pod ', 'Blue marks slopes below ') +
        limit +
        '°. ' +
        t('Okraje sú sivé.', 'Edges are grey.')
      : t(
          'Ťahaním otáčate, dotykom zistíte výšku bodu.',
          'Drag to rotate. Tap a point to read its elevation.'
        );
  }
  function update(fast = false) {
    $('engine').value = tile.engine;
    $('size').value = String(tile.n);
    $('place').value = String(presetIndex(tile));
    $('x').max = cols - tile.n;
    $('y').max = rows - tile.n;
    $('x').value = tile.x;
    $('y').value = tile.y;
    $('invalid').textContent = '';
    for (const [key, vector] of Object.entries(directions))
      $(key).disabled = !neighbour(tile, ...vector);
    $('hint').hidden = false;
    $('result').hidden = true;
    settings(tile);
    stats();
    schedule(fast);
    announce(
      $('title').textContent +
        ' · ' +
        tile.x +
        ', ' +
        tile.y +
        ' · ' +
        $('min').textContent +
        ' – ' +
        $('max').textContent +
        ' · ' +
        $('share').textContent +
        ' < ' +
        limit +
        '°'
    );
  }

  function options(engine) {
    $('size').replaceChildren(...sizes[engine].map((n) => new Option(n + ' × ' + n, n)));
  }
  function place(box, fast = false) {
    if (!box) return;
    if (box.x === tile.x && box.y === tile.y && box.n === tile.n) {
      $('invalid').textContent = '';
      $('x').value = tile.x;
      $('y').value = tile.y;
      return;
    }
    const last = tile.engine;
    tile = survey(grid, box);
    if (last !== tile.engine) options(tile.engine);
    mesh = null;
    projection = null;
    index = centre(tile.n);
    update(fast);
  }
  function resize(n) {
    const i = presetIndex(tile);
    place(centered(i >= 0 ? landmarks[i] : tile.centre, n));
  }
  function refresh() {
    document.title = 'Kóta · ' + t('3D výrez terénu', '3D terrain tile');
    const custom = new Option(t('Vlastný výrez', 'Custom tile'), '-1');
    custom.disabled = true;
    $('place').replaceChildren(custom, ...landmarks.map((p, i) => new Option(p.name, i)));
    options(tile.engine);
    $('limit').replaceChildren(...bands.slice(1).map((v) => new Option(v + '°', v)));
    $('limit').value = limit;
    update();
  }
  $('place').onchange = () => place(centered(landmarks[Number($('place').value)], tile.n));
  $('engine').onchange = () => {
    const k = sizes[tile.engine].indexOf(tile.n);
    resize(sizes[$('engine').value][k]);
  };
  $('size').onchange = () => resize(Number($('size').value));
  $('offset').onsubmit = (e) => {
    e.preventDefault();
    for (const k of ['x', 'y'])
      if (!$(k).validity.valid || !Number.isInteger($(k).valueAsNumber)) {
        $('invalid').textContent =
          t('Zadajte celé číslo od 0 do ', 'Enter an integer from 0 to ') + $(k).max + '.';
        $(k).focus();
        return;
      }
    place(tileAt($('x').valueAsNumber, $('y').valueAsNumber, tile.n));
  };
  for (const [key, vector] of Object.entries(directions))
    $(key).onclick = () => place(neighbour(tile, ...vector));
  $('limit').onchange = () => {
    limit = Number($('limit').value);
    if (slope) mesh = null;
    stats();
    schedule();
    announce($('share').textContent + ' < ' + limit + '°');
  };
  for (const k of ['slope', 'relief'])
    $(k).onclick = () => {
      slope = k === 'slope';
      mesh = null;
      stats();
      schedule();
    };
  $('lines').onchange = () => {
    if (mesh) mesh.plate.lines = $('lines').checked;
    schedule();
  };
  function compare(next, focus) {
    reference = next;
    stats();
    schedule();
    $(focus).focus({ preventScroll: true });
    announce(
      reference
        ? $('pin-name').textContent + ' · ' + $('delta').textContent
        : t('Porovnanie ukončené.', 'Comparison cleared.')
    );
  }
  $('pin').onclick = () => compare(tile, 'swap');
  $('unpin').onclick = () => compare(null, 'pin');
  $('swap').onclick = () => {
    if (!reference) return;
    [reference, tile] = [tile, reference];
    options(tile.engine);
    index = centre(tile.n);
    mesh = null;
    projection = null;
    update();
  };

  function moveMap(e) {
    if (!moving || moving.id !== e.pointerId) return;
    const pos = near(map, e);
    place(
      centered({ x: pos.x * (cols - 1) + moving.x, y: pos.y * (rows - 1) + moving.y }, tile.n),
      true
    );
  }
  map.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    const pos = near(map, e),
      x = tile.centre.x - pos.x * (cols - 1),
      y = tile.centre.y - pos.y * (rows - 1);
    const inside = Math.max(Math.abs(x), Math.abs(y)) <= (tile.n - 1) / 2;
    moving = { id: e.pointerId, x: inside ? x : 0, y: inside ? y : 0 };
    map.setPointerCapture(e.pointerId);
    moveMap(e);
  };
  map.onpointermove = moveMap;
  map.onpointerup =
    map.onlostpointercapture =
    map.onpointercancel =
      (e) => {
        if (moving?.id !== e.pointerId) return;
        if (e.type === 'pointerup') moveMap(e);
        moving = null;
        schedule();
      };
  map.onkeydown = (e) => {
    const dir = keys[e.key];
    if (!dir || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    const [x, y] = directions[dir],
      d = e.shiftKey ? 16 : 1;
    place(tileAt(tile.x + x * d, tile.y + y * d, tile.n), e.repeat);
  };
  function choose(i) {
    if (i < 0 || !projection) return;
    index = i;
    sample();
    announce(
      $('height').textContent + ' · ' + $('grade').textContent + ' · ' + $('coords').textContent
    );
  }
  $('low').onclick = () => choose(tile.lowest);
  $('high').onclick = () => choose(tile.highest);
  $('centre').onclick = () => choose(centre(tile.n));
  function camera(angle, elevation, fast = false) {
    turn.value = wrap(Math.round(angle));
    tilt.value = clip(Math.round(elevation), 12, 90);
    schedule(fast);
  }
  $('top').onclick = () => camera(0, 90);
  $('reset').onclick = () => camera(28, 34);
  for (const slider of [turn, tilt]) {
    slider.oninput = () => schedule(true);
    slider.onchange = () => schedule();
  }
  canvas.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    dragging = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      a: Number(turn.value),
      t: Number(tilt.value),
      moved: false,
    };
  };
  canvas.onpointermove = (e) => {
    if (dragging?.id !== e.pointerId) return;
    const x = e.clientX - dragging.x,
      y = e.clientY - dragging.y;
    if (Math.hypot(x, y) > 4) dragging.moved = true;
    if (dragging.moved)
      camera(
        dragging.a + (310 * x) / canvas.clientWidth,
        dragging.t - (120 * y) / canvas.clientHeight,
        true
      );
  };
  canvas.onpointerup =
    canvas.onlostpointercapture =
    canvas.onpointercancel =
      (e) => {
        if (dragging?.id !== e.pointerId) return;
        if (!dragging.moved && e.type === 'pointerup' && projection) {
          const pos = near(canvas, e);
          choose(projection.pick(pos.x, pos.y));
        }
        if (dragging.moved) schedule();
        dragging = null;
      };
  canvas.onkeydown = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const dir = keys[e.key];
    if (dir) {
      const [x, y] = directions[dir];
      if (e.shiftKey) {
        const { i, j } = point(tile, index);
        choose(clip(i + x, 0, tile.n - 1) + tile.n * clip(j + y, 0, tile.n - 1));
      } else camera(Number(turn.value) + 5 * x, Number(tilt.value) - 5 * y, e.repeat);
    } else if (e.key === 'Home') camera(28, 34);
    else if (e.key === 'End') camera(0, 90);
    else if (e.key === 'PageUp') choose(tile.highest);
    else if (e.key === 'PageDown') choose(tile.lowest);
    else return;
    e.preventDefault();
  };

  function save(glb) {
    try {
      $('alert').textContent = '';
      const data = glb ? asGLB(geometry(grid, 1, tile)) : tilePackage(tile);
      const filename = basename(tile) + (glb ? '.glb' : '.zip');
      download(data, glb ? 'model/gltf-binary' : 'application/zip', filename);
      $('hint').hidden = true;
      $('result').textContent =
        t('Pripravený súbor ', 'File prepared ') + filename + ' · ' + num(data.length / 1048576, 2) + ' MiB';
      $('result').hidden = false;
      announce($('result').textContent);
    } catch {
      $('alert').textContent = t(
        'Výrez sa nepodarilo pripraviť. Skúste menší rozmer.',
        'Could not prepare tile. Try smaller dimensions.'
      );
      $('alert').scrollIntoView({ block: 'nearest' });
    }
  }
  $('print').onclick = () => window.print();
  $('glb').onclick = () => save(true);
  $('zip').onclick = () => save(false);
  $('quick').onclick = () => {
    $('engine').focus({ preventScroll: true });
    $('package').scrollIntoView({ block: 'start' });
  };
  $('back').onclick = () => {
    canvas.focus({ preventScroll: true });
    $('plate').scrollIntoView({ block: 'start' });
  };
  const resizeObserver = new ResizeObserver(() => schedule());
  resizeObserver.observe(map);
  resizeObserver.observe(canvas);
  return { refresh, print: (paper) => printTile(paper, tile, reference, limit) };
}
