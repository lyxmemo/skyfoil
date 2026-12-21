"""Independent graticules from the inset maps. Not part of the GeoTIFF main-panel CRS."""
import math
# (name, bbox in TIFF pixels, center longitude, latitude, x, y, pixels per degree east and north, dX / dLat, dY / dLon)
# The Florida Keys inset has a stepped edge. Ignore the larger title border
# when converting main-panel pixels. Two non-overlapping boxes trace the L.
NOTCH={'Florida Keys':[7346,7390]}
MASK={'Miami_TAC':[[6360,7328,10410,8804],[7285,6941,10410,7328]]}
PANELS={
 'Los_Angeles_SEC':('Los Angeles Basin',[133,8160,4613,12203],[-118,34,2375.5,9545,2181,2619,-12.7,-9.35]),
 'Miami_TAC':('Florida Keys',[6428,7005,10346,8739],[-81,25,8878.7,7321.6,2386.3,2616.8,-22.8,-18.2]),
 'Twin_Cities_SEC':('Lake of the Woods',[232,9392,2062,11660],[-95,49,1148.5,10795,1734,2635,0,0]),
 'St_Louis_SEC':('Indianapolis',[110,9395,2890,12120],[-86.25,40,1248.5,9706,4040,5249,1.65,-1.3]),
 'Washington_SEC':('Norfolk',[14115,6565,16550,8950],[-76.25,37,15231.5,7584,4200,5237,-10.2,-8.2]),
 'Chicago_SEC':('Milwaukee',[0,6288,1745,9130],[-88,43,1217.7,7474,3838,5232,-4.6,3.1]),
 'Jacksonville_SEC':('Jacksonville',[13676,4,16594,3353],[-81.75,30.5,14793,1142.2,4534,5235,5.25,4.6])
}
OTHER={
 'Jacksonville_SEC':[('Tampa',[2313,7867,4590,10510],[-82.5,28,3562,9175,2322,2616,10.4,9.2])]
}
def xy(t,lon,lat):
 lon0,lat0,x0,y0,w,h,s,t0=t
 dl=lon-lon0;da=lat-lat0
 r=math.radians(lat0)
 return x0+w*dl*(1-math.tan(r)*math.radians(da))+s*da,y0-h*da+dl*t0-.5*w*dl*math.radians(dl)*math.sin(r)
def ll(t,x,y):
 lon,lat,x0,y0,w,h,*_=t
 for i in range(4):
  a,b=xy(t,lon,lat)
  lon+=(x-a)/w;lat-=(y-b)/h
 return lon,lat
def projected(s,q,pad=0):
 x,y=q
 for name,(l,u,r,b),coeff in ([PANELS[s]] if s in PANELS else [])+OTHER.get(s,[]):
  if name in NOTCH and x < NOTCH[name][0] and y < NOTCH[name][1]:continue
  if l-pad<=x<=r+pad and u-pad<=y<=b+pad:return ll(coeff,x,y)
def flagpos(s,p):
 q=projected(s,p['base'],8)
 return [round(q[1],6),round(q[0],6)] if q else p['pos']
