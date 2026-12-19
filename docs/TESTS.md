# Overenie Kóty · Verification

Kontrola z 12. decembra 2026 prebehla na lokálnom serveri s priloženými dátami. Testovacie GPX obsahovali výlučne vytvorené údaje. Kontrola sa týka tejto verzie projektu. Vlastnosti iného hostingu alebo tlačiarne sa môžu líšiť.

## Reproduce the checks

Use Node.js 24+ with a modern Chromium browser. Development dependencies are pinned by `package-lock.json`. The browser tests use the installed Microsoft Edge by default. They start their own loopback server and keep downloads in the testing session.

```sh
npm ci --ignore-scripts
npm test
npm run test:browser
```

For Playwright Chromium, install that browser and set `CHANNEL=chromium`. To exercise a separate static installation, set `QA_BASE` to the direct app directory URL with its trailing slash. The script adds the language parameter. A portfolio page wrapping the app has a different DOM. In PowerShell, an example using a second running local server is

```powershell
$env:CHANNEL = 'msedge'
$env:QA_BASE = 'http://127.0.0.1:4205/'
npm run test:browser
```

The geometry cross-check uses Python 3.12+, Node and the numerical packages below. It runs offline using PROJ’s local coordinate data.

```sh
python -m pip install -r tools/requirements.txt
python tools/registration.py
python tools/registration.py --coefficients
```

For optional source verification, the next command reads selected ranges from the original Geoportál archive. It validates both the Float32 raster and the distributed bytes. `--write` explicitly requests creation or refresh of the binary after validation. The app and ordinary tests use the bundled file.

```sh
python tools/bake.py
```

## Local results

The verification environment used Node.js 24.22.3, Playwright 1.62.1, Microsoft Edge 159.0.4402.55, axe-core 4.14.1 and Khronos glTF Validator 2.0.0-dev.3.10. Numerical references used Python 3.12, NumPy 2.5.5, pyproj 3.8.0 and PROJ 9.8.1.

| Check | Result |
| --- | --- |
| [Node tests](../tests/terrain.test.mjs) | 15 passed. Grid integrity, interpolation, coordinates, distances, profile reversals, invalid data, contour saddles, raster coverage, camera transforms, meshes and HTTP serving. |
| [Browser tests](../tests/browser.mjs) | 11 scenarios passed. No uncaught page errors. |
| Accessibility | 14 automated axe checks with WCAG A/AA tags through 2.2 reported no violations in the tested states. Keyboard drawing, undo, profile traversal and modal behaviour were also exercised. Automated checks cannot certify full conformance or screen-reader behaviour. |
| Responsive layout | 13 viewport widths from 288 through 1,440 CSS pixels. A same-origin iframe at 288 pixels verified height reporting and visible modal positioning. A touch context exercised drawing and zoom at device scale factor 2. |
| GPX privacy | File input and drag/drop completed with zero HTTP requests during the monitored interactions. Local storage, session storage and IndexedDB remained empty. Names and timestamps did not enter CSV. GLB bytes matched before and after import. |
| Failed imports | 13 invalid inputs retained the preceding profile. Cases included malformed XML, document declarations, active markup, invalid coordinates, invalid or missing elevations and size limits. A multi-segment file with an unusable first segment selected the next usable one. |
| Printing | One A4 page each for a local section, an external GPX and the mobile layout. Checked visually in a PDF render. After printing or temporarily hiding the workspace, map coverage returned correctly. |
| Model export | All three binary glTF variants passed [Khronos glTF Validator](https://github.com/KhronosGroup/glTF-Validator) with zero errors and zero warnings. Independent checks covered index counts, winding, meter offsets and sampled normal lengths. |
| Source extraction | 104 verified TIFF tiles. The extracted bytes matched the distributed SHA-256 recorded in [METHOD.md](METHOD.md). |
| Example file | [example.gpx](example.gpx) passed a separate schema check against the [GPX 1.1 XSD](https://www.topografix.com/GPX/1/1/gpx.xsd). Its four generated points produce a 3.86 km model-based profile in the browser. |

The browser tests include English and Slovak rendering, chart and map synchronization, layer and survey-point probing, zoom and pan, dragging and inserting vertices, keyboard-only creation, source selection, recorded and model heights, profile and GLB downloads, and a deliberately corrupted terrain response. The screenshots in this repository were captured from the running application.

## Interval release check · 18 December 2026

The same local commands under Node 24.22.3 and Edge 159.0.4402.55 passed 18 unit and service tests and 13 browser scenarios. This run checked the bundled raster digest, all three GLBs with the Khronos validator and the new interval calculations. The source archive was not downloaded again.

- A separate enumeration of both sets of breakpoints for five widths matched the linear scan. For the first section at 1,000 m, the largest rise is +710.775 m and the largest drop is −629.631 m. Reversal exchanges them. These are numerical regression checks only.
- Edge checked 1,000 m of selected CSV with the exact two station columns, the A4 page count at 288, 390 and desktop widths, invalid input recovery, a decimal comma, restoring an interval after editing, and keyboard focus. The visible marker survives changes between recorded and model heights.
- The [synthetic example](porovnanie.gpx) matched four points and yielded +4.0 m median difference. Opening a GPX does not automatically project it over the 3D model. Enabling that preview still produced byte-identical GLB downloads at the same spacing.
- The 18 automated axe checks in the browser suite reported no violations. Additional local runs inspected the map, interval, GPX comparison and 3D controls in Slovak and English, including 288 and 375 px layouts. These checks cover selected interactions and do not certify accessibility or field accuracy.

## Independent numerical comparison

[registration.py](../tools/registration.py) compares JavaScript coordinates to PROJ at **3,645** locations in both directions. A separate dense evaluation of the fitted polynomial differed from the chosen transform model by about 0.0000012 m at most. This measures the numerical fit only. The operation itself reports an accuracy of 1 m. The crop has an approximately 8 m sample interval. The local terrain survey, raster overview and heights introduce separate uncertainties.

Four spherical distance comparisons covered ordinary, antimeridian and near-polar cases. NumPy reconstructed all three profiles and checked each sampled height and grade. It also checked the following totals in metres.

| Section | Samples | Horizontal | Surface | Ascent | Descent |
| --- | ---: | ---: | ---: | ---: | ---: |
| Kriváň – Gerlachovský štít | 1,617 | 12,898.774 | 14,716.136 | 3,041.753 | 2,881.453 |
| Štrbské pleso – Predné Solisko | 476 | 3,790.878 | 3,937.782 | 795.604 | 20.404 |
| Popradské pleso – Batizovské pleso | 485 | 3,861.463 | 4,385.430 | 1,059.281 | 676.681 |

These figures are regression references for the chosen samples. Treat them as computational results, without inferring centimetre or millimetre field accuracy.
