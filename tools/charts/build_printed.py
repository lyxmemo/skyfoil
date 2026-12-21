"""Compile a local index of printed FAA text, including sheet marginalia.

Run python tools/charts/build_printed.py path/to/ocr path/to/working-directory
Requires pyproj, shapely and numpy. Each OCR stream is tied to one input
GeoTIFF by digest. Text and bounding boxes remain in source pixels, even
when an independent FAA record helps resolve the label.
"""
from __future__ import annotations
from collections import defaultdict,Counter
from dataclasses import dataclass
from functools import lru_cache
import gzip
import hashlib
import json
import math
import re
from pathlib import Path
import sqlite3
import sys
import time
import unicodedata

import numpy as np
from pyproj import CRS,Transformer
from shapely.geometry import Polygon
from shapely.ops import unary_union
from shapely import contains_xy
from frames import ll,xy

ROOT=Path(__file__).resolve().parents[2]
PACK=ROOT/'local-charts'
INDEX={s['id']:s for s in json.loads((ROOT/'app/atlas-index.json').read_text())}
EDITS=('2612','2613')
MODES=('raw','type','blue','wine')
GEO=sqlite3.connect('file:'+str(PACK/'geography.sqlite')+'?mode=ro',uri=True)
# The FAA engraves a slashed zero in identifiers. Vision can return
# either case of Ø. Preserve the facsimile string but normalize its key.
ZERO=str.maketrans({'Ø':'0','ø':'0'})
NONKEY=re.compile('[^A-Z0-9]')
NOISE=re.compile(r'[\x00-\x1f\x7f]')
NUMBER=re.compile(r'\d+')
WORD=re.compile('[A-Z0-9]+')

@lru_cache(30000)
def key(s):
    return NONKEY.sub('',unicodedata.normalize('NFD',s.translate(ZERO).upper()).encode('ascii','ignore').decode())

def in_box(rect,x,y):
    l,t,r,b=rect
    return l<=x<r and t<=y<b
def in_inset(inset,x,y):
    return in_box(inset['frame'],x,y) and not ('notch' in inset and x<inset['notch'][0] and y<inset['notch'][1])

