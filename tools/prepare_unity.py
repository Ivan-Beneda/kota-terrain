"""Verify the nine Unity exports and prepare the RAW references for KotaReadback.

Use a separate folder containing the nine original ZIPs named in docs/ENGINES.md.
Files already present must match. Nothing is replaced. Requires Python 3.10+ and NumPy.
"""
from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile

import numpy as np


SOURCE = Path(__file__).resolve().parents[1] / "web" / "terrain.bin"
DIGEST = "09cf726f9adaf6c174af106cf623e844f29a597ca384c24ec4c10bb2b072ae74"


def prepare(root):
    if sha256(SOURCE.read_bytes()).hexdigest() != DIGEST:
        raise ValueError("Unexpected source grid")
    grid = np.fromfile(SOURCE, dtype="<i2").reshape(897, 1473).astype(np.int32)
    files = {}
    count = 0

    def reference(col, row, n, exported):
        name = f"kota-{col}-{row}-{n}"
        expected = (2 * grid[row:row+n, col:col+n]).astype("<u2").tobytes()
        if exported:
            with ZipFile(root / (name + ".zip")) as package:
                if len(package.infolist()) != 4 or package.read(name + ".raw") != expected:
                    raise ValueError("Height map does not match the grid: " + name)
        files[root / (name + ".raw")] = expected
        return n * n

    for x, y, side in [(800, 247, 129), (736, 183, 257)]:
        for dy in [0, side - 1]:
            for dx in [0, side - 1]:
                count += reference(x + dx, y + dy, side, True)
        # Compare joined tiles against a fresh slice of the source, not a second join.
        reference(x, y, 2 * side - 1, False)
    count += reference(608, 55, 513, True)

    for path, data in files.items():
        if path.is_symlink() or (path.exists() and path.read_bytes() != data):
            raise FileExistsError(path.name)
    for path, data in files.items():
        if not path.exists():
            with path.open("xb") as file:
                file.write(data)
        if path.read_bytes() != data:
            raise OSError(path.name)
    print(f"Verified {count:,} input heights and {len(files)} RAW references.")


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    prepare(parser.parse_args().folder.resolve(strict=True))
