"""Read-only cross-check of Kóta's own exported ZIPs.

Usage: python tools/check_tiles.py path/to/kota-738-185-253.zip ...
Dependencies: numpy, Pillow, pyproj and Rasterio. No extracted files.
"""
import argparse
from io import BytesIO
from pathlib import Path
import re
from zipfile import ZIP_STORED, ZipFile

import numpy as np
from PIL import Image
from pyproj import CRS
from rasterio import Env
from rasterio.io import MemoryFile


DEM = Path(__file__).resolve().parents[1] / "web" / "terrain.bin"
EAST, NORTH = -353260.9286926795, -1184312.7319551003
DX, DY = 7.999869668009307, 7.999804946538825


def slope(dm):
    """Apply the two weighted central differences independently on the full crop."""
    z = dm.astype(np.float64)
    ew = z[:, 2:] - z[:, :-2]
    ns = z[2:, :] - z[:-2, :]
    x = (ew[:-2] + 2 * ew[1:-1] + ew[2:]) / (80 * DX)
    y = (ns[:, :-2] + 2 * ns[:, 1:-1] + ns[:, 2:]) / (80 * DY)
    return np.rad2deg(np.arctan(np.hypot(x, y)))


def raster(payload, col, row, expected, vertical):
    with MemoryFile(payload) as mem, mem.open() as ds:
        assert ds.driver == "GTiff" and ds.count == 1
        assert ds.dtypes == ("float32",) and ds.shape == expected.shape
        assert ds.tags()["AREA_OR_POINT"] == "Point"
        crs = CRS.from_wkt(ds.crs.to_wkt())
        if vertical:
            assert [v.to_epsg() for v in crs.sub_crs_list] == [8353, 8357]
        else:
            assert crs.to_epsg() == 8353
        for j in (0, ds.height - 1):
            for i in (0, ds.width - 1):
                target = [EAST + (col + i) * DX, NORTH - (row + j) * DY]
                np.testing.assert_allclose(ds.xy(j, i), target, rtol=0, atol=1e-8)
        return ds.read(1)


def check(name, grid):
    with ZipFile(name) as archive:
        assert len(archive.infolist()) == 4
        for item in archive.infolist():
            assert item.file_size < 1_100_000 and item.compress_type == ZIP_STORED
        assert archive.testzip() is None
        height = next(v for v in archive.namelist() if v.endswith((".png", ".raw")))
        pattern = r"(kota-(\d{1,4})-(\d{1,3})-(\d{3}))\.(png|raw)"
        match = re.fullmatch(pattern, height)
        assert match
        base, x, y, n, ext = match.groups()
        i, j, side = int(x), int(y), int(n)
        assert side in ((127, 253, 505) if ext == "png" else (129, 257, 513))
        dm = grid[j:j+side, i:i+side]
        assert dm.shape == (side, side)
        notes = archive.read("README.txt").decode("utf-8")
        assert "DMR 5.0 © ÚGKK SR" in notes and "CC BY 4.0" in notes
        data = archive.read(height)
        if ext == "png":
            with Image.open(BytesIO(data), formats=["PNG"]) as image:
                assert image.size == (side, side) and image.mode == "I;16"
                assert "ÚGKK SR" in image.info["Copyright"]
                q = np.asarray(image).astype(np.int32)
                up = (73_840 + (q - 32_768) * 640 / 128) / 100
        else:
            q = np.frombuffer(data, dtype="<u2").reshape(side, side)
            up = q / 65_536 * 3276.8 - 900
        np.testing.assert_array_equal(q, 2 * dm.astype(np.int32))
        np.testing.assert_allclose(up, dm / 10 - 900, rtol=0, atol=1e-9)
        heights = raster(archive.read(base + "-height.tif"), i, j, dm, True)
        np.testing.assert_array_equal(heights, (dm / 10).astype(np.float32))
        expected = slope(dm)
        angles = raster(archive.read(base + "-slope.tif"), i+1, j+1, expected, False)
        error = np.abs(angles - expected)
        assert error.max() < 4e-6
        print(f"{base} {ext}   {q.size:,} codes   {angles.size:,} slopes   "
              f"max difference {error.max():.9f} degrees")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", type=Path, nargs="+")
    args = parser.parse_args()
    grid = np.fromfile(DEM, dtype="<i2").reshape(897, 1473)
    with Env(PROJ_NETWORK="OFF", GDAL_PAM_ENABLED="NO"):
        for name in args.archives:
            check(name, grid)


if __name__ == "__main__":
    main()
