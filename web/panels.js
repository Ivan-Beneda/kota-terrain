import { t, num, distance } from './lang.js';
import { geometry, asGLB } from './mesh.js';
import { preview, sectionInk } from './preview.js';
import { camera, paintMap } from './map.js';
import { paintChart } from './chart.js';
import { profileCSV, at } from './profile.js';
import { icon } from './icons.js';

const dialog = document.getElementById('dialog');
const copyright = () => `DMR 5.0 © ÚGKK SR · ${t('Názvy', 'Names')} © GKÚ Bratislava · CC BY 4.0`;

export function download(body, type, name) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(new Blob([body], { type }));
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function help() {
  return `
 <details id="tile-help">
 <summary>${t('Výrez do 3D scény', 'A tile for a 3D scene')}</summary>
 <p>${t('Na mape vyberte miesto alebo posuňte rám šípkami. Stĺpec a riadok sú indexy severozápadnej vzorky od nuly. Susedné výrezy majú spoločnú hranu. Mimo dát nemožno presunúť celý výrez.', 'Pick a place on the map or move the frame with the arrow keys. Column and row are zero-based indices of the north-west sample. Adjacent tiles share one edge. The full tile must fit inside the data.')}</p>
 <p>${t('Na modeli menia šípky pohľad. Shift a šípky posúvajú vlajku po vzorkách. Home obnoví pohľad, End ukáže pôdorys. Page Up a Page Down vyberú najvyšší a najnižší bod. Prerušovaný krúžok označuje bod skrytý za terénom.', 'On the model, arrows turn the view. Shift and arrows move the flag between samples. Home resets the view and End shows a plan view. Page Up and Page Down select the highest and lowest samples. A dashed circle marks a point behind the terrain.')}</p>
 <p>${t('Sklon je uhol svahu, meria sa v stupňoch. Na porovnanie si pripnite výrez a vyberte druhé miesto. Rozdiel vyjadruje zmenu podielu vzoriek pod zvolenou hranicou v percentuálnych bodoch. Podiel vzoriek nevyjadruje využiteľnú plochu.', 'Slope is the surface angle in degrees. Pin a tile and pick another area. The difference is the change in the share of samples below the chosen threshold, in percentage points. Sample share is not usable area.')}</p>
 <p>${t('V časti Export terénu vyberte nástroj a rozlíšenie. ZIP obsahuje mapu výšok pre engine, dve vrstvy GeoTIFF a návod na import. Samostatný GLB obsahuje povrch vo farbách podľa výšky. Tiene, podstavec, vlajka a vrstevnice sú len v náhľade. Súkromný GPX sa do výrezu neprenáša.', 'Choose the engine and dimensions under Terrain export. The ZIP includes the engine heightmap, two GeoTIFF layers and an import guide. The separate GLB contains the surface coloured by height. Shadows, the pedestal, flag and contours appear only in the preview. Tiles never use private GPX files.')}</p>
 </details>
 <section>
 <h3>${t('Ako preskúmať rez', 'Explore the section')}</h3>
 <p>${t('Prejdite po oranžovej čiare alebo grafe. Poloha, výška a sklon sa menia spolu. Tlačidlá s minimom a maximom vyberú krajné výšky. Voľne nad reliéfom ukážete výšku pod kurzorom. Mapu po priblížení presuňte ťahaním.', 'Move along the orange line or the chart. The marker, height and grade update together. Use the minimum and maximum buttons to jump to the extremes. Hover over the relief to probe a height. Drag the map to pan after zooming.')}</p>
 <p>${t('Zmerať úsek vyberie okolie kurzora. Zadajte hranice v metroch od A, kliknite na bližší okraj v grafe alebo potiahnite cez graf. Enter pri ovládaní šípkami posunie bližší okraj. Escape vráti celý rez. Výber je modrý na mape aj v grafe.', 'Measure interval selects an area around the cursor. Enter distances in metres from A, click the chart to move the nearer boundary, or drag across it. With arrow keys, use Enter to adjust the nearer boundary. Escape restores the full section. The interval is blue on the map and chart.')}</p>
 <p>${t('Najväčší nárast a pokles hľadajú na celom reze najväčší rozdiel koncových výšok na zvolenej vzdialenosti. Prevýšenie je výška na konci mínus výška na začiatku. Priemerný sklon ho delí vodorovnou dĺžkou. Stúpanie a klesanie v tabuľke počítajú aj malé zmeny medzi týmito bodmi.', 'Largest rise and drop search the full section for the largest endpoint differences over the chosen distance. Net change is end elevation minus start elevation. Average grade divides that difference by the horizontal span. The ascent and descent totals include the ups and downs in between.')}</p>
 <p>${t('Nový rez vytvoríte aspoň dvoma bodmi. Kliknutím na úsečku vložíte bod. Potiahnutím ho premiestnite. Pri úprave záznamu sa výšky odvodia z terénu. Ukážkové rezy spájajú body priamkami aj cez neschodné svahy. Neslúžia na navigáciu ani geodetické meranie.', 'Draw a new section using at least two points. Select a line to insert a vertex, then drag to move it. Editing a recording resamples the terrain. Examples connect points across slopes by straight lines, even where passage is impossible. Do not use for navigation or surveying.')}</p>
 </section>
 <details>
 <summary>${t('Klávesnica', 'Keyboard')}</summary>
 <p>${t('V grafe posúvajú šípky značku, Shift zväčší krok a Home či End prejde na koniec. Na priblíženej mape šípky posúvajú pohľad. Klávesy + a − menia mierku, 0 obnoví celý výrez.', 'On the chart use arrows to move, Shift for larger steps and Home or End to jump. On a zoomed map arrows pan the view. Use + or − to zoom and 0 to reset.')}</p>
 <p>${t('Pri kreslení presuňte krížik šípkami a bod vložte cez Enter. Tlačidlami pri čísle bodu vyberte vrchol. Medzerníkom na mape premiestnite vybraný bod na krížik. Delete odoberie bod, Ctrl+Z vráti zmenu a Escape zruší úpravy.', 'While drawing, move the crosshair with arrow keys and press Enter to add. The buttons next to the vertex number select a point. Press Space on the map to move the selection to the crosshair. Delete removes a point, Ctrl+Z undoes a change and Escape cancels the edit.')}</p>
 </details>
 <details>
 <summary>${t('Súkromný súbor GPX', 'Private GPX file')}</summary>
 <p>${t('Otvorte alebo presuňte jeden GPX 1.0 alebo 1.1 v UTF-8. Limit je 6 MiB, 40 000 bodov a 512 použiteľných úsekov. Záznamy a plánované trasy zobrazujeme oddelene. Samostatné miesta nestačia. Pri výpočte nad 120 000 vzoriek vyberte kratší úsek.', 'Open or drop a UTF-8 GPX 1.0 or 1.1 file. Limits are 6 MiB, 40,000 points and 512 usable sections. Tracks and routes remain separate. Standalone waypoints do not form a profile. Choose a shorter section if sampling exceeds 120,000 points.')}</p>
 <p>${t('Súradnice a výšky ostanú v pamäti tejto stránky. Názvy a časy sa nepoužijú. Obnovením stránky zahodíte úpravy aj súbor. CSV obsahuje súradnice a tlač zachytí tvar trasy. Model GLB obsahuje vždy iba verejný výrez Tatier.', 'Coordinates and heights stay in this page’s memory. Names and times are ignored. Reloading clears your work and the file. CSV contains coordinates, and print includes the shape of the track. GLB always contains only the public Tatra terrain.')}</p>
 <p>${t('Ak celý úsek neleží vo výreze, musí mať každý bod výšku ele. Pôdorys na mriežke je len približný. Vzdialenosti sa počítajú na guli. Výškový systém súboru nepoznáme.', 'Outside the crop, every point in the segment must have an ele value. The grid view shows an approximate shape. Distances use a spherical model. The file’s elevation datum is unknown.')}</p>
 </details>
 <details id="method">
 <summary>${t('Dáta, presnosť a výpočet', 'Data, precision and method')}</summary>
 <p>${t('Výrez je odvodený z prehľadu DMR 5.0 prvého cyklu laserového skenovania Slovenska (2017 – 2023). Rozstup približne 8 m, výška v metroch Bpv zaokrúhlená na decimetre. Odčítaná výška nemusí zodpovedať kóte vrcholu.', 'Cropped from the DMR 5.0 overview of Slovakia’s first laser survey cycle (2017–2023). Spacing is about 8 m. Elevations use Bpv metres rounded to decimetres. Samples can differ from surveyed summit elevations.')}</p>
 <p>${t('Vodorovné dĺžky v modeli meria rovina S-JTSK [JTSK03] / Krovak East North (EPSG:8353). Prevod na WGS 84 používa lokálnu polynomiálnu aproximáciu. Výšky modelu sa bilineárne odčítajú najviac po 8 m. Záznam GPX používa len pôvodné výškové body.', 'Model distances use the S-JTSK [JTSK03] / Krovak East North plane (EPSG:8353). A local polynomial approximates the WGS 84 transform. Terrain sampling uses bilinear interpolation at intervals up to 8 m. Recorded GPX profiles use their original elevation points.')}</p>
 <p>${t('Dĺžka po povrchu sčítava priestorové úsečky. Stúpanie a klesanie sú súčty kladných a záporných výškových rozdielov bez filtrovania. Šum ich môže zväčšiť. Pozdĺžny sklon v % používa okolie ±25 m, pri okrajoch kratšie. Farbami na mape sklonu sa znázorňuje sklon plochy v stupňoch.', 'Surface length sums straight 3D segments. Ascent and descent sum positive and negative height changes without filtering. Noise can inflate both. Grade in % uses a ±25 m window, shortened at either end. The slope map shows terrain inclination in degrees.')}</p>
 <p>${t('Tienenie simuluje svetlo zo severozápadu. Hrubšie vrstevnice sú po 500 m. Plesá sú naznačené podľa rovinatosti v blízkosti názvu. Šípka ukazuje približný geografický sever.', 'Shading simulates light from the northwest. Major contours are 500 m apart. Lakes are sketched from flat terrain near their labels. The arrow shows approximate true north.')}</p>
 <p>${copyright()}<br>
 <a href="https://www.skgeodesy.sk/geoportal/zbgis/lls/poskytovanie/" target="_blank" rel="noreferrer">${t('Laserové skenovanie', 'Laser survey')}</a> ·
 <a href="https://www.skgeodesy.sk/geoportal-en/inspire/download-services/" target="_blank" rel="noreferrer">INSPIRE GN</a> ·
 <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a></p>
 <p>${t('Nezávislý nástroj Kóta. Zdrojové údaje overené 12. 12. 2026. Úpravy zahŕňajú výrez, prevzorkovanie, farby, názvy, výpočet vrstevníc, profil a sieť terénu. Pri publikovaní zachovajte pôvod a licenciu.', 'Kóta is independent. Sources checked 12 December 2026. Changes include cropping, sampling, colours, selected labels, contours, profiles and terrain mesh. Retain the source and licence when publishing.')}</p>
 </details>`;
}

