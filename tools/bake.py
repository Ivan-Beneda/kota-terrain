"""Reproduce the 8 m overview extract of ÚGKK SR DMR 5.0 (CC BY 4.0).

Use the public Slovak Geoportál object pinned below. A normal invocation
verifies the checked-in terrain. --write creates it after validation.
No national archive, intermediate TIFF, or user track is saved.
"""
import argparse
from hashlib import sha256
from pathlib import Path
import struct
from urllib.request import Request, urlopen
import zlib

import numpy as np


URL = "https://opendata.skgeodesy.sk/static/LLS/DMR5/DMR5_0_sjtsk03_bpv.zip"
ARCHIVE_SIZE = 197_707_257_567
ETAG = '"667bd43f-2e084556df"'
OVERVIEW_HEADER = 151_428_765_611
OVERVIEW_START = 151_428_765_687
EXPECTED_FLOATS = "7af385142a1fd9b52496710d34aff81532f9164f2a954b7fac49b460523c03e5"
EXPECTED_GRID = "09cf726f9adaf6c174af106cf623e844f29a597ca384c24ec4c10bb2b072ae74"
TARGET = Path(__file__).resolve().parents[1] / "web" / "terrain.bin"

# ZIP member-relative byte offset, start of the first whole stored block
# inside the requested range, corresponding uncompressed BigTIFF offset.
# Pinned to this exact public ZIP. A different edition needs a new index.
RANGES = (
    (43481325452, 1179, 43798346321),
    (43495385082, 1163, 43812450277),
    (43509398834, 3258, 43826510858),
    (43523403644, 65926, 43840622654),
    (43537609516, 5395, 43854810691),
    (43552327410, 4554, 43869568457),
    (43567178393, 11125, 43884463304),
    (43582232637, 6870, 43899550617),
)


def check(condition, message):
    if not condition:
        raise ValueError(message)


def read_range(offset, size):
    end = offset + size - 1
    request = Request(URL, headers={
        "Range": f"bytes={offset}-{end}", "Accept-Encoding": "identity"
    })
    with urlopen(request, timeout=60) as response:
        check(response.status == 206, "Byte ranges unavailable")
        check(response.headers.get("ETag") == ETAG, "The public archive changed")
        span = response.headers.get("Content-Range")
        check(span == f"bytes {offset}-{end}/{ARCHIVE_SIZE}", "Unexpected archive size")
        result = response.read(size + 1)
    check(len(result) == size, "Incomplete byte range")
    return result


def zip_prefix(offset, length, limit, member):
    data = read_range(offset, length)
    check(data[:4] == b"PK\x03\x04", "Missing ZIP local record")
    check(struct.unpack_from("<H", data, 8)[0] == 8, "Unexpected ZIP compression")
    name_len, extra_len = struct.unpack_from("<HH", data, 26)
    check(data[30:30 + name_len] == member, "Unexpected archive entry")
    start = 30 + name_len + extra_len
    tiff = zlib.decompressobj(-15).decompress(data[start:], limit)
    check(tiff[:8] == b"II+\x00\x08\x00\x00\x00", "Little-endian BigTIFF required")
    check(len(tiff) == limit, "Incomplete TIFF prefix")
    return tiff


def directory(tiff, offset):
    count, = struct.unpack_from("<Q", tiff, offset)
    check(1 < count < 100, "Unexpected directory")
    entries = {}
    for i in range(count):
        tag, kind, n, value = struct.unpack_from("<HHQQ", tiff, offset + 8 + 20*i)
        entries[tag] = (kind, n, value)
    following, = struct.unpack_from("<Q", tiff, offset + 8 + 20*count)
    return entries, following


