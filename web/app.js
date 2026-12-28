import { bounds, sections, predefined, elevation, clip, inside } from './terrain.js';
import { section, at, nearest, locationOf, interval } from './profile.js';
import { measurements } from './measure.js';
import { prepareSegment, readLocalFile } from './gpx.js';
import { camera, prepareLayers, paintMap, paintCursor, legend } from './map.js';
import { paintChart, paintProbe } from './chart.js';
import { slopeAt } from './raster.js';
import { t, num, distance, switchLanguage } from './lang.js';
import { attachIcons } from './icons.js';
import { createTileDesk } from './tile-ui.js';
import { csvPanel, openPanel, printCard } from './panels.js';

const $ = (id) => document.getElementById(id);
const app = $('app'),
  map = $('map'),
  chart = $('chart'),
  workspace = $('workspace');
const frame = () => {
  if (parent === window) return;
  const value = Math.ceil(app.getBoundingClientRect().height);
  window.parent.postMessage({ kind: 'lab-height', value }, location.origin);
};
window.addEventListener('load', frame);
window.addEventListener('resize', frame);
new ResizeObserver(frame).observe(app);
const empty = '—';
const pointCount = (n) =>
  num(n) +
  t(n === 1 ? ' vzorka' : n >= 2 && n <= 4 ? ' vzorky' : ' vzoriek', n === 1 ? ' sample' : ' samples');
const vertexLimit = 1200;
let grid,
  layers,
  mode = 'relief',
  view,
  layout,
  projection;
let active,
  custom,
  profile,
  d = 0,
  edit = null,
  records = [],
  pointer;
let noticeTimer,
  drawId = 0,
  busy = false;

let tileDesk, inTile = false;
let selection = null, startOnChart = null;
const measureUI = measurements({
  cursor: () => d,
  update(next, mid) {
    selection = next;
    totals();
    draw();
    position(mid, true);
  },
  jump(target) {
    position(target, true);
    chart.focus({ preventScroll: true });
    $('graph').scrollIntoView({ block: 'nearest' });
  },
});

function announce(message, problem = false) {
  const el = $('status');
  clearTimeout(noticeTimer);
  el.textContent = message;
  el.classList.toggle('error', problem);
  if (message) {
    noticeTimer = setTimeout(() => (el.textContent = ''), 9500);
    if (problem) el.scrollIntoView({ block: 'nearest' });
  }
}
function report(error) {
  const messages = {
    size: t('Limit je 6 MiB, 40 000 bodov a 512 úsekov.', 'Limit of 6 MiB, 40,000 points and 512 segments.'),
    xml: t('Skontrolujte formát GPX a kódovanie UTF-8.', 'Check the GPX format and UTF-8 encoding.'),
    unsafe: t('Tento GPX obsahuje nepovolený XML obsah.', 'The GPX contains unsupported XML content.'),
    coordinates: t('Skontrolujte súradnice a výšky bodov.', 'Check point coordinates and heights.'),
    empty: t('Úsek musí mať aspoň dva rôzne body.', 'A segment needs at least two distinct points.'),
    complex: t(
      'Príliš dlhý rez. Skráťte ho alebo použite výšky GPX.',
      'Section too long. Shorten it or use GPX heights.'
    ),
    many: t('Na úpravu vyberte rez s najviac 1 200 bodmi.', 'Choose up to 1,200 points for editing.'),
    'no-heights': t(
      'Mimo výrezu Tatier potrebuje každý bod GPX výšku ele.',
      'Outside the Tatra crop each GPX point needs an ele value.'
    ),
  };
  announce(
    messages[error.message] ?? t('Úsek sa nepodarilo spracovať.', 'Unable to process this section.'),
    true
  );
}
function options() {
  return {
    layers,
    mode,
    local: edit ? true : active.local,
    path: edit?.path ?? active.path,
    view,
    labels: $('labels').checked,
    iso: $('iso').checked,
    editing: !!edit,
    selected: edit?.selected,
    interval: selection,
  };
}
function lineName(record) {
  if (record.type === 'preset') return sections[record.index].name;
  if (record.type === 'file') {
    const seg = records[record.index];
    return seg.label === 'track'
      ? t('Záznam ', 'Track ') + seg.index + t(' · úsek ', ' · segment ') + seg.part
      : t('Trasa ', 'Route ') + seg.index;
  }
  return t('Vlastný rez', 'Custom section');
}
const idOf = (record) => record.type + '-' + record.index;
function pathLabel(record) {
  const name = lineName(record);
  if (!record.reversed) return name;
  return record.type === 'preset'
    ? name.split(' – ').reverse().join(' – ')
    : name + t(' · opačne', ' · reversed');
}
function choices() {
  const select = $('path');
  select.replaceChildren();
  function add(record) {
    const current = idOf(record) === idOf(active);
    select.add(new Option(current ? pathLabel(active) : lineName(record), idOf(record), current, current));
  }
  sections.forEach((s, index) => add({ type: 'preset', index }));
  if (custom) add(custom);
  records.forEach((s, index) => add({ type: 'file', index }));
  select.value = idOf(active);
}
function preset(index) {
  return { type: 'preset', index, path: predefined(index), local: true, source: 'dem' };
}
function recorded(list, index) {
  const mapped = prepareSegment(list[index]);
  return { type: 'file', index, ...mapped, source: mapped.heights ? 'file' : 'dem' };
}

