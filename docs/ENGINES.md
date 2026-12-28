# Dva susedné diely Tatier v hernom engine

**Kóta · 28. december 2026 · test na Windows**

V [3D výreze](https://ivan-beneda.vezen.chatgpt.site/play/kota-terrain/?view=tile&lang=sk) nájdite Popradské pleso, vyberte engine a uložte ZIP. Prejdite šípkou na východ. Pravý okraj prvého dielu je zároveň ľavým okrajom druhého. Pri mriežke 253 × 253 sa preto posuniete o 252 vzoriek. Obe výšky na spoločnej hrane musia byť rovnaké.

- **Unreal Engine 5.9** má [samostatný projekt editora](../tools/Unreal). Vytvorí mapu s objektom Landscape z jedného PNG alebo zo susedných výrezov vedľa seba či pod sebou. Ďalšie spustenie mapu otvorí a skontroluje každý bod.
- **Unity 6000.7** má [importér do priečinka Editor](../tools/Unity/Editor/KotaTerrain.cs). Cez menu Tools → Kóta načíta pôvodný ZIP alebo RAW. Vie spojiť aj štyri susedné výrezy. Vytvorí nový TerrainData a ukáže súradnice ľavého horného rohu. Otvorená scéna sa nemení.

| Skúška | Opätovne načítané hodnoty | Najväčšia odchýlka výšky od zdrojového kódu |
|---|---:|---:|
| Unreal, tri rozmery a dve spojenia | 590 693 | 0 mm |
| Unity, tri rozmery a dve spojenia | 675 077 | 44,532 mm po zaokrúhlení nahor |

Čísla zachytávajú prevod už vzorkovaných dát. Neurčujú presnosť DMR ani polohu objektov v prírode. Výstup je holý terén bez materiálu, osvetlenia či herných objektov. Návod aj testy používajú samostatné pracovné projekty.

## Reproduce the import

Use a fresh working directory with a short path. Keep all original export names. [The tile guide](TILES.md) describes the source, vertical datum and coordinate transforms. At the north-west pixel centre of the entire grid the scene origin is at elevation 900 m Bpv. The coordinate step is 7.999869668009307 m east and 7.999804946538825 m south. All exports use the same height codes.

### Unreal Engine 5.9.0

Copy the [editor project](../tools/Unreal) to an empty folder. Build the editor target with the Windows C++ toolchain. Extract the PNG from each original ZIP to a directory named `Inputs` next to that folder. The file names contain the source column, row and number of vertices on one side.

From the copied project directory, with `UE_ENGINE` set to the engine's `Engine` directory, run the following PowerShell commands.

```powershell
$project = (Resolve-Path -LiteralPath 'KotaReader.uproject').Path
$inputs = (Resolve-Path -LiteralPath '../Inputs').Path
& "$env:UE_ENGINE/Build/BatchFiles/Build.bat" KotaReaderEditor Win64 Development "-Project=$project" -WaitMutex -NoHotReloadFromIDE
if ($LASTEXITCODE) { throw 'Editor target build failed' }

$editor = "$env:UE_ENGINE/Binaries/Win64/UnrealEditor-Cmd.exe"
$options = @($project, '-run=KotaRead', '-NullRHI', '-unattended', '-NoP4',
  '-NoSound', '-NoLiveCoding', '-NoAnalytics', '-KotaMap=PlesoEast',
  "-KotaInput=$inputs/kota-738-185-253.png", "-KotaNext=$inputs/kota-990-185-253.png")
& $editor @options
if ($LASTEXITCODE) { throw 'New landscape creation failed' }
& $editor @options -Reopen
if ($LASTEXITCODE) { throw 'Readback failed' }
```

The first invocation creates `Content/PlesoEast.umap`. A second import under an existing name is refused. Use `-Reopen` to check the saved landscape against the same input. Choose a new name for each different case. Omit `-KotaNext` for one heightmap. The optional second tile must have the same size and be immediately east or south. The reader strips the repeated edge only after comparing every shared height.

| First tile | Second tile | Landscape | Samples |
|---|---|---:|---:|
| 801-248-127 | — | 127 × 127 | 16,129 |
| 738-185-253 | — | 253 × 253 | 64,009 |
| 612-59-505 | — | 505 × 505 | 255,025 |
| 738-185-253 | 990-185-253 | 505 × 253 | 127,765 |
| 738-185-253 | 738-437-253 | 253 × 505 | 127,765 |

The [commandlet](../tools/Unreal/Source/KotaReader/KotaReadCommandlet.cpp) uses the engine's PNG reader, creates a native Landscape with two 63-quad sections per component axis and queries its height data. The transform is checked independently at every grid location. A 16-bit code `q` must produce `5q − 90000` cm of world Z. Every saved and reopened case reported zero mismatches, with maximum XY and Z error shown as 0.000000000 cm. An independent NumPy and Pillow check against the repository grid matched the 463,181 input samples across the five unique PNGs. Both seams had 253 matching samples each.

The editor also refused a duplicate map name, an 8-bit file, an incompatible neighbour, a seam with one changed sample and a mismatched reference on reopen. The original map digest did not change. The test used the editor command line without rendering. It did not check the landscape wizard, surface shading, collisions or packaged gameplay.

### Unity 6000.7.1f1

Create a project with Terrain support. Place [KotaTerrain.cs](../tools/Unity/Editor/KotaTerrain.cs) in `Assets/Editor`. In **Tools → Kóta**, choose **Read one tile** or **Join four tiles**. Supply the north-west file in the second case. Its neighbours must be in the same folder and in the same format. The output is always a new asset under `Assets`. Assign the asset to a Terrain component, make sure its collider uses the same data if needed and use the position displayed by the importer. Scene axes are X east, Z south, Y up. This reader divides codes by 65,535 and uses a terrain height of 3,276.75 m. Do not mix it with the other height convention described in the tile guide.

For the automated check, put the following nine unmodified ZIPs in a new `UnityInput` directory beside the Unity project. Export from the browser using the column and row inputs. Each box lists the north-west, north-east, south-west and south-east source coordinates as applicable.

| Side | Tile coordinates | Output checked |
|---|---|---|
| 129 | (800,247), (928,247), (800,375), (928,375) | one RAW and a 257 × 257 join from four ZIPs |
| 257 | (736,183), (992,183), (736,439), (992,439) | one ZIP and a 513 × 513 join from four RAWs |
| 513 | (608,55) | one ZIP |

Run `python tools/prepare_unity.py PATH_TO_UnityInput` at the repository root with NumPy installed. The [preparation script](../tools/prepare_unity.py) checks 593,929 input samples against the pinned source grid. It writes nine raw streams and two reference grids for the joins. Each reference grid is a single direct slice from the original terrain.

For Unity Pipeline 1.2.0 and Unity CLI 1.4.0, place [KotaReadback.cs](../tools/Unity/Checks/KotaReadback.cs) under `AgentScripts` outside `Assets`. Use a clean project with no test assets. With its absolute path in `$project`, run

```powershell
unity open $project --editor-version 6000.7.1f1 --batchmode --until-ready
unity command console status --project-path $project --format json
unity command script run --project-path $project --format json -- --file AgentScripts/KotaReadback.cs --entry KotaReadback.Write
unity command console status --project-path $project --format json
unity command editor quit --project-path $project
```

After the process exits, repeat using `KotaReadback.Read` in place of `KotaReadback.Write`. Compare the result strings. [The five reference rows](unity-readback.csv) contain the measured errors and SHA-256 digests of the decoded grids, in row order as little-endian floats. Creation and reload in two separate editor processes produced identical rows.

The three single tiles peaked at 33.228, 34.790 and 40.381 mm error. The two joins peaked at 37.646 and 44.531 mm. The importer rejected a truncated file, an extra byte, an invalid code, a mismatched seam, an out-of-bounds tile and an unknown name. Importing the same tile again produced a separate asset. Both final console checks showed zero errors and zero warnings. The tests called the importer directly, without opening the menu or native file picker. No rendered player was tested.

### Sources and limits

- [DMR 5.0 © ÚGKK SR](https://www.skgeodesy.sk/geoportal/zbgis/lls/poskytovanie/) and [geographical names © GKÚ Bratislava](https://www.skgeodesy.sk/geoportal-en/inspire/download-services/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The browser crops, resamples, shades and re-encodes the source. Keep attribution with derived scenes.
- Epic Games documents [component sizes](https://dev.epicgames.com/documentation/en-us/unreal-engine/landscape-technical-guide-in-unreal-engine), [heightmap imports](https://dev.epicgames.com/documentation/en-us/unreal-engine/importing-and-exporting-landscape-heightmaps-in-unreal-engine) and [reading Landscape height data](https://dev.epicgames.com/documentation/unreal-engine/API/Runtime/Landscape/FLandscapeEditDataInterface/GetHeightDataFast). The build uses installed 5.9 editor headers. No engine source or binaries are redistributed.
- Unity documents [TerrainData.SetHeights](https://docs.unity3d.com/6000.7/Documentation/ScriptReference/TerrainData.SetHeights.html), [TerrainData.GetHeights](https://docs.unity3d.com/6000.7/Documentation/ScriptReference/TerrainData.GetHeights.html) and [GenerateUniqueAssetPath](https://docs.unity3d.com/6000.7/Documentation/ScriptReference/AssetDatabase.GenerateUniqueAssetPath.html).
- AI assistance was used for implementation, test design, repeated local runs and documentation. These tests cover the specific machines, software and inputs above.
