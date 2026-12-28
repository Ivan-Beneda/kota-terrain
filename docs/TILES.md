# Kóta · 3D výrez a prenos mierky

**Príklad pre návrh horskej scény.** Potrebujete dva nadväzujúce diely reliéfu. Chcete nájsť menej strmú časť modelu pre herné námestie a použiť tú istú výškovú mierku na oboch stranách hranice.

1. V [lokálnej Kóte](http://127.0.0.1:4205/?view=tile&lang=sk) otvorte **3D výrez**. Pri Popradskom plese ponechajte Unreal Engine a 253 × 253 vrcholov. Severozápadná vzorka má stĺpec 738 a riadok 185.
2. Stlačte **Pridať na porovnanie**. Pri **Susedný výrez** vyberte šípku doprava. Stĺpec sa zmení na 990. Posun o 252 vzoriek nechá obom výrezom spoločnú hranu.
3. Zvoľte **Sklon**, potom **Zhora**. Modrá označí vzorky so sklonom menším ako zvolený uhol. Pri hranici 20° ich je vo východnom výreze 12,7 % a pri plese 33,2 %. Rozdiel je −20,5 percentuálneho bodu. Zmena hranice prepočíta obe hodnoty.
4. Kliknite na povrch. Červená vlajka označí najbližší bod mriežky. Vidíte výšku Bpv, vodorovné súradnice JTSK03 a súradnice v hernej scéne. Prerušovaný krúžok signalizuje bod za terénom. **Zhora** odstráni prekrytie hrebeňom.
5. Cez **Export** vyberte engine aj rozmer. **Stiahnuť ZIP** pripraví výškovú mapu, dva súbory GeoTIFF a návod pre konkrétny výrez. **GLB** stiahne samostatný povrch s farbami podľa výšky. Výber druhého miesta alebo zmena jazyka sa nedotkne rozpracovaného rezu ani súkromného GPX.

![Dva nadväzujúce výrezy pri hranici sklonu 20°](slopes-1.1.webp)

**Ovládanie.** Na malej mape ťahajte rám alebo zadajte stĺpec a riadok od nuly. Šípky posunú výrez o jednu vzorku, Shift so šípkami o šestnásť. Na modeli menia šípky otočenie a náklon. Shift so šípkami posúva vlajku. Home obnoví pohľad a End zobrazí pôdorys. Page Up a Page Down vyberú najvyšší a najnižší bod. [Ukážka na mobile](phone-tile-1.1.webp).

**Hranice použitia.** Podiel vzoriek opisuje model. Vzorky môžu ležať na oddelených svahoch alebo na vodnej hladine. Na odhad súvislej plochy treba osobitnú priestorovú analýzu. Výsledok nie je posúdením vhodnosti stavby, zjazdnosti ani bezpečnosti terénu. Kóta neslúži na navigáciu a geodetické meranie.

## Terrain tiles in a game or simulation

Start the [local English workspace](http://127.0.0.1:4205/?view=tile&lang=en). **Pin for comparison** keeps one tile in page memory. The second, thin bar in each slope class shows that reference. Select a neighbouring tile with the direction buttons or enter its zero-based north-west column and row. **Swap tiles** exchanges both selections, including dimensions. Downloads always use the current tile.

The two tiles above share a column. Under 20°, the interior sample share decreases from 33.2% near Popradské pleso to 12.7% in the eastern tile. **Slope** colours the relief. **Top** removes occlusion. Drag to turn, tap to inspect a point, or use the arrow keys to turn and Shift plus arrows to move the flag. On the locator map, arrows move the tile by one sample or sixteen with Shift. Home resets the view, End shows the plan, Page Up and Page Down select the highest and lowest samples.

The selected name is a location hint. A tile remains inside the raster even at the boundary, so its centre need not coincide with a named peak. Water, scattered ledges and isolated flats can all count towards the same class. The figures describe samples in a model. Do not infer traversability, a contiguous building site or safety from the percentages.

![English tile workspace after creating the Unity package](engine-1.1.webp)

### Shared coordinates

Kóta reuses its [public overview and licence record](METHOD.md). All exports retain the same source sampling. No upsampling, interpolation, smoothing or tile-by-tile height normalisation takes place. The layer is a cropped overview of DMR 5.0 with a spacing of about 8 m. The 0.1 m rounding is the storage increment. It does not specify survey accuracy.

- **Grid.** One column moves east by `dx = 7.999869668009307 m`. One row moves south by `dy = 7.999804946538825 m`. The top row is north. The grid north arrow uses the projected axes.
- **Frame.** The north-west sample of the entire overview lies at E −353260.9286926795 m, N −1184312.7319551003 m. The scene uses this horizontal origin and an elevation of 900 m Bpv as its zero. Each tile's guide gives the reference coordinates and the four corner codes. The [Slovak CRS table](https://www.skgeodesy.sk/files/gku/produkty-sluzby/na-stiahnutie/s-jtsk_jtsk03_v_arcgis.pdf#page=4) identifies S-JTSK [JTSK03] / Krovak East North as EPSG:8353 and Baltic 1957 height as EPSG:8357.
- **Dimensions.** A side with `n` samples spans `n − 1` intervals. Width is `(n − 1) × dx`, length is `(n − 1) × dy`. Plan area is width times length. The outer bounds of a GIS pixel grid include an additional half-step on each side.
- **Edges.** Start a neighbour exactly `n − 1` columns or rows away. Kóta disables that direction if the neighbour would extend past the source. Align tiles of equal dimensions and check the four corner elevations before joining. The preview of the neighbouring tile and the dashed outline use the original sample indices.
- **Heights.** The common unsigned code is `q = 2 × integer decimetres = 20 × metres Bpv`. Decoding the height requires no per-tile minimum. The valid crop fits in 16 bits. Engine quantisation, import settings and geometry processing may introduce additional rounding.

### Engine settings

| Target | Samples per side | File in ZIP | Coordinates |
| --- | --- | --- | --- |
| Unreal Engine Landscape | 127, 253, 505 | 16-bit grayscale PNG | X east, Y south, Z up, cm |
| Unity Terrain | 129, 257, 513 | Headerless unsigned 16-bit RAW, little endian | X east, Z south, Y up, m |
| glTF 2.0 | All six | Separate binary GLB | X east, Z south, Y up, m |

**Unreal Engine.** The [Landscape Technical Guide](https://dev.epicgames.com/documentation/en-us/unreal-engine/landscape-technical-guide-in-unreal-engine) gives 126 intervals per component with 2 × 2 sections of 63 quads. Selecting 1, 2 or 4 components per side yields these three dimensions. In [Landscape import](https://dev.epicgames.com/documentation/en-us/unreal-engine/importing-and-exporting-landscape-heightmaps-in-unreal-engine) leave Flip Y Axis off and keep the original dimensions. Set Scale X and Y to `100 × dx` and `100 × dy`. Use Scale Z 640 and Location Z 73,840 cm. The resulting local height in centimetres is `73840 + (q − 32768) × 640 / 128`. Match the guide’s north-west vertex position or centre coordinates to the actual pivot being used.

**Unity.** [Unity Terrain heightmaps](https://docs.unity3d.com/6000.0/Documentation/Manual/terrain-Heightmaps.html) and [TerrainData.heightmapResolution](https://docs.unity3d.com/ScriptReference/TerrainData-heightmapResolution.html) describe the import path and allowed sizes. Use **Import Raw**, depth 16, Windows byte order and Flip Vertically off. X and Z size use the physical spans above. The [Unity editor reference implementation](https://github.com/Unity-Technologies/UnityCsReference/blob/master/Modules/TerrainEditor/TerrainWizards.cs) divides a 16-bit code by 65,536. With a terrain height of 3,276.8 m and position Y −900 m, that convention places the surface at `q / 20 − 900` m. If a custom importer instead divides by 65,535, its corresponding terrain height is 3,276.75 m. Check which denominator the target version uses. Place the terrain origin at the north-west vertex.

**GLB.** The [glTF coordinate system](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#coordinate-system-and-units) uses metres and Y up. The horizontal origin is the centre of each tile. Translate by the guide’s centre X and Z in the shared frame. Blender turns glTF up into +Z and south into −Y. Normals use neighbouring samples of the complete public grid. These agree at common edges. The surface has `2 × (n − 1)²` triangles, one vertex per sample and no underside. Colours use the whole-model palette. Shading, the flag, cast shadow, contour ink and cut faces are display aids. Cut-face lines are 100 m graduations, with no geological meaning.

### What the GeoTIFFs record

The elevation layer contains `n × n` Float32 samples in metres Bpv. The slope layer contains `(n − 2) × (n − 2)` values in degrees and starts a sample in from the north-west corner. It has only the horizontal CRS. Kóta encodes [GeoTIFF 1.1](https://docs.ogc.org/is/19-008r4/19-008r4.html) point samples, with the tiepoint at the centre of the first sample. GDAL's [PixelIsPoint rules](https://gdal.org/en/stable/development/rfc/rfc33_gtiff_pixelispoint.html) explain why its [reported corner transform](https://gdal.org/en/stable/tutorials/geotransforms_tut.html) starts half a step west and north of that point. Adjacent elevation rasters intentionally share one sample line.

Slope uses the 3 × 3 Horn operator in projected metres. Both horizontal spacings are applied separately. Only complete neighbourhoods inside the selected tile contribute. Compare with [GDAL slope](https://gdal.org/en/stable/programs/gdaldem.html) using Horn and a unit scale, omitting the outside ring. The [QGIS terrain analysis reference](https://docs.qgis.org/latest/en/docs/user_manual/processing_algs/qgis/rasterterrainanalysis.html) describes related desktop tools. Profiles in Kóta report **grade along the line in percent**, a different quantity.

Kóta bins the Float32 slope values with inclusive lower and exclusive upper bounds. The last class starts at 60°. The selected threshold counts strictly smaller angles. Percentages use the number of interior samples, and the difference is in percentage points. Rounding can keep the displayed bars from summing to exactly 100%. The slope map interpolates vertex colours across triangles. Use the actual samples when measuring.

### Independent checks

Download ZIPs and GLBs from the running app with their original filenames. With NumPy, Pillow, pyproj and Rasterio installed, [check_tiles.py](../tools/check_tiles.py) reads each ZIP without extracting it. It checks every engine code, both point rasters, the reported CRS and the slope array against the checked-in grid. The separate [Blender check](../tools/check_glb.py) expects Blender on the path and trusted GLBs created by Kóta. It uses a fresh background session and saves no scene.

```sh
python tools/check_tiles.py kota-738-185-253.zip kota-990-185-253.zip
blender --background --factory-startup --disable-autoexec --python-exit-code 17 --python tools/check_glb.py -- kota-738-185-253.glb kota-990-185-253.glb
```

See [measured differences and platform limits](TESTS.md). The editor settings above come from documentation and numerical checks. The Unity and Unreal import dialogs have not been tested for these files.

### Attribution

[DMR 5.0 © ÚGKK SR](https://www.skgeodesy.sk/geoportal/zbgis/lls/poskytovanie/) and [geographical names © GKÚ Bratislava](https://www.skgeodesy.sk/geoportal-en/inspire/download-services/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [official data listing](https://www.skgeodesy.sk/geoportal/inspire/udaje-stiahnutie/) and [original acquisition notes](METHOD.md) cover provenance. The 28 December 2026 review used indexed official listings for pages that did not respond directly. It reused the checked-in overview and names. Kóta crops, rounds and re-encodes elevations, derives slopes and colours, and renders interactive views. Preserve attribution and mention further changes when reusing the files. A headerless RAW file needs the accompanying README.

The browser writes [PNG](https://www.w3.org/TR/png-3/), GeoTIFF and ZIP bytes locally. Only the public terrain enters these exports. Private GPX, paths, flags and comparison selections stay out of the downloads. OpenAI Codex assisted with implementation, verification, documentation and capture of the live application.
