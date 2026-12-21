"""Replay the reviewed Seattle TAC flag positions against both original FAA archives.

Usage: python3 tools/verify_checkpoints.py <2026-10-29.zip> <2026-12-24.zip>
Requires Pillow and pyproj. No network or release files are modified.
"""
import gzip
import hashlib
import io
import json
import math
from pathlib import Path
import sys
from zipfile import ZipFile

from PIL import Image
from pyproj import CRS, Transformer, Geod

ROOT = Path(__file__).resolve().parents[1]
IMAGE_LIMIT = 600000000
GEO = Geod(ellps='WGS84')


def check(path, edition, cycle, sites):
    with ZipFile(path) as archive:
        image = archive.read('Seattle TAC.tif')
        if hashlib.sha256(image).hexdigest() != edition['sha256']:
            raise ValueError('Unexpected Seattle TAC GeoTIFF for ' + edition['effective'])
        Image.MAX_IMAGE_PIXELS = IMAGE_LIMIT
        with Image.open(io.BytesIO(image)) as tif:
            lat0, lon0, a, b, *_ = tif.tag_v2[34736]
        step_x, rx, ry, step_y, left, top = map(float, archive.read('Seattle TAC.tfw').split())
        if not all(math.isfinite(x) for x in (step_x, step_y, left, top)) or rx or ry:
            raise ValueError('Review rotated or invalid world file')
    # Published pixel centers. Mapped anchors were read at the flagpole base.
    crs = CRS.from_proj4(f'+proj=lcc +lat_0={lat0} +lon_0={lon0} +lat_1={a} +lat_2={b} +datum=NAD83 +units=m')
    transform = Transformer.from_crs(crs, 'EPSG:4326', always_xy=True)

    def offset(x, y, lat, lon):
        u, v = transform.transform(left + x * step_x, top + y * step_y)
        return abs(GEO.inv(u, v, lon, lat)[2]) / 1852

    def directory(kind):
        with gzip.open(ROOT / 'public/aero' / cycle / (kind + '.bin')) as f:
            return json.load(f)

    fixes = {p[0]: p[1:] for p in directory('fixes')}
    w10 = next(p for p in directory('airports') if p['id'] == 'W10')
    # Independent TAC check points. Airport symbols can be displaced from the ARP.
    checks = {'W10': offset(4360, 789, w10['lat'], w10['lon']),
              'VPCAM': offset(4645, 584, *fixes['VPCAM'][:2])}
    if checks['W10'] > .1 or checks['VPCAM'] > .03:
        raise ValueError('Review TAC control points')
    for site in sites:
        coords = site['lat'], site['lon']
        code = site.get('code')
        if code and (code != 'VPBSH' or fixes[code][:4] != [*coords, 'VFR', 'WA']):
            raise ValueError('Published checkpoint no longer matches NASR')
        err = checks[site['name']] = offset(*site['anchor'], *coords)
        if err > (.1 if code else .0001):
            raise ValueError('Review ' + site['name'])
    print(edition['effective'], 'NM', {k: round(v, 5) for k, v in checks.items()})


if __name__ == '__main__':
    data = json.loads((ROOT / 'app/seattle.json').read_text())
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    for source, ed, cycle in zip(sys.argv[1:], data['editions'], ['2612', '2613']):
        check(source, ed, cycle, data['locations'])