function unit(el, value, suffix) {
  el.textContent = value;
  if (suffix) {
    const span = document.createElement('span');
    span.textContent = suffix;
    el.append(' ', span);
  }
}
function measure(el, m) {
  const parts = distance(m).split(' ');
  unit(el, parts[0], parts[1]);
}
function controls() {
  const local = edit || active.local,
    file = active.type === 'file';
  const slope = mode === 'slope';
  workspace.classList.toggle('editing', !!edit);
  workspace.classList.toggle('record', !!records.length && !edit);
  workspace.classList.toggle('external', !local);
  $('region').textContent = local ? t('Vysoké Tatry', 'High Tatras') : t('Mimo výrezu', 'Beyond the crop');
  const fromFile = !edit && active.source === 'file';
  $('dataset').textContent = fromFile
    ? t('GPX · výšky zo súboru', 'GPX · recorded heights')
    : 'DMR 5.0 · 8 m · Bpv';
  $('surface-label').textContent = fromFile
    ? t('Po profile GPX', 'Along GPX profile')
    : t('Dĺžka po povrchu', 'Along the surface');
  $('picker').hidden = !!edit;
  $('editor').hidden = !edit;
  $('layers').hidden = !local;
  $('outside').hidden = !!local;
  $('open').disabled = !!edit || busy;
  $('edit').hidden = !active.local;
  $('recorded').hidden = !records.length;
  const choose = file && active.heights && active.local;
  $('source').hidden = !choose;
  $('record-info').textContent = !file
    ? t('GPX otvorený', 'GPX open')
    : choose
      ? t('Výšky', 'Heights')
      : active.local
        ? t('Výšky z DMR 5.0', 'DMR 5.0 heights')
        : t('Výšky z GPX', 'GPX heights');
  $('source').value = active.source;
  $('relief').setAttribute('aria-pressed', String(!slope));
  $('slope').setAttribute('aria-pressed', String(slope));
  const [a, b] = legend($('swatches'), mode);
  $('start').textContent = a;
  $('end').textContent = b;
  $('exports').hidden = !!edit;
  $('model').hidden = !local;
  choices();
}
function totals() {
  if (edit) {
    $('vertex').textContent =
      edit.selected < 0
        ? t('Bez bodov', 'No points')
        : t('Bod ', 'Point ') + (edit.selected + 1) + ' / ' + edit.path.length;
    for (const id of ['prev', 'next', 'delete']) $(id).disabled = edit.selected < 0;
    $('undo').disabled = !edit.history.length;
    $('done').disabled = !profile;
  }
  if (profile) {
    const scope = selection ?? profile;
    measure($('distance'), scope.length);
    measure($('surface'), scope.surface);
    unit($('gain'), num(scope.gain), 'm');
    unit($('loss'), num(scope.loss), 'm');
    $('sampling').textContent =
      (profile.source === 'dem' ? 'DMR 5.0' : 'GPX') + ' · ' + pointCount(scope.samples.length);
    for (const [id, p] of [
      ['lowest', scope.low],
      ['highest', scope.high],
    ]) {
      const el = $(id);
      let label = el.querySelector('span');
      if (!label) el.append((label = document.createElement('span')));
      label.textContent = (id === 'lowest' ? 'min ' : 'max ') + num(p.z) + ' m';
      el.setAttribute('aria-label', label.textContent + ', ' + el.title);
    }
  } else {
    for (const id of ['distance', 'surface', 'gain', 'loss']) $(id).textContent = empty;
    $('sampling').textContent = '';
  }
  measureUI.render(edit ? null : profile, selection, active, grid);
  $('extrema').hidden = !profile;
  $('reading').hidden = !profile;
  chart.setAttribute('aria-disabled', String(!profile));
  chart.tabIndex = profile ? 0 : -1;
  chart.setAttribute('aria-valuemax', String(profile?.length ?? 0));
}
function position(value = d, follow = false) {
  if (!profile) {
    paintProbe($('marker'), layout, null);
    paintCursor($('map-marker'), projection, null, edit?.crosshair);
    chart.setAttribute('aria-valuenow', '0');
    chart.removeAttribute('aria-valuetext');
    return;
  }
  d = clip(value, 0, profile.length);
  const p = at(profile, d),
    latlon = locationOf(profile, p);
  if (follow && !edit && view.zoom > 1) {
    const f = projection;
    if (f.x(p.x) < 12 || f.x(p.x) > f.w - 12 || f.y(p.y) < 12 || f.y(p.y) > f.h - 12) {
      view.x = p.x;
      view.y = p.y;
      drawMap();
    }
  }
  if (edit) paintCursor($('map-marker'), projection, null, edit.crosshair);
  else paintCursor($('map-marker'), projection, p);
  paintProbe($('marker'), layout, p);
  const height = num(p.z, 1) + ' m',
    chain = distance(d);
  const grade = (p.grade > 0.05 ? '+' : '') + num(Math.abs(p.grade) < 0.05 ? 0 : p.grade, 1) + ' %';
  $('chainage').textContent = chain;
  unit($('elevation'), num(p.z, 1), 'm');
  $('grade').textContent = t('Sklon ', 'Grade ') + grade;
  $('coords').textContent = latlon.lat.toFixed(5) + '° · ' + latlon.lon.toFixed(5) + '°';
  chart.setAttribute('aria-valuenow', String(d));
  const details = [chain, height, grade].join(', ');
  chart.setAttribute('aria-valuetext', details);
}
function drawMap() {
  if (!map.clientWidth || !map.clientHeight) return;
  projection = paintMap(map, options());
  view.x = projection.cx;
  view.y = projection.cy;
  map.classList.toggle('pan', view.zoom > 1);
  if (!edit) map.removeAttribute('aria-description');
  $('out').disabled = view.zoom <= 1;
  $('in').disabled = view.zoom >= 20;
  $('fit').disabled = view.zoom <= 1;
}
function draw() {
  // A hidden embed or the print compositor can report a zero-size box.
  // Keep the last meaningful camera until the next visible resize.
  if (!active || !map.clientWidth || !map.clientHeight || !chart.clientWidth || !chart.clientHeight) return;
  drawMap();
  layout = paintChart(chart, profile, undefined, selection);
  position();
  frame();
}
function redraw() {
  if (!drawId)
    drawId = requestAnimationFrame(() => {
      drawId = 0;
      draw();
    });
}
function refresh() {
  controls();
  totals();
  draw();
}
function show(next, { keepView = false, cursor, nextProfile, range } = {}) {
  const computed = nextProfile ?? section(grid, next.path, next);
  if (!keepView || next.local !== active?.local) view = camera(next.local, next.path);
  active = next;
  edit = null;
  if (active.type === 'custom') custom = active;
  profile = computed;
  selection = range ? interval(profile, clip(range.from, 0, profile.length), clip(range.to, 0, profile.length)) : null;
  startOnChart = null;
  d = cursor ?? profile.length * 0.386;
  $('probe').hidden = true;
  announce('');
  refresh();
}
function choose(id) {
  try {
    const [type, i] = id.split('-'),
      index = Number(i);
    if (type === 'preset') show(preset(index));
    if (type === 'file') show(recorded(records, index));
    if (type === 'custom') show(custom);
  } catch (e) {
    choices();
    report(e);
  }
}
function reverse() {
  show(
    { ...active, path: [...active.path].reverse(), reversed: !active.reversed },
    {
      keepView: true,
      cursor: profile.length - d,
      range: selection && { from: profile.length - selection.to, to: profile.length - selection.from },
    }
  );
}

