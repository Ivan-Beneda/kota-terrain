# Kóta

**Výškové profily a 3D výrezy Vysokých Tatier v slovenčine a angličtine.** Presuňte bod v grafe a nájdite ho na reliéfe. Nakreslite vlastný rez, otvorte lokálny záznam GPX alebo pripravte terén do herného enginu.

[Slovenské rozhranie](https://ivan-beneda.vezen.chatgpt.site/play/kota-terrain/?lang=sk) · [English interface](https://ivan-beneda.vezen.chatgpt.site/play/kota-terrain/?lang=en) · [Ukážkový GPX](docs/example.gpx) · [Mobil](docs/phone.webp) · [3D náhľad](docs/model.webp)

![Kóta s profilom medzi Kriváňom a Gerlachovským štítom, vrstvami reliéfu a čiarou rezu](docs/preview.webp)

[DMR 5.0 © ÚGKK SR](https://www.skgeodesy.sk/geoportal/zbgis/lls/poskytovanie/) · [Geografické názvy © GKÚ Bratislava](https://www.skgeodesy.sk/geoportal-en/inspire/download-services/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Kóta používa výrez, vybrané názvy, vlastné farby, tieňovanie, vrstevnice a odvodené profily.

## Od reliéfu k hernej scéne

[Import do Unreal Engine 5.9 a Unity 6000.7](docs/ENGINES.md) zahŕňa spojenie susedných výrezov aj kontrolu po opätovnom otvorení. Unreal vytvorí mapu Landscape. Unity uloží samostatný TerrainData bez zmeny scény.

V režime **3D výrez** si vyberte miesto, pripnite ho na porovnanie a presuňte rám o jednu spoločnú hranu. Na reliéfe môžete čítať výšku bodu aj jeho súradnice v scéne. Pri Popradskom plese má sklon pod 20° približne tretina vnútorných vzoriek. O jeden výrez na východ ich je pri rovnakom rozmere 12,7 %.

- **Unreal Engine** používa mapu výšok PNG so 127, 253 alebo 505 vrcholmi na strane.
- **Unity** dostane RAW so 129, 257 alebo 513 vzorkami na strane.
- **GIS a Blender** môžu pracovať s dvojicou GeoTIFFov v balíku alebo so samostatným GLB. V návode sú uvedené rozmery, umiestnenie a výšky rohov.

[Postup a mierka](docs/TILES.md) · [Porovnanie svahov](docs/slopes-1.1.webp) · [Export](docs/engine-1.1.webp) · [Mobil](docs/phone-tile-1.1.webp)

![Výrez pri Gerlachovskom štíte, meranie výšky, rozdelenie sklonu a nastavenia pre Unreal Engine](docs/tile-1.1.webp)

## Vyskúšajte

1. **Porovnajte dĺžky.** Ukážka Kriváň – Gerlachovský štít meria 12,90 km v pôdoryse a približne 14,72 km po modelovanom povrchu. Prepnutie na sklon zafarbí svahy podľa uhla v stupňoch. Pri značke v grafe čítate pozdĺžny sklon v percentách.
2. **Vyberte kilometer s najväčším poklesom.** Pod profilom zvoľte 1 000 m a **Najväčší pokles**. V uvedenom reze klesne výška medzi 5,61 km a 6,61 km o 629,6 m. Modrá časť grafu, mapy a 3D náhľadu patrí rovnakému úseku. Pri zmene smeru sa z poklesu stane nárast. **Zmerať úsek** umožňuje zadať vlastné hranice v metroch od A.
3. **Nakreslite rez.** Zvoľte **Nový rez**, vyznačte aspoň dva body a potvrďte **Hotovo**. Kliknutím na úsečku vložíte ďalší bod. Vrchol presuniete ťahaním. Kým zmenu nepotvrdíte, môžete ju vrátiť alebo zrušiť celý návrh.
4. **Otvorte [skúšobný súbor](docs/example.gpx).** Obsahuje štyri vytvorené body bez výšok. Kóta ich odčíta z modelu a získa približne 3,86 km dlhý rez. Vlastný GPX môžete aj presunúť na plochu aplikácie. Viac úsekov sa vyberá jednotlivo.
5. **Porovnajte výšky.** [Druhý príklad](docs/porovnanie.gpx) má na tých istých štyroch miestach zámerne upravené výšky. Po otvorení zvoľte **Porovnať GPX a DMR**. Medián rozdielu je +4,0 m. Kliknutím na vzdialenosť vyhľadáte konkrétny bod. Výsledok môže súvisieť aj s rozdielnymi výškovými systémami.
6. **Vyberte výstup.** CSV zahŕňa súradnice, vzdialenosti, výšky a sklon. Pri aktívnom výbere obsahuje len daný úsek. Na výtlačku ostane viditeľný celý rez s vyznačeným výberom a hodnotami v štvrtinách úseku. V 3D náhľade skontrolujte líniu zhora, zvoľte rozstup siete a stiahnite GLB. Zobrazenie súkromnej trasy v 3D treba osobitne zapnúť.

**Použitie má svoje hranice.** Pracovné rezy spájajú body priamkami aj cez nepriechodné svahy. Neslúžia na navigáciu ani geodetické meranie. Raster pokrýva približne 11,78 × 7,17 km. Mimo výrezu zobrazí Kóta približný pôdorys a profil, ak má každý bod záznamu vlastnú výšku.

## Súkromie a ovládanie

- Záznam ostáva v pamäti otvorenej stránky. Aplikácia nepoužíva polohu zariadenia, analytiku ani databázu. Nové načítanie zahodí súbor a úpravy. Pri zdieľaní CSV a výtlačku počítajte s tým, že môžu odhaliť trasu. GLB vždy obsahuje iba verejný výrez terénu.
- Prijíma GPX 1.0 a 1.1 v UTF-8 do 6 MiB, najviac 40 000 bodov a 512 použiteľných úsekov. Limit výpočtu je 120 000 vzoriek. Upravovať možno rezy vo výreze do 1 200 vrcholov. Po úprave sa výšky odvádzajú z DMR.
- V grafe fungujú šípky, Shift pre väčšie kroky a Home či End pre konce. Pri meraní presuniete bližší okraj kliknutím alebo klávesom Enter. Celý interval môžete aj vyznačiť ťahaním. Escape obnoví celý rez. Na mape použite `+`, `−` a `0`. Pri kreslení šípky posúvajú krížik, Enter pridáva bod, medzerník presúva vybraný bod, Delete ho odoberie, Ctrl+Z vráti krok a Escape zruší návrh.

## Lokálne spustenie

Stačí Node.js 24 alebo novší. Spustenie webu nevyžaduje inštaláciu balíkov, prístupové kľúče ani pripojenie k mapovej službe.

```sh
node server.mjs
```

Otvorte [3D výrez](http://127.0.0.1:4205/?view=tile&lang=sk), [slovenskú verziu](http://127.0.0.1:4205/?lang=sk) alebo [anglickú verziu](http://127.0.0.1:4205/?lang=en). Premenná `PORT` mení lokálny port. Testy a nástroje na prípravu dát majú samostatné závislosti.

[Postup a licencie](docs/METHOD.md) · [Testy a reprodukcia](docs/TESTS.md)

## English

**3D tile** adds a second workspace. Compare slope classes across two tiles, inspect sample positions in metres or scene units and export a fixed-scale 16-bit engine heightmap. The ZIP includes the selected Unreal PNG or Unity RAW, georeferenced height and slope rasters, and a guide with the actual scale, offsets and corner codes. Download the corresponding metric GLB separately. See [the tile guide and independent checks](docs/TILES.md). Use `?view=tile&lang=en` to open this mode directly.

Kóta is a bilingual terrain profiler built around a real High Tatras elevation crop. Move along the profile, draw or edit a section, or inspect a local GPX. The map shows **terrain inclination in degrees**. The cursor reports **grade along the selected line in percent**. The horizontal distance and the sampled three-dimensional length are reported separately.

Choose a span and jump to its largest net rise or drop along the entire section. Measure a custom interval with metre fields or the chart. The table, CSV and printed values follow the selection. Compare the [synthetic GPX heights](docs/porovnanie.gpx) with the model at matching locations. Top view reveals portions of a line hidden behind ridges. Private tracks appear in the 3D viewer only if you enable them.

Run `node server.mjs` with Node.js 24+, then open [the English page](http://127.0.0.1:4205/?lang=en). The server exposes the flat `web/` directory. For static hosting, serve its contents together under one HTTPS origin, with JavaScript module and web worker support. Use `?lang=sk` or `?lang=en`. See [hosting, methodology and licences](docs/METHOD.md) and [verification](docs/TESTS.md).

Try [the included synthetic GPX route](docs/example.gpx). Imported tracks stay in page memory. Segments remain separate. Outside the crop, all points must carry heights. A GPX export from another app can use an unknown vertical datum. Avoid combining such heights with Bpv measurements without checking the reference system.

**These sections can cross impassable terrain. Do not use for navigation or surveying.** CSV exposes coordinates, and the printout includes the line geometry. The model export contains only the public terrain.

---

Nezávislý projekt. Pri implementácii, príprave podkladov, testovaní a dokumentácii pomáhal OpenAI Codex. Kóta nie je oficiálnou službou poskytovateľov údajov.

Independent project developed with OpenAI Codex assistance in implementation, data preparation, verification and documentation. No endorsement by the data providers is implied.
