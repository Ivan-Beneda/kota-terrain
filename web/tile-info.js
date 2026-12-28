import { dx, dy, landmarks } from './terrain.js';
import { t, num } from './lang.js';
import { bands, centered, share } from './tile.js';
import { credit } from './tile-files.js';
import { importNote } from './tile-note.js';

const $ = (id) => document.getElementById('tile-' + id);
const put = (key, value) => ($(key).textContent = value);
const pct = (v) => num(v, 1) + ' %';
const metres = (v) => num(v, 1) + ' m';
const signed = (v) => (v > 0.049 ? '+' : '') + num(Math.abs(v) < 0.05 ? 0 : v, 1);

export function presetIndex(tile) {
  return landmarks.findIndex((p) => {
    const { x, y } = centered(p, tile.n);
    return x === tile.x && y === tile.y;
  });
}
export function label(tile) {
  return landmarks[presetIndex(tile)]?.name ?? t('Výrez', 'Tile') + ' ' + tile.x + ' / ' + tile.y;
}

export function printTile(paper, tile, reference, limit) {
  paper.replaceChildren();
  function line(tag, content) {
    const el = document.createElement(tag);
    el.textContent = content;
    paper.append(el);
  }
  line('h2', 'Kóta · ' + label(tile) + ' · ' + $('dim').textContent);
  const c = document.createElement('canvas'),
    source = $('block');
  c.className = 'tile-print';
  c.width = source.width;
  c.height = source.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(source, 0, 0);
  ctx.drawImage($('marks'), 0, 0, c.width, c.height);
  paper.append(c);
  line('p', [$('height'), $('grade'), $('coords')].map((e) => e.textContent).join(' · '));
  line('p', metres(tile.min) + ' – ' + metres(tile.max) + ' Bpv · ' + $('average').textContent);
  line(
    'p',
    t('Podiel vzoriek pod ', 'Share of samples below ') + limit + '° · ' + pct(share(tile, limit))
  );
  if (reference) line('p', label(reference) + ' · ' + $('delta').textContent);
  line('p', $('method').textContent);
  line(
    'p',
    $('format').textContent +
      ' · ' +
      $('scale-settings').textContent +
      ' · ' +
      $('position').textContent
  );
  line(
    'p',
    t(
      'Model na porovnanie, nepoužívajte na navigáciu.',
      'For comparison only. Do not use for navigation.'
    )
  );
  line('p', credit + ' · ' + t('Názvy', 'Names') + ' © GKÚ Bratislava');
}

function column(text) {
  const item = document.createElement('span');
  item.textContent = text;
  return item;
}

export function report(tile, reference, limit) {
  put('min', metres(tile.min));
  put('max', metres(tile.max));
  put('span', metres(tile.max - tile.min));
  put('area-size', num((tile.width * tile.length) / 1e6, 2) + ' km²');
  const percent = share(tile, limit);
  put('share', pct(percent));
  const values = tile.counts.map((k) => k / tile.count);
  const comparison = reference?.counts.map((k) => k / reference.count);
  const maximum = Math.max(...values, ...(comparison ?? []));
  const bars = bands.map((v, i) => {
    const row = document.createElement('div');
    if (v < limit) row.className = 'below';
    const group = document.createElement('div');
    const strip = (value) => {
      const meter = document.createElement('meter');
      meter.setAttribute('aria-hidden', 'true');
      meter.max = maximum;
      meter.value = value;
      group.append(meter);
    };
    strip(values[i]);
    if (reference) strip(comparison[i]);
    const quantity = column(pct(values[i] * 100));
    const band = column(v === 60 ? '≥ 60°' : v + '–' + bands[i + 1] + '°');
    row.append(band, group, quantity);
    if (reference) {
      const pin = column(pct(comparison[i] * 100));
      pin.className = 'pin-sample';
      row.append(pin);
    }
    return row;
  });
  $('bars').replaceChildren(...bars);
  put(
    'average',
    t('Priemer', 'Mean') +
      ' ' +
      num(tile.mean, 1) +
      '° · ' +
      num(tile.count) +
      t(' vzoriek', ' samples')
  );
  $('pin').hidden = !!reference;
  $('baseline').hidden = !reference;
  if (reference) {
    put('pin-name', label(reference));
    if (reference.x === tile.x && reference.y === tile.y && reference.n === tile.n) {
      put('delta', t('Vyberte iné miesto na mape.', 'Choose another place on the map.'));
      return;
    }
    put(
      'delta',
      pct(share(reference, limit)) +
        ' < ' +
        limit +
        '° · ' +
        t('rozdiel', 'difference') +
        ' ' +
        signed(percent - share(reference, limit)) +
        t(' p. b.', ' pp')
    );
  }
}

export function settings(tile) {
  const { n, engine } = tile;
  put('title', label(tile));
  put('dim', num(tile.width / 1000, 3) + ' × ' + num(tile.length / 1000, 3) + ' km');
  put('code', n + ' × ' + n + ' · DMR 5.0');
  if (engine === 'unreal') {
    const k = (n - 1) / 126;
    put('format', 'Unreal Engine · PNG 16-bit · ' + k + ' × ' + k + ' ' + t('komp.', 'components'));
    put(
      'scale-settings',
      t('Mierka', 'Scale') +
        '  ' +
        num(dx * 100, 3) +
        ' / ' +
        num(dy * 100, 3) +
        ' / ' +
        tile.unrealScaleZ
    );
    put(
      'position',
      'Z  ' + num(tile.unrealLocationZ) + ' cm · 63 × 63 · 2 × 2 ' + t('sekcie', 'sections')
    );
  } else {
    put('format', 'Unity · RAW 16-bit · Windows');
    put(
      'scale-settings',
      t('Rozmery', 'Size') +
        '  ' +
        num(tile.width, 3) +
        ' / ' +
        num(tile.unityHeight, 1) +
        ' / ' +
        num(tile.length, 3) +
        ' m'
    );
    put(
      'position',
      'Y ' + num(tile.unityLocationY) + ' m · Flip Vertically ' + t('vypnuté', 'off')
    );
  }
  put('readme', importNote(tile, credit));
}

export function readout(tile, sample, hidden) {
  const { east, north, height, upM, eastM, southM, slope } = sample;
  const id = sample.i + sample.j * tile.n;
  const kind =
    id === (tile.n * tile.n - 1) / 2
      ? t('Stred', 'Centre')
      : id === tile.lowest
        ? 'Min'
        : id === tile.highest
          ? 'Max'
          : t('Bod', 'Point');
  put('height', metres(height) + ' Bpv');
  put(
    'grade',
    kind +
      ' · ' +
      (slope === null ? t('okraj', 'edge') : num(slope, 1) + '°') +
      (hidden ? ' · ' + t('za hranou', 'hidden') : '')
  );
  put('coords', 'E ' + num(east, 2) + '   N ' + num(north, 2) + ' · EPSG:8353');
  const coords =
    tile.engine === 'unreal' ? [eastM * 100, southM * 100, upM * 100] : [eastM, upM, southM];
  const unit = tile.engine === 'unreal' ? 'cm' : 'm';
  put(
    'engine-point',
    (tile.engine === 'unreal' ? 'Unreal' : 'Unity') +
      ' · ' +
      coords.map((v, i) => 'XYZ'[i] + ' ' + num(v, unit === 'm' ? 2 : 0)).join('   ') +
      ' ' +
      unit
  );
}