function focusMap() {
  map.focus({ preventScroll: true });
  if (matchMedia('(max-width:870px)').matches) map.scrollIntoView({ block: 'center' });
}
function startEdit(blank) {
  const path = blank ? [] : active.path.map(({ x, y }) => ({ x, y }));
  if (path.length > vertexLimit) {
    report(Error('many'));
    return;
  }
  edit = {
    blank,
    path,
    selected: path.length - 1,
    history: [],
    crosshair: null,
    original: { view: { ...view }, profile, d, selection },
  };
  selection = null;
  if (!active.local || blank) view = camera(true, path);
  profile = path.length > 1 ? section(grid, path) : null;
  d = 0;
  announce('');
  $('probe').hidden = true;
  refresh();
  focusMap();
}
function cancel() {
  if (!edit) return;
  const button = edit.blank ? 'new' : 'edit';
  ({ view, profile, d, selection } = edit.original);
  edit = null;
  pointer = null;
  announce('');
  refresh();
  $(button).focus({ preventScroll: true });
}
function finish() {
  if (!profile || !edit) return;
  show(
    {
      type: 'custom',
      index: 0,
      path: edit.path,
      source: 'dem',
      local: true,
      private: !edit.blank && (active.type === 'file' || active.private),
    },
    { keepView: true, cursor: d, nextProfile: profile }
  );
  $('edit').focus({ preventScroll: true });
}
function updatePath(path, selected, remember = true) {
  if (!edit) return;
  if (path.length > vertexLimit) {
    report(Error('many'));
    return;
  }
  let next;
  try {
    next = path.length > 1 ? section(grid, path) : null;
  } catch (e) {
    report(e);
    redraw();
    return;
  }
  if (remember) {
    if (edit.history.length >= 32) edit.history.shift();
    edit.history.push({ path: edit.path, selected: edit.selected });
  }
  edit.path = path;
  edit.selected = selected;
  profile = next;
  d = profile?.anchors[selected] ?? 0;
  totals();
  draw();
}
function undo() {
  const old = edit?.history.pop();
  if (!old) return;
  edit.crosshair = old.path[old.selected] ?? null;
  updatePath(old.path, old.selected, false);
}
function remove() {
  if (!edit || edit.selected < 0) return;
  const path = edit.path.filter((p, i) => i !== edit.selected);
  const selected = Math.min(edit.selected, path.length - 1);
  edit.crosshair = path[selected] ?? null;
  updatePath(path, selected);
}
function selectVertex(offset) {
  if (!edit?.path.length) return;
  const n = edit.path.length;
  edit.selected = (edit.selected + offset + n) % n;
  const p = edit.path[edit.selected];
  edit.crosshair = p;
  if (view.zoom > 1) {
    view.x = p.x;
    view.y = p.y;
  }
  d = profile?.anchors[edit.selected] ?? 0;
  totals();
  draw();
  focusMap();
}
function closest(path, point, max, skip = -1) {
  let index = -1,
    gap = max;
  for (let i = 0; i < path.length; i++) {
    if (i === skip) continue;
    const p = path[i],
      dist = Math.hypot(p.x - point.x, p.y - point.y);
    if (dist < gap) {
      gap = dist;
      index = i;
    }
  }
  return index;
}
function addPoint(point, move = false) {
  if (!inside(point.x, point.y)) return;
  const path = [...edit.path];
  if (move && edit.selected < 0) return;
  const nearby = closest(path, point, 0.03, move ? edit.selected : -1);
  if (nearby >= 0 && (!move || Math.abs(nearby - edit.selected) === 1)) {
    if (!move) {
      edit.selected = nearby;
      d = profile?.anchors[nearby] ?? 0;
      totals();
      position();
    }
    return;
  }
  let at = path.length;
  if (move) {
    at = edit.selected;
    path[at] = point;
  } else {
    if (profile) {
      const hit = nearest(profile, point.x, point.y);
      if (hit.gap * projection.k < 7) {
        const i = profile.anchors.findIndex((a) => a > hit.d);
        if (i > 0) at = i;
      }
    }
    path.splice(at, 0, point);
  }
  updatePath(path, at);
}

