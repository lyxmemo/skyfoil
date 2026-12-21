"""Bundle small CONUS overview and Bay Area start extents. OpenFreeMap/OSM
vector .pbf data and Mapterhorn Terrarium DEM. Attribution in map and help.
"""
from pathlib import Path
import requests, gzip, concurrent.futures, time
OUT=Path(__file__).resolve().parents[1]/'public'/'terrain'
OUT.mkdir(exist_ok=True,parents=True)
headers={'User-Agent':'Skyfoil-US-Flight-Map/1.0 (map viewer, initial extent)'}
vector=requests.get('https://tiles.openfreemap.org/planet',headers=headers,timeout=12).json()['tiles'][0]
def get(zxy):
    z,x,y=zxy
    stem=f'{z}-{x}-{y}'
    for url,suffix in [(vector,'pbf'),('https://tiles.mapterhorn.com/{z}/{x}/{y}.webp','webp')]:
        path=OUT/(stem+'.'+suffix)
        if path.exists():continue
        for attempt in range(3):
            try:
                data=requests.get(url.format(z=z,x=x,y=y),headers=headers,timeout=25)
                data.raise_for_status()
                payload=data.content
                if suffix=='pbf':
                    if payload.startswith(b'\x1f\x8b'):payload=gzip.decompress(payload)
                    payload=gzip.compress(payload,mtime=0)
                else:assert payload.startswith(b'RIFF')
                path.write_bytes(payload)
                break
            except Exception as e:
                if attempt==2:print('Unavailable',stem,suffix,str(e))
                else:time.sleep(1)
coords=[(z,x,y) for z,x0,x1,y0,y1 in [(4,1,6,4,7),(9,79,84,196,199)] for x in range(x0,x1+1) for y in range(y0,y1+1)]
with concurrent.futures.ThreadPoolExecutor(4) as pool:list(pool.map(get,coords))
size=sum(f.stat().st_size for f in OUT.iterdir())
print(vector,len(coords),size)
