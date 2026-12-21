"""Build local FAA NASR procedure and published route indexes. Does not use plate text."""
import argparse
import csv
import gzip
import hashlib
import io
import json
import urllib.request
import zipfile
from collections import defaultdict
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def dump(path, value):
    path.write_bytes(gzip.compress(json.dumps(value, separators=(',', ':')).encode(), mtime=0))


def build(work, cycle):
    out = ROOT / 'public' / 'aero' / cycle
    effective = json.loads((out / 'cycle.json').read_text())['effective']
    tag = date.fromisoformat(effective).strftime('%d_%b_%Y')
    cache = work / tag
    cache.mkdir(parents=True, exist_ok=True)
    airports = json.loads(gzip.decompress((out / 'airports.bin').read_bytes()))
    ids = {a['lid']: a['id'] for a in airports}
    icao = set(ids.values())
    sources = {}

    def rows(mode, section=''):
        f = cache / (mode + '.zip')
        url = f'https://nfdc.faa.gov/webContent/28DaySub/extra/{tag}_{mode}_CSV.zip'
        if not f.is_file():
            with urllib.request.urlopen(url, timeout=90) as response:
                raw = response.read()
                with zipfile.ZipFile(io.BytesIO(raw)) as z:
                    assert z.testzip() is None
                f.write_bytes(raw)
        name = mode + ('_' + section if section else '') + '.csv'
        ref = sources.setdefault(mode, {'url': url, 'sha256': hashlib.sha256(f.read_bytes()).hexdigest(), 'tables': {}})
        with zipfile.ZipFile(f) as z:
            with z.open(name) as data:
                records = [{k: v.strip() for k, v in r.items()} for r in csv.DictReader(io.TextIOWrapper(data, encoding='latin-1'))]
        assert records
        ref['tables'][name] = {'rows': len(records), 'dates': sorted({r['EFF_DATE'] for r in records if 'EFF_DATE' in r})}
        return records

    procedures = defaultdict(list)
    issues = defaultdict(int)
    for mode in ['DP', 'STAR']:
        def base_key(r):
            return r[mode + '_COMPUTER_CODE'], r['ARTCC'], r.get('DP_NAME', '')

        base = {base_key(r): r for r in rows(mode, 'BASE')}
        routes = defaultdict(list)
        for r in rows(mode, 'RTE'):
            k = (base_key(r), r['BODY_SEQ'], r['ROUTE_PORTION_TYPE'], r['ROUTE_NAME'], r['TRANSITION_COMPUTER_CODE'])
            routes[k].append(r)
        bodies, options = {}, defaultdict(list)
        for (bk, seq, portion, title, trans), legs in routes.items():
            legs.sort(key=lambda leg: int(leg['POINT_SEQ']))
            if (not all(leg['POINT'] for leg in legs) or legs[-1]['NEXT_POINT'] or
                    any(a['NEXT_POINT'] != b['POINT'] or int(a['POINT_SEQ']) >= int(b['POINT_SEQ']) for a, b in zip(legs, legs[1:]))):
                issues['invalidChain'] += 1
                continue
            path = [[x['POINT'], x['POINT_TYPE'], x['ICAO_REGION_CODE']] for x in legs]
            if portion == 'BODY':
                bodies[bk, seq, title] = path
            elif portion == 'TRANSITION':
                options[bk].append({'code': trans, 'name': title, 'path': path})
        served = defaultdict(set)
        for r in rows(mode, 'APT'):
            aid = ids.get(r['ARPT_ID'])
            if aid:
                served[aid, base_key(r), r['BODY_SEQ'], r['BODY_NAME']].add(r['RWY_END_ID'] or 'Unknown')
        for (aid, bk, seq, title), runways in served.items():
            path, source = bodies.get((bk, seq, title)), base.get(bk)
            if not path or not source:
                issues['noPublishedChain'] += 1
                continue
            # No lines are inferred across a discontinuity or missing waypoint.
            def match(p):
                start, end = (path, p['path']) if mode == 'DP' else (p['path'], path)
                return start[-1][0] == end[0][0] and start[-1][2] == end[0][2]

            trans = sorted([p for p in options[bk] if match(p)], key=lambda t: t['name'])
            procedures[aid].append({'mode': mode, 'code': bk[0], 'type': source.get('GRAPHICAL_DP_TYPE', mode),
                                    'body': title, 'runways': sorted(runways), 'path': path, 'transitions': trans,
                                    'date': source['EFF_DATE'].replace('/', '-'), 'rnav': source['RNAV_FLAG']})
    dump(out / 'procedures.bin', procedures)
    preferred = defaultdict(list)
    for row in rows('PFR', 'BASE'):
        origin, dest = ids.get(row['ORIGIN_ID']), ids.get(row['DSTN_ID'])
        if origin and dest and row['ROUTE_STRING']:
            details = [row[k] for k in ['SPECIAL_AREA_DESCRIP', 'ALT_DESCRIP', 'AIRCRAFT', 'HOURS', 'ROUTE_DIR_DESCRIP', 'DESIGNATOR', 'NAR_TYPE', 'INLAND_FAC_FIX', 'COASTAL_FIX', 'DESTINATION'] if row[k]]
            preferred[origin + '-' + dest].append({'kind': 'PFR', 'id': row['PFR_TYPE_CODE'] + ' ' + row['ROUTE_NO'],
                'route': row['ROUTE_STRING'], 'limits': ' · '.join(details), 'date': row['EFF_DATE'].replace('/', '-')})
    for row in rows('CDR'):
        origin, dest = row['Orig'], row['Dest']
        if origin in icao and dest in icao:
            parts = row['Route String'].split()
            if len(parts) < 3 or parts[0] != origin or parts[-1] != dest:
                issues['otherCDREndpoints'] += 1
                continue
            preferred[origin + '-' + dest].append({'kind': 'CDR', 'id': row['RCode'], 'route': ' '.join(parts[1:-1]),
                   'limits': 'Coordination ' + row['CoordReq'] + ' · Equipment ' + row['NavEqp'] + (' · ' + row['Play'] if row['Play'] else ''),
                   'date': '', 'nm': int(row['Length']) if row['Length'].isdigit() and int(row['Length']) else None})
    dump(out / 'preferred.bin', preferred)
    meta = {'release': effective, 'sources': sources, 'bodies': sum(map(len, procedures.values())),
            'pairs': len(preferred), 'routes': sum(map(len, preferred.values())), 'skipped': dict(issues)}
    (out / 'route-sources.json').write_text(json.dumps(meta, indent=2) + '\n')
    print(cycle, 'published bodies', meta['bodies'], 'routes', meta['routes'], meta['skipped'])


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('cache', type=Path, help='Directory for the dated group subfolders')
    parser.add_argument('cycles', nargs='+')
    args = parser.parse_args()
    for item in args.cycles:
        if not (len(item) == 4 and item.isdigit()):
            parser.error('Expected the four digits of a packaged cycle')
        build(args.cache, item)