def georeference():
    # The source contains an early copy of its TIFF georeferencing tags.
    tiff = zip_prefix(139, 524288, 64578000, b"dmr5_0/dmr5_jtsk03.tif")
    tags, _ = directory(tiff, 16)
    width, height = tags[256][2], tags[257][2]
    check((width, height) == (429665, 205067), "Unexpected grid dimensions")
    scale = struct.unpack_from("<3d", tiff, tags[33550][2])
    tie = struct.unpack_from("<6d", tiff, tags[33922][2])
    check(all(abs(value-1) < 1e-8 for value in scale[:2]) and tie[:3] == (0, 0, 0), "Unexpected pixel layout")
    check(abs(tie[3] + 594413) < 0.001 and abs(tie[4] + 1132310) < 0.001, "Wrong origin")
    dx, dy = width*scale[0]/53709, height*scale[1]/25634
    x, y = tie[3] + dx*30144.5, tie[4] - dy*6500.5
    print("EPSG:8353, pixel centres, Bpv heights")
    print(f"Northwest centre {x:.8f} E, {y:.8f} N. Spacing {dx:.10f} × {dy:.10f} m.")
    return x, y, dx, dy


def overview_index():
    tiff = zip_prefix(OVERVIEW_HEADER, 8912896, 21558368, b"dmr5_0/dmr5_jtsk03.tif.ovr")
    here, = struct.unpack_from("<Q", tiff, 8)
    for _ in range(3):
        tags, here = directory(tiff, here)
    expected = {256:53709, 257:25634, 258:32, 259:8, 322:128, 323:128, 339:3}
    check(all(tags[key][2] == value for key, value in expected.items()), "Wrong overview")
    offsets = np.frombuffer(tiff, "<u8", tags[324][1], tags[324][2])
    counts = np.frombuffer(tiff, "<u4", tags[325][1], tags[325][2])
    check(len(offsets) == len(counts) == 84420, "Unexpected tile index")
    return offsets, counts


def unpack_row(record, row_number, offsets, counts):
    start, boundary, absolute = record
    packed = read_range(OVERVIEW_START + start, 1048576)
    size, complement = struct.unpack_from("<HH", packed, boundary-4)
    check(size ^ complement == 65535, "Stored DEFLATE block changed")
    # Stored blocks finish at a byte boundary. Resume with their payload
    # as a dictionary. Discard at least the 32 KiB DEFLATE history window.
    prefix = packed[boundary:boundary+size]
    reader = zlib.decompressobj(-15, zdict=prefix[-32768:])
    decoded = prefix + reader.decompress(packed[boundary+size:], 2_097_152)
    row = []
    for column in range(235, 248):
        index = 420*row_number + column
        begin = int(offsets[index]) - absolute
        end = begin + int(counts[index])
        check(32768 <= begin < end <= len(decoded), "Tile outside verified window")
        # Each TIFF tile is a separate zlib stream with its own Adler-32.
        tile = zlib.decompressobj()
        block = tile.decompress(decoded[begin:end], 65537)
        check(tile.eof and len(block) == 65536 and not tile.unused_data, "Invalid elevation tile")
        row.append(np.frombuffer(block, "<f4").reshape((128,128)))
    return np.hstack(row)


def bake():
    georeference()
    offsets, counts = overview_index()
    slab = np.vstack([
        unpack_row(record, row, offsets, counts)
        for row, record in enumerate(RANGES, start=50)
    ])
    heights = slab[6500-6400:7397-6400, 30144-30080:31617-30080]
    check(heights.shape == (897, 1473), "Unexpected crop")
    check(sha256(heights.tobytes()).hexdigest() == EXPECTED_FLOATS, "Float raster mismatch")
    check(np.all(np.isfinite(heights) & (heights > 900) & (heights < 2700)), "Missing terrain")
    quantised = np.rint(heights * np.float32(10)).astype("<i2")
    result = quantised.tobytes()
    check(sha256(result).hexdigest() == EXPECTED_GRID, "Quantised raster mismatch")
    print(f"Verified 104 tiles, {len(result):,} bytes, {quantised.min()/10}–{quantised.max()/10} m")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="Write web/terrain.bin after verification")
    args = parser.parse_args()
    before = TARGET.read_bytes() if TARGET.exists() else None
    data = bake()
    if args.write and before != data:
        current = TARGET.read_bytes() if TARGET.exists() else None
        check(current == before, "Target changed during extraction")
        TARGET.parent.mkdir(exist_ok=True)
        TARGET.write_bytes(data)
    check(TARGET.is_file() and TARGET.read_bytes() == data, "Local terrain does not match")
    print("Matching web/terrain.bin", EXPECTED_GRID)


if __name__ == "__main__":
    main()
