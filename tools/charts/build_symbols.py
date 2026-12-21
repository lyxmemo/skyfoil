"""Compile edition-specific FAA chart marks into the printed look-up index.

The source is a registration in TIFF pixels, not a replacement for the DOF,
NASR or regulatory airspace. Retain every physical occurrence and its
edition. A label can be inspected on its own when attribution to a nearby
symbol is ambiguous. These records cannot become a route or clearance.
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
import gzip
import json
import math
from pathlib import Path
import re

SOURCE = Path(__file__).with_name('reviewed')
TOWERS = {
    'tower': 'Obstruction',
    'tall': 'Tall obstruction',
    'group': 'Group obstruction',
    'groupTall': 'Group obstruction',
    'doubleTall': 'Group obstruction',
    'turbine': 'Wind turbine',
    'windPair': 'Wind turbines',
    'label': 'Obstruction height',
}
NONKEY = re.compile('[^A-Z0-9]')
SUPER = str.maketrans('0123456789','⁰¹²³⁴⁵⁶⁷⁸⁹')


@dataclass(slots=True)
class Mark:
    x: int
    y: int
    glyph: dict
    name: str
    kind: str
    terms: list[str]
    boxes: list[list[int]]
    quality: int = 100
    lat: float | None = None
    lon: float | None = None

    @property
    def key(self):
        return NONKEY.sub('', self.terms[0].upper())

    def clip(self,width,height):
        # A symbol or text may continue past a crop shared with another sheet.
        # Only index the visible portion of every individual hit rectangle.
        ink = []
        for x,y,w,h in self.boxes:
            l,t = max(0,x-w//2),max(0,y-h//2)
            r,b = min(width,x+(w+1)//2),min(height,y+(h+1)//2)
            if l < r and t < b:
                ink.append([(l+r)//2,(t+b)//2,r-l,b-t])
        assert ink
        self.boxes = ink

    def bounds(self, page):
        # The R*Tree stores a coarse envelope. Exact hits use its individual
        # ink rectangles so that the empty space between lines stays usable.
        w0,h0 = page['size']
        left = max(0, min(x - w//2 for x,y,w,h in self.boxes))
        top = max(0, min(y - h//2 for x,y,w,h in self.boxes))
        right = min(w0, max(x + (w+1)//2 for x,y,w,h in self.boxes))
        bottom = min(h0, max(y + (h+1)//2 for x,y,w,h in self.boxes))
        assert left < right and top < bottom
        return (left+right)//2, (top+bottom)//2, right-left, bottom-top

    def record(self, page):
        envelope = self.bounds(page)
        info = dict(self.glyph, at=[self.x,self.y])
        if len(self.boxes)>1 or self.boxes[0]!=list(envelope):
            info['boxes'] = self.boxes
        return (*envelope,self.name,self.key,self.kind,self.lat,self.lon,self.glyph.get('facility'),
                self.quality,json.dumps(info,ensure_ascii=False,separators=(',',':')))

    def aliases(self):
        return {NONKEY.sub('',s.upper()) for s in self.terms[1:]} - {self.key,''}


def read(row):
    tag,x,y,*values = row
    mark = {'code': tag}
    if tag=='mef':
        digits, = values
        assert digits.isdigit() and len(digits) in (2,3)
        mark['text'] = digits
        feet = str(int(digits)*100)
        name = 'MEF ' + digits[:-1] + digits[-1].translate(SUPER)
        kind = 'Maximum elevation figure'
        terms = ['MEF'+digits,digits,feet,kind+feet,'MEF'+feet]
        size = 147 if len(digits)==3 else 97
        boxes = [[x,y,size,82]]
    elif tag=='classD':
        width,height,text = values
        assert re.fullmatch(r'-?\d{1,3}',text)
        mark['text'] = text
        kind = 'Class D ceiling'
        name = kind + ' · ' + text
        terms = ['CLASSD'+text,text,kind+text,'CLASSD'+str(abs(int(text))*100)]
        boxes = [[x,y,width,height]]
    elif tag=='limits':
        width,height,ink,high,low = values
        assert ink in ('blue','magenta','black') and high and low
        mark.update(ink=ink,top=high,bottom=low)
        kind = 'Printed altitude limits'
        name = high+' / '+low
        terms = [name,'LIMITS'+name,'AIRSPACE'+name,'ALTITUDE'+name]
        boxes = [[x,y,width,height]]
    elif tag=='field':
        shape,boxes,link,caption,q,beacon,tabs,more = values
        kinds = {
            'R':'Restricted or private airport','H':'Heliport','S':'Seaplane base',
            'F':'Ultralight flight park','M':'Military airport',
            'X':'Abandoned airport','U':'Unverified landing area',
            'solid':'Runway pattern','large':'Runway pattern',
            'runways':'Runway layout','open':'Open airport circle',
            'label':'Airport data group','objection':'Objectionable airport',
        }
        kind = kinds[shape]
        mark['shape'] = shape
        terms = [kind,'AIRPORT'+kind]
        name = kind
        if shape=='X': terms.extend(['ABANDONED','ABANDONEDFIELD','CLOSED'])
        if shape=='U': terms.extend(['UNVERIFIED','UNVERIFIEDAIRPORT'])
        if shape=='R': terms.extend(['PVT','PRIVATEAIRPORT'])
        if shape=='S': terms.extend(['SEAPLANE','WATERAIRPORT'])
        if shape=='objection': terms.append('OBJECTIONABLE')
        if link:
            ident,lid,label = caption
            assert link=='a:'+ident and shape not in ('X','U')
            mark['facility'] = link
            name = ident+' · '+label
            if shape=='objection': name = 'Objectionable · '+name
            terms = [ident,lid,label,label+lid,label+ident,kind+ident,kind+lid,*terms]
            terms.extend(more or [])
        if beacon:
            mark['beacon'] = True
            terms.extend(['ROTATINGBEACON','AIRPORTBEACON'])
        if tabs: mark['ticks'] = True
        return Mark(x,y,mark,name,kind,terms,boxes,q)
    elif tag=='aid':
        shape,boxes,link,description,airport,shutdown,arc = values
        ident,label,aid,freq,channel = description
        assert shape in ('shared','symbol','rose','rosette')
        assert link is None or link.startswith('n:'+ident+':'+aid+':')
        assert not (link and shutdown)
        kind = ('Compass rose' if shape=='rose' else 'Compass rosette' if shape=='rosette'
                else 'Navaid at airport' if shape=='shared' else 'Navaid symbol')
        name = (ident+' · '+label+' '+aid) if ident else kind
        mark.update(shape=shape,aid=aid)
        if link:mark['facility']=link
        if airport:mark['airport']=airport
        if shutdown:mark['shutdown']=True
        if arc:
            cx,cy,r,mask=arc
            assert len(mask)==180 and re.fullmatch('[0-9a-f]+',mask)
            assert 370<r<490 and abs(math.hypot(x-cx,y-cy)-r)<2
            mark['arc']=arc
        terms = [ident or kind,name,label,kind,aid,aid+ident,ident+aid,
                 kind+ident,kind+label,label+aid, 'NAVAID'+ident]
        if freq:terms.append(str(freq))
        if channel:terms.extend(['CH'+str(channel),'CHANNEL'+str(channel)])
        if shutdown:terms.extend(['SHUTDOWN','SHUTDOWN'+ident])
    elif tag=='placard':
        shape,ink,boxes,title,body,more,station,service,*options = values
        if options:
            assert set(options[0])<=set(('shared','shutdown'))
            mark.update(options[0])
        names = {
            'station':'Navaid box','approach':'Communication note',
            'rco':'Remote communications outlet','weather':'Weather broadcast',
            'caution':'Chart caution','airspace':'Airspace note','note':'Chart note',
            'magnetic':'Magnetic disturbance','radio':'Radio note','transition':'VFR transition',
        }
        kind = names[shape]
        name = title or kind
        mark.update(shape=shape, ink=ink)
        if station: mark['station'] = station
        if service: mark['service'] = service
        terms = [name,kind,*more]
        if body:
            # Treat a caption as a single hit even when its lines and
            # frequencies can also be searched inside the paragraph.
            mark['reading'] = body
            terms.extend(body.splitlines())
            words = re.findall('[A-Z0-9]+(?:[.][0-9]+)?',body)
            for i,word in enumerate(words):
                if len(word)>1:
                    terms.append(word)
                    terms.append(''.join(words[i:i+8]))
        if service:
            terms += [service['type'],service['label'],service['id'],*service['freq']]
            if service.get('center'): terms += ['FSS'+service['center']]
        if station: terms += [station.split(':')[1],station.split(':')[2]]
    elif tag=='route':
        shape,text,ids,boxes,value = values
        assert shape in ('airway','training','bearing','mileage')
        assert all(re.fullmatch(r'(?:[VT]\d{1,3}|TK\d{3}|BR\d{2}V|[IV]R\d{1,4}[A-Z]?)',v)for v in ids)
        mark.update(shape=shape,text=text,ids=ids)
        if shape=='airway' or shape=='training':
            assert ids and value is None
            kind = ('Military training route' if shape=='training' else
                    'Bahama route' if text.startswith('BR') else
                    'Helicopter route' if text.startswith('TK') else
                    'RNAV route' if text.startswith('T') else 'Victor airway')
            name = text
            terms = [text,*ids]
            if shape=='training':
                terms += ['MTR'+v for v in ids]
                terms += [v[:2]+v[2:].zfill(3) for v in ids if len(v)<5]
            else:
                terms += ['AIRWAY'+v for v in ids]
        else:
            assert text.isdigit()
            if shape=='bearing':
                assert len(text)==3 and int(text)<=360
                kind='Printed radial'
                name=text+'°'
                terms=[text,'RADIAL'+text,'BEARING'+text]
            else:
                kind='Airway mileage'
                name=text+' NM'
                terms=[text,name,'MILEAGE'+text]
                if value is not None:
                    assert len(ids)==1 and abs(int(text)-value)<0.56
                    mark['portion']=value
            if ids:
                name+=' · '+' / '.join(ids)
                terms += [v+text for v in ids]
                terms += ids
        terms.append(kind+text)
    elif tag=='spot':
        shape,msl,boxes,q = values
        definitions = {
            'spot': 'Spot elevation',
            'large': 'Local high point',
            'lookout': 'Lookout tower',
            'high': 'Highest on chart',
            'highLabel': 'Highest on chart',
            'highLookout': 'Highest on chart',
            'label': 'Printed elevation',
        }
        assert shape in definitions and 0<=q<=100
        mark['shape'] = shape
        if msl is not None:
            assert 0 < msl <= 15000
            mark['msl'] = msl
        text = str(msl) if msl else ''
        kind = definitions[shape]
        name = kind + (' · '+text if text else '')
        terms = [text or kind, name]
        if msl:
            terms += ['ELEVATION'+text,'MSL'+text,'TERRAIN'+text]
            if shape in ('high','highLabel','highLookout'):
                terms += ['HIGHEST TERRAIN'+text,'HIGHEST ELEVATION'+text]
            if shape not in ('lookout','highLookout'):
                terms += ['SPOT'+text,'SPOT ELEVATION'+text]
            else:
                terms += ['TOWER BASE'+text, 'LOOKOUT'+text]
        return Mark(x,y,mark,name,kind,terms,boxes,q)
    elif tag=='pass':
        caption,msl,vp,boxes = values
        mark.update(label=caption)
        if msl is not None:
            assert 0 < msl <= 15000
            mark['msl'] = msl
        if vp:
            assert re.fullmatch('VP[A-Z]{3}',vp)
            mark['vp'] = vp
        kind = 'Mountain pass'
        name = caption.title() + (' · '+str(msl) if msl else '')
        terms = [caption,kind+caption,'PASS'+caption]
        if msl: terms.extend([str(msl),name])
        if vp: terms.append(vp)
    elif tag=='farms':
        width,height,text,uc = values
        assert text.isdigit()
        mark['msl'] = int(text)
        if uc: mark['uc'] = True
        kind = 'Wind farm elevation'
        name = kind + ' · ' + text + (' UC' if uc else '')
        terms = [text,'WIND'+text,'WINDFARM'+text,name,'TURBINE'+text]
        boxes = [[x,y,width,height]]
    elif tag=='obstruction':
        shape,boxes,msl,agl,uc,lit,q = values
        assert shape in TOWERS and 0<=q<=100
        kind = TOWERS[shape]
        mark['shape'] = shape
        if msl=='?':
            mark['overprint'] = True
            msl = None
        if msl:
            assert msl.isdigit()
            mark['msl'] = int(msl)
        if agl is not None: mark['agl'] = agl
        if uc: mark['uc'] = True
        if lit: mark['lit'] = True
        text = (msl or '') + (f' ({agl})' if agl is not None else '') + (' UC' if uc else '')
        name = kind + (' · '+text if text else '')
        terms = [msl or kind,name]
        if text:
            terms += [text,kind+(msl or ''),'MSL'+(msl or '')]
            if agl is not None: terms.append('AGL'+str(agl))
        if shape not in ('turbine','windPair','label'):
            terms += ['TOWER'+(msl or ''),'OBSTRUCTION'+text]
        return Mark(x,y,mark,name,kind,terms,boxes,q)
    else:
        raise ValueError('Unknown mark '+tag)
    return Mark(x,y,mark,name,kind,terms,boxes)


def get_marks(ed,index,grid_type,in_inset):
    data = json.loads(gzip.decompress((SOURCE/('vfr-'+ed+'.json.gz')).read_bytes()))
    assert data['version']==1 and data['edition']==ed
    assert set(data['sheets'])==set(index)
    result = {}
    quadrants = defaultdict(list)
    for s,v in data['sheets'].items():
        page = index[s]
        assert v['sha']==page['sources'][ed]['sha'], (ed,s,'Chart source mismatch')
        rows = result[s] = [read(r) for r in v['marks']]
        if not rows:continue
        grid = grid_type(s)
        grid.positions(rows)
        for r in rows:
            assert 0<=r.x<grid.w and 0<=r.y<grid.h and r.key
            r.clip(grid.w,grid.h)
            if (r.glyph['code']=='mef' and r.lat is not None and s.endswith('_SEC') and
                not any(in_inset(p,r.x,r.y) for p in grid.insets)):
                quadrants[math.floor(2*r.lat),math.floor(2*r.lon)].append(r)
    # Two prints in one 30' SEC quadrangle may disagree. Keep both exactly as
    # issued, neither the larger value nor the other edition wins.
    for marks in quadrants.values():
        distinct = sorted({m.glyph['text'] for m in marks})
        if len(distinct)>1:
            for m in marks:
                m.glyph['conflict'] = distinct
    return result

