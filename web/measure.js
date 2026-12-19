import { interval, extremeWindows, compareHeights } from './profile.js';
import { comparePanel } from './panels.js';
import { t, num, distance } from './lang.js';
import { icon } from './icons.js';

const $ = id => document.getElementById(id);
const signed = n => (n >= 0.05 ? '+' : '') + num(Math.abs(n) < 0.05 ? 0 : n, 1);
const field = n => String(Number(n.toFixed(3))).replace('.', t(',', '.'));
const choices = [0.01, 0.1, 1, 10, 25, 50, 100, 250, 500, 1000, 2000, 5000, 10000, 20000, 50000];

export function measurements({ update, jump, cursor }) {
  let profile, selection, comparison, trends, available = [], width = 1000;
  let previousFields = [];
  function invalid() {
    $('range-invalid').textContent = t(
      'Zadajte dve rastúce vzdialenosti od 0 do ',
      'Enter two increasing distances between 0 and '
    ) + field(profile.length) + t(' m s odstupom aspoň 0,01 m.', ' m, at least 0.01 m apart.');
  }
  function read(input, original) {
    const value = input.value.trim().replace(/\s/g, '').replace(',', '.');
    if (!/^\d{1,15}(?:\.\d{1,9})?$/.test(value)) return NaN;
    // Keep an interpolated endpoint exact when only its neighbour was edited.
    if (Number(value) === Number(original.toFixed(3))) return original;
    if (Number(value) === Number(profile.length.toFixed(3))) return profile.length;
    return Number(value);
  }
  function choose(a, b, focus = false) {
    const next = interval(profile, a, b);
    if (!next) return false;
    update(next, (a + b) / 2);
    if (focus) {
      $('chart').focus({ preventScroll: true });
      $('graph').scrollIntoView({ block: 'nearest' });
    }
    return true;
  }
  function reset() {
    update(null, cursor());
    $('measure').focus();
  }
  function moveBoundary(value) {
    if (!selection) return;
    const { from, to } = selection;
    const left = Math.abs(value - from) <= Math.abs(value - to);
    const a = left ? value : from;
    const b = left ? to : value;
    const next = interval(profile, a, b);
    if (next) update(next, value);
  }
  function renderTrends() {
    $('trends').hidden = !trends;
    $('level').hidden = !trends || !!trends.rise || !!trends.fall;
    for (const key of ['rise', 'fall']) {
      const row = trends?.[key], target = $(key);
      target.hidden = !row;
      target.replaceChildren();
      if (!row) continue;
      const title = key === 'rise' ? t('Najväčší nárast', 'Largest rise') : t('Najväčší pokles', 'Largest drop');
      const range = distance(row.from) + ' – ' + distance(row.to);
      target.innerHTML = icon(key === 'rise' ? 'up' : 'down') +
        '<span>' + title + '</span><strong>' + signed(row.net) + ' m</strong><small>' + range + '</small>';
      const current = selection && Math.abs(selection.from - row.from) < 1e-6 && Math.abs(selection.to - row.to) < 1e-6;
      target.setAttribute('aria-pressed', String(!!current));
    }
  }
  function render(next, current, active, grid) {
    const changed = next !== profile, newSelection = selection !== current;
    selection = current;
    profile = next;
    if (changed) {
      available = choices.filter(n => n < (profile?.length || 0) - 0.001 && n >= Math.min(100, (profile?.length || 0) / 10));
      if (!available.includes(width)) width = available.filter(n => n <= 1000).at(-1) ?? available[0];
      trends = width ? extremeWindows(profile, width) : null;
    }
    const picker = $('span-m');
    picker.replaceChildren(...available.map(n => new Option(num(n, n < 1 ? 2 : 0) + ' m', n, false, n === width)));
    renderTrends();
    $('measure').hidden = !profile || profile.length < 0.02;
    $('measure').setAttribute('aria-expanded', String(!!selection));
    $('range-form').hidden = !selection;
    const from = $('from-m'), to = $('to-m');
    const changedFields = previousFields.some((s, i) => s !== [from.value, to.value][i]);
    if (changed || newSelection || !changedFields) {
      from.value = selection ? field(selection.from) : '';
      to.value = selection ? field(selection.to) : '';
      previousFields = [from.value, to.value];
      $('range-invalid').textContent = '';
    } else if ($('range-invalid').textContent) invalid();
    const stats = $('range-stats');
    const box = $('totals');
    if (selection) {
      const { net, grade, length } = selection;
      box.dataset.interval = t('Úsek ', 'Interval ') + distance(selection.from) + ' → ' + distance(selection.to);
      box.setAttribute('aria-label', box.dataset.interval);
      stats.innerHTML = [
        [t('Dĺžka', 'Length'), distance(length)],
        [t('Prevýšenie', 'Net change'), signed(net) + ' m'],
        [t('Priem. sklon', 'Avg. grade'), signed(grade) + ' %'],
      ].map(([label, value]) => '<span>' + label + '<b>' + value + '</b></span>').join('');
    } else {
      delete box.dataset.interval;
      box.removeAttribute('aria-label');
      stats.replaceChildren();
    }
    const button = $('compare');
    comparison = profile && active.type === 'file' && active.local
      ? compareHeights(grid, profile, active.path, selection) : null;
    const missing = selection && active.type === 'file' && active.local && !comparison && active.path.some(p => Number.isFinite(p.z));
    button.hidden = !comparison && !missing;
    button.disabled = !!missing;
    button.textContent = missing
      ? t('Vo výbere chýba bod s výškou GPX.', 'No recorded GPX height in the interval.') : '';
    if (comparison) {
      const label = t('Porovnať GPX a DMR', 'Compare GPX and DEM');
      button.innerHTML = '<span>' + label + '</span><b>' + t('Medián ', 'Median ') +
        signed(comparison.median) + ' m</b>' + icon('next');
    }
  }
  $('compare').onclick = () => {
    if (comparison) comparePanel(comparison, selection, jump);
  };
  $('span-m').onchange = e => {
    width = Number(e.target.value);
    trends = extremeWindows(profile, width);
    renderTrends();
  };
  for (const key of ['rise', 'fall']) $(key).onclick = () => {
    const row = trends?.[key];
    if (row) choose(row.from, row.to, true);
  };
  $('measure').onclick = () => {
    if (selection) return reset();
    const span = Math.max(0.01, Math.min(width ?? 1000, profile.length / 2));
    const a = Math.min(Math.max(0, cursor() - span / 2), profile.length - span);
    if (choose(a, Math.min(a + span, profile.length))) {
      $('from-m').focus();
      $('from-m').select();
      $('graph').scrollIntoView({ block: 'nearest' });
    }
  };
  $('whole').onclick = reset;
  $('range-form').onsubmit = e => {
    e.preventDefault();
    const a = read($('from-m'), selection.from), b = read($('to-m'), selection.to);
    if (choose(a, b)) return;
    invalid();
    const target = !Number.isFinite(a) || a < 0 || a >= profile.length ? $('from-m') : $('to-m');
    target.focus();
    target.select();
  };
  $('graph').addEventListener('keydown', e => {
    if (!selection || e.defaultPrevented) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      reset();
    } else if (e.key === 'Enter' && e.target === $('chart')) {
      e.preventDefault();
      moveBoundary(cursor());
    }
  });
  return { render, moveBoundary };
}