function zoom(multiplier) {
  if (!active) return;
  view.zoom = clip(view.zoom * multiplier, 1, 20);
  drawMap();
  position();
}
function pan(x, y) {
  view.x = projection.cx + x / projection.k;
  view.y = projection.cy + y / projection.k;
  drawMap();
  position();
}
function screenPoint(el, e) {
  const r = el.getBoundingClientRect();
  return { u: e.clientX - r.left, v: e.clientY - r.top };
}
function clampPoint({ x, y }) {
  return { x: clip(x, 0, bounds.width), y: clip(y, 0, bounds.height) };
}
function capture(e) {
  if (!active || pointer || !e.isPrimary || e.button !== 0) return;
  const { u, v } = screenPoint(map, e),
    p = projection.inverse(u, v);
  const hit = edit ? closest(edit.path, p, (e.pointerType === 'touch' ? 18 : 10) / projection.k) : -1;
  if (edit) {
    edit.crosshair = null;
    if (hit >= 0) {
      edit.selected = hit;
      d = profile?.anchors[hit] ?? 0;
      totals();
      drawMap();
      position();
    }
  }
  pointer = { id: e.pointerId, u, v, hit, x: projection.cx, y: projection.cy, drag: false };
  map.setPointerCapture(e.pointerId);
  $('probe').hidden = true;
}
function pointText(p) {
  const height = num(elevation(grid, p.x, p.y), 1) + ' m';
  return mode === 'slope' ? height + ' · ' + num(slopeAt(grid, p.x, p.y), 1) + '°' : height;
}
function probe(p, u, v) {
  if (!profile || edit) return;
  const box = $('probe');
  const hit = nearest(profile, p.x, p.y);
  if (hit.gap * projection.k < 16) {
    box.hidden = true;
    position(hit.d);
  } else if (active.local && inside(p.x, p.y)) {
    box.textContent = pointText(p);
    box.hidden = false;
    box.style.left = clip(u + 14, 4, projection.w - box.offsetWidth - 5) + 'px';
    box.style.top = clip(v - 39, 4, projection.h - 32) + 'px';
  } else box.hidden = true;
}
function motion(e) {
  if (!active || !e.isPrimary) return;
  const { u, v } = screenPoint(map, e),
    p = projection.inverse(u, v);
  if (!pointer) {
    if (e.pointerType !== 'touch') probe(p, u, v);
    return;
  }
  if (pointer.id !== e.pointerId) return;
  const dx = u - pointer.u,
    dy = v - pointer.v;
  if (!pointer.drag && Math.hypot(dx, dy) < 4) return;
  pointer.drag = true;
  if (edit && pointer.hit >= 0) {
    const path = [...edit.path];
    path[pointer.hit] = clampPoint(p);
    paintMap(map, { ...options(), path });
    return;
  }
  if (view.zoom > 1) {
    view.x = pointer.x - dx / projection.k;
    view.y = pointer.y - dy / projection.k;
    drawMap();
    position();
  } else if (!edit) probe(p, u, v);
}
function release(e) {
  if (!pointer || pointer.id !== e.pointerId) return;
  const old = pointer;
  pointer = null;
  const { u, v } = screenPoint(map, e),
    p = projection.inverse(u, v);
  if (e.type !== 'pointerup') {
    draw();
    return;
  }
  if (edit) {
    if (old.drag && old.hit >= 0) {
      addPoint(clampPoint(p), true);
      drawMap();
    } else if (!old.drag && old.hit < 0) addPoint(clampPoint(p));
  } else if (!old.drag) probe(p, u, v);
}
function profileKey(e) {
  if (!profile) return;
  const step = (e.shiftKey ? 10 : 1) * Math.min(25, profile.length / 100);
  const values = {
    ArrowRight: d + step,
    ArrowUp: d + step,
    ArrowLeft: d - step,
    ArrowDown: d - step,
    Home: 0,
    End: profile.length,
    PageUp: d + profile.length / 10,
    PageDown: d - profile.length / 10,
  };
  if (!Object.hasOwn(values, e.key)) return;
  e.preventDefault();
  position(values[e.key], true);
  if (e.currentTarget === map) $('speak').textContent = chart.getAttribute('aria-valuetext');
}
function mapKey(e) {
  if (!active) return;
  if (['+', '=', '-', '0'].includes(e.key)) {
    e.preventDefault();
    zoom(e.key === '0' ? 0 : e.key === '-' ? 1 / 1.6 : 1.6);
    return;
  }
  if (!edit && view.zoom === 1) {
    profileKey(e);
    return;
  }
  const arrows = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  if (Object.hasOwn(arrows, e.key)) {
    e.preventDefault();
    const [x, y] = arrows[e.key],
      step = e.shiftKey ? 40 : 4;
    if (!edit) pan(x * step * 10, y * step * 10);
    else {
      const p = edit.crosshair ?? edit.path[edit.selected] ?? { x: projection.cx, y: projection.cy };
      const q = clampPoint({ x: p.x + (x * step) / projection.k, y: p.y + (y * step) / projection.k });
      edit.crosshair = q;
      const f = projection;
      if (f.x(q.x) < 8 || f.x(q.x) > f.w - 8 || f.y(q.y) < 8 || f.y(q.y) > f.h - 8) {
        view.x = q.x;
        view.y = q.y;
        drawMap();
      }
      paintCursor($('map-marker'), projection, null, q);
      $('speak').textContent = pointText(q);
    }
    return;
  }
  if (!edit) return;
  const p = edit.crosshair ?? { x: projection.cx, y: projection.cy };
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    edit.crosshair = p;
    addPoint(p, e.key === ' ');
  }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    remove();
  }
}
function graphMove(e) {
  if (!layout || !e.isPrimary) return;
  const { u } = screenPoint(chart, e);
  position(layout.at(u), true);
}

