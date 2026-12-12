"""Cross-check the browser geometry with NumPy and PROJ, entirely offline.

Run python tools/registration.py. Use --coefficients to display the
local polynomial fit used in web/terrain.js. Requires Node and the Python
dependencies listed in tools/requirements.txt.
"""
import argparse
import json
from pathlib import Path
import subprocess

import numpy as np
from pyproj import Geod, Transformer, network


ROOT = Path(__file__).resolve().parents[1]
# Pixel centres from the GeoTIFF tags and overview dimensions in bake.py.
EAST, NORTH = -353260.9286926795, -1184312.7319551003
DX, DY = 7.999869668009307, 7.999804946538825
NODE = """
import {readFileSync} from 'node:fs';
import {decode,predefined,geographic,locate} from './web/terrain.js';
import {section} from './web/profile.js';
import {spherical} from './web/gpx.js';

const {tests,pairs}=JSON.parse(readFileSync(0,'utf8'));
const bytes=readFileSync('web/terrain.bin');
const grid=await decode(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
const output=tests.map(([x,y,lon,lat])=>{
  const pt=geographic(x,y),q=locate(lon,lat);
  return [pt.lon,pt.lat,q?.x??NaN,q?.y??NaN];
});
const profiles=[0,1,2].map(n=>{
 const path=predefined(n);
 const s=section(grid,path);
 return {path:path.map(p=>[p.x,p.y]),d:s.samples.map(p=>p.d),
  z:s.samples.map(p=>p.z),grades:s.samples.map(p=>p.grade),
  result:[s.length,s.surface,s.gain,s.loss]};
});
const metres=pairs.map(([x1,y1,x2,y2])=>spherical({lon:x1,lat:y1},{lon:x2,lat:y2}));
console.log(JSON.stringify({output,profiles,metres}));
"""


def sample(transform, w, h):
    x, y = np.meshgrid(np.linspace(-1, 1, w), np.linspace(-1, 1, h))
    u, v = x.ravel(), y.ravel()
    local_x, local_y = 736*(u + 1), 448*(v + 1)
    lon, lat = transform.transform(EAST + DX*local_x, NORTH - DY*local_y)
    terms = np.column_stack([np.ones(len(u)), u, v, u*u, u*v, v*v, u**3, u*u*v, u*v*v, v**3])
    return terms, np.column_stack([local_x, local_y, lon, lat])


def check_profile(grid, sample):
    path = np.array(sample["path"])
    lengths = np.linalg.norm(np.diff(path, axis=0)*[DX, DY], axis=1)
    positions = np.r_[0, np.cumsum(lengths)]
    d = np.asarray(sample["d"])
    if not np.all((np.diff(d) > 0) & (np.diff(d) <= 8.000001)):
        raise ValueError("Invalid sample spacing")
    np.testing.assert_allclose(d[-1], positions[-1], atol=1e-8, rtol=0)
    x, y = [np.interp(d, positions, values) for values in path.T]
    i, j = np.minimum(x, 1471).astype(int), np.minimum(y, 895).astype(int)
    a, b = x-i, y-j
    z = ((1-a)*(1-b)*grid[j, i] + (1-a)*b*grid[j+1, i]
         + a*(1-b)*grid[j, i+1] + a*b*grid[j+1, i+1])
    np.testing.assert_allclose(z, sample["z"], atol=1e-8, rtol=0)
    delta = np.diff(z)
    up = np.sum(delta[delta > 0])
    down = -np.sum(delta[delta < 0])
    surface = np.sum(np.hypot(np.diff(d), delta))
    values = (positions[-1], surface, up, down)
    np.testing.assert_allclose(values, sample["result"], atol=1e-8, rtol=0)
    low = np.maximum(0, d-25)
    high = np.minimum(d[-1], d+25)
    grades = 100*(np.interp(high, d, z)-np.interp(low, d, z))/(high-low)
    np.testing.assert_allclose(grades, sample["grades"], atol=1e-8, rtol=0)
    print(f"{len(d)} samples, horizontal / surface / up / down (m)", np.round(values, 3))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--coefficients", action="store_true")
    args = parser.parse_args()
    network.set_network_enabled(False)
    transform = Transformer.from_crs(8353, 4326, always_xy=True)
    training, tie = sample(transform, 9, 7)
    fit = np.linalg.lstsq(training, tie[:, 2:], rcond=None)[0]
    if args.coefficients:
        print("longitude, latitude", fit.T.tolist())
    matrix, reference = sample(transform, 129, 113)
    scale = np.array([74000, 111100])
    residual = np.max(np.linalg.norm((matrix @ fit-reference[:, 2:])*scale, axis=1))
    print("Maximum fit difference from the chosen PROJ model (m)", residual)
    print("PROJ operation accuracy, reported in m", transform.accuracy)
    if residual > .0001:
        raise ValueError("Unexpected projection model")
    pairs = np.array([[179.9, 0, -179.9, 0], [17.12, 48.16, 17.59, 48.38],
                      [20.1, 49.162, 20.132, 49.15], [12, -89.9, 19, -89]])
    tests = reference[::4]
    data = {"tests": tests.tolist(), "pairs": pairs.tolist()}
    run = subprocess.run(
        ["node", "--input-type=module", "-e", NODE], input=json.dumps(data),
        cwd=ROOT, check=True, stdout=subprocess.PIPE, text=True, encoding="utf-8"
    )
    browser = json.loads(run.stdout)
    xy = np.asarray(browser["output"], dtype=float)
    np.testing.assert_allclose(xy[:, :2], tests[:, 2:], atol=1e-9, rtol=0)
    np.testing.assert_allclose(xy[:, 2:], tests[:, :2], atol=1e-5, rtol=0)
    print(f"{len(tests)} browser map checks in both directions passed")
    globe = Geod(a=6371008.8, f=0)
    _, _, distance = globe.inv(*pairs.T)
    np.testing.assert_allclose(browser["metres"], distance, atol=.000001, rtol=0)
    print("Four spherical distance checks passed")
    grid = np.fromfile(ROOT/"web"/"terrain.bin", dtype="<i2").reshape(897, 1473)/10
    for item in browser["profiles"]:
        check_profile(grid, item)


if __name__ == "__main__":
    main()
