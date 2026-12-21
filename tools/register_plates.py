"""Validate only manually reviewed FAA plan views, never an entire GeoPDF page.

Requires numpy, pypdf and pyproj. Supply a directory with <cycle>/<file>.PDF.
plate_controls.json contains reviewed crops and independent NASR symbol checks
in 108 dpi top-left page pixels. It is not a source of registration parameters.
Adding a row requires visual review of every edition, including all insets.
"""
import argparse
import gzip
import hashlib
import json
from pathlib import Path

import numpy as np
from pypdf import PdfReader
from pyproj import CRS, Transformer

ROOT = Path(__file__).resolve().parents[1]
SIZE = 40075016.68557849


def check(condition, message):
    if not condition:
        raise ValueError(message)


def terms(X, Y):
    return np.column_stack([np.ones_like(X), X, Y, X*X, X*Y, Y*Y, X**3, X*X*Y, X*Y*Y, Y**3])


def generate(path, sha, rule, points):
    check(hashlib.sha256(path.read_bytes()).hexdigest() == sha, f"Unreviewed PDF: {path}")
    pdf = PdfReader(path)
    page = pdf.pages[0]
    check(page.rotation == 0 and page.user_unit == 1 and
          np.allclose(list(map(float, page.cropbox)), [0, 0, 387.36, 594]), "Unexpected page")
    check(len(page.get('/VP', [])) == 1, "Ambiguous geospatial viewport")
    view = page['/VP'][0]
    measure = view['/Measure']
    wkt = str(measure['/GCS']['/WKT'])
    check(measure['/Subtype'] == '/GEO' and 'Lambert_Conformal_Conic' in wkt and 'North_American_1983' in wkt,
          "Not an expected FAA plan view projection")
    projection = CRS.from_wkt(wkt)
    to_lcc = Transformer.from_crs("EPSG:4326", projection, always_xy=True)
    to_web = Transformer.from_crs(projection, "EPSG:3857", always_xy=True)
    web_to_lcc = Transformer.from_crs("EPSG:3857", projection, always_xy=True)

    # PDF page space is bottom-left in points. Local references use the
    # viewport box, which may include unscaled content. Mask separately.
    x, y, right, top = map(float, view['/BBox'])
    g = np.array(measure['/GPTS'], float).reshape((-1, 2))
    local = np.array(measure['/LPTS'], float).reshape((-1, 2))
    check(len(g) == len(local) == 4, "Unexpected number of controls")
    grid = np.column_stack([*to_lcc.transform(g[:, 1], g[:, 0]), np.ones(4)])
    page_points = np.column_stack([1.5*(x+local[:, 0]*(right-x)), 1.5*(594-y-local[:, 1]*(top-y)), np.ones(4)])
    matrix = np.linalg.lstsq(grid, page_points, rcond=None)[0]
    check(np.max(np.abs(grid @ matrix - page_points)) < .01, "Inconsistent registration")
    controls = []
    offsets = []
    for identifier, expected in rule['controls'].items():
        matches = []
        for lat, lon in points[identifier]:
            pix = np.array([*to_lcc.transform(lon, lat), 1]) @ matrix
            error = np.linalg.norm(pix[:2]-expected)
            if error <= 1.5:
                matches.append((lat, lon, error))
        check(len(matches) == 1, f"Missing or ambiguous control {identifier}")
        lat, lon, error = matches[0]
        controls.append([identifier, lat, lon, *expected])
        offsets.append(error)
    check(len(controls) >= 3 and np.linalg.matrix_rank(np.array([[x, y, 1] for _, _, _, x, y in controls])) == 3,
          "Insufficient independent checks")

    # Reproject a bounding canvas. Precompute the inverse raster lookup on
    # an independent lattice, so no GIS libraries run in the browser.
    mask = np.asarray(rule['clip'], dtype=float)
    check(len(mask) >= 4 and mask.min() > 0 and mask[:, 0].max() < 581 and mask[:, 1].max() < 891, "Mask outside page")
    boundary = np.concatenate([np.linspace(mask[i-1], q, 100) for i, q in enumerate(mask)])
    lcc = np.column_stack([boundary, np.ones(len(boundary))]) @ np.linalg.inv(matrix)
    X, Y = to_web.transform(lcc[:, 0], lcc[:, 1])
    x0, x1, y0, y1 = X.min()-1, X.max()+1, Y.max()+1, Y.min()-1

    def lattice(n):
        u, v = np.meshgrid(np.linspace(0, 1, n), np.linspace(0, 1, n))
        u, v = u.ravel(), v.ravel()
        e, north = web_to_lcc.transform(x0+u*(x1-x0), y0+v*(y1-y0))
        target = np.column_stack([e, north, np.ones(len(u))]) @ matrix
        return terms(u, v), target[:, :2]

    T, xy = lattice(12)
    coefficients = np.round(np.linalg.lstsq(T, xy, rcond=None)[0].T, 9)
    T, xy = lattice(83)
    residual = float(np.max(np.abs(T @ coefficients.T - xy)))
    check(residual < .01, "Warp mismatch")
    bounds = [x0/SIZE+.5, .5-y0/SIZE, x1/SIZE+.5, .5-y1/SIZE]
    check(np.isfinite(bounds).all() and 0 < bounds[0] < bounds[2] < .5 and 0 < bounds[1] < bounds[3] < .5,
          "Warp out of area")
    return dict(airport=rule["airport"], clip=rule["clip"], world=bounds, poly=coefficients.tolist(),
                controls=controls, residual=round(residual, 6), maxOffset=round(float(max(offsets)), 3))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    rules = json.loads((ROOT/"tools/plate_controls.json").read_text())
    out = {}
    for cycle in sorted({k for rule in rules.values() for k in rule["checked"]}):
        directory = ROOT/"public/aero"/cycle

        def load(item):
            with gzip.open(directory/(item+".bin")) as data:
                return json.load(data)

        cat = load("plates")
        points = {}
        for identifier, lat, lon, *_ in load("fixes"):
            points.setdefault(identifier, []).append((lat, lon))
        for n in load("navaids"):
            points.setdefault(n['id'], []).append((n['lat'], n['lon']))
        for name, rule in sorted(rules.items()):
            digest = rule["checked"].get(cycle)
            if not digest:
                continue
            check(any(p[2] == name and p[0] == 'IAP' for p in cat[rule["airport"]]), "Not a catalog approach")
            payload = generate(args.directory/cycle/name, digest, rule, points)
            # The same transform may be shared only after independent review of each source file.
            row = out.setdefault(name, dict(**payload, checked={}))
            check(all(row[key] == value for key, value in payload.items()), f"Separate calibration needed for {cycle}/{name}")
            row["checked"][cycle] = digest
    (ROOT/"app/registrations.json").write_text(json.dumps(out, separators=(',', ':'))+'\n')
    print(len(out), "reviewed plan views across", sum(len(x['checked']) for x in out.values()), "chart files")


if __name__ == '__main__':
    main()