async function importFile(file) {
  if (!active || inTile || edit || busy || $('dialog').open) return;
  busy = true;
  $('mode-tile').disabled = true;
  $('open').disabled = true;
  try {
    const list = await readLocalFile(file);
    let picked, computed, lastError;
    for (let index = 0; index < list.length; index++) {
      try {
        const proposal = recorded(list, index);
        computed = section(grid, proposal.path, proposal);
        picked = proposal;
        break;
      } catch (e) {
        lastError = e;
      }
    }
    if (!picked) throw lastError ?? Error('empty');
    if (edit) return;
    records = list;
    if (custom?.private) custom = null;
    show(picked, { nextProfile: computed });
    announce(
      t(
        'GPX zostáva v prehliadači. CSV zahŕňa súradnice.',
        'GPX stays in this browser. CSV includes coordinates.'
      ) + (picked.index ? t(' Otvorený je prvý použiteľný úsek.', ' Opened the first usable segment.') : '')
    );
  } catch (e) {
    report(e);
  } finally {
    busy = false;
    $('mode-tile').disabled = false;
    $('open').disabled = !!edit;
  }
}
function forget() {
  records = [];
  if (custom?.private) custom = null;
  if (active.type === 'file' || active.private) show(preset(0));
  else controls();
  announce(t('Súbor GPX je zatvorený.', 'GPX file closed.'));
  $('path').focus({ preventScroll: true });
}
function switchMode(tile) {
  if (!active || busy) return;
  inTile = tile;
  workspace.hidden = tile;
  $('tile-workspace').hidden = !tile;
  $('open').hidden = tile;
  $('tile-quick').hidden = !tile;
  $('mode-profile').setAttribute('aria-pressed', String(!tile));
  $('mode-tile').setAttribute('aria-pressed', String(tile));
  $('drop').hidden = true;
  $('speak').textContent = '';
  announce('');
  // No navigation while changing workspaces. Replacing the URL here
  // would cause Edge to revalidate the favicon on every switch.
  if (tile) {
    tileDesk ??= createTileDesk(grid, layers.relief);
    tileDesk.refresh();
  } else {
    switchLanguage();
    refresh();
  }
  frame();
}

