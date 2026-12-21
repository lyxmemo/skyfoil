"""Generate geographic cutlines from the FAA sheet grid and US Census states.

All coordinates here are geographic bounds, in degrees west and degrees north.
The original insets on these sheets are not georeferenced in the main chart's
coordinate system. Mask offshore insets before assembling a continuous grid.
"""
import math
from pathlib import Path
import sys
import shapefile
from shapely import union_all
from shapely.affinity import scale
from shapely.geometry import box, Polygon, shape

# West, south, east, north. A small overlap along common edges selects one
# sheet at a time, never blending two airspace boundaries or two sets of type.
SHEETS = {
    'Seattle': (124.993, 44.50, 116.8, 49.045),
    'Great_Falls': (116.993, 44.50, 108.8, 49.045),
    'Billings': (108.993, 44.50, 100.8, 49.045),
    'Twin_Cities': (100.993, 44.50, 92.54, 49.045),
    'Green_Bay': (92.993, 44.02, 84.8, 48.375),
    'Lake_Huron': (84.993, 44.02, 76.8, 48.20),
    'Montreal': (76.993, 44.02, 68.8, 48.20),
    'Halifax': (68.993, 44.0, 61.2, 48.20),
    'Klamath_Falls': (124.993, 40.02, 116.998, 44.515),
    'Salt_Lake_City': (117, 40.02, 108.995, 44.515),
    'Cheyenne': (109, 40.02, 100.995, 44.515),
    'Omaha': (101, 40.02, 92.95, 44.515),
    'Chicago': (93, 40.02, 85, 44.15),
    'Detroit': (85, 40.02, 77, 44.15),
    'New_York': (77, 40.02, 69.12, 44.15),
    'San_Francisco': (124.993, 36.02, 117.96, 40.15),
    'Las_Vegas': (117.993, 35.65, 111, 40.04),
    'Denver': (111, 35.65, 103.97, 40.04),
    'Wichita': (103.993, 36.02, 96.97, 40.15),
    'Kansas_City': (96.993, 36.02, 90, 40.15),
    'St_Louis': (90.97, 36.02, 84.02, 40.15),
    'Cincinnati': (84.95, 36.02, 78.02, 40.15),
    'Washington': (78.95, 36.02, 72.1, 40.15),
    'Los_Angeles': (121.99, 32.02, 114.96, 36.075),
    'Phoenix': (115.985, 31.345, 108.96, 35.662),
    'Albuquerque': (108.993, 32.02, 101.98, 36.14),
    'Dallas-Ft_Worth': (101.993, 32.02, 94.98, 36.14),
    'Memphis': (94.993, 32.02, 87.98, 36.14),
    'Atlanta': (87.993, 32.02, 81.04, 36.14),
    'Charlotte': (81.97, 32.02, 75.15, 36.14),
    'El_Paso': (108.993, 28.02, 102.7, 32.14),
    'San_Antonio': (102.99, 28.02, 96.72, 32.14),
    'Houston': (96.99, 28.02, 90.76, 32.14),
    'New_Orleans': (90.99, 28.02, 84.8, 32.14),
    'Jacksonville': (84.99, 28.02, 78.78, 32.14),
    'Brownsville': (102.99, 24.02, 96.91, 28.15),
    'Miami': (82.99, 24.02, 76.85, 28.075),
    'Lake_of_the_Woods': (95.45,49.035,94.55,49.445),
}
OMIT = {
    # Offshore insets and the stepped title block beside the Big Sur coast.
    'Los_Angeles': [
        (-123, 31, -120.06, 33.59),
        (-123, 34.14, -121.58, 36.20),
        (-123, 34.14, -121.47, 35.40),
    ],
    'New_Orleans': [(-87.06, 28.38, -85.81, 29.68)],
    'Washington': [(-73.09, 36.71, -71.5, 37.87)],
    'Jacksonville': [(-84.82, 28.14, -83.68, 29.32),(-79.86,30.85,-77,32.6)],
}

def parts(g):
    if g.is_empty:
        return []
    if isinstance(g,Polygon):
        return [g]
    if hasattr(g, 'geoms'):
        return [p for child in g.geoms for p in parts(child)]
    return []

def xyz(lon,lat):
    return (lon+180)*65536/360,(1-math.asinh(math.tan(math.radians(lat)))/math.pi)*32768

def read_states(path):
    with shapefile.Reader(str(path)) as reader:
        states={r.record.STUSPS:shape(r.shape.__geo_interface__).buffer(0)
            for r in reader.iterShapeRecords()
            if r.record.STUSPS not in {'AK','HI','PR','GU','AS','VI','MP'}}
    assert len(states)==49 and 'DC' in states
    return states

def extent(states):
    # Keep surrounding coastal waters. Close small holes between islands and
    # along the Great Lakes. Outside the coverage leave the basemap visible.
    land=union_all(list(states.values()))
    planar=scale(land,xfact=.8,yfact=1,origin=(0,0))
    envelope=planar.buffer(1.20,quad_segs=24).buffer(-.52,quad_segs=24)
    envelope=union_all([Polygon(p.exterior) for p in parts(envelope)])
    return scale(envelope,xfact=1.25,yfact=1,origin=(0,0)).simplify(.004)

def cropped(name,coverage):
    west,south,east,north=SHEETS[name]
    page=box(-west,south,-east,north)
    # Use additional printed areas at the curved edges of particular sheets.
    extensions={
        'Phoenix':(-111.18,31.321,-108.99,31.41),
        'Brownsville':(-97.06,27.67,-96.75,28.15),
        'Twin_Cities':(-92.65,48.31,-92.39,48.67),
        'New_York':(-69.20,43.6,-68.74,44.09),
    }
    if name in extensions:
        page=page.union(box(*extensions[name]))
    g=page.intersection(coverage)
    for bounds in OMIT.get(name,[]):
        g=g.difference(box(*bounds))
    return g

def write_geometry(f,name,g):
    rings=[list(ring.coords) for p in parts(g) for ring in [p.exterior,*p.interiors]]
    print(name,len(rings),file=f)
    for ring in rings:
        print(len(ring),file=f)
        for lon,lat in ring:
            x,y=xyz(lon,lat)
            print(f'{x:.4f} {y:.4f}',file=f)

def main():
    states=read_states(Path(sys.argv[1]))
    coverage=extent(states)
    regions={n:cropped(n,coverage) for n in SHEETS}
    combined=union_all(list(regions.values()))
    for k,g in states.items():
        missing=g.difference(combined)
        if missing.area>.000005:
            raise ValueError(f'{k} uncovered area {missing.area} at {missing.bounds}')
    with open(sys.argv[2],'w') as f:
        for name,g in regions.items():
            write_geometry(f,name,g)
    print('Geographic footprints:',len(regions))
if __name__=='__main__':
    main()