class Grid:
    def __init__(self,s):
        self.page=page=INDEX[s]
        self.w,self.h=page['size']
        self.dx,_,_,self.dy,self.l,self.t=page['tfw']
        lat,lon,a,b=page['crs']
        crs=CRS.from_proj4(f'+proj=lcc +lat_0={lat} +lon_0={lon} +lat_1={a} +lat_2={b} +datum=NAD83 +units=m')
        self.xy=Transformer.from_crs('EPSG:4326',crs,always_xy=True)
        self.ll=Transformer.from_crs(crs,'EPSG:4326',always_xy=True)
        self.insets=page.get('insets',[])
        self.main=unary_union([Polygon(r) for r in page['coverage']]).buffer(.009) if 'coverage' in page else None
        if self.main:
            self.bounds=self.main.bounds
        else:
            l,t,r,b=page['frame']
            c=[self.ll.transform(self.l+x*self.dx,self.t+y*self.dy) for x in [l,r,(l+r)/2] for y in [t,b]]
            self.bounds=[min(a for a,b in c),min(b for a,b in c),max(a for a,b in c),max(b for a,b in c)]

    def positions(self,lines):
        x=np.array([r.x for r in lines],dtype=float)
        y=np.array([r.y for r in lines],dtype=float)
        lng,lat=self.ll.transform(self.l+x*self.dx,self.t+y*self.dy)
        mask=contains_xy(self.main,lng,lat) if self.main else None
        for i,r in enumerate(lines):
            inset=next((panel for panel in self.insets if in_inset(panel,r.x,r.y)),None)
            if inset:
                u,v=ll(inset['grid'],r.x,r.y)
            elif mask[i] if mask is not None else (in_box(self.page['frame'],r.x,r.y) and not any(in_box(m,r.x,r.y) for m in self.page.get('mask',[]))):
                u,v=lng[i],lat[i]
            else:
                continue
            r.lon=round(float(u),6)
            r.lat=round(float(v),6)

    def project(self,rows):
        if not rows:return
        u=np.array([p['lon'] for p in rows],dtype=float)
        v=np.array([p['lat'] for p in rows],dtype=float)
        xx,yy=self.xy.transform(u,v)
        xx=(xx-self.l)/self.dx
        yy=(yy-self.t)/self.dy
        for i in np.flatnonzero((xx>0)&(xx<self.w)&(yy>0)&(yy<self.h)):
            if any(in_inset(a,xx[i],yy[i]) for a in self.insets):continue
            yield rows[i],float(xx[i]),float(yy[i])
        for a in self.insets:
            lo,la=a['grid'][:2]
            for i in np.flatnonzero((abs(u-lo)<6)&(abs(v-la)<5)):
                x,y=xy(a['grid'],u[i],v[i])
                if in_inset(a,x,y):yield rows[i],float(x),float(y)

    def geo_rows(self,table,cols):
        boxes=[self.bounds]
        for a in self.insets:
            l,t,r,b=a['frame']
            pts=[ll(a['grid'],x,y) for x in (l,r) for y in (t,b)]
            boxes.append([min(a for a,b in pts),min(b for a,b in pts),max(a for a,b in pts),max(b for a,b in pts)])
        seen=set()
        names=cols.split(',')
        for west,south,east,north in boxes:
            select=','.join('f.'+k for k in names)
            sql=f'SELECT {select} FROM {table}_map b CROSS JOIN {table} f ON f.rowid=b.id WHERE b.l<=? AND b.r>=? AND b.b<=? AND b.t>=?'
            for record in GEO.execute(sql,(east+.12,west-.12,north+.12,south-.12)):
                if record[0] in seen:continue
                seen.add(record[0])
                yield dict(zip(names,record))

@dataclass(slots=True)
class Line:
    x:int
    y:int
    w:int
    h:int
    name:str
    confidence:int
    margin:int
    modes:set
    code:str
    kind:str='Text'
    link:str|None=None
    lat:float|None=None
    lon:float|None=None
    @property
    def aviation(self):
        return bool(self.modes & {'wine','blue'})
    @property
    def priority(self):
        return (self.margin>15,self.confidence,self.name.isascii(),self.margin>4,'raw' in self.modes,-self.h)

