"""Independently verify GLB tiles imported by Blender in an empty session.

Run in background with factory settings. Pass only GLBs downloaded from Kóta.
No .blend file is read or written. See docs/TILES.md for the command.
"""
from pathlib import Path
import re
import sys

import bpy
import numpy as np


ROOT = Path(__file__).resolve().parents[1]
DX, DY = 7.999869668009307, 7.999804946538825


def check(file, grid):
    name = re.fullmatch(r"kota-(\d{1,4})-(\d{1,3})-(127|129|253|257|505|513)", file.stem)
    if not name or file.suffix != ".glb":
        raise ValueError("Expected the original Kóta GLB filename")
    x, y, n = map(int, name.groups())
    before = set(bpy.data.objects)
    result = bpy.ops.import_scene.gltf(filepath=str(file), merge_vertices=False)
    assert "FINISHED" in result
    objects = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
    assert len(objects) == 1
    obj = objects[0]
    bpy.context.view_layer.update()
    assert len(obj.data.vertices) == n * n
    assert len(obj.data.polygons) == 2 * (n - 1) ** 2

    positions = np.empty(3 * n * n, dtype=np.float32)
    obj.data.vertices.foreach_get("co", positions)
    matrix = np.asarray(obj.matrix_world)
    vertices = positions.astype(np.float64).reshape(-1, 3) @ matrix[:3, :3].T + matrix[:3, 3]
    # Blender changes glTF +Y up, +Z south to +Z up, -Y south.
    mid = (n - 1) / 2
    i = np.rint(vertices[:, 0] / DX + mid).astype(np.int32)
    j = np.rint(mid - vertices[:, 1] / DY).astype(np.int32)
    assert i.min() == j.min() == 0 and i.max() == j.max() == n - 1
    assert np.unique(j * n + i).size == n * n
    expected = np.column_stack(((i-mid)*DX, (mid-j)*DY, grid[y+j, x+i]/10.0 - 900))
    diff = np.abs(vertices - expected).max()
    assert diff < 0.0004
    vertices[:, 0] += (x + mid) * DX
    vertices[:, 1] -= (y + mid) * DY
    print(f"{file.name}  {len(vertices):,} vertices  max difference {diff:.9f} m")
    return (x, y, n), vertices[np.argsort(j * n + i)].reshape(n, n, 3)


def compare(first, second):
    error = np.abs(first - second).max()
    assert error < 0.0004
    np.testing.assert_array_equal(first[:, 2], second[:, 2])
    print(f"Shared edge  {len(first)} elevations match  max position difference {error:.9f} m")


def main():
    if not bpy.app.background or "--" not in sys.argv:
        raise RuntimeError("Run the background test from docs/TILES.md")
    files = [Path(p).resolve(strict=True) for p in sys.argv[sys.argv.index("--") + 1:]]
    if not files:
        raise ValueError("Pass at least one .glb after --")
    grid = np.fromfile(ROOT / "web" / "terrain.bin", dtype="<i2").reshape(897, 1473)
    tiles = dict(check(file, grid) for file in files)
    for (x, y, n), vertices in tiles.items():
        east, south = (x+n-1, y, n), (x, y+n-1, n)
        if east in tiles:
            compare(vertices[:, -1], tiles[east][:, 0])
        if south in tiles:
            compare(vertices[-1, :], tiles[south][0, :])


if __name__ == "__main__":
    main()
