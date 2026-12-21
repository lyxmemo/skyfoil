import { atlasById, atlasEdition, panelAtPixel, sheetAt, type ChartPanel } from './atlas'
import type { Coord } from './earth'
import type { Pixel } from './basemap'
import { locations, reviewedSites, type Site, type PrintedFlag } from './checkpoints'

type Record = {site:Site,mark:PrintedFlag}
const projected = new WeakMap<PrintedFlag, {panel:ChartPanel, coord:Coord}>()
const catalogs=new Map<string,Map<string,Record[]>>()
export function flagsOn(id:string,ed:'2612'|'2613'=atlasEdition) {
  let printed=catalogs.get(ed)
  if(!printed) {
    printed=new Map()
    for(const site of ed===atlasEdition?locations:reviewedSites(ed)) for (const mark of site.marks) {
      const rows=printed.get(mark.sheet) || []
      rows.push({site,mark})
      printed.set(mark.sheet,rows)
    }
    catalogs.set(ed,printed)
  }
  return printed.get(id) || []
}
export function flagPosition(mark:PrintedFlag) {
  let item=projected.get(mark)
  if(!item) {
    const [x,y]=mark.base
    const panel=panelAtPixel(atlasById.get(mark.sheet)!.sheet,{x,y})
    item={panel,coord:panel.geo({x,y})}
    projected.set(mark,item)
  }
  return item
}
export function visibleMark(site:Site, terminal:boolean) {
  for(const mark of site.marks) {
    const {panel,coord}=flagPosition(mark)
    if ((!panel.terminal || terminal) && sheetAt(coord, terminal)===panel) return mark
  }
}
// Work in native pixels so diagonal and outward-facing flags remain clickable
// without a large invisible rectangle covering a nearby runway or VP symbol.
export function flagsAtPixel(id:string, pos:Pixel, pad=3, ed:'2612'|'2613'=atlasEdition) {
  const matches:{record:Record,d:number}[]=[]
  const {x,y}=pos
  for(const record of flagsOn(id,ed)) {
    const {head,base,boxes}=record.mark
    const u=x-base[0], v=y-base[1]
    if(Math.abs(u)>1100||Math.abs(v)>780)continue
    const dx=head[0]-base[0],dy=head[1]-base[1]
    const t=Math.max(0,Math.min(1,(u*dx+v*dy)/(dx*dx+dy*dy)))
    const pole=Math.hypot(u-dx*t,v-dy*t)
    const headDist=Math.hypot(x-head[0],y-head[1])
    let d=Math.min(pole-3,headDist-18,Math.hypot(u,v)<4?-22:Infinity)
    for(const [l,r,w,h] of boxes) {
      const edge=Math.hypot(Math.max(0,l-x,x-l-w),Math.max(0,r-y,y-r-h-4))
      d=Math.min(d,edge===0?-1:edge)
    }
    if(d<=pad)matches.push({d,record})
  }
  return matches.sort((a,b)=>a.d-b.d).map(m=>m.record)
}
export const flagAtPixel=(id:string,pos:Pixel,pad=3)=>flagsAtPixel(id,pos,pad)[0]
export function sharedLabels(c:Site){
 const others=new Set<Site>()
 for(const m of c.marks) for(const [x,y,w,h]of m.boxes)
 for(const r of flagsAtPixel(m.sheet,{x:x+w/2,y:y+h/2},0)){
   if(r.site!==c)others.add(r.site)
 }
 return [...others]
}
export function printedFlag(point:Coord,terminal:boolean,pad=3) {
  const panel=sheetAt(point,terminal)
  if(!panel)return
  const match=flagAtPixel(panel.sheet.id,panel.xy(point),pad)
  return match && flagPosition(match.mark).panel===panel ? match : undefined
}
