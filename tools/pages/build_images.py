"""Pack the installed Sectionals and TACs at source pixel dimensions for static hosting.

Requires Python 3.11+, NumPy and Pillow with AVIF and WebP. No external service.
python tools/pages/build_images.py --jobs 4
"""
import argparse
import hashlib
import io
import json
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import time
import zlib

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
PACK = ROOT / 'local-charts'
OUTPUT = ROOT / '.cache' / 'pages' / 'sheets'
INDEX = json.loads((ROOT / 'app/atlas-index.json').read_text())
SIZES = {1:1024,4:512,16:512}
LEVELS = (1,4,16)

def encode(image, quality, speed=6):
    data = io.BytesIO()
    image.save(data, 'AVIF', quality=quality, speed=speed, max_threads=1,
               subsampling='4:2:0')
    return data.getvalue()

class Sheet:
    def __init__(self, spec, ed):
        stem = PACK / ed / spec['id']
        meta = self.meta = json.loads(stem.with_suffix('.json').read_text())
        assert meta['sha'] == spec['sources'][ed]['sha'] and meta['size'] == spec['size']
        self.colors = np.frombuffer(bytes.fromhex(meta['palette']), dtype='uint8').reshape(256,3)
        self.src = stem.with_suffix('.tiles').open('rb')
        self.edges = [0]+meta['ends']
        self.width, self.height = meta['size']
        assert meta['tile'] == 512
        self.nx = (self.width + 511)//512

    def block(self, x, y):
        i = y//512*self.nx + x//512
        a,b = self.edges[i:i+2]
        self.src.seek(a)
        raw = self.src.read(b-a)
        if hashlib.sha256(raw).hexdigest()[:24] != self.meta['blocks'][i]:
            raise ValueError('Damaged source tile')
        return np.frombuffer(zlib.decompress(raw), dtype='uint8').reshape(
            min(self.height-y,512),min(self.width-x,512))

    def read(self, x0, y0, n):
        w,h = min(n,self.width-x0),min(n,self.height-y0)
        a = np.empty((h,w), 'uint8')
        for y in range(0, h, 512):
            for x in range(0, w, 512):
                block = self.block(x0+x,y0+y)
                a[y:y+block.shape[0],x:x+block.shape[1]] = block
        return a

def overlay(old, new, diff, old_rgb):
    # Preserve every source-palette change beyond re-quantization noise.
    # Transparent pixels keep the base. All other pixels carry the earlier
    # edition's original color, including the ground behind removed ink.
    mask = diff[old,new]
    if not np.any(mask):
        return b''
    rgba = np.zeros((*old.shape,4),'uint8')
    rgba[mask,:3] = old_rgb[mask]
    rgba[mask,3] = 255
    data = io.BytesIO()
    Image.fromarray(rgba).save(data,'WEBP',lossless=True,method=3)
    return data.getvalue()

def area(folder, level, idx, name, data):
    (folder / f'{level}-{idx}-{name}').write_bytes(data)
    return len(data)

def blocks(w,h,n):
    idx = 0
    for y in range(0,h,n):
        for x in range(0,w,n):
            yield idx,x,y
            idx += 1

def build(args):
    spec, quality, speed, sample = args
    s = spec['id']
    folder = (OUTPUT if not sample else OUTPUT.parent/'samples') / s
    index = folder / 'info.json'
    params = [quality, speed, [e['sha'] for e in spec['sources'].values()],
              hashlib.sha256(Path(__file__).read_bytes()).hexdigest()[:12]]
    if index.exists() and not sample:
        current = json.loads(index.read_text())
        if current['build'] == params:
            return current
    folder.mkdir(parents=True,exist_ok=True)
    a,b = Sheet(spec,'2612'),Sheet(spec,'2613')
    w,h = spec['size']
    assert b.meta['parent'] == '2612' and b.meta['parentSha'] == a.meta['sha']
    link = np.frombuffer(bytes.fromhex(b.meta['translation']),dtype='uint8')
    diff = np.max(np.abs(a.colors[:,None].astype('int16') - b.colors[None,:]),axis=2) > 4
    size = [0,0,0,0]
    number = SIZES[1]
    types = []
    zoom = ((w+3)//4,(h+3)//4)
    previews = [Image.new('RGB',zoom) for _ in range(2)]
    for i,x,y in blocks(w,h,number):
        if sample and i%sample:continue
        before = a.read(x,y,number)
        after = b.read(x,y,number) ^ link[before]
        old = a.colors[before]
        new = b.colors[after]
        first = Image.fromarray(old)
        last = Image.fromarray(new)
        base = encode(last,quality,speed)
        size[0] += area(folder,1,i,'b.avif',base)
        patch = overlay(before,after,diff,old)
        if len(patch) > max(2048, len(base)*.84):
            size[1] += area(folder,1,i,'a.avif',encode(first,quality,speed))
            types.append('a')
        elif patch:
            size[1] += area(folder,1,i,'p.webp',patch)
            types.append('p')
        else:
            types.append('b')
        for image, preview in zip((first,last),previews):
            scale = tuple((v+3)//4 for v in image.size)
            preview.paste(image.resize(scale,Image.Resampling.LANCZOS),(x//4,y//4))
    if not sample:
        for j,level in enumerate((4,16)):
            n = SIZES[level]
            for image,ed in zip(previews,'ab'):
                if level == 16:
                    image = image.resize(((w+15)//16,(h+15)//16),Image.Resampling.LANCZOS)
                for i,x,y in blocks(*image.size,n):
                    tile = image.crop((x,y,min(x+n,image.width),min(y+n,image.height)))
                    data = encode(tile,39 if level==4 else 48,7)
                    size[j+2] += area(folder,level,i,ed+'.avif',data)
    info = dict(id=s,build=params,types=''.join(types),size=size)
    if not sample:
        index.write_text(json.dumps(info))
    return info

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--quality', type=int, default=34)
    ap.add_argument('--speed', type=int, default=6)
    ap.add_argument('--jobs',type=int, default=3)
    ap.add_argument('--sample',type=int,default=0)
    ap.add_argument('--sheets',nargs='+')
    p=ap.parse_args()
    rows=[(s,p.quality,p.speed,p.sample) for s in INDEX if not p.sheets or s['id'] in p.sheets]
    t = time.time()
    total = np.zeros(4,dtype='int64')
    stats = {}
    with ProcessPoolExecutor(max_workers=p.jobs) as pool:
        for r in pool.map(build,rows):
            total += r['size']
            k=r['types']
            stats[r['id']]=k
            print(r['id'],[k.count(v) for v in 'abp'],r['size'],total.tolist(),int(time.time()-t),flush=True)
    print('Bytes',int(total.sum()))
    if not p.sheets and not p.sample:
        (OUTPUT/'index.json').write_text(json.dumps(stats,sort_keys=True,separators=(',',':')))

if __name__=='__main__':main()

