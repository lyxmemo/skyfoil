import activityData from './activity-data.json'
import { atlasById, atlasEdition, panelAtPixel, sheetAt, sheetName } from './atlas'
import type { Coord } from './earth'
import { distance } from './earth'
import type { Pixel } from './basemap'
import type { PrintRecord } from './chartObjects'

const definitions={
  A:['Aerobatic practice area','aerobatics aerobatic acro'],
  G:['Glider operations','gliders soaring sailplane'],
  H:['Hang glider activity','hang gliding'],
  U:['Ultralight activity','ultralights'],
  UA:['Unmanned aircraft activity','drones UAS UAV'],
  jump:['Parachute jumping area','parachute parachuting skydiving skydive jump drop zone'],
  stadium:['Sporting event TFR site','stadium stadiums sports'],
  launch:['Space launch activity area','space launch rocket'],
}
export type ActivityCode=keyof typeof definitions
export type Activity=PrintRecord & Coord & {activity:ActivityCode}
export function isActivity(p:PrintRecord):p is Activity {
  return 'activity' in p && Object.hasOwn(definitions,String(p.activity))
}
export const activityName=(code:ActivityCode)=>definitions[code][0]
export const activityCodes=Object.keys(definitions) as ActivityCode[]
// Occurrences, not aeronautical fix locations. Each printed chart uses
// its own offsets and can put the same operation on a different side.
export function readActivity(ed:PrintRecord['ed']){
  const list:Activity[]=[]
  let id=0
  for(const [sheet,marks] of Object.entries(activityData)){
    const page=atlasById.get(sheet)!.sheet
    for(const mark of marks) {
      const [x,y,code,only]=mark as [number,number,ActivityCode,number?]
      --id
      if(only && ed!=='26'+only)continue
      const panel=panelAtPixel(page,{x,y})
      const [w,h]=code==='jump'?[36,40]:code==='stadium'?[22,46]:code==='launch'?[49,86]:[124,69]
      list.push({id,sheet,x,y,w,h,source:'print',ed,kind:'Activity symbol',name:activityName(code),
        ...panel.geo({x,y}),link:null,confidence:100,activity:code})
    }
  }
  return list
}
const loaded=new Map<string,Activity[]>()
export function activities(ed:PrintRecord['ed']=atlasEdition) {
  if(!loaded.has(ed))loaded.set(ed,readActivity(ed))
  return loaded.get(ed)!
}
const index=new Map<string,Activity[]>()
export function bySheet(sheet:string,ed:PrintRecord['ed']=atlasEdition) {
  const k=ed+'/'+sheet
  if(!index.has(k))index.set(k,activities(ed).filter(p=>p.sheet===sheet))
  return index.get(k)!
}
export function activityAt(sheet:string,z:Pixel,pad=2,ed:PrintRecord['ed']=atlasEdition){
  let hit:Activity|undefined,best=Infinity
  for(const p of bySheet(sheet,ed)) {
    const dx=Math.abs(z.x-p.x),dy=Math.abs(z.y-p.y)
    if(dx>p.w/2+pad||dy>p.h/2+pad)continue
    if(p.activity==='stadium'&&dx+dy*.46>13+pad)continue
    if(p.w===124&&z.y<p.y && Math.abs(z.x-p.x-7)>34+pad)continue
    const d=Math.hypot(dx,dy)
    if(d<best){best=d;hit=p}
  }
  return hit
}
export function searchActivity(s:string,center:Coord,limit=12) {
  const words=s.toLowerCase().trim().split(/[^a-z0-9]+/).filter(Boolean)
  if(words.join('').length<3)return []
  const matching=activityCodes.filter(k=>words.some(w=>(definitions[k].join(' ').toLowerCase()).includes(w)))
  if(!matching.length)return []
  return activities().filter(p=>{
    if(!matching.includes(p.activity))return false
    const term=(definitions[p.activity].join(' ')+' '+sheetName(p.sheet)).toLowerCase()
    return words.every(w=>term.includes(w))
  }).map(p=>({p,d:distance(center,p)})).sort((a,b)=>a.d-b.d).slice(0,limit).map(r=>r.p)
}
export function nearbyActivity(center:Coord,radius:number,terminal:boolean){
  return activities().filter(p=>Math.abs(p.lat-center.lat)<radius/59 && Math.abs(p.lon-center.lon)<radius/32 && distance(center,p)<=radius)
  .sort((a,b)=>distance(center,a)-distance(center,b)).filter(p=>sheetAt(p,terminal)?.sheet.id===p.sheet)
}
