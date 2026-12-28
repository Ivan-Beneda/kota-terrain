// Unity 6000.7. Copy into an Editor folder. Terrain module required.
#if UNITY_EDITOR
using System;
using System.IO;
using System.IO.Compression;
using System.Text.RegularExpressions;
using UnityEngine;
using UnityEditor;

namespace Kota
{
    /// <summary>Reads unaltered Kóta exports into an editor TerrainData asset.</summary>
    public static class KotaTerrain
    {
        const double East = 7.999869668009307, South = 7.999804946538825;
        const int Columns = 1473, Rows = 897;

        [MenuItem("Tools/Kóta/Read one tile")]
        static void Single() => Choose(false);

        [MenuItem("Tools/Kóta/Join four tiles")]
        static void Group() => Choose(true);

        static void Choose(bool four)
        {
            var path = EditorUtility.OpenFilePanelWithFilters(
                four ? "Select the north-west tile" : "Select a Kóta export", "",
                new [] { "Kóta", "zip,raw" });
            if (string.IsNullOrEmpty(path)) return;
            try
            {
                var asset = Import(path, four, out var origin);
                Selection.activeObject = asset;
                EditorGUIUtility.PingObject(asset);
                string coordinates = FormattableString.Invariant(
                    $"X {origin.x:F3}     Y {origin.y:F3}     Z {origin.z:F3}");
                EditorUtility.DisplayDialog("Kóta", AssetDatabase.GetAssetPath(asset) +
                    "\n\nTerrain position in metres\n" + coordinates +
                    "\n\nX east · Y up · Z south", "OK");
            }
            catch (Exception ex) when (ex is IOException || ex is InvalidDataException ||
                                       ex is UnauthorizedAccessException || ex is ArgumentException)
            {
                EditorUtility.DisplayDialog("Kóta", ex.Message, "OK");
            }
        }

        static byte[] ReadTile(string path, int side)
        {
            int length = side * side * 2;
            if (Path.GetExtension(path).Equals(".raw", StringComparison.OrdinalIgnoreCase))
            {
                if (new FileInfo(path).Length != length)
                    throw new InvalidDataException("This RAW has the wrong length.");
                using var raw = File.OpenRead(path);
                return Exact(raw, length);
            }

            // Only read the expected entry into a fixed buffer. Never unpack paths to disk.
            if (new FileInfo(path).Length > 8 * 1024 * 1024)
                throw new InvalidDataException("This file is larger than a Kóta export.");
            using var stream = File.OpenRead(path);
            using var archive = new ZipArchive(stream, ZipArchiveMode.Read);
            string member = Path.GetFileNameWithoutExtension(path) + ".raw";
            var entry = archive.GetEntry(member);
            if (entry == null || entry.Length != length || archive.Entries.Count != 4)
                throw new InvalidDataException("Choose the original ZIP exported for Unity.");
            foreach (var other in archive.Entries)
                if (other != entry && other.FullName == member)
                    throw new InvalidDataException("Duplicate RAW in ZIP.");
            using var payload = entry.Open();
            return Exact(payload, length);
        }

        static byte[] Exact(Stream stream, int length)
        {
            var bytes = new byte[length];
            int at = 0;
            while (at < length)
            {
                int count = stream.Read(bytes, at, length - at);
                if (count == 0) throw new InvalidDataException("Truncated RAW.");
                at += count;
            }
            if (stream.ReadByte() != -1) throw new InvalidDataException("Unexpected trailing bytes.");
            return bytes;
        }

        /// <summary>Import one tile or a square of four equally sized neighbours.
        /// The returned asset is new. No loaded scene or pre-existing asset is changed.</summary>
        public static TerrainData Import(string source, bool four, out Vector3 origin)
        {
            string path = Path.GetFullPath(source);
            var match = Regex.Match(Path.GetFileName(path),
                @"\Akota-([0-9]{1,4})-([0-9]{1,3})-(129|257|513)\.(zip|raw)\z",
                RegexOptions.CultureInvariant | RegexOptions.IgnoreCase);
            if (!match.Success)
                throw new InvalidDataException("Keep the original file name, e.g. kota-736-183-257.zip.");
            int col = int.Parse(match.Groups[1].Value);
            int row = int.Parse(match.Groups[2].Value);
            int n = int.Parse(match.Groups[3].Value);
            int group = four ? 2 : 1;
            int side = group * (n - 1) + 1;
            if (col + side > Columns || row + side > Rows)
                throw new InvalidDataException("This selection extends beyond the source terrain.");

            var field = new float[side, side];
            for (int sy = 0; sy < group; sy++)
            for (int sx = 0; sx < group; sx++)
            {
                int dx = sx * (n - 1), dy = sy * (n - 1);
                string sibling = sx + sy == 0 ? path : Path.Combine(
                    Path.GetDirectoryName(path), $"kota-{col+dx}-{row+dy}-{n}" + Path.GetExtension(path));
                byte[] bytes = ReadTile(sibling, n);
                for (int y = 0, pos = 0; y < n; y++)
                for (int x = 0; x < n; x++, pos += 2)
                {
                    int q = bytes[pos] | (bytes[pos + 1] << 8);
                    if ((q & 1) != 0)
                        throw new InvalidDataException("Unexpected sample. Check the export and byte order.");
                    float h = q / 65535f;
                    if ((sx > 0 && x == 0 || sy > 0 && y == 0) && field[y + dy, x + dx] != h)
                        throw new InvalidDataException($"Shared edge mismatch at {dx+x}, {dy+y}.");
                    field[y + dy, x + dx] = h;
                }
            }

            // Grid rows increase south. Set the physical size after heightmapResolution.
            origin = new Vector3((float)(East * col), -900f, (float)(South * row));
            var terrain = new TerrainData { heightmapResolution = side };
            terrain.size = new Vector3((float)((side - 1) * East), 3276.75f, (float)((side - 1) * South));
            terrain.SetHeights(0, 0, field);
            string destination = AssetDatabase.GenerateUniqueAssetPath($"Assets/Kota-{col}-{row}-{side}.asset");
            if (string.IsNullOrEmpty(destination) || File.Exists(destination) || File.Exists(destination + ".meta"))
                throw new IOException("No unused output path available.");
            AssetDatabase.CreateAsset(terrain, destination);
            AssetDatabase.SaveAssetIfDirty(terrain);
            if (AssetDatabase.GetAssetPath(terrain) != destination)
                throw new IOException("Unity could not save the terrain.");
            return terrain;
        }
    }
}
#endif