function modelContent(overlay) {
  return `<canvas id="preview" width="1040" height="528" role="img" aria-label="${t('Priestorový náhľad Tatier', '3D preview of the Tatras')}"></canvas>
 <div class="mesh-tools">
 <label><input id="model-path" type="checkbox" ${overlay.visible ? 'checked' : ''}>
 ${overlay.selection ? t('Rez a meraný úsek', 'Section and interval') : t('Rez na povrchu', 'Section on surface')}</label>
 <div>
 <button id="model-top">${t('Zhora', 'Top view')}</button>
 <button id="model-reset">${t('Pôvodný pohľad', 'Reset view')}</button>
 </div>
 </div>
 <div class="angles">
 <label>${t('Otočenie', 'Yaw')} <input id="yaw" type="range" min="-180" max="180" value="21"><span id="yaw-angle" aria-hidden="true"></span></label>
 <label>${t('Náklon', 'Tilt')} <input id="tilt" type="range" min="10" max="90" value="36"><span id="tilt-angle" aria-hidden="true"></span></label>
 </div>
 <div class="resolution">
 <label for="resolution">${t('Rozstup siete', 'Grid spacing')}</label>
 <select id="resolution"><option value="8">≈ 64 m</option><option value="4" selected>≈ 32 m</option><option value="2">≈ 16 m</option></select>
 <span id="counts" role="status"></span>
 </div>
 <p>${t('Čiara sleduje povrch siete. Časti za hrebeňom vidno zhora. GLB obsahuje celý výrez Tatier bez trasy. X smeruje na východ, Z na juh, Y nahor od 900 m Bpv. Jednotka je meter.', 'The line follows the mesh surface. Use Top view to see behind ridges. GLB contains the entire Tatra crop without your track. X points east, Z south and Y up from 900 m Bpv. Units are metres.')}</p>
 <div class="save-row">
  <small>DMR 5.0 © ÚGKK SR · CC BY 4.0</small>
  <button id="save-model" class="primary">${icon('download')}${t('Stiahnuť GLB', 'Download GLB')}</button>
 </div>`;
}

