"""Record source provenance, verify generated artifacts and archive a reversible data release.

The archive only contains application data and indexes. Restore into a fresh
directory, then rebuild in a copy of the project. Never overwrites a live app.
"""
import argparse
import csv
import gzip
import hashlib
import io
import json
import re
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter
from datetime import date, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = 'https://nfdc.faa.gov/webContent/28DaySub/'
SUA = 'https://opendata.arcgis.com/api/v3/datasets/dd0d1b726e504137ab3c41b21835d05b_0/downloads/data?format=geojson&spatialRefId=4326'
MANIFEST = 'public/aero/release.json'


def require(test, message):
    if not test:
        raise ValueError(message)


def digest(p):
    with p.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def read(p):
    if p.suffix == '.bin':
        with gzip.open(p) as f:
            return json.load(f)
    return json.loads(p.read_text())


def describe(directory, meta, route_cache):
    release = meta['effective']
    tag = date.fromisoformat(release).strftime('%d_%b_%Y')
    sources, notes = {}, []
    dates = {}

    def source(name, path, url, stamp=None):
        sources[name] = {'sha256': digest(path), 'url': url, 'bytes': path.stat().st_size, 'date': stamp}
        if stamp:
            dates[name] = stamp
            if stamp != release:
                notes.append(name + ' record date ' + stamp)

    unknown = Counter()
    for table in ['APT_BASE', 'ATC_BASE', 'AWOS', 'AWY_SEG_ALT', 'FIX_BASE', 'FRQ', 'ILS_BASE', 'NAV_BASE']:
        mode = table.split('_')[0]
        path = directory / (mode + '.zip')
        with zipfile.ZipFile(path) as z:
            require(z.testzip() is None, 'Bad archive ' + mode)
            with z.open(table + '.csv') as f:
                stamps = set()
                for row in csv.DictReader(io.TextIOWrapper(f, encoding='cp1252', errors='replace')):
                    stamps.add(row['EFF_DATE'].replace('/', '-'))
                    if mode == 'AWY':
                        reason = ('otherRegion' if row['AWY_LOCATION'] != 'C' else 'flaggedGap' if row['AWY_SEG_GAP_FLAG'] == 'Y'
                                  else 'noDestination' if not row['TO_POINT'] else 'otherFamily' if row['AWY_ID'][0] not in 'VJTQ' else 'indexed')
                        unknown[reason] += 1
        require(len(stamps) == 1, 'Inconsistent release stamp ' + mode)
        stamp = stamps.pop()
        require(stamp == release or (mode == 'AWY' and (date.fromisoformat(release)-date.fromisoformat(stamp)).days == 28),
                'Wrong source date ' + mode)
        source(mode, path, BASE+f'extra/{tag}_{mode}_CSV.zip', stamp)

    volume = meta['plateCycle']
    xml = directory / 'plates.xml'
    header = next(ET.iterparse(xml, events=('start',)))[1].attrib
    require((header['cycle'], header['from_edate'], header['to_edate']) ==
            (volume, meta['plateStart'], meta['plateEnd']), 'd-TPP source mismatch')
    source('d-TPP', xml, f'https://aeronav.faa.gov/d-tpp/{volume}/xml_data/d-TPP_Metafile.xml', release)
    with zipfile.ZipFile(directory/'shapes.zip') as z:
        require(z.testzip() is None and any(k.endswith('.shp') for k in z.namelist()), 'Invalid shape archive')
    source('Class airspace', directory/'shapes.zip', BASE+release+'/class_airspace_shape_files.zip')
    require(read(directory/'sua.json').get('features'), 'Empty SUA')
    source('SUA', directory/'sua.json', SUA, meta['suaUpdated'])
    routes = read(ROOT/'public/aero'/volume/'route-sources.json')
    require(routes['release'] == release, 'Route package mismatch')
    for name, r in routes['sources'].items():
        path = route_cache / tag / (name+'.zip')
        require(r['url'] == BASE+f'extra/{tag}_{name}_CSV.zip' and r['sha256'] == digest(path), 'Wrong route source')
        stamps = {stamp.replace('/', '-') for t in r['tables'].values() for stamp in t['dates']}
        require((name == 'CDR' and not stamps) or len(stamps) == 1, 'Unexpected route dates')
        stamp = next(iter(stamps), None)
        require(stamp is None or (date.fromisoformat(release)-date.fromisoformat(stamp)).days in [0, 28], 'Wrong route date')
        source(name, path, r['url'], stamp)
    return {'cycle': volume, 'sources': sources, 'dateNotes': notes, 'rawAirways': dict(unknown)}


