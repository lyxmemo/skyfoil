"""Build the static, regional indexes for GitHub Pages from the local read-only databases.

python tools/pages/build_indexes.py
Requires Python 3.11+ with SQLite. No personal data or external network sources.
"""
from collections import defaultdict
from contextlib import closing
from pathlib import Path
import argparse
import gzip
import hashlib
import json
import math
import re
import sqlite3
import tempfile
import time

ROOT=Path(__file__).resolve().parents[2]
PACK=ROOT/'local-charts'
OUTPUT=ROOT/'.cache/pages/lookup'
PAGES=json.loads((ROOT/'app/atlas-index.json').read_text())
start=time.time()
STEP=100000
def dumps(d):
    return json.dumps(d,ensure_ascii=False,separators=(',',':'))

def write(folder, key, data):
    assert re.fullmatch(r'[a-zA-Z0-9_-]+', str(key))
    path=OUTPUT/folder/(str(key)+'.bin')
    path.parent.mkdir(parents=True,exist_ok=True)
    raw=data if isinstance(data,bytes) else dumps(data).encode()
    blob=gzip.compress(raw,compresslevel=7,mtime=0)
    path.write_bytes(blob)
    return len(blob)

def db(file):
    conn=sqlite3.connect((PACK/(file+'.sqlite')).as_uri()+'?mode=ro',uri=True)
    conn.executescript('PRAGMA query_only=ON; PRAGMA cache_size=-48000; PRAGMA temp_store=MEMORY;')
    return conn

def progress(*args):
    print(int(time.time()-start),*args,flush=True)

def geo(lat,lon):
    return math.floor(lat/2)*100 + math.floor((lon+180)/2)