function connectModel(grid, overlay) {
  const yaw = dialog.querySelector('#yaw'),
    tilt = dialog.querySelector('#tilt');
  const canvas = dialog.querySelector('#preview'),
    step = dialog.querySelector('#resolution');
  let queued, mesh, ink;
  const painted = dialog.querySelector('#model-path');
  function draw() {
    queued = 0;
    if (!dialog.open || !canvas.isConnected) return;
    dialog.querySelector('#yaw-angle').textContent = yaw.value + '°';
    dialog.querySelector('#tilt-angle').textContent = tilt.value + '°';
    yaw.setAttribute('aria-valuetext', yaw.value + '°');
    tilt.setAttribute('aria-valuetext', tilt.value + '°');
    if (painted.checked && !ink) ink = sectionInk(overlay);
    preview(canvas, mesh, Number(yaw.value), Number(tilt.value), painted.checked ? ink : null);
  }
  function schedule() {
    if (!queued) queued = requestAnimationFrame(draw);
  }
  function prepare() {
    mesh = geometry(grid, Number(step.value));
    dialog.querySelector('#counts').textContent =
      num(mesh.indices.length / 3) + t(' trojuholníkov', ' triangles');
    schedule();
  }
  canvas.title = t('Ťahaním otočíte model', 'Drag to orbit');
  let drag;
  canvas.onpointerdown = (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, a: Number(yaw.value), t: Number(tilt.value) };
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    yaw.value = String(((((drag.a + (e.clientX - drag.x) * 0.58 + 540) % 360) + 360) % 360) - 180);
    tilt.value = String(drag.t + (e.clientY - drag.y) * 0.31);
    schedule();
  };
  canvas.onlostpointercapture = () => (drag = null);
  yaw.oninput = tilt.oninput = painted.onchange = schedule;
  for (const [id, a, t] of [['model-top', 0, 90], ['model-reset', 21, 36]]) {
    dialog.querySelector('#' + id).onclick = () => {
      yaw.value = a;
      tilt.value = t;
      schedule();
    };
  }
  step.onchange = prepare;
  dialog.querySelector('#save-model').onclick = () => {
    download(asGLB(mesh), 'model/gltf-binary', 'kota-tatry-' + mesh.step * 8 + 'm.glb');
  };
  prepare();
}