def summary(root):
    editions = read(root/'app/cycles.json')
    charts = read(root/'app/sectional.json')
    require(editions and charts, 'Empty cycle list')
    for schedule in [editions, charts]:
        for i, item in enumerate(schedule):
            if i:
                require(schedule[i-1]['next'] == item['effective'], 'Gap or overlap')
            require(date.fromisoformat(item['effective']) + timedelta(days=28 if schedule is editions else 56) == date.fromisoformat(item['next']), 'Invalid cycle interval')
    reports, previous, last = [], None, {}
    for c in editions:
        id_ = c['plateCycle']
        require(re.fullmatch(r'\d{4}', id_), 'Bad edition')
        package = root/'public/aero'/id_
        provenance = read(package/'provenance.json')
        require(provenance['cycle'] == id_ and len(provenance['sources']) >= 15, 'Missing source manifest')
        require(read(package/'cycle.json') == c, 'Embedded cycle disagrees with index')
        for field, name in [('plateStart','effective'), ('plateEnd','next')]:
            require(str(datetime.strptime(c[field], '0901Z %m/%d/%y').date()) == c[name], 'Bad chart dates')
        def table(name):
            return read(package/(name+'.bin'))
        airports, plates, routes = table('airports'), table('plates'), read(package/'route-sources.json')
        lookup = {a['id']:a for a in airports}
        states = {a['st'] for a in airports}
        require(len(airports)==len(lookup) and len(states)==49 and 'DC' in states and not states.intersection(['AK','HI']), 'Directory coverage')
        require(all(23 < a['lat'] < 50.1 and -126 < a['lon'] < -65.8 for a in airports), 'Coordinate bounds')
        require(all(x in lookup for x in ['KSFO','KJFK','KLAX','KORD','KMIA','KATL','KSAV','KSEA']), 'Missing airport sample')
        require(abs(lookup['KSFO']['lat']-37.62)<.02 and abs(lookup['KSFO']['lon']+122.38)<.02, 'KSFO sample moved')
        require(any('28L/R' in p[1] for p in plates['KSFO']), 'Missing parallel approach fixture')
        details = {k:v for st in sorted(states) for k,v in table(st).items()}
        require(set(lookup) == set(details) and plates == {k:v['plates'] for k,v in details.items() if v['plates']}, 'Detail or plate index mismatch')
        counts = {'facilities': len(airports), 'airports':sum(a['kind']=='A' for a in airports),
                  'public': sum(a['kind']=='A' and a['pub'] for a in airports),
                  'runways':sum(len(d['r']) for d in details.values()), 'frequencies':sum(len(d['f']) for d in details.values()),
                  'plates':sum(map(len, plates.values())), 'navs':len(table('navaids')), 'fixes':len(table('fixes'))}
        require(all(c[k] == v and v>0 for k,v in counts.items()), 'Published counts differ')
        for name in ['sua','controlled','transitions']:
            counts[name] = len(table(name))
            require(c['airspace'][name] == counts[name] > 0, 'Airspace mismatch')
        field_data=table('services')
        require(set(lookup)==set(field_data),'Field services coverage mismatch')
        counts.update(remarks=sum(len(x['remarks']) for x in field_data.values()),managers=sum(bool(x['manager']) for x in field_data.values()))
        counts.update(airways=len(table('airways')), procedures=sum(map(len, table('procedures').values())),
                      routes=sum(map(len, table('preferred').values())))
        require(counts['airways'] == provenance['rawAirways']['indexed'], 'Airway count mismatch')
        require(counts['procedures'] == routes['bodies'] and counts['routes'] == routes['routes'], 'Route count mismatch')
        added, dropped, shifted = [], [], []
        if previous:
            added = sorted(lookup.keys()-previous.keys())
            dropped = sorted(previous.keys()-lookup.keys())
            shifted = sorted(k for k in previous.keys() & lookup.keys() if
                             max(abs(lookup[k][a]-previous[k][a]) for a in ['lat','lon'])>.001)
            require(all(abs(v - last[k]) < max(100, last[k]*0.10) for k, v in counts.items()), 'Large change. Inspect source tables before recording.')
            if id_ == '2613':
                require({'3HO','72F','3I2'} <= set(dropped), 'Unexpected change in retired IDs')
        reports.append({'id':id_, 'effective':c['effective'], 'next':c['next'], 'counts':counts,
                        'delta':{k:v-last[k] for k,v in counts.items()} if last else {},
                        'added':added, 'dropped':dropped, 'shifted':shifted, 'notes':provenance['dateNotes'],
                        'airways': provenance['rawAirways']})
        previous, last = lookup, counts
    for chart in charts:
        names = chart['tiles']
        require(len(names)==len(set(names)) and {s.split('-')[0] for s in names}==set('34567'), 'Sectional scale coverage')
        for name in names:
            require(re.fullmatch(r'[3-7]-\d+-\d+',name), 'Invalid tile name')
            data=(root/'public/sectional'/chart['effective']/(name+'.webp')).read_bytes()
            require(data[:4]==b'RIFF' and data[8:12]==b'WEBP' and int.from_bytes(data[4:8],'little')+8==len(data), 'Broken WebP')
    files = {}
    paths=[root/'app/cycles.json', root/'app/sectional.json']
    for folder in ['aero','sectional','terrain']:
        paths.extend(sorted((root/'public'/folder).rglob('*')))
    for p in paths:
        if not p.is_file() or p.name.startswith('.'):
            continue
        name = p.relative_to(root).as_posix()
        if name == MANIFEST:
            continue
        require(not p.is_symlink() and p.suffix in {'.json','.webp','.pbf','.bin'}, 'Unexpected file '+name)
        files[name] = {'bytes':p.stat().st_size,'sha256':digest(p)}
    return {'schema':1,'releases':reports,'sectionals':[{**item,'tiles':len(item['tiles'])} for item in charts], 'files':files}