def readlines(source,ed,s):
    page=INDEX[s]
    sha=page['sources'][ed]['sha']
    w0,h0=page['size']
    data=[]
    for mode in MODES:
        with gzip.open(source/ed/mode/(s+'.jsonl.gz'),'rt') as f:
            info=json.loads(next(f))
            assert info==dict(mode=mode,edition=ed,sheet=s,sha=sha,version=1)
            for row in f:
                x,y,w,h,name,q,m=json.loads(row)
                name=NOISE.sub(' ',name).strip()[:240]
                code=key(name)
                if (len(code)<2 or q<.25 or w<11 or h<8 or h>180 or w>2010 or
                    x<0 or y<0 or x+w>w0+3 or y+h>h0+3):continue
                if len(code)*3>w+4:continue
                data.append(Line(x+w//2,y+h//2,w,h,name,round(q*100),m,{mode},code))
    # Duplicate OCR observations of one line are common across overlapping
    # reads and isolated ink channels. Retain separate physical occurrences.
    data.sort(key=lambda r:r.priority,reverse=True)
    output=[]
    by_key=defaultdict(list)
    for r in data:
        others=by_key[(r.code,r.x//128,r.y//128)]
        duplicate=None
        for u in range((r.x-14)//128,(r.x+14)//128+1):
            for v in range((r.y-9)//128,(r.y+9)//128+1):
                for z in by_key.get((r.code,u,v),()):
                    if abs(r.x-z.x)<=min(14,.3*z.w) and abs(r.y-z.y)<=min(9,.5*z.h):
                        duplicate=z
                        break
        if duplicate:
            duplicate.modes.update(r.modes)
            continue
        others.append(r)
        output.append(r)
    for r in output:
        if 'blue' in r.modes:r.kind='Blue text'
        elif 'wine' in r.modes:r.kind='Magenta text'
        elif 'type' in r.modes:r.kind='Black text'
        elif r.code.isdigit():r.kind='Number'
    return output

# Resolve a label only to a nearby independently projected record. Identifiers
# in parentheses, text on a second line and name abbreviations all occur in
# FAA charts. Never infer a facility from its city or from a partial spelling.
SHORT={
    'FIELD':'FLD','MUNICIPAL':'MUNI','INTERNATIONAL':'INTL','REGIONAL':'RGNL','MEMORIAL':'MEML',
    'MOUNTAIN':'MTN','COUNTY':'CO','AIRPORT':'ARPT','STATE':'ST','NATIONAL':'NTL',
    'AIRFIELD':'AFLD','AIRPARK':'AIRPARK','PRAIRIE':'PR','SAINT':'ST','MOUNT':'MT',
    'PUBLIC':'PUB','SPRINGS':'SPGS','FORT':'FT','POINT':'PT','VALLEY':'VLY','ISLAND':'IS',
    'LAKE':'LK','UNIVERSITY':'UNIV','EXECUTIVE':'EXEC','MUNICIPALITY':'MUNI','STATION':'STA',
    'METROPOLITAN':'METRO','CENTER':'CTR','RIVER':'RIV','NORTH':'N','SOUTH':'S','WEST':'W','EAST':'E'
}
def wording(s):
    return ''.join(SHORT.get(w,w) for w in WORD.findall(s.translate(ZERO).upper()))
def names(s):
    a={key(s),wording(s)}
    if ' & ' in s:a|={key(s.replace('&','and')),wording(s.replace('&','and'))}
    return {v for v in a if v}
def rough(r,x,y):
    return math.hypot(max(0,abs(r.x-x)-r.w/2),max(0,abs(r.y-y)-r.h/2))

@lru_cache(2)
def directory(ed):
    def table(file):
        return json.load(gzip.open(ROOT/'public/aero'/ed/(file+'.bin')))
    rows=[]
    for p in table('airports'):
        ids={p['id'],p['lid']}
        labels=names(p['name'])
        both={name+ident for name in labels for ident in ids}
        rows.append(dict(**p,prefix='a:'+p['id'],kind0='Airport',IDs=ids,names=labels,terms=ids|labels|both))
    for p in table('navaids'):
        ids={p['id']}
        labels=names(p['name'])
        both={name+p['id'] for name in labels}
        rows.append(dict(**p,prefix='n:'+p['id']+':'+p['type']+':'+p['st'],kind0='Navaid',IDs=ids,names=labels,terms=ids|labels|both))
    for ident,lat,lon,typ,st,charts in table('fixes'):
        if len(ident)<4:continue
        rows.append(dict(id=ident,lat=lat,lon=lon,st=st,prefix='f:'+ident,kind0='VFR waypoint' if typ=='VFR' else 'Fix',IDs={ident},names=set(),terms={ident}))
    return rows

def candidates(records):
    terms=defaultdict(list)
    for p,x,y in records:
        for label in p['terms']:
            terms[label].append((p,x,y))
    return terms

def direct(r,terms):
    text=r.name.translate(ZERO).upper().strip()
    checks={r.code}
    if not r.code.isdigit() and ' ' in text:
        checks.add(wording(text))
    if r.code.startswith('PVT'):checks.add(r.code[3:])
    match=re.search(r'[\(\[]\s*([A-Z0-9]{3,5})\s*[\)\]]',text)
    if match:checks.add(match[1])
    if r.code.startswith('VOR'):checks.add(re.sub('^VOR(?:TAC|DME)?','',r.code))
    if 'blue' in r.modes:
        m=re.search(r'1(?:0[89]|1[0-7])\.\d{1,2}\s+([A-Z]{2,3})\b',text)
        if m:checks.add(m[1])
    options={}
    for code in checks:
        for p,x,y in terms.get(code,()):
            if not code or len(code)<2:continue
            d=rough(r,x,y)
            name=code in p['names']
            ident=code in p['IDs']
            is_apt=p['kind0']=='Airport'
            is_nav=p['kind0']=='Navaid'
            if not is_apt and not is_nav:
                if d>95 or r.name!=r.name.upper() or r.w>230:continue
                score=d+70
            else:
                if d>(275 if is_apt else 380) or r.w>650 or r.h>66:continue
                if name and (len(code)<3 or code in ('TOWER','AIRPORT','PRIVATE','RANCH','FIELD','LAKE','STADIUM','BRIDGE','DAM','PARK','TOWN')):continue
                if not ident and not name and len(code)<6:continue
                if name and not r.aviation and (r.name!=r.name.upper() or 'type' in r.modes or (d>110 and len(code)<7)):continue
                if name and is_nav and ('wine' in r.modes or ('blue' not in r.modes and d>170)):continue
                if ident and not match and is_apt and not r.aviation and (len(code)<4 or d>100):continue
                if ident and not match and is_nav and ('blue' not in r.modes or d>380):continue
                if ident and r.name!=r.name.upper() and not match:continue
                if code.isdigit():continue
                score=d-(80 if match and ident else 0)-(50 if not name and not ident else 0)
            if score<options.get(p['prefix'],(1e5,))[0]:options[p['prefix']]=score,p,x,y
    ranked=sorted(options.values(),key=lambda o:(o[0],o[1]['prefix']))
    if not ranked or len(ranked)>1 and ranked[1][0]-ranked[0][0]<45:return
    return ranked[0][1:]

def neighbor(grid,r,radius):
    for a in range((r.x-radius)//96,(r.x+radius)//96+1):
        for b in range((r.y-radius)//96,(r.y+radius)//96+1):
            for z in grid.get((a,b),()):
                if z is not r and max(abs(r.x-z.x),abs(r.y-z.y))<=radius:yield z

def spatial(lines):
    d=defaultdict(list)
    for r in lines:d[(r.x//96,r.y//96)].append(r)
    return d

def field_info(z,r,p):
    dx=abs(z.x-r.x)
    dy=z.y-r.y
    if z.h>60 or z.h<9 or z.w>380:return
    if ('blue' in r.modes and 'wine' in z.modes) or ('wine' in r.modes and 'blue' in z.modes):return
    if p['kind0']=='Navaid':
        if abs(dy)>68 or dx>148:return
        freq=key(p.get('freq') or '')
        if len(freq)>=3 and freq in z.code and ('blue' in z.modes or p['id'] in z.code):return 'Navaid data'
        if (z.code in (p['id'],key(p.get('channel') or '')) or z.code=='CHAN'+key(p.get('channel') or '')) and dx<112:return 'Navaid data'
        return
    if dy<-75 or dy>129 or dx>max(102,r.w*.58+10):return
    if z.code in {'PVT','PRIV','PRIVATE'} and not p['pub'] and -65<dy<0 and dx<69:return 'Private airport'
    if dy<0 and any(word in z.code for word in ['CTAF','UNICOM','ATIS','AWOS','ASOS','TWR','CT']) and dx<90 and z.aviation:return 'Airport data'
    if z.code in p['IDs'] and dx<150 and abs(dy)<46:return 'Airport ID'
    if not NUMBER.search(z.code) or not 3<dy<124:return
    elev=str(p['elev'])
    rwy=str(round((p.get('rwy') or 0)/100))
    numbers=NUMBER.findall(z.name)
    if dx<=110 and dy<82:
        if p['elev'] is not None and (elev in numbers or (len(elev)>2 and z.code.startswith(elev))):
            if z.aviation or rwy in numbers or dx<60:return 'Airport data'
        if (rwy in numbers or (len(rwy)>=2 and z.code.endswith(rwy))) and z.aviation and '-' in z.name:
            return 'Airport data'
    if not z.aviation or dx>116:return
    if re.search(r'\b1[123]\d[.,]\d{1,3}\b',z.name):return 'Airport data'
    if re.search(r'\d{2,5}\s*[L*]?\s*[-–]\s*\d{1,3}',z.name) and dy<58 and dx<80:return 'Airport data'

def aviation(grid,ed,lines):
    terms=candidates(grid.project(directory(ed)))
    index=spatial(lines)
    accepted=[]
    for r in lines:
        if r.lat is None and not r.aviation:continue
        if r.code.isdigit() or r.w>690 or r.h>85 or r.code in ('PVT','PRIVATE'):continue
        obj=direct(r,terms)
        if obj:
            p,x,y=obj
            r.kind=p['kind0']
            r.link=p['prefix']
            if p['kind0'] in ('Airport','Navaid'):accepted.append((r,p))
    # Common two-line airport names should activate from either line.
    for r in lines:
        if r.link or not r.aviation or r.name.upper()!=r.name or r.code.isdigit() or r.w>480:continue
        if r.code in ('PVT','ARPT','PRIVATE'):continue
        for z in neighbor(index,r,72):
            if z.link or not z.aviation or not 12<=z.y-r.y<=48 or abs(z.x-r.x)>47:continue
            pair=r.code+z.code
            compact=wording(r.name+' '+z.name)
            possible=[(p,x,y) for k in {pair,compact} for p,x,y in terms.get(k,()) if p['kind0']=='Airport' and rough(r,x,y)<245]
            if len({p['prefix'] for p,x,y in possible})!=1:continue
            p=possible[0][0]
            r.link=z.link=p['prefix']
            r.kind=z.kind=p['kind0']
            accepted.extend(((r,p),(z,p)))
            break
    nearby=defaultdict(dict)
    for r,p in accepted:
        for z in neighbor(index,r,166):
            if z.link:continue
            kind=field_info(z,r,p)
            if not kind:continue
            d=math.hypot(z.x-r.x,z.y-r.y)
            nearby[id(z)][p['prefix']]=d,z,p,kind
    for candidates0 in nearby.values():
        opts=sorted(candidates0.values(),key=lambda k:k[0])
        if len(opts)>1 and opts[1][0]-opts[0][0]<46:continue
        d,z,p,kind=opts[0]
        z.kind=kind
        z.link=p['prefix']

def geography(grid,lines):
    # A nearby official record with the same complete name is a possible
    # correspondence. Neither the label center nor this identification
    # supersedes the coordinate in GNIS.
    labels={r.code for r in lines if not r.link and r.lat and len(r.code)>=3 and not r.code.isdigit()}
    places=defaultdict(list)
    rows=[p for p in grid.geo_rows('names','id,key,lat,lon,kind') if p['key'] in labels]
    for p,x,y in grid.project(rows):
        places[p['key']].append((p,x,y))
    for r in lines:
        if r.link or not r.lat or not r.code in places or r.aviation:continue
        nearby=sorted((rough(r,x,y),p['id']) for p,x,y in places[r.code] if rough(r,x,y)<(95 if r.code.isupper() and len(r.code)<5 else 188))
        if nearby and (len(nearby)==1 or nearby[1][0]-nearby[0][0]>60):
            r.kind='Place label'
            r.link='g:'+str(nearby[0][1])

DDL="""
 PRAGMA page_size=8192;
 PRAGMA journal_mode=OFF;
 PRAGMA synchronous=OFF;
 PRAGMA temp_store=MEMORY;
 PRAGMA cache_size=-65536;
 PRAGMA user_version=2;
 CREATE TABLE sheets(id INTEGER PRIMARY KEY,ed TEXT,sheet TEXT,sha TEXT,records INTEGER,UNIQUE(ed,sheet));
 CREATE TABLE labels(id INTEGER PRIMARY KEY,ed TEXT,sheet TEXT,x INTEGER,y INTEGER,w INTEGER,h INTEGER,
                     name TEXT,key TEXT,kind TEXT,lat REAL,lon REAL,link TEXT,confidence INTEGER,page INTEGER,glyph TEXT);
 CREATE TABLE chart_links(ed TEXT,link TEXT,record INTEGER, PRIMARY KEY(ed,link,record)) WITHOUT ROWID;
 CREATE TABLE aliases(ed TEXT,key TEXT,record INTEGER, PRIMARY KEY(ed,key,record)) WITHOUT ROWID;
 CREATE VIRTUAL TABLE mark_map USING rtree(id,l,r,t,b);
 CREATE VIRTUAL TABLE boxes USING rtree_i32(id,l,r,t,b,a,z);
"""
def generate(source,working):
    version=hashlib.sha256(Path(__file__).read_bytes()+(ROOT/'app/atlas-index.json').read_bytes()).hexdigest()[:12]
    for s in sorted(INDEX,key=lambda s:not s.startswith('Seattle')):
        g=Grid(s)
        for ed in EDITS:
            f=working/ed/(s+'.gz')
            if f.exists():
                with gzip.open(f,'rt') as r:
                    if r.readline().strip()==version:continue
            f.parent.mkdir(exist_ok=True,parents=True)
            start=time.time()
            rows=readlines(source,ed,s)
            g.positions(rows)
            aviation(g,ed,rows)
            geography(g,rows)
            tmp=f.with_suffix('.work')
            with gzip.open(tmp,'wt',compresslevel=2) as z:
                z.write(version+'\n')
                for r in sorted(rows,key=lambda r:(r.y//256,r.x//256,r.y,r.x,r.code)):
                    z.write(json.dumps((r.x,r.y,r.w,r.h,r.name,r.code,r.kind,r.lat,r.lon,r.link,r.confidence),ensure_ascii=False,separators=(',',':'))+'\n')
            tmp.replace(f)
            print(ed,s,len(rows),len(set(r.link for r in rows if r.kind=='Airport')),round(time.time()-start,2),flush=True)


def alias_box_text(marks,rows):
    # A box often spans several unrelated OCR observations. Search a
    # well-contained line as part of the whole notice even when the
    # more legible isolated ink channel misses the last letter or digit.
    bins = defaultdict(list)
    for r in marks:
        if r.glyph['code']!='placard' and not (r.glyph['code']=='field' and r.glyph['shape']=='label'):continue
        for x,y,w,h in r.boxes:
            for i in range((x-w//2)//256,1+(x+w//2)//256):
                for j in range((y-h//2)//256,1+(y+h//2)//256):
                    bins[i,j].append((r,x,y,w,h))
    for row in rows:
        u,v,width,height,_,term,kind,_,_,link,quality = row
        group=bins.get((u//256,v//256),())
        if link and link.startswith('a:'):
            # A black city label can have precisely the same name as an
            # adjacent facility. Never resolve it to an airport by that name.
            # Retain the transcript even when a proposed link is removed.
            if not any(r.glyph.get('facility')==link and abs(x-u)+width*.32<=w*.54+5
                       and abs(y-v)<=h*.44+1 for r,x,y,w,h in group):
                row[9]=None
                row[6]='Text'
        if quality<65 or len(term)<3 or height>75:continue
        for r,x,y,w,h in group:
            if link and link!=r.glyph.get('facility'):continue
            if abs(x-u)+width*.4<=w*.5 and abs(y-v)+height*.27<=h*.5:
                r.terms.append(term)

def compact(working):
    from build_symbols import get_marks
    stage=PACK/'printed.next'
    stage.unlink(missing_ok=True)
    db=sqlite3.connect(stage)
    db.executescript(DDL)
    version=None
    for ed in EDITS:
        marks=get_marks(ed,INDEX,Grid,in_inset)
        for s,page in sorted(INDEX.items()):
            path=working/ed/(s+'.gz')
            with gzip.open(path,'rt') as src:
                v=next(src).strip()
                if version is None:version=v
                assert v==version
                data=[json.loads(r) for r in src]
            alias_box_text(marks[s],data)
            ix=db.execute('INSERT INTO sheets(ed,sheet,sha,records) VALUES(?,?,?,?)',(ed,s,page['sources'][ed]['sha'],len(data)+len(marks[s]))).lastrowid
            db.executemany('INSERT INTO labels(ed,sheet,x,y,w,h,name,key,kind,lat,lon,link,confidence,page) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                ((ed,s,*r,ix)for r in data))
            begin=db.execute('SELECT COALESCE(MAX(id),0)+1 FROM labels').fetchone()[0]
            db.executemany('INSERT INTO labels(id,ed,sheet,page,x,y,w,h,name,key,kind,lat,lon,link,confidence,glyph) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                ((i,ed,s,ix,*mark.record(page)) for i,mark in enumerate(marks[s],begin)))
            db.executemany('INSERT INTO chart_links VALUES(?,?,?)',
                ((ed,k,i) for i,m in enumerate(marks[s],begin)
                 for k in (m.glyph.get('facility'),m.glyph.get('station'),m.glyph.get('shared'))
                 if isinstance(k,str)))
            db.executemany('INSERT INTO aliases VALUES(?,?,?)',
                ((ed,k,i) for i,m in enumerate(marks[s],begin) for k in sorted(m.aliases())))
        print('Indexing',ed,dict(db.execute('SELECT kind,count(*) FROM labels WHERE ed=? GROUP BY kind',(ed,))),flush=True)
    db.executescript("""
       INSERT INTO boxes SELECT id,x-w/2,x+(w+1)/2,y-h/2,y+(h+1)/2,page,page FROM labels;
       INSERT INTO mark_map SELECT id,lon,lon,lat,lat FROM labels WHERE glyph IS NOT NULL AND lat IS NOT NULL;
       CREATE INDEX print_key ON labels(ed,key);
       CREATE INDEX print_kind ON labels(ed,kind,lat,lon) WHERE glyph IS NOT NULL;
       CREATE INDEX print_link ON labels(ed,link) WHERE link IS NOT NULL;
       ANALYZE;
    """)
    db.commit()
    assert db.execute("SELECT rtreecheck('boxes')").fetchone()[0]=='ok'
    assert db.execute("SELECT rtreecheck('mark_map')").fetchone()[0]=='ok'
    assert db.execute("SELECT COUNT(*) FROM labels WHERE glyph IS NOT NULL AND NOT json_valid(glyph)").fetchone()[0]==0
    assert db.execute("SELECT COUNT(*) FROM aliases WHERE record NOT IN(SELECT id FROM labels)").fetchone()[0]==0
    assert db.execute('PRAGMA quick_check').fetchone()[0]=='ok'
    assert db.execute('SELECT COUNT(*) FROM sheets').fetchone()[0]==len(INDEX)*2
    assert db.execute('SELECT COUNT(*) FROM labels').fetchone()==db.execute('SELECT COUNT(*) FROM boxes').fetchone()
    db.close()
    stage.replace(PACK/'printed.sqlite')
    print('Done',flush=True)

if __name__=='__main__':
    working=Path(sys.argv[2])
    generate(Path(sys.argv[1]),working)
    compact(working)

