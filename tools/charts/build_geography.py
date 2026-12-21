"""Create a read-only map index for the 48 contiguous states and DC.

python3 tools/charts/build_geography.py path/to/source/zips
The source file hashes below identify this build. The daily file changes
independently of chart cycles. Review its date, header, and ID checks before
accepting a different snapshot. This is not the on-demand route study.
"""
import csv
import hashlib
import io
import json
from pathlib import Path
import re
import sqlite3
import sys
import unicodedata
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
STORE = ROOT / 'local-charts'
SOURCES = {
    'names': {
        'file': 'DomesticNames_National_Text.zip',
        'url': 'https://prd-tnm.s3.amazonaws.com/StagedProducts/GeographicNames/DomesticNames/DomesticNames_National_Text.zip',
        'date': '2026-12-08',
        'sha256': '282bf669cb7b9c7fce83e72636b912564a86cbf3888eb4831f130cb56bc5e102',
    },
    'dof': {
        'file': 'DAILY_DOF_CSV.ZIP',
        'url': 'https://aeronav.faa.gov/Obst_Data/DAILY_DOF_CSV.ZIP',
        'date': '2026-12-16',
        'sha256': '6fed810506332c871ac151354354d8bdb77693b480f3c52c65697dfa92005fc2',
    },
}
STATES = dict(re.findall(r"^\s+([A-Z]{2}): '(.+)',", (ROOT/'app/states.ts').read_text(), re.MULTILINE))
ABBREV = {n.upper():s for s,n in STATES.items()}
assert len(ABBREV) == 49
def digest(path):
    with path.open('rb') as f:
        h=hashlib.sha256()
        for block in iter(lambda:f.read(1<<20),b''):
            h.update(block)
        return h.hexdigest()

def normalize(name):
    return re.sub('[^A-Z0-9]', '', unicodedata.normalize('NFD',name.upper()).encode('ascii','ignore').decode())

def places(source):
    with source.open('Text/DomesticNames_National.txt') as f:
        columns = next(f).decode('utf-8-sig').strip().split('|')
        assert columns[0]=='feature_id' and columns[15:17]==['prim_lat_dec','prim_long_dec']
        for row in f:
            r = row.decode('utf-8').rstrip().split('|')
            st = ABBREV.get(r[3].upper())
            if not st or not r[15] or not r[16]:
                continue
            lat,lon = float(r[15]),float(r[16])
            if not (20<lat<53 and -132<lon<-59):
                continue
            kind = r[2]
            name = r[1].strip()
            if not name:
                continue
            importance = (1 if kind=='Populated Place' else 2 if kind in ('Island','Cape','Summit','Pass','Lake','Reservoir')
                          else 3 if kind in ('Bay','Gap','Cliff','Range','Peak','Ridge','Valley','Park','Dam') else 4)
            yield int(r[0]),name,normalize(name),st,r[5],kind,lat,lon,importance

def obstacles(source):
    with source.open('DOF.CSV') as f:
        rows = csv.reader(io.TextIOWrapper(f,encoding='cp1252'))
        header = next(rows)
        assert len(header)==19 and header[5:7]==['LATDEC','LONDEC'] and header[11:13]==['AGL','AMSL']
        for row in rows:
            r = [x.strip() for x in row]
            if r[2]!='US' or r[3] not in STATES or r[17]=='D':
                continue
            assert len(r)==19 and r[17] in ('A','C') and r[1] in ('O','U')
            lat,lon = float(r[5]),float(r[6])
            if not (20<lat<53 and -132<lon<-59):
                continue
            yield (r[0],normalize(r[0]),r[3],r[4].title(),r[9],lat,lon,int(r[10]),int(r[11]),int(r[12]),
                   r[1]=='O',r[13],r[14],r[15],r[16] or None,r[18])

DDL = """
    PRAGMA page_size=8192;
    PRAGMA journal_mode=OFF;
    PRAGMA synchronous=OFF;
    PRAGMA temp_store=MEMORY;
    PRAGMA cache_size=-65536;
    PRAGMA user_version=1;
    CREATE TABLE meta(source TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE names(id INTEGER PRIMARY KEY, name TEXT, key TEXT, st TEXT, county TEXT, kind TEXT,
                       lat REAL,lon REAL,importance INTEGER);
    CREATE TABLE dof(oas TEXT,key TEXT,st TEXT,city TEXT,kind TEXT,lat REAL,lon REAL,qty INTEGER,
                     agl INTEGER,msl INTEGER,verified INTEGER,lighting TEXT,accuracy TEXT,marking TEXT,
                     study TEXT,updated TEXT);
"""
def build(directory):
    store = STORE/'geography.sqlite'
    stage = STORE/'geography.next'
    stage.unlink(missing_ok=True)
    db = sqlite3.connect(stage)
    db.executescript(DDL)
    for table,read,n in [('names',places,9),('dof',obstacles,16)]:
        spec = SOURCES[table].copy()
        path = directory / spec['file']
        if digest(path)!=spec['sha256']:
            raise ValueError(f'Review changed source {path}')
        with ZipFile(path) as archive:
            values = ','.join('?' for _ in range(n))
            db.executemany(f'INSERT INTO {table} VALUES({values})', read(archive))
        states = dict(db.execute(f'SELECT st,count(*) FROM {table} GROUP BY st'))
        assert set(states)==set(STATES)
        spec.update(records=sum(states.values()),states=states)
        if table=='dof':
            spec['verified'] = db.execute('SELECT sum(verified) FROM dof').fetchone()[0]
            db.execute('CREATE UNIQUE INDEX obstacle_code ON dof(oas)')
        db.execute('INSERT INTO meta VALUES(?,?)',(table,json.dumps(spec,separators=(',',':'))))
        print(table,spec['records'],len(states),'states & DC',spec.get('verified',''),flush=True)
        db.executescript(f'''
            CREATE INDEX {table}_key ON {table}(key,st);
            CREATE VIRTUAL TABLE {table}_map USING rtree(id,l,r,b,t);
            INSERT INTO {table}_map SELECT rowid,lon,lon,lat,lat FROM {table};
        ''')
        assert db.execute(f"SELECT rtreecheck('{table}_map')").fetchone()[0]=='ok'
        assert db.execute(f'SELECT count(*) FROM {table}_map').fetchone()[0]==spec['records']
    db.execute('ANALYZE')
    db.commit()
    assert db.execute('PRAGMA quick_check').fetchone()[0]=='ok'
    db.close()
    stage.replace(store)
    print(store,store.stat().st_size,digest(store))

if __name__=='__main__':
    build(Path(sys.argv[1]))