def names():
    with closing(db('geography')) as geo_db:
        for table, fields in (('names','id,name,st,county,kind,lat,lon,importance'),('dof','oas,st,city,kind,lat,lon,qty,agl,msl,verified,lighting,accuracy,marking,study,updated')):
            cells=defaultdict(list)
            ids=defaultdict(list)
            prefix=defaultdict(list)
            sizes=[0,0,0]
            lat_idx = 5 if table=='names' else 4
            meta=json.loads(geo_db.execute('select data from meta where source=?',(table,)).fetchone()[0])
            first=table[0]
            total=0
            for data in geo_db.execute('SELECT key,'+fields+' FROM '+table+' ORDER BY key,st'):
                key=data[0]
                row=data[1:]
                cell=geo(*row[lat_idx:lat_idx+2])
                count=len(cells[cell])
                assert count<STEP
                cells[cell].append(row)
                prefix[key[:2]].append(row)
                if table=='names':
                    ids[row[0]//100000].append([row[0],cell*STEP+count])
                total+=1
            for i,(group,code) in enumerate([(cells,first),(prefix,first+'s'),(ids,first+'i')]):
                for k,rows in group.items():
                    if not k:continue
                    if code=='ni':rows.sort()
                    sizes[i]+=write(code,k,rows)
                group.clear()
            write('meta',table,[meta['date'],total])
            progress(table,total,sizes)

def printsrc():
    work=OUTPUT.parent
    work.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=work) as td, closing(db('printed')) as dbp, closing(sqlite3.connect(Path(td)/'keys.db')) as keydb:
        keydb.executescript('''
            PRAGMA journal_mode=OFF;
            PRAGMA synchronous=OFF;
            PRAGMA cache_size=-58000;
            PRAGMA temp_store=FILE;
            CREATE TABLE terms(pre TEXT,key TEXT,flag INTEGER,ref INTEGER,lat INTEGER,lon INTEGER,weight INTEGER,q INTEGER);
        ''')
        block={}
        geo_map=defaultdict(set)
        links=defaultdict(list)
        kinds=defaultdict(list)
        size=0
        count=[0,0]
        for si, sheet in enumerate(PAGES):
            name=sheet['id']
            group={}
            row_to_cell={}
            page_size={}
            for idx,ed in enumerate(['2612','2613']):
                page,sha,records=dbp.execute('SELECT id,sha,records FROM sheets WHERE ed=? AND sheet=?',(ed,name)).fetchone()
                assert sha==sheet['sources'][ed]['sha']
                page_size[page]=records
                for row in dbp.execute('SELECT id,x,y,w,h,name,kind,lat,lon,link,confidence,glyph,key FROM labels WHERE page=? ORDER BY id',(page,)):
                    row_id=row[0]
                    values=row[1:]
                    # Preserve the separate row identifiers even where the ink is identical.
                    identity=(values,0)
                    while identity in group and group[identity][idx]:
                        identity=(values,identity[1]+1)
                    group.setdefault(identity,[0,0])[idx]=row_id
                    count[idx]+=1
            px=defaultdict(set)
            data=defaultdict(list)
            terms=[]
            for (row,_),ids in group.items():
                x,y,w,h,text,kind,lat,lon,link,q,glyph,key=row
                flag=(1 if ids[0] else 0)+(2 if ids[1] else 0)
                cell=si*100+(y//4096)*10+x//4096
                assert x<40960 and y<40960 and x>=0 and y>=0 and len(data[cell])<STEP
                ref=cell*STEP+len(data[cell])
                item=[*ids,x,y,w,h,text,kind,lat,lon,link,q]
                if glyph:
                    info=json.loads(glyph)
                    item.append(info)
                    for prop in ['facility','station','shared']:
                        if info.get(prop):links[info[prop]].append([flag,ref])
                data[cell].append(item)
                # A 1024 px lookup block includes a 22 px pointer gutter. Pixel
                # searches use the same table with extra blocks for wider taps.
                for i in range((x-w//2-22)//1024,(x+(w+1)//2+22)//1024+1):
                    for j in range((y-h//2-22)//1024,(y+(h+1)//2+22)//1024+1):
                        px[str(j*100+i)].add(cell)
                la,lo=(round(lat*1e6),round(lon*1e6))if lat is not None else (None,None)
                if glyph and la is not None:
                    kinds[kind].append([flag,ref,la,lo])
                    geo_map[(math.floor(lat)*200+math.floor(lon+180))].add(cell)
                weight=(2 if glyph and info['code']=='route' and info['shape'] in ('bearing','mileage') else
                        0 if glyph or link else 1)
                for i in ids:
                    if i:row_to_cell[i]=(flag,ref,la,lo,weight,q)
                if len(key)>=2:terms.append((key[:2],key,flag,ref,la,lo,weight,q))
            for cell,items in data.items():
                size+=write('p',cell,items)
            block[name]={k:sorted(v) for k,v in px.items()}
            assert len(row_to_cell)==sum(page_size.values())
            by_alias=defaultdict(int)
            for page in page_size:
                lo,hi=dbp.execute('SELECT min(id),max(id) FROM labels WHERE page=?',(page,)).fetchone()
                for key,idx in dbp.execute('SELECT key,record FROM aliases WHERE record BETWEEN ? AND ?',(lo,hi)):
                    if len(key)<2:continue
                    flag,ref,la,lo0,weight,q=row_to_cell[idx]
                    by_alias[key,ref,la,lo0,weight,q]|=1 if idx==data[ref//STEP][ref%STEP][0] else 2
            for (key,ref,la,lo,weight,q),flag in by_alias.items():
                terms.append((key[:2],key,flag,ref,la,lo,weight,q))
            keydb.executemany('INSERT INTO terms VALUES (?,?,?,?,?,?,?,?)',terms)
            if si%10==0:progress('sheet',si,name,count,'spatial',size)
        keydb.commit()
        progress('print',count,size,'sorting terms')
        write('meta','blocks',block)
        write('meta','areas',{k:sorted(v) for k,v in geo_map.items()})
        write('meta','links',links)
        write('meta','print',[count,[s['id']for s in PAGES]])
        sizes=0
        for i,k in enumerate(sorted(kinds)):
            sizes+=write('k',i,kinds[k])
        write('meta','kinds',{k:i for i,k in enumerate(sorted(kinds))})
        progress('kinds',sizes)
        import itertools
        total=0
        rows=keydb.execute('SELECT pre,key,flag,ref,lat,lon,weight,q FROM terms ORDER BY pre,key')
        for pre, batch in itertools.groupby(rows,lambda r:r[0]):
            # Remove the shared part of the prefix.
            arr=[[key[2:],ed,ref,lat,lon,weight,q]for _,key,ed,ref,lat,lon,weight,q in batch]
            total+=write('ps',pre,arr)
        progress('terms',total)

def manifest():
    catalog={}
    sizes=defaultdict(int)
    for f in sorted(OUTPUT.glob('*/*.bin')):
        key=f.relative_to(OUTPUT).with_suffix('').as_posix()
        catalog[key]=hashlib.sha256(f.read_bytes()).hexdigest()[:12]
        sizes[key.split('/')[0]]+=f.stat().st_size
    (OUTPUT/'manifest.json').write_text(dumps(catalog))
    progress('index bytes',sum(sizes.values()),dict(sizes))

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('parts',nargs='*')
    args=ap.parse_args()
    if not args.parts or 'names' in args.parts:names()
    if not args.parts or 'print' in args.parts:printsrc()
    manifest()