// Adapt a native dialog to the visible portion of a same-origin frame.
function align(reveal = false) {
  const frame = window.frameElement;
  if (!frame || !dialog.open) return;
  const viewport = window.parent.innerHeight;
  let bounds = frame.getBoundingClientRect();
  const target = Math.min(viewport - 30, innerHeight - 30, dialog.scrollHeight);
  if (reveal) {
    const above = Math.max(0, bounds.top + target + 16 - viewport);
    const below = Math.max(0, target + 16 - bounds.bottom);
    if (above || below) {
      window.parent.scrollBy({ top: above - below, behavior: 'instant' });
      bounds = frame.getBoundingClientRect();
    }
  }
  const first = Math.max(0, -bounds.top),
    last = Math.min(innerHeight, viewport - bounds.top);
  const room = Math.max(145, last - first - 24);
  dialog.style.maxHeight = Math.min(innerHeight - 24, room) + 'px';
  dialog.style.margin = '0 auto';
  dialog.style.inset =
    Math.max(8, Math.min(innerHeight - dialog.offsetHeight - 8, (first + last - dialog.offsetHeight) / 2)) +
    'px 0 auto';
}
if (window.frameElement) {
  for (const event of ['scroll', 'resize'])
    window.parent.addEventListener(event, () => align(), { passive: true });
}
dialog.addEventListener('close', () => { if (!dialog.open) dialog.replaceChildren(); });
function show(title, contents, kind) {
  dialog.className = kind;
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${title}</h2><button id="close" autofocus aria-label="${t('Zavrieť', 'Close')}">${icon('x')}</button></div><div class="dialog-body">${contents}</div>`;
  dialog.querySelector('#close').onclick = () => dialog.close();
  dialog.showModal();
  dialog.scrollTop = 0;
  align(true);
}
export function openPanel(kind, grid, overlay) {
  if (kind === 'model') {
    show(t('Model Tatier', 'Tatra model'), modelContent(overlay), 'model');
    connectModel(grid, overlay);
  } else {
    show(t('Ako pracovať s Kótou', 'Using Kóta'), help(), 'help');
    for (const detail of dialog.querySelectorAll('details')) detail.ontoggle = () => align();
    if (kind === 'help' && !document.getElementById('tile-workspace').hidden) {
      dialog.querySelector('#tile-help').open = true;
      align(true);
    }
    if (kind === 'sources') {
      const method = dialog.querySelector('#method');
      method.open = true;
      align(true);
      dialog.scrollTop = method.offsetTop - dialog.querySelector('.dialog-head').offsetHeight;
    }
  }
}
export function comparePanel(comparison, selected, jump) {
  const { pairs, median, largest } = comparison;
  const signed = n => (n >= 0.05 ? '+' : '') + num(Math.abs(n) < 0.05 ? 0 : n, 1) + ' m';
  const rows = [...pairs].sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 6);
  const scope = selected ? distance(selected.from) + ' → ' + distance(selected.to) : t('Celý rez', 'Full section');
  show(
    t('Výšky GPX a DMR', 'GPX and DEM heights'),
    `
 <p>${scope} · ${t('Spoločné body', 'Matched points')} <b>${num(pairs.length)}</b></p>
 <p class="difference-summary">${t('Medián rozdielu', 'Median difference')} <strong>${signed(median)}</strong></p>
 <p>${t('Od každej zaznamenanej výšky GPX odčítame výšku modelu DMR 5.0 na tom istom mieste. Kladné číslo znamená vyšší údaj v zázname.', 'We subtract the DMR 5.0 terrain height at each recorded point from its GPX height. A positive value means the recording is higher.')}</p>
 <h3>${t('Najväčšie rozdiely', 'Largest differences')}</h3>
 <p>${t('Vyberte vzdialenosť od A a nájdite bod v profile.', 'Choose a distance from A to locate the point on the profile.')}</p>
 <table class="differences">
   <thead><tr><th scope="col">${t('Od A', 'From A')}</th><th scope="col">GPX</th><th scope="col">${t('DMR', 'DEM')}</th><th scope="col">${t('Rozdiel', 'Difference')}</th></tr></thead>
   <tbody>${rows.map((p, i) => {
     const fraction = Math.abs(p.diff) / (Math.abs(largest.diff) || 1);
     return '<tr><th scope="row"><button class="text-btn" data-pair="' + i + '">' + distance(p.d) +
       '</button></th><td>' + num(p.gpx, 1) + ' m</td><td>' + num(p.dem, 1) +
       ' m</td><td>' + signed(p.diff) +
       '<svg viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><path stroke="#bccbc4" d="M0 3H100 M50 0V6"/>' +
       '<path stroke="' + (p.diff < 0 ? '#943117' : '#09526b') +
       '" stroke-width="4" d="M50 3h' + (Math.sign(p.diff) * fraction * 50) +
       '"/></svg></td></tr>';
   }).join('')}</tbody>
 </table>
 <p>${t('Model používa Bpv a rozstup približne 8 m. Výškový systém súboru nepoznáme. Rozdiel môže súvisieť aj s posunom polohy na strmom svahu alebo s výškou snímača. Podľa týchto čísel nemožno určiť presnosť zariadenia.', 'The model uses Bpv heights and approximately 8 m spacing. The GPX vertical datum is unknown. A position offset on a steep slope or the height of the sensor can also contribute. These numbers cannot establish device accuracy.')}</p>
 <p>${copyright()}</p>`,
    'comparison'
  );
  for (const button of dialog.querySelectorAll('[data-pair]')) {
    button.onclick = () => {
      const row = rows[Number(button.dataset.pair)];
      dialog.close();
      jump(row.d);
    };
  }
}

export function csvPanel(profile) {
  const text =
    profile.source === 'dem'
      ? t('Výšky Bpv · DMR 5.0 © ÚGKK SR · CC BY 4.0', 'Bpv heights · DMR 5.0 © ÚGKK SR · CC BY 4.0')
      : t(
          'Výšky pochádzajú zo súboru GPX. Výškový systém nie je známy.',
          'Heights come from your GPX file. Their vertical datum is unknown.'
        );
  show(
    t('Export profilu', 'Export profile'),
    `
 <p>${t('Počet vzoriek', 'Samples')} · ${num(profile.samples.length)} · UTF-8 · CSV</p>
 ${profile.from != null ? '<p><b>' + distance(profile.from) + ' → ' + distance(profile.to) + '</b> · ' + t('Len vybraný úsek. Prvý stĺpec meria od A, interval_distance_m od začiatku výberu.', 'Selected interval only. The first column measures from A, interval_distance_m from the start of the selection.') + '</p>' : ''}
 <p>${t('Súbor obsahuje súradnice WGS 84, vzdialenosti, výšky a pozdĺžny sklon. Pri zdieľaní môže odhaliť vašu polohu.', 'The file contains WGS 84 coordinates, distances, heights and grade. Sharing it could disclose your location.')}</p>
 <p>${text}</p>
 <button id="save-csv" class="primary">${icon('download')}${t('Stiahnuť CSV', 'Download CSV')}</button>`,
    'csv'
  );
  dialog.querySelector('#save-csv').onclick = () => {
    download(profileCSV(profile), 'text/csv;charset=UTF-8', profile.from != null ? 'kota-interval.csv' : 'kota-profile.csv');
    dialog.close();
  };
}

export function printCard(options, profile, title) {
  const output = document.getElementById('paper');
  if (!profile) {
    output.textContent = t('Na tlač dokončite rez.', 'Finish the section before printing.');
    return;
  }
  const section = profile;
  const selected = options.interval;
  if (selected) profile = selected;
  const source =
    profile.source === 'dem'
      ? 'DMR 5.0 · Bpv · ≈8 m'
      : t('GPX · výškový systém neznámy', 'GPX · unknown vertical datum');
  const values = [
    [t('Pôdorysná dĺžka', 'Horizontal'), distance(profile.length)],
    [
      profile.source === 'dem' ? t('Po povrchu', 'Surface') : t('Po profile', '3D profile'),
      distance(profile.surface),
    ],
    [t('Stúpanie', 'Ascent'), num(profile.gain) + ' m'],
    [t('Klesanie', 'Descent'), num(profile.loss) + ' m'],
    [t('Minimum', 'Minimum'), num(profile.low.z) + ' m'],
    [t('Maximum', 'Maximum'), num(profile.high.z) + ' m'],
  ];
  const points = [0, 0.25, 0.5, 0.75, 1].map((f) => at(section, (selected?.from ?? 0) + f * profile.length));
  const subtitle = selected
    ? t('Úsek od A', 'Interval from A') + ' · ' + num(profile.from, 2) + ' → ' + num(profile.to, 2) +
      ' m · Δ ' + num(profile.net, 1) + ' m · ' + t('priem. sklon ', 'avg. grade ') + num(profile.grade, 1) + ' %'
    : '';
  const row = (heading, render) =>
    `<tr><th scope="row">${heading}</th>${points.map((p) => `<td>${render(p)}</td>`).join('')}</tr>`;
  const layer = options.mode === 'slope' ? t('Sklon svahu 0 – 75°+', 'Slope 0–75°+') : t('Reliéf', 'Relief');
  const mapLabel = options.local
    ? layer + (options.iso ? t(' · vrstevnice 100 m', ' · 100 m contours') : '')
    : t('Orientačný pôdorys GPX', 'Approximate GPX plan view');
  output.innerHTML = `<div class="paper-head"><h2>Kóta · ${title}</h2><b>${source}</b></div>
 <canvas id="p-map"></canvas>
 <div class="paper-head"><span>${mapLabel}</span><span>${options.local ? 'EPSG:8353 · Vysoké Tatry' : t('Vzdialenosti po guli', 'Spherical distances')}</span></div>
 ${selected ? '<b class="paper-range">' + subtitle + '</b>' : ''}
 <dl>${values.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
 <canvas id="p-chart"></canvas>
 <table>
 <thead><tr><th>${t('Poloha na reze', 'Section point')}</th><th>${selected ? '0 %' : 'A'}</th><th>25 %</th><th>50 %</th><th>75 %</th><th>${selected ? '100 %' : 'B'}</th></tr></thead>
 <tbody>
 ${row(t('Od A', 'From A'), (p) => distance(p.d))}
 ${row(t('Výška', 'Height'), (p) => num(p.z, 1) + ' m')}
 ${row(t('Sklon', 'Grade'), (p) => num(Math.abs(p.grade) < 0.05 ? 0 : p.grade, 1) + ' %')}
 </tbody>
 </table>
 <p>${t('Terénny rez od A po B. Neslúži na navigáciu ani geodetické meranie.', 'Cross section A to B. Do not use for navigation or surveying.')}</p>
 ${options.local ? `<p>${copyright()} · https://creativecommons.org/licenses/by/4.0/<br>${t('Výrez, farby a výpočet profilu', 'Cropping, colours and profile')} © Kóta · https://www.skgeodesy.sk/geoportal/zbgis/lls/poskytovanie/</p>` : ''}
 <div class="notes">${t('Poznámky', 'Notes')}</div>`;
  paintMap(
    output.querySelector('#p-map'),
    { ...options, view: camera(options.local, options.path), editing: false },
    { w: 874, h: 532, ratio: 2 }
  );
  paintChart(output.querySelector('#p-chart'), section, { w: 860, h: 173, ratio: 2 }, selected);
}