function language(key) {
  switchLanguage(key);
  const url = new URL(location.href);
  url.searchParams.set('lang', key);
  if (inTile) url.searchParams.set('view', 'tile');
  else if (url.searchParams.get('view') === 'tile') url.searchParams.delete('view');
  history.replaceState(null, '', url);
  if (document.body.dataset.ready === 'error') loadError();
  else announce('');
  if (inTile) tileDesk.refresh();
  else if (active) refresh();
}
function events() {
  $('mode-tile').onclick = () => switchMode(true);
  $('mode-profile').onclick = () => switchMode(false);
  for (const key of ['sk', 'en']) $(key).onclick = () => language(key);
  for (const key of ['help', 'sources']) $(key).onclick = () => openPanel(key, grid);
  $('model').onclick = () => {
    if (!profile || !active.local || edit) return;
    openPanel('model', grid, {
      path: active.path, selection, cursor: at(profile, d),
      visible: active.type !== 'file' && !active.private,
    });
  };
  $('path').onchange = (e) => choose(e.target.value);
  $('reverse').onclick = reverse;
  $('source').onchange = (e) => {
    try {
      show({ ...active, source: e.target.value }, { keepView: true, cursor: d, range: selection });
    } catch (error) {
      e.target.value = active.source;
      report(error);
    }
  };
  $('forget').onclick = forget;
  $('new').onclick = () => startEdit(true);
  $('edit').onclick = () => {
    try {
      startEdit(false);
    } catch (e) {
      edit = null;
      report(e);
    }
  };
  $('done').onclick = finish;
  $('cancel').onclick = cancel;
  $('prev').onclick = () => selectVertex(-1);
  $('next').onclick = () => selectVertex(1);
  $('delete').onclick = remove;
  $('undo').onclick = undo;
  $('csv').onclick = () => csvPanel(selection ?? profile);
  $('print').onclick = () => window.print();
  window.addEventListener('beforeprint', () => {
    if (inTile) return tileDesk.print($('paper'));
    printCard(
      active ? options() : null,
      profile,
      edit ? t('Rozpracovaný rez', 'Draft section') : active ? pathLabel(active) : ''
    );
  });
  window.addEventListener('afterprint', () => {
    $('paper').replaceChildren();
    redraw();
  });
  $('open').onclick = () => $('file').click();
  $('file').onchange = () => {
    const selected = $('file').files[0];
    $('file').value = '';
    if (selected) importFile(selected);
  };
  let enters = 0;
  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    enters++;
    if (!inTile && !edit && active && e.dataTransfer.types.includes('Files') && !$('dialog').open)
      $('drop').hidden = false;
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('dragleave', () => {
    if (--enters <= 0) {
      enters = 0;
      $('drop').hidden = true;
    }
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    enters = 0;
    $('drop').hidden = true;
    if (inTile) return;
    const files = e.dataTransfer.files;
    if (files.length === 1) importFile(files[0]);
    else if (files.length) announce(t('Vyberte jeden súbor GPX.', 'Choose a single GPX file.'), true);
  });
  for (const key of ['iso', 'labels']) $(key).onchange = redraw;
  for (const layer of ['slope', 'relief'])
    $(layer).onclick = () => {
      mode = layer;
      controls();
      redraw();
    };
  $('in').onclick = () => zoom(1.6);
  $('out').onclick = () => zoom(1 / 1.6);
  $('fit').onclick = () => zoom(0);
  map.onpointerdown = capture;
  map.onpointermove = motion;
  map.onpointerup = release;
  map.onpointercancel = release;
  map.onlostpointercapture = release;
  map.onpointerleave = () => ($('probe').hidden = true);
  map.onkeydown = mapKey;
  chart.onpointerdown = (e) => {
    if (e.isPrimary && e.button === 0) {
      chart.setPointerCapture(e.pointerId);
      graphMove(e);
      startOnChart = selection ? { x: e.clientX, id: e.pointerId, d } : null;
    }
  };
  chart.onpointermove = graphMove;
  chart.onpointerup = e => {
    const start = startOnChart;
    startOnChart = null;
    if (!start || !selection || start.id !== e.pointerId || !layout) return;
    graphMove(e);
    if (Math.abs(e.clientX - start.x) < 6) return measureUI.moveBoundary(d);
    const next = interval(profile, Math.min(start.d, d), Math.max(start.d, d));
    if (next) {
      selection = next;
      totals();
      draw();
    }
  };
  chart.onpointercancel = chart.onlostpointercapture = () => { startOnChart = null; };
  chart.onkeydown = profileKey;
  $('lowest').onclick = () => position((selection ?? profile).low.d, true);
  $('highest').onclick = () => position((selection ?? profile).high.d, true);
  window.addEventListener('keydown', (e) => {
    if (inTile || !edit || $('dialog').open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      undo();
    }
  });
  const resize = new ResizeObserver(redraw);
  resize.observe(map);
  resize.observe(chart);
  window.addEventListener('resize', redraw);
}

