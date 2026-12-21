"""Add a searchable, cycle-matched NASR field reference from the same APT archive."""
import argparse
import csv
import gzip
import io
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def index(path, cycle):
    out = ROOT / 'public/aero' / cycle
    effective = json.loads((out/'cycle.json').read_text())['effective']
    airports = {a['lid']:a for a in json.loads(gzip.decompress((out/'airports.bin').read_bytes()))}
    records = {}
    with zipfile.ZipFile(path/'APT.zip') as archive:
        def read(table):
            with archive.open('APT_'+table+'.csv') as f:
                for row in csv.DictReader(io.TextIOWrapper(f, encoding='cp1252', errors='replace')):
                    if row['EFF_DATE'].replace('/','-')!=effective:
                        raise ValueError('Record date mismatch')
                    a=airports.get(row['ARPT_ID'])
                    if a and a['st']==row['STATE_CODE'] and a['kind']==row['SITE_TYPE_CODE']:
                        yield a,row

        for a,r in read('BASE'):
            records[a['id']]={'manager':'','attention':[], 'fuel':r['FUEL_TYPES'],'other':r['OTHER_SERVICES'],
                 'tie':r['TRNS_STRG_TIE_FLAG'],'hangar':r['TRNS_STRG_HGR_FLAG'],'landing':r['LNDG_FEE_FLAG'],
                 'airframe':r['AIRFRAME_REPAIR_SER_CODE'],'engine':r['PWR_PLANT_REPAIR_SER'],
                 'notam':r['NOTAM_ID'],'remarks':[]}
        for a,r in read('CON'):
            if a['pub'] and r['TITLE']=='MANAGER' and r['PHONE_NO']:
                records[a['id']]['manager']=r['PHONE_NO']
        for a,r in read('ATT'):
            if r['HOUR']:
                records[a['id']]['attention'].append(' · '.join(x for x in [r['MONTH'],r['DAY'],r['HOUR']] if x))
        for a,r in read('RMK'):
            if a['pub'] and r['REMARK']:
                records[a['id']]['remarks'].append([r['LEGACY_ELEMENT_NUMBER'],r['REMARK']])
    assert len(records)==len(airports)
    (out/'services.bin').write_bytes(gzip.compress(json.dumps(records,separators=(',',':')).encode(),mtime=0))
    print(cycle,len(records),'facilities',sum(bool(s['manager']) for s in records.values()),'manager numbers',
          sum(len(s['remarks']) for s in records.values()),'public notes')


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('cache',type=Path)
    p.add_argument('cycle')
    args=p.parse_args()
    if not(args.cycle.isdigit() and len(args.cycle)==4):
        p.error('Use a four-digit cycle code')
    index(args.cache,args.cycle)
