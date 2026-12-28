# Metóda, zdroje a licencie · Method, sources and licences

Overené 12. decembra 2026. **Kóta pracuje s približne osemmetrovým prehľadom DMR 5.0.** Výšky modelu sú v metroch Bpv. Číslice za desatinnou čiarkou slúžia na výpočet a porovnanie. Nevyjadrujú geodetickú presnosť. Dátum merania na konkrétnom svahu nepoznáme.

The browser needs only the public files in [web](../web/). Data preparation and independent numerical verification run separately in Python. Source links and tests were checked on 12 December 2026.

## Attribution and provenance

| Material | Source and permission | Use in Kóta |
| --- | --- | --- |
| DMR 5.0 © **ÚGKK SR** | [Distribution and required credit](https://www.skgeodesy.sk/geoportal/zbgis/lls/poskytovanie/) · [INSPIRE download and CC BY 4.0 listing](https://www.skgeodesy.sk/geoportal/inspire/udaje-stiahnutie/) · [National open data catalogue](https://data.slovensko.sk/datasety/cdfebbf0-d324-43fb-abc2-e04505b293f0) | Selected overview pixels, decimetre rounding, derivative hillshade, slope, isolines, profiles, print and GLB mesh. |
| Geographical names © **GKÚ Bratislava** | [INSPIRE GN download service and CC BY 4.0 listing](https://www.skgeodesy.sk/geoportal-en/inspire/download-services/) · [Public WFS query](https://inspirews.skgeodesy.sk/geoserver/gn/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=gn%3AGN.GeographicalNames&count=1200&bbox=19.97%2C49.10%2C20.15%2C49.18%2CEPSG%3A4326&srsName=EPSG%3A4326) | Eleven selected labels with geographic positions. Text placement and symbols are original. |
| IBM Plex Sans | [Fontsource variable package](https://fontsource.org/fonts/ibm-plex-sans) · [OFL 1.1](../web/ibm-plex-sans-OFL.txt) | Local Latin and Latin Extended WOFF2, font version 3.201. Copyright 2019 IBM Corp. |
| Source Serif 4 | [Fontsource variable package](https://fontsource.org/fonts/source-serif-4) · [OFL 1.1](../web/source-serif-4-OFL.txt) | Local Latin and Latin Extended WOFF2, font version 4.004. © 2014–2021 Adobe Systems Incorporated, reserved font name Source. |

The two geographic sources carry [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/). Those terms concern the data. Keep the relevant credit, original source, licence link and description of changes with republications. The program and any private files supplied by users are separate from that data licence. Font notices accompany the web files.

The [Slovak laser survey overview](https://www.skgeodesy.sk/geoportal/zbgis/lls/) and the national catalogue describe the first cycle as 2017–2023. The INSPIRE download table has a 2017–2022 elevation heading. Kóta uses the first-cycle date range for general context. It makes no claim about the acquisition date of individual cells.

## Preparing the raster

[tools/bake.py](../tools/bake.py) reads selected byte ranges of the [national DMR 5.0 archive, about 183 GiB](https://opendata.skgeodesy.sk/static/LLS/DMR5/DMR5_0_sjtsk03_bpv.zip). The original national product has a 1 m grid. Kóta extracts a coarser publisher-supplied overview from `dmr5_0/dmr5_jtsk03.tif.ovr`. The browser never downloads the national archive.

1. Check HTTP 206, the exact content range, archive length of 197,707,257,567 bytes and the pinned entity tag. Inspect the ZIP members, BigTIFF georeferencing, indexed tile offsets and byte counts.
2. Resume raw [DEFLATE](https://www.rfc-editor.org/rfc/rfc1951) at eight pinned stored blocks. Use their trailing bytes as history, keeping selected TIFF data beyond the first 32 KiB. Read 13 columns of 128 × 128 tiles across eight rows. The zlib decoder verifies each TIFF tile checksum.
3. Crop overview columns 30,144 through 31,616 and rows 6,500 through 7,396, inclusive. Verify the raw Float32 SHA-256. Round metres × 10 with NumPy and store signed, little-endian 16-bit integers. Verify the final SHA-256 and exact length.

No local copy of the complete archive is required. The source index is edition-specific. A changed archive or a server that ignores ranges makes the tool stop. Full rebuild instructions are in [TESTS.md](TESTS.md).

| Stored grid | Value |
| --- | --- |
| File | [terrain.bin](../web/terrain.bin) |
| Dimensions | 1,473 columns × 897 rows, row-major from the northwest |
| Size | 2,642,562 bytes |
| Sample range | 949.2 to 2,653.3 m Bpv |
| Horizontal reference | [S-JTSK [JTSK03] / Krovak East North, EPSG:8353](https://epsg.io/8353) |
| Northwest pixel centre | E −353260.9286926795 m, N −1184312.7319551003 m |
| Step | 7.999869668009307 m east per column, 7.999804946538825 m south per row |
| SHA-256 | `09cf726f9adaf6c174af106cf623e844f29a597ca384c24ec4c10bb2b072ae74` |

For an independent NumPy inspection, run this from the repository root.

```python
import numpy as np

h = np.fromfile("web/terrain.bin", dtype="<i2").reshape(897, 1473) / 10
print(h.shape, h.min(), h.max())
```

The origin refers to a cell centre. A GIS raster transform with the outer corner as its origin must shift half a sample west and half a sample north. [tools/registration.py](../tools/registration.py) independently verifies the browser math against a local PROJ transform. A third-order fit in normalized grid coordinates covers this sheet. Newton iteration recovers grid coordinates from WGS 84 longitude and latitude. The approximation is restricted to this crop. The selected PROJ operation reports 1 m accuracy, separate from the model’s sampling and survey uncertainties.

## Rendering and measurement

- [worker.js](../web/worker.js) fetches the local binary once on startup, checks its length and range, and checks its SHA-256 when Web Crypto is available. It transfers typed arrays to the UI after terrain processing.
- [raster.js](../web/raster.js) estimates surface derivatives with a 3 × 3 Horn operator and clamped edges. The slope layer uses the arctangent of the gradient magnitude in degrees. The relief palette combines elevation, a northwest light, a wider fill term and ridge contrast. [GDAL’s terrain methods](https://gdal.org/en/stable/programs/gdaldem.html) provide background on the operator.
- [Marching squares](https://scikit-image.org/docs/stable/api/skimage.measure.html#skimage.measure.find_contours) yields 100 m contours. Every fifth contour receives a heavier stroke. The mean cell height resolves saddle connectivity. The four lake symbols use flood fills of near-level pixels within ±0.4 m and 72 cells of their gazetteer seeds. Shorelines are schematic. The north arrow approximates geographic north at the sheet centre.
- [profile.js](../web/profile.js) samples each in-area DEM segment with bilinear interpolation at intervals no longer than 8 m. It retains each noncoincident vertex, never connects distinct GPX segments and samples recorded heights at their original vertices. Coincident consecutive GPX coordinates retain their first sample.
- Horizontal distance in the crop is the sum of planar steps. Surface length sums `hypot(horizontal_step, height_change)`. Ascent and descent sum the positive and negative changes separately. These values depend on sample density. There is no noise removal, so a noisy file can overstate both.
- At each sample the longitudinal grade uses the difference in interpolated height between 25 m behind and 25 m ahead, divided by the actual horizontal span and multiplied by 100. At endpoints the span shortens. Between samples the displayed cursor interpolates neighbouring values. Profile distance is horizontal throughout.
- An out-of-area GPX segment needs heights at all retained points. [gpx.js](../web/gpx.js) computes great-circle distance by the [haversine formula](https://www.movable-type.co.uk/scripts/latlong.html) on a sphere of radius 6,371,008.8 m. The plain grid view unwraps longitude and scales it by the cosine of mean latitude. It is an approximation, especially across large regions or near the poles. Recorded heights can use a different vertical datum.

## Intervals, height comparisons and the 3D view

Reviewed on 18 December 2026. Data and credit remain those of the original extraction. The national [ÚGKK SR delivery page](https://www.skgeodesy.sk/geoportal/zbgis/lls/poskytovanie/) specifies a 1 m first-cycle grid. The distributed crop still uses the approximately 8 m overview. Decimal inputs and outputs are for reproducibility. They do not improve spatial resolution.

- **Interval boundaries.** The x axis is horizontal distance from A in metres. For an interval [a, b], interpolate the end heights on the existing piecewise linear profile, keep the interior samples and accumulate the 3D lengths, positive steps and negative steps. Net change is z(b) − z(a). Average grade is 100 × net change / (b − a). An interval must span at least 0.01 m. The point grade retains the full profile’s local ±25 m convention, including at a cut. Reversing the section maps [a, b] to [L − b, L − a].
- **Fixed distance.** For width w, the endpoint difference z(s + w) − z(s) is linear between events. An extremum occurs when either s or s + w lands on a sample. Two ordered scans in [profile.js](../web/profile.js) evaluate these candidates in linear time. Ties select the earliest location. A line with no net drop has no drop button. These are endpoint differences, distinct from accumulated ascent and descent. A chosen width always scans the full section.
- **Export.** The interval CSV keeps `distance_m` measured from A and adds `interval_distance_m` measured from the first boundary. The first and last rows may be interpolated. The complete line remains visible for context on paper. Printed totals and five table positions use the selected interval. The station values still run from A. The [ArcGIS Pro profile documentation](https://pro.arcgis.com/en/pro-app/3.6/help/mapping/exploratory-analysis/interactive-elevation-profile.htm) informed the distinction between endpoint values and cumulative change. Individual taps and metre fields follow [W3C guidance on alternatives to dragging](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html).
- **Matched heights.** At each retained GPX vertex with an elevation in the crop, compute recorded metres minus the bilinear terrain value. Include each eligible observation once, including the boundaries if observed. Exclude synthetic interpolations and points outside the selected interval. Show the median signed difference and up to six largest absolute differences, with their original signs. Clusters of points have more influence than sparse parts. In the [four-point example](porovnanie.gpx), model heights rounded to decimetres were changed by +3, −2, +5 and +8 m respectively. The resulting median rounds to +4.0 m.
- **Interpretation.** The [GPX schema](https://www.topografix.com/GPX/1/1/) permits an optional elevation value. Kóta cannot establish that the receiver reports Bpv. [GKÚ Bratislava, technical report §5](https://www.skgeodesy.sk/files/gku/produkty-sluzby/na-stiahnutie/etrs89_s-jtsk_tech_sprava_2014_ver3_0.pdf#page=16) describes the separate height transformation. Kóta applies no such conversion. Differences can also reflect horizontal error on steep terrain, sensor height or measurement conditions. [Strava’s elevation notes](https://support.strava.com/en-us/articles/15401909-elevation) describe smoothing and the role of sensor data. Kóta preserves the original differences without smoothing, so totals from other tools may differ.
- **3D.** [preview.js](../web/preview.js) rasterises the line, interval and cursor in an ephemeral grid-aligned texture. At each visible triangle pixel the software renderer interpolates grid coordinates using the same barycentric weights as the depth test. Nearer slopes hide remote parts of the line. The line follows the chosen mesh surface even when the chart displays recorded heights. The top view gives an unobstructed plan. GPX files and derived edits start with the overlay off. No overlay bytes enter the GLB geometry or vertex colours.

## Private files

[GPX 1.1](https://www.topografix.com/GPX/1/1/) and 1.0 tracks and routes are read locally as UTF-8. Namespace-free GPX is also accepted. The parser implements a bounded subset of GPX features. It does not validate the entire schema. It rejects entity and document declarations, processing instructions other than the XML declaration, selected active elements, invalid or out-of-range numbers and malformed XML. [Detached XML parsing](https://developer.mozilla.org/en-US/docs/Web/API/DOMParser/parseFromString) is followed by numeric extraction only. Filenames, free text, timestamps, links and markup are never copied into the interface or exports.

Limits are 6 MiB per file, 40,000 point elements, 512 useful segments, 120,000 profile samples and 1,200 editable vertices. Longitude and latitude must be finite decimal degrees in ±180 and ±90 respectively. Parsed elevations must be within ±12,000 m. Standalone waypoints do not form a profile. Failed imports leave the last usable section intact.

After loading, opening or dropping a GPX does not request a remote basemap, upload a file or save data in browser storage. Clear the file with the close control or reload the page. CSV and print are deliberate ways to take information out of this page. Handle those outputs accordingly.

## Export conventions

The CSV writer follows [RFC 4180](https://www.rfc-editor.org/rfc/rfc4180) conventions for rows and delimiters. It emits UTF-8, commas, a decimal point and CRLF line endings. Columns include horizontal distance, height, grade and WGS 84 coordinates. The header identifies `height_Bpv_m` or `height_GPX_m`. In-area profiles add EPSG:8353 eastings and northings. Terrain-derived data include explicit source and licence fields.

The A4 field card fits the entire area, preserving the selected map layer, names and contours. It includes a drawn distance bar, extrema and a station table at 0, 25, 50, 75 and 100 percent of horizontal distance. Use the bar on the printed page if the printer changes scaling.

[mesh.js](../web/mesh.js) builds a metric, right-handed [glTF 2.0 binary](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) mesh. The horizontal origin is the centre of the crop. Positive X is east, positive Z south and positive Y up from **900 m Bpv**. Heights have no vertical exaggeration. Vertex colours use normalized linear RGBA values. Viewers need `COLOR_0` support to display them. The surface is open on its underside. There are no routes, labels, user coordinates, external buffers or textures in the model. The licence appears in `asset.copyright`.

| Approximate spacing | Vertices | Triangles |
| ---: | ---: | ---: |
| 64 m | 20,905 | 41,216 |
| 32 m | 83,025 | 164,864 |
| 16 m | 330,913 | 659,456 |

The [interactive preview](../web/preview.js) projects those exact triangles orthographically, performs a per-pixel depth test and interpolates shaded vertex colours. It does not require WebGL.

## 3D tiles · 28 December 2026

[Tile methods, engine settings, limitations and source links](TILES.md) cover the separate 3D workspace. It uses the original pinned grid. The tile GLB contains the selected public samples at native overview spacing. The whole-region GLB and GPX behaviour above are unchanged. `?view=tile` opens the new workspace. Its canvas is ready when `#tile-block[data-state=ready]` is visible. The preview can temporarily subsample while turning or moving the selection. Export always uses the complete tile.

## Serving and embedding

Serve every file directly inside `web/` at the same path prefix over HTTPS or loopback HTTP. Enable module scripts, `worker-src 'self'` and `connect-src 'self'`. Serve `.js` as JavaScript, `.bin` as `application/octet-stream`, `.woff2` as `font/woff2` and `.svg` as `image/svg+xml`. No backend API or secrets are needed.

The complete view is `main#app`. Once rendering and fonts are ready, `document.body.dataset.ready` is `true`. A terrain startup failure sets `error`. On load and resize, a same-origin content-height embed receives `{kind: 'lab-height', value: Math.ceil(app.getBoundingClientRect().height)}` via `postMessage` to `location.origin`. A sandboxed embed needs scripts and same-origin access for the worker and any applicable download and print permissions for those actions. The standalone viewer has the same functionality.
