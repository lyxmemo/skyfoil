"""Build the bundled aeronautical index from FAA NASR, d-TPP and SUA releases.
Run with Python 3.11+, shapely>=2.1, numpy, pyshp>=3 and requests. Only use
officially published effective releases. No inferences about current activity.
"""
import argparse, csv, gzip, io, json, math, re, sys, zipfile
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import requests
import shapefile
import shapely as geo

STATES = set('AL AZ AR CA CO CT DE DC FL GA ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split())
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'public' / 'aero'
BASE = 'https://nfdc.faa.gov/webContent/28DaySub/'
SUA = 'https://opendata.arcgis.com/api/v3/datasets/dd0d1b726e504137ab3c41b21835d05b_0/downloads/data?format=geojson&spatialRefId=4326'
parser = argparse.ArgumentParser()
parser.add_argument('cache', type=Path, help="Separate download directory for this cycle")
parser.add_argument('--effective', type=date.fromisoformat, default=date(2026,11,26))
parser.add_argument('--dtpp', default='2612')
parser.add_argument('--sua-date', default='2026-10-29', help="Last-modified date of the verified FAA SUA export")
parser.add_argument('--part', choices=['all','airports','airspace'], default='all')
args = parser.parse_args()
if not re.fullmatch(r'\d{4}', args.dtpp):
    parser.error('Expected a four-digit FAA chart cycle')
OUT = OUT / args.dtpp
CACHE = args.cache
CACHE.mkdir(exist_ok=True, parents=True)
OUT.mkdir(exist_ok=True, parents=True)
cycle = args.effective.strftime('%d_%b_%Y')
def download(name, url):
    p = CACHE / name
    if not p.exists():
        print('Fetching',url,flush=True)
        r = requests.get(url,timeout=180)
        r.raise_for_status()
        p.write_bytes(r.content)
    return p

def dump(name, data):
    raw = json.dumps(data,separators=(',',':'),ensure_ascii=False).encode()
    payload = gzip.compress(raw,compresslevel=7,mtime=0)
    (OUT/(name+'.bin')).write_bytes(payload)
    if len(name)>2: print(name,len(data),len(payload),flush=True)

def read(s):
    k = s.split('_')[0]
    p = download(k+'.zip', BASE+f'extra/{cycle}_{k}_CSV.zip')
    with zipfile.ZipFile(p) as z, z.open(s+'.csv') as f:
        yield from csv.DictReader(io.TextIOWrapper(f,encoding='cp1252',newline='',errors='replace'))

def num(s, digits=6):
    if not s or not str(s).strip():return None
    try:
        f = round(float(s),digits)
        return int(f) if f.is_integer() else f
    except ValueError:return None

def ll(r):
    return [num(r['LAT_DECIMAL']),num(r['LONG_DECIMAL'])]
def name(x):
    fixes = {'Intl':'International','Muni':'Municipal','Rgnl':'Regional','Exec':'Executive','Fld':'Field','Meml':'Memorial','Arpt':'Airport','Afb':'AFB','Usaf':'USAF','Nas':'NAS','Aaf':'AAF','Usa':'USA','Jrb':'JRB','Angb':'ANGB','McAs':'MCAS','Mcas':'MCAS','Nj':'NJ','Of':'of','The':'the','And':'and','Co':'Co','Llc':'LLC','Ny':'NY','Sfb':'SFB','Ap':'AP'}
    s = ' '.join(fixes.get(token,token) for token in x.title().split())
    return re.sub(r'\bMc([a-z])',lambda m:'Mc'+m[1].upper(),s[:1].upper()+s[1:]).replace("'S ","'s ")
def in_bounds(p):
    return all(p) and 23.3<p[0]<50.1 and -126<p[1]<-65.8
def build_airports():
    details,ids,airports = {},{},{}
    for a in read('APT_BASE'):
        if a['ARPT_STATUS']!='O' or a['STATE_CODE'] not in STATES: continue
        assert a['EFF_DATE']==args.effective.strftime('%Y/%m/%d'), 'NASR release mismatch'
        i = a['ARPT_ID']
        key = a['ICAO_ID'] or i
        lat,lon = ll(a)
        assert key not in ids and in_bounds([lat,lon]),(key,lat,lon)
        ids[key]=i
        airports[i]=dict(id=key,lid=i,name=name(a['ARPT_NAME']),city=name(a['CITY']),st=a['STATE_CODE'],
                         lat=lat,lon=lon,elev=num(a['ELEV']),kind=a['SITE_TYPE_CODE'],pub=a['FACILITY_USE_CODE']=='PU',
                         tw=bool(a['TWR_TYPE_CODE'] and a['TWR_TYPE_CODE']!='NON-ATCT'),rwy=0,dirs=[])
        details[i]=dict(fuel=a['FUEL_TYPES'],artcc=a['RESP_ARTCC_ID'],fss=a['FSS_NAME'],tpa=num(a['TPA']),
                        sectional=name(a['CHART_NAME']),r=[],f=[],plates=[],awos='',hours='',services=a['OTHER_SERVICES'])
    assert len({a['st'] for a in airports.values()})==49
    for t in read('ATC_BASE'):
        if d:=details.get(t['FACILITY_ID']):
            if t['TWR_HRS']:d['hours']=t['TWR_HRS']
    for w in read('AWOS'):
        if d:=details.get(w['ASOS_AWOS_ID']):
            d['awos']=' '.join([w['ASOS_AWOS_TYPE'],w['PHONE_NO']]).strip()
    ilss={}
    for q in read('ILS_BASE'):
        ilss[q['ARPT_ID'],q['RWY_END_ID']]=[q['ILS_LOC_ID'],q['LOC_FREQ'],q['COMPONENT_STATUS']]
    ends=defaultdict(list)
    for e in read('APT_RWY_END'):
        i=e['ARPT_ID']
        if i not in airports:continue
        eid=e['RWY_END_ID']
        ends[i,e['RWY_ID']].append(dict(id=eid,hdg=num(e['TRUE_ALIGNMENT']),p=ll(e),ils=e['ILS_TYPE'],
            pattern=e['RIGHT_HAND_TRAFFIC_PAT_FLAG'],vgsi=e['VGSI_CODE'],light=e['APCH_LGT_SYSTEM_CODE'],
            displaced=num(e['DISPLACED_THR_LEN']),lda=num(e['LNDG_DIST_AVBL']),loc=ilss.get((i,eid))))
    for r in read('APT_RWY'):
        i=r['ARPT_ID']
        if i not in airports:continue
        a=airports[i]; k=r['RWY_ID']; length=num(r['RWY_LEN']) or 0
        es=ends[i,k]
        details[i]['r'].append(dict(id=k,length=length,width=num(r['RWY_WIDTH']),surface=r['SURFACE_TYPE_CODE'],
                                    light=r['RWY_LGT_CODE'],ends=es))
        a['rwy']=max(a['rwy'],length)
        if es and es[0]['hdg'] is not None:
            deg=es[0]['hdg']%180
            if all(5<abs(deg-x)<175 for x in a['dirs']):a['dirs'].append(deg)
    for f in read('FRQ'):
        i=f['SERVICED_FACILITY']
        if i not in details:continue
        typ=f['SERVICED_SITE_TYPE']
        if typ not in ('AIRPORT','HELIPORT','GLIDERPORT','ULTRALIGHT','SEAPLANE BASE','BALLOONPORT') and not typ.startswith(('ASOS','AWOS')):continue
        if f['SERVICED_STATE'] and f['SERVICED_STATE']!=airports[i]['st']:continue
        k=f['FREQ_USE'].strip()
        if not k or k.endswith((' DP',' STAR')) or not f['FREQ']:continue
        call=f['PRIMARY_APPROACH_RADIO_CALL'] if k.startswith(('APCH','DEP','CLASS')) else f['TOWER_OR_COMM_CALL']
        fr=[k,f['FREQ'],f['SECTORIZATION'].strip(),call,f['REMARK'].strip()]
        if fr not in details[i]['f']:details[i]['f'].append(fr)
    xml=download('plates.xml', f'https://aeronav.faa.gov/d-tpp/{args.dtpp}/xml_data/d-TPP_Metafile.xml')
    root=ET.parse(xml).getroot()
    assert root.attrib['cycle']==args.dtpp
    assert datetime.strptime(root.attrib['from_edate'],'0901Z %m/%d/%y').date() == args.effective
    assert datetime.strptime(root.attrib['to_edate'],'0901Z %m/%d/%y').date() == args.effective+timedelta(days=28)
    for a in root.iter('airport_name'):
        i=a.attrib['apt_ident']
        if i not in details: continue
        for p in a.findall('record'):
            fn=p.findtext('pdf_name') or ''
            if p.findtext('useraction')=='D' or 'DELETED' in fn or not fn.upper().endswith('.PDF'):continue
            v=[p.findtext('chart_code'),p.findtext('chart_name'),fn]
            if v not in details[i]['plates']:details[i]['plates'].append(v)
    for st in sorted(STATES):
        dump(st,{a['id']:details[i] for i,a in airports.items() if a['st']==st})
    dump('plates',{a['id']:details[i]['plates'] for i,a in airports.items() if details[i]['plates']})
    dump('airports',list(airports.values()))
    navs=[]
    for n in read('NAV_BASE'):
        p=ll(n)
        if n['STATE_CODE'] not in STATES or not in_bounds(p) or n['NAV_STATUS']=='SHUTDOWN' or n['NAV_TYPE'] in ('FAN MARKER','VOT'):continue
        navs.append(dict(id=n['NAV_ID'],type=n['NAV_TYPE'],name=name(n['NAME']),st=n['STATE_CODE'],lat=p[0],lon=p[1],
                         freq=n['FREQ'],channel=n['CHAN'],status=n['NAV_STATUS']))
    fixes=[]
    for f in read('FIX_BASE'):
        p=ll(f)
        if not in_bounds(p) or f['COUNTRY_CODE']!='US' or f['STATE_CODE'] not in STATES:continue
        charts=f['CHARTS']
        fixes.append([f['FIX_ID'],*p,f['FIX_USE_CODE'].strip(),f['STATE_CODE'],int('ENROUTE LOW' in charts)+2*int('ENROUTE HIGH' in charts)])
    dump('navaids',navs)
    dump('fixes',fixes)
    ways=[]
    for w in read('AWY_SEG_ALT'):
        if w['AWY_LOCATION']!='C' or w['AWY_SEG_GAP_FLAG']=='Y' or not w['TO_POINT'] or w['AWY_ID'][0] not in 'VJTQ':continue
        ways.append([w['AWY_ID'],w['FROM_POINT'],w['TO_POINT'],num(w['MIN_ENROUTE_ALT']),num(w['MIN_OBSTN_CLNC_ALT']),num(w['MAG_COURSE_DIST'])])
    dump('airways',ways)
    return dict(airports=sum(a['kind']=='A' for a in airports.values()),facilities=len(airports),public=sum(a['kind']=='A' and a['pub'] for a in airports.values()),
        runways=sum(len(d['r']) for d in details.values()),frequencies=sum(len(d['f']) for d in details.values()),navs=len(navs),fixes=len(fixes),
        plates=sum(len(d['plates']) for d in details.values()),plateCycle=args.dtpp,plateEnd=root.attrib['to_edate'],plateStart=root.attrib['from_edate'])

def encode(ring):
    # Differential integer coding, in longitude / latitude order at 1e-5 degrees.
    pts=np.rint(np.asarray(ring.coords)[:,:2]*100000).astype(np.int32)
    deltas=np.diff(pts,axis=0,prepend=np.zeros((1,2),dtype=np.int32))
    out=bytearray()
    for v in deltas.ravel().tolist():
        v = -2*v-1 if v<0 else 2*v
        while v>=32:
            out.append(95+(v&31));v>>=5
        out.append(v+63)
    return out.decode('ascii')

def limit(a,k):
    val=num(a[k+'_VAL'])
    ref=a[k+'_CODE']
    if ref=='SFC': return 'SFC' if not val else f'{val} AGL'
    if ref=='UNLTD':return 'Unlimited'
    if ref=='STD':return 'FL'+str(val)
    if ref=='MSL' and val is not None:return f'{val} MSL'
    if a[k+'_DESC']=='AA':return 'Overlying airspace'
    return str(val) if val is not None else 'See chart'

def build_airspace():
    out=defaultdict(list)
    extent=geo.box(-127,23,-65,50.1)
    def push(a,geom,kind):
        if geom.is_empty or not geo.intersects(extent,geom):return
        k=a['TYPE_CODE'] if kind=='sua' else a['LOCAL_TYPE'].replace('CLASS_','')
        stage=geo.simplify(geom,0.00014 if kind=='transitions' else 0.00006,preserve_topology=True)
        if not geo.is_valid(stage):stage=geo.make_valid(stage)
        polys=[p for p in geo.get_parts(stage) if p.geom_type=='Polygon' and not p.is_empty]
        if not polys:
            polys=[p for part in geo.get_parts(stage) for p in geo.get_parts(part) if p.geom_type=='Polygon' and not p.is_empty]
        if not polys:return
        largest=max(polys,key=lambda p:p.area)
        label=geo.maximum_inscribed_circle(largest,tolerance=0.0008).coords[0] if kind!='transitions' else largest.representative_point().coords[0]
        row=dict(k=k,n=a['NAME'],s=a.get('SECTOR') or '',lo=limit(a,'LOWER'),hi=limit(a,'UPPER'),
                 lx=a.get('LOWER_DESC')=='ANI',hx=a.get('UPPER_DESC')=='TNI',ex=a.get('EXCLUSION')=='1',
                 hours=a.get('TIMESOFUSE') or a.get('WKHR_CODE') or '',remarks=a.get('REMARKS') or a.get('WKHR_RMK') or '',
                 agency=a.get('CONT_AGENT') or '',id=a.get('IDENT') or '',b=[round(float(i),5) for i in stage.bounds],
                 pos=[round(float(i),5) for i in label],rings=[encode(r) for p in polys for r in [p.exterior,*p.interiors]])
        out[kind].append(row)
    path=download('shapes.zip',BASE+f'{args.effective}/class_airspace_shape_files.zip')
    with shapefile.Reader(str(path)) as src:
        for f in src.iterShapeRecords():
            a=f.record.as_dict()
            xmin,ymin,xmax,ymax=f.shape.bbox
            if xmin>-65 or xmax<-127 or ymin>50.1 or ymax<23:continue
            # Explicit geometry parts avoid interpreting altitude as a coordinate.
            geom=geo.geometry.shape(f.shape.__geo_interface__)
            push(a,geo.force_2d(geom),'transitions' if a['LOCAL_TYPE'] in ('CLASS_E5','CLASS_E6','CLASS_E7') else 'controlled')
    for f in json.loads(download('sua.json',SUA).read_text())['features']:
        if f['geometry']:push(f['properties'],geo.geometry.shape(f['geometry']),'sua')
    for key,rows in out.items():
        print(key,Counter(a['k'] for a in rows))
        dump(key,rows)
    return dict(airspace={k:len(v) for k,v in out.items()},suaUpdated=args.sua_date)

if __name__=='__main__':
    meta=OUT/'cycle.json'
    report=json.loads(meta.read_text()) if meta.exists() else {}
    if args.part!='all' and report.get('effective',args.effective.isoformat())!=str(args.effective):raise ValueError('Rebuild all for a new cycle')
    report.update(effective=str(args.effective),next=str(args.effective+timedelta(days=28)))
    if args.part!='airspace':report.update(build_airports())
    if args.part!='airports':report.update(build_airspace())
    meta.write_text(json.dumps(report,indent=2)+'\n')
    releases = [json.loads(p.read_text()) for p in OUT.parent.glob('*/cycle.json')]
    releases.sort(key=lambda c: c['effective'])
    (ROOT/'app'/'cycles.json').write_text(json.dumps(releases,indent=2)+'\n')
    print(report)
