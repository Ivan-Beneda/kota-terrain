// Optional Unity Pipeline file. Run in a new empty Unity project, outside Assets.
using System;
using System.IO;
using System.Text;
using System.Globalization;
using System.Security.Cryptography;
using UnityEngine;
using UnityEditor;
using Kota;

public static class KotaReadback
{
    static readonly CultureInfo Inv = CultureInfo.InvariantCulture;
    public static string Write() => Verify(true);
    public static string Read() => Verify(false);

    static string Verify(bool write)
    {
        string root = Path.GetFullPath(Path.Combine(Application.dataPath, "..", "..", "UnityInput"));
        var summary = new StringBuilder();
        summary.AppendLine("col,row,vertices,source,tiles,max_mm,mean_mm,grid_sha256");
        Check(summary, root, write, 800, 247, 129, false, "raw");
        Check(summary, root, write, 736, 183, 257, false, "zip");
        Check(summary, root, write, 608, 55, 513, false, "zip");
        Check(summary, root, write, 800, 247, 129, true, "zip");
        Check(summary, root, write, 736, 183, 257, true, "raw");
        return summary.ToString();
    }

    static void Check(StringBuilder summary, string root, bool write, int col, int row, int n, bool group, string ext)
    {
        string source = Path.Combine(root, $"kota-{col}-{row}-{n}." + ext);
        int size = (n - 1) * (group ? 2 : 1) + 1;
        string asset = $"Assets/Kota-{col}-{row}-{size}.asset";
        byte[] reference = File.ReadAllBytes(Path.Combine(root, $"kota-{col}-{row}-{size}.raw"));
        if (reference.Length != size * size * 2) throw new InvalidDataException("Reference length.");
        const double dx = 7.999869668009307, dy = 7.999804946538825;
        if (write)
        {
            if (File.Exists(asset)) throw new IOException("Use an empty project.");
            var saved = KotaTerrain.Import(source, group, out var northwest);
            if (AssetDatabase.GetAssetPath(saved) != asset || Math.Abs(northwest.x - col * dx) > .001 ||
                Math.Abs(northwest.z - row * dy) > .001 || northwest.y != -900f)
                throw new InvalidDataException("North-west position or output name changed.");
        }
        var terrain = AssetDatabase.LoadAssetAtPath<TerrainData>(asset);
        if (!terrain || terrain.heightmapResolution != size ||
            Math.Abs(terrain.size.x - (size - 1) * dx) > .001 || terrain.size.y != 3276.75 ||
            Math.Abs(terrain.size.z - (size - 1) * dy) > .001)
            throw new InvalidDataException("Terrain dimensions changed.");

        double sum = 0, maximum = 0;
        var samples = terrain.GetHeights(0, 0, size, size);
        byte[] decoded = new byte[size * size * sizeof(float)];
        Buffer.BlockCopy(samples, 0, decoded, 0, decoded.Length);
        for (int y = 0, k = 0; y < size; y++)
        for (int x = 0; x < size; x++, k += 2)
        {
            int q = reference[k] + (reference[k + 1] << 8);
            double actual = terrain.GetHeight(x, y);
            double error = 1000 * Math.Abs(actual - q / 20.0);
            if (double.IsNaN(error) || error > 101 ||
                Math.Abs(actual - samples[y, x] * terrain.size.y) > .001)
                throw new InvalidDataException($"Height error at {x},{y}.");
            sum += error;
            maximum = Math.Max(error, maximum);
        }
        using var sha = SHA256.Create();
        string hash = BitConverter.ToString(sha.ComputeHash(decoded)).Replace("-", "").ToLowerInvariant();
        summary.AppendFormat(Inv, "{0},{1},{2},{3},{4},{5:F6},{6:F6},{7}\n",
            col, row, size, ext, group ? 4 : 1, maximum, sum / (size * size), hash);
    }
}
