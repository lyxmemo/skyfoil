"""Build the shared client georeferencing and the integrity manifest for local FAA sheets.

Usage: python tools/charts/build_atlas.py path/to/cb_2025_us_state_500k.zip
Requires pyshp and shapely. The two installed editions must share one grid.
"""
from pathlib import Path
import hashlib
import json
import sys
from datetime import date, timedelta

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
PACK = ROOT / 'local-charts'
sys.path.insert(0, str(HERE.parent / 'sectional'))
from footprints import SHEETS, read_states, extent, cropped, parts
from frames import PANELS, OTHER, MASK, NOTCH

def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def publish(path, data):
    path.write_text(json.dumps(data, separators=(',', ':'), ensure_ascii=False) + '\n')

def rings(geom):
    return [[[round(lon, 6), round(lat, 6)] for lon, lat in list(r.coords)[:-1]]
            for p in parts(geom) for r in [p.exterior, *p.interiors]]

def build(states):
    coverage = extent(read_states(states))
    bounds = json.loads((HERE / 'tac-bounds.json').read_text())
    editions = json.loads((ROOT / 'app/sectional.json').read_text())
    files, pages = {}, []
    ids = [n + '_SEC' for n in SHEETS if n != 'Lake_of_the_Woods'] + sorted(bounds)
    assert len(ids) == len(set(ids)) == 68 and len(editions) == 2
    for ident in ids:
        sources = {}
        for ed, meta in zip(('2612', '2613'), editions):
            stem = PACK / ed / ident
            idx = json.loads(stem.with_suffix('.json').read_text())
            levels = json.loads(stem.with_suffix('.levels').read_text())
            assert idx['id'] == ident and idx['edition'] == ed and idx['sha'] == levels['sha']
            assert idx['format'] == 1 and idx['tile'] == 512 and len(idx['palette']) == 1536
            assert date.fromisoformat(idx['dates'][0]).isoformat() == meta['effective']
            assert (date.fromisoformat(idx['dates'][1]) + timedelta(days=1)).isoformat() == meta['next']
            assert idx['url'].startswith('https://aeronav.faa.gov/visual/')
            grid = {k: idx[k] for k in ['size', 'crs', 'tfw']}
            if not sources:
                page = {'id': ident, **grid, 'sources': sources}
                if ident.endswith('_SEC'):
                    page['coverage'] = rings(cropped(ident[:-4], coverage))
                else:
                    page['frame'] = bounds[ident]
                if ident in MASK:
                    page['mask'] = MASK[ident]
                insets = ([PANELS[ident]] if ident in PANELS else []) + OTHER.get(ident, [])
                if insets:
                    page['insets'] = [dict(name=name, frame=rect, grid=params, **({'notch': NOTCH[name]} if name in NOTCH else {}))
                                      for name, rect, params in insets]
                pages.append(page)
            else:
                assert all(grid[k] == page[k] for k in grid), 'Review projection change on ' + ident
            sources[ed] = {'url': idx['url'], 'sha': idx['sha']}
            if 'parent' in idx:
                assert idx['parent'] == '2612' and idx['parentSha'] == sources['2612']['sha']
            for suffix in ('.json', '.levels', '.tiles', '.webpbin'):
                path = stem.with_suffix(suffix)
                size = path.stat().st_size
                sha = digest(path)
                if suffix == '.tiles':
                    assert sha == idx['digest'] and idx['ends'][-1] == size == idx['bytes']
                if suffix == '.webpbin':
                    assert size == levels['levels']['4']['ends'][-1]
                files[path.relative_to(PACK).as_posix()] = [size, sha]
    publish(ROOT / 'app/atlas-index.json', pages)
    publish(PACK / 'manifest.json', {'version': 1, 'files': files})
    print(len(pages), 'sheets', len(files), 'local files', sum(v[0] for v in files.values()), 'bytes')

if __name__ == '__main__':
    build(Path(sys.argv[1]))
