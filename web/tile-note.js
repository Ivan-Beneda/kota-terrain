import { dx, dy, east, north } from './terrain.js';
import { bands, point } from './tile.js';
import { t } from './lang.js';

const f = (v) => v.toFixed(6);

export function importNote(tile, credit) {
  const {
    x,
    y,
    n,
    nw,
    se,
    width,
    length,
    originX,
    originZ,
    centreX,
    centreZ,
    unrealScaleZ,
    unrealLocationZ,
    unityHeight,
    unityLocationY,
  } = tile;
  const unreal = tile.engine === 'unreal';
  const lines = [
    'Kóta · Vysoké Tatry · ' + (unreal ? 'Unreal Engine Landscape' : 'Unity Terrain'),
    '',
    t('Stĺpec a riadok prvého bodu (od nuly)', 'First sample column and row (zero-based)') +
      '  ' +
      x +
      ', ' +
      y,
    t('Vzorky', 'Samples') +
      '  ' +
      n +
      ' × ' +
      n +
      ' · ' +
      (n - 1) +
      ' × ' +
      (n - 1) +
      ' ' +
      t('polí', 'quads'),
    t('Rozstup X a Y v m', 'Spacing X and Y in m') + '  ' + dx + ', ' + dy,
    t('Rozpätie medzi stredmi krajných vzoriek', 'Extent between outer sample centres') +
      '  ' +
      f(width) +
      ' × ' +
      f(length) +
      ' m',
    'S-JTSK [JTSK03] / Krovak East North (EPSG:8353) · m',
    'NW  E ' + f(nw.east) + '   N ' + f(nw.north),
    'SE  E ' + f(se.east) + '   N ' + f(se.north),
    'Baltic 1957 / Bpv (EPSG:8357)  ' + tile.min.toFixed(1) + ' – ' + tile.max.toFixed(1) + ' m',
    '',
    t(
      'Importujte bez zmeny rozlíšenia. Prvý riadok leží na severe.',
      'Import without resampling. The first row is north.'
    ),
    t(
      'Všetky výrezy majú rovnaký prevod. Kód q = výška v m Bpv × 20.',
      'Every tile uses q = elevation in m Bpv × 20.'
    ),
    t('Spoločný začiatok v m', 'Shared world origin in m') +
      '  E ' +
      f(east) +
      '   N ' +
      f(north) +
      '   900 m Bpv',
  ];
  if (unreal) {
    const k = (n - 1) / 126;
    lines.push(
      '16-bit grayscale PNG · Flip Y Axis off · +X ' +
        t('východ', 'east') +
        ', +Y ' +
        t('juh', 'south') +
        ', +Z ' +
        t('hore', 'up'),
      'Section size 63 × 63 · 2 × 2 sections per component · ' + k + ' × ' + k + ' components',
      'Scale X ' + f(dx * 100) + '   Y ' + f(dy * 100) + '   Z ' + unrealScaleZ,
      'Location Z ' +
        Math.round(unrealLocationZ) +
        ' cm · z [cm] = ' +
        Math.round(unrealLocationZ) +
        ' + (q − 32768) × ' +
        unrealScaleZ +
        ' / 128',
      t('Zarovnajte severozápadný vrchol v cm na', 'Align the north-west vertex in cm to') +
        '  X ' +
        f(originX * 100) +
        '   Y ' +
        f(originZ * 100),
      t('Pri pivote v strede použite', 'For a centre pivot use') +
        '  X ' +
        f(centreX * 100) +
        '   Y ' +
        f(centreZ * 100) +
        ' cm'
    );
  } else {
    lines.push(
      'Import Raw · 16-bit unsigned, Windows (little-endian), Flip Vertically off',
      '+X ' + t('východ', 'east') + ', +Z ' + t('juh', 'south') + ', +Y ' + t('hore', 'up'),
      'Terrain Size [m]   X ' + f(width) + '   Y ' + unityHeight + '   Z ' + f(length),
      'Position [m]   X ' + f(originX) + '   Y ' + unityLocationY + '   Z ' + f(originZ),
      'Import Raw  y [m] = q / 65536 × ' + unityHeight + ' − 900',
      t(
        'Pri vlastnom prevode q / 65535 zmeňte veľkosť Y na 3276.75 m.',
        'For a custom q / 65535 importer set the Y size to 3276.75 m.'
      )
    );
  }
  lines.push(
    '',
    t(
      'Pred spojením overte orientáciu a výšky rohov. Susedný výrez posuňte o',
      'Check orientation and corner heights before joining tiles. Move by'
    ) +
      ' ' +
      (n - 1) +
      ' ' +
      t('vzoriek. Hrana je spoločná.', 'samples for adjacent tiles. They share one edge.'),
    t(
      'Rohy v poradí kód q, výška Bpv, výška nad nulou scény',
      'Corners in code q, Bpv elevation, elevation above scene zero'
    ),
    ...[
      ['NW', 0],
      ['NE', n - 1],
      ['SW', n * (n - 1)],
      ['SE', n * n - 1],
    ].map(([label, index]) => {
      const v = point(tile, index);
      return (
        label +
        '   ' +
        tile.dm[index] * 2 +
        '   ' +
        v.height.toFixed(1) +
        ' m   ' +
        v.upM.toFixed(1) +
        ' m'
      );
    }),
    '',
    t(
      'Samostatný GLB má stred výrezu na X = Z = 0. Umiestnenie v m',
      'The separate GLB is centred at X = Z = 0. Place in m at'
    ) +
      '  X ' +
      f(centreX) +
      '   Y 0   Z ' +
      f(centreZ),
    t(
      'GLB používa osi X na východ, Y nahor a Z na juh.',
      'The GLB axes are X east, Y up, Z south.'
    ),
    t(
      'GeoTIFF obsahuje bodové vzorky Float32. Transformácia GDAL začína o pol kroku pred prvým bodom.',
      'GeoTIFF stores Float32 point samples. GDAL reports the outer corner half a step before the first point.'
    ),
    t(
      'Sklon podľa Horna 3 × 3 v stupňoch, bez krajného riadka a stĺpca na každej strane.',
      'Horn 3 × 3 slope in degrees, excluding one outside row and column on each side.'
    ),
    n - 2 + ' × ' + (n - 2) + ' · ' + t('priemer', 'mean') + ' ' + tile.mean.toFixed(3) + '°',
    ...bands.map(
      (start, i) => '[' + start + '°, ' + (bands[i + 1] ?? 90) + '°)   ' + tile.counts[i]
    ),
    '',
    t(
      'Podklad je prehľad DMR s krokom približne 8 m. Zaokrúhlenie na 0.1 m nevyjadruje presnosť merania.',
      'The DEM is an overview at roughly 8 m spacing. Rounding to 0.1 m is not survey accuracy.'
    ),
    t(
      'Na tvorbu scén a porovnanie modelov. Neslúži na navigáciu ani na posudzovanie stavieb.',
      'For scene design and model comparison. Unsuitable for navigation or construction decisions.'
    ),
    t(
      'Pri ďalšom použití priložte zdroj, licenciu a popis úprav.',
      'Retain the source, licence and description of changes when reusing the files.'
    ),
    credit,
    ''
  );
  return lines.join('\r\n');
}
