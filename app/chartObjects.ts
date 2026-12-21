import type { Coord } from './earth.js'

// Read-only reference records never extend Waypoint. Only an independently
// resolved catalog identity may open the ordinary planning actions.
export type SheetPosition = {
  ed: '2612' | '2613'
  sheet: string
  x: number
  y: number
  w: number
  h: number
}
export type Original = ({sheet:string} & Partial<Omit<SheetPosition,'sheet'>>) | {guide:number,at?:Partial<SheetPosition>&{sheet:string}}
export type PlaceRecord = Coord & {
  source: 'names'
  id: number
  name: string
  st: string
  county: string
  kind: string
  importance: number
}
export type StructureRecord = Coord & {
  source: 'dof'
  oas: string
  st: string
  city: string
  kind: string
  qty: number
  agl: number
  msl: number
  verified: number
  lighting: string
  accuracy: string
  marking: string
  study: string | null
  updated: string
}
type InkBox = [cx:number,cy:number,width:number,height:number]
export type ChartMark = {
  at: [number,number]
  boxes?: InkBox[]
} & (
  | {code:'field';shape:'R'|'H'|'S'|'M'|'F'|'X'|'U'|'solid'|'large'|'open'|'runways'|'label'|'objection';facility?:string;beacon?:boolean;ticks?:boolean}
  | {code:'aid';shape:'symbol'|'shared'|'rose'|'rosette';aid:string;facility?:string;airport?:string;shutdown?:boolean;arc?:[cx:number,cy:number,r:number,mask:string]}
  | {code:'placard';shared?:string;shutdown?:boolean;shape:'station'|'approach'|'rco'|'weather'|'caution'|'magnetic'|'airspace'|'note'|'radio'|'transition';ink:'magenta'|'blue';reading?:string;station?:string;
      service?:{id:string;label:string;type:string;freq:string[];center?:string}}
  | {code:'route';shape:'airway'|'training'|'bearing'|'mileage';text:string;ids:string[];portion?:number}
  | {code:'mef';text:string;conflict?:string[]}
  | {code:'limits';ink:'blue'|'black'|'magenta';top:string;bottom:string}
  | {code:'classD';text:string}
  | {code:'spot';shape:'spot'|'large'|'label'|'lookout'|'highLookout'|'highLabel'|'high';msl?:number}
  | {code:'pass';label:string;msl?:number;vp?:string}
  | {code:'farms';msl:number;uc?:boolean}
  | {code:'obstruction';shape:'tower'|'group'|'tall'|'groupTall'|'doubleTall'|'turbine'|'windPair'|'label';msl?:number;agl?:number;uc?:boolean;lit?:boolean;overprint?:boolean}
)

// Distance in native source pixels. A pointer in the gap between an
// obstruction and its offset number should still reach other features.
export function inkDistance(p:PrintRecord,point:{x:number,y:number}) {
  const box=(x:number,y:number,w:number,h:number)=>Math.hypot(
    Math.max(0,Math.abs(x-point.x)-w*.5),Math.max(0,Math.abs(y-point.y)-h*.5))
  const g=p.glyph
  if(g?.code==='aid'&&g.arc){
    const [x,y,r,mask]=g.arc
    const dx=point.x-x,dy=point.y-y
    const d=Math.hypot(dx,dy)
    if(Math.abs(d-r)>49)return Infinity
    // One bit per half-degree. The printed rim breaks around boxes,
    // shelf labels, borders and other ink. Its interior stays click-through.
    const step=Math.round(Math.atan2(dy,dx)*360/Math.PI)+720
    const visible=(i:number)=>!!(parseInt(mask[Math.floor((i%720)/4)],16)&(1<<(i%4)))
    if(!visible(step)&&!visible(step+1)&&!visible(step-1))return Infinity
    return Math.max(0,d-r-5,r-d-15)
  }
  if(g?.code==='aid'&&!g.arc){
    const [x,y,w]=g.boxes?.[0]||[p.x,p.y,p.w]
    return Math.max(0,Math.hypot(point.x-x,point.y-y)-w/2)
  }
  const boxes=p.glyph?.boxes
  if(!boxes)return box(p.x,p.y,p.w,p.h)
  let near=Infinity
  for(const r of boxes)near=Math.min(near,box(...r))
  return near
}

export type PrintRecord = SheetPosition & {
  source: 'print'
  glyph?: ChartMark
  id: number
  name: string
  kind: string
  lat: number | null
  lon: number | null
  // codes are links to NASR records, never synthetic identifiers.
  link: string | null
  confidence: number
}
export function paperAnchor(p:PrintRecord):SheetPosition {
  const {ed,sheet,x,y,w,h,glyph}=p
  if(glyph?.code==='aid'&&glyph.arc)return {ed,sheet,x:glyph.at[0],y:glyph.at[1],w:26,h:26}
  return glyph?{ed,sheet,x:glyph.at[0],y:glyph.at[1],w:glyph.boxes?.[0][2]??w,h:glyph.boxes?.[0][3]??h}:{ed,sheet,x,y,w,h}
}
export type GeoRecord = PlaceRecord | StructureRecord
export type Reference = GeoRecord | PrintRecord
export type Positioned = Reference & Coord
export type Matches<T> = { count: number; items: T[] }
export type LocalResults = {
  names: Matches<PlaceRecord>
  dof: Matches<StructureRecord>
  print: Matches<PrintRecord>
  errors: string[]
}
export function emptyResults(): LocalResults {
  return {names:{count:0,items:[]},dof:{count:0,items:[]},print:{count:0,items:[]},errors:[]}
}
export const recordKey = (p: Reference) =>
  p.source === 'names' ? 'GNIS/'+p.id : p.source==='dof' ? 'OAS/'+p.oas : p.ed+'/'+p.sheet+'/'+p.id
export const located=(p:Reference):p is Positioned=>p.lat!=null && p.lon!=null
export const mapSource = {
  names:{ label:'USGS GNIS', date:'2026-12-08', href:'https://www.usgs.gov/us-board-on-geographic-names/download-gnis-data' },
  dof:{ label:'FAA Daily DOF', date:'2026-12-16', href:'https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/dailydof/' },
  print:{ label:'FAA VFR', href:'https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/vfr/' },
}
