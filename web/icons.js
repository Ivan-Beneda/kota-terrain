const paths = {
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 4.5 2.6C12 12.5 12 13 12 14 M12 17v.2',
  open: 'M3 9V5h7l3 3h7v3 M3 9v10h16l3-7H6L3 19',
  print: 'M6 9V3h12v6 M6 17H3V9h18v8h-3 M6 14h12v7H6z M17.5 11.5h.2',
  csv: 'M6 2h8l5 5v15H6z M14 2v5h5 M9 11h7 M9 15h7 M12 11v7',
  cube: 'M12 2 22 7.5v10L12 23 2 17.5v-10z M2 7.5 12 13l10-5.5 M12 13v10',
  new: 'M2 19h6l6-14h8 M13 16h8 M17 12v8 M4 17v4 M20 3v4',
  pencil: 'M3 21l5-1L21 7l-4-4L4 16z M14 6l4 4 M4 16l4 4',
  arrow: 'M9 10V4L3 10h17 M15 14v6l6-6H4',
  plus: 'M4 12h16 M12 4v16',
  minus: 'M4 12h16',
  fit: 'M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6 M9 12h6 M12 9v6',
  x: 'M5 5l14 14 M5 19 19 5',
  up: 'M3 19 10 12l3 3 8-10 M14 5h7v7',
  down: 'M3 5 10 12l3-3 8 10 M14 19h7v-7',
  rise: 'M4 16l8-10 8 10',
  fall: 'M4 7l8 10 8-10',
  undo: 'M9 5 3 11l6 6 M3 11h11a6 6 0 0 1 6 6v2',
  trash: 'M3.5 6h17 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7',
  done: 'M3 12l6 6L21 5',
  download: 'M4 16v5h16v-5 M12 3v13 M6 10l6 6 6-6',
  prev: 'M16 5l-8 7 8 7',
  next: 'M8 5l8 7-8 7',
  profile: 'M3 4v16h18 M3 16l6-9 4 6 3-3 5 6',
  slope: 'M3 19h18V5L3 19z M10 19a8 8 0 0 0-1.6-4.8',
  peaks: 'M2 18l7-12 4 7 3-5 6 10H2z M6 11l3 1 2-2',
  focus: 'M2 12h4 M18 12h4 M12 2v4 M12 18v4 M19 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0 M12 12h.2',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3 M12 14v3',
};
export function icon(name) {
  return `<svg class="icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`;
}
export function attachIcons(scope = document) {
  for (const el of scope.querySelectorAll('[data-icon]'))
    el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));
}