function load() {
  return new Promise((ok, fail) => {
    const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      worker.terminate();
      if (data.failure) fail(Error('data'));
      else ok(data);
    };
    worker.onerror = () => {
      worker.terminate();
      fail(Error('worker'));
    };
  });
}

function loadError() {
  $('pending').hidden = true;
  workspace.hidden = true;
  document.body.dataset.ready = 'error';
  $('status').classList.add('error');
  $('status').textContent = t(
    'Výškový model sa nenačítal. Obnovte stránku.',
    'Unable to open the terrain data. Reload the page.'
  );
}
async function start() {
  attachIcons();
  switchLanguage();
  events();
  try {
    const [data] = await Promise.all([
      load(),
      document.fonts.ready,
      ...['600 16px Plex', '600 16px Source'].map((font) =>
        document.fonts.load(font, 'Kóta · Štrbské pleso').catch(() => {})
      ),
    ]);
    grid = data.grid;
    layers = prepareLayers(data);
    $('pending').hidden = true;
    workspace.hidden = false;
    show(preset(0));
    await document.fonts.ready;
    draw();
    $('mode-profile').disabled = $('mode-tile').disabled = false;
    if (new URL(location.href).searchParams.get('view') === 'tile') switchMode(true);
    document.body.dataset.ready = 'true';
    frame();
  } catch {
    loadError();
  }
}
start();