def check(root):
    known = read(root/MANIFEST)
    for name,row in known['files'].items():
        p=root/name
        require(p.is_file() and p.stat().st_size==row['bytes'] and digest(p)==row['sha256'], 'File mismatch '+name)
    require(known==summary(root), 'Rebuild and review the data manifest')
    print('Verified',len(known['files']),'artifacts and',len(known['releases']),'cycles.')
    return known


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('action',choices=['record','verify','pack','restore'])
    parser.add_argument('--source',action='append',default=[],metavar='2612=path')
    parser.add_argument('--route-cache',type=Path)
    parser.add_argument('--zip',type=Path)
    parser.add_argument('--dest',type=Path)
    args=parser.parse_args()
    if args.action=='record':
        sources=dict(x.split('=',1) for x in args.source)
        for c in read(ROOT/'app/cycles.json'):
            edition=c['plateCycle']
            if edition in sources:
                info=describe(Path(sources[edition]), c, args.route_cache)
                (ROOT/'public/aero'/edition/'provenance.json').write_text(json.dumps(info,indent=2)+'\n')
        result=summary(ROOT)
        for r in result['releases']:
            print(r['id'],r['delta'],r['notes'])
        (ROOT/MANIFEST).write_text(json.dumps(result,separators=(',',':'))+'\n')
    if args.action=='restore':
        require(args.dest and not args.dest.exists(), 'Use a fresh destination directory')
        with tempfile.TemporaryDirectory(dir=args.dest.parent) as td:
            staged=Path(td)/'release'
            with zipfile.ZipFile(args.zip) as z:
                require(sum(i.file_size for i in z.infolist())<1024**3,'Package too large')
                require(len(z.namelist())==len(set(z.namelist())),'Duplicate paths')
                for name in z.namelist():
                    require(re.fullmatch(r'(?:app/(?:cycles|sectional)\.json|public/(?:aero|sectional|terrain)/[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)?\.(?:json|bin|webp|pbf))',name),'Invalid package name')
                    z.extract(name,staged)
            check(staged)
            staged.rename(args.dest)
    else:
        result=check(ROOT)
        if args.action=='pack':
            with zipfile.ZipFile(args.zip,'x',compression=zipfile.ZIP_DEFLATED) as z:
                for name in [MANIFEST,*result['files']]:
                    z.write(ROOT/name,name)
            print('Package SHA-256',digest(args.zip))


if __name__ == '__main__':
    main()
