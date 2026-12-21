import {RAD,distance,type Coord} from './earth'
import type {Leg} from './core'
import type {ChartMark} from './chartObjects'

export type RouteMark=Extract<ChartMark,{code:'route'}>
export function routeDetail(g:RouteMark) {
  if(g.shape==='bearing')return 'Printed radial'
  if(g.shape==='mileage')return 'Airway mileage'
  if(g.shape==='training')return 'Military training route'
  if(g.text.startsWith('BR'))return 'Bahama route'
  if(g.text.startsWith('TK'))return 'Helicopter route'
  return g.text.startsWith('T')?'RNAV route':'Victor airway'
}

// A paper annotation can be offset from the airway and from every fix on
// the leg. Never open a distant segment just because its identifier agrees.
export function adjacentSegment(p:Coord,legs:Leg[]|undefined) {
  let best:Leg|undefined
  let gap=1.75
  const k=Math.cos(p.lat*RAD)
  for(const leg of legs||[]){
    const {from,to}=leg
    const x=(to.lon-from.lon)*k,y=to.lat-from.lat
    if(!(x*x+y*y>0))continue
    const t=Math.min(1,Math.max(0,((p.lon-from.lon)*k*x+(p.lat-from.lat)*y)/(x*x+y*y)))
    const d=distance(p,{lat:from.lat+y*t,lon:from.lon+(to.lon-from.lon)*t})
    if(d<gap){gap=d;best=leg}
  }
  return best
}
type RotatedBox=[x:number,y:number,w:number,h:number,angle:number]
export function highlightBoxes(g:ChartMark|undefined,rect:[number,number,number,number]):RotatedBox[] {
  if(g?.code==='aid'&&g.arc){
    const [x,y,r]=g.arc
    return [[x,y,r*2,r*2,0]]
  }
  if(g?.code==='field'||g?.code==='placard')return [[...rect,0]]
  const boxes=g?.boxes||[rect]
  if (g?.code!=='route'||boxes.length<2)return boxes.map(b=>[...b,0])
  // A single sloping outline stays legible even where ten small ink boxes
  // overlap. Point selection continues to use the individual hit areas.
  const x=boxes.reduce((n,b)=>n+b[0],0)/boxes.length
  const y=boxes.reduce((n,b)=>n+b[1],0)/boxes.length
  let xy=0,delta=0
  for(const [a,b] of boxes){xy+=(a-x)*(b-y);delta+=(a-x)**2-(b-y)**2}
  const angle=Math.atan2(2*xy,delta)/2
  const c=Math.cos(angle),s=Math.sin(angle)
  let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity
  for (const [a,d,w,h] of boxes) {
    const u=(a-x)*c+(d-y)*s,v=(d-y)*c-(a-x)*s
    const w1=(w*Math.abs(c)+h*Math.abs(s))*.5
    const h1=(w*Math.abs(s)+h*Math.abs(c))*.5
    l=Math.min(l,u-w1);r=Math.max(r,u+w1)
    t=Math.min(t,v-h1);b=Math.max(b,v+h1)
  }
  const u=(l+r)*.5,v=(t+b)*.5
  return [[x+u*c-v*s,y+u*s+v*c,r-l,b-t,angle]]
}
