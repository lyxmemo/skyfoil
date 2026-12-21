import { atlasEdition, atlasById, pageTiles, sheetAt, type Sheet, type SheetTile } from './atlas'
import type { Pixel } from './basemap'
import type { Coord } from './earth'
import type { Original,SheetPosition } from './chartObjects'
import type { PrintedFlag } from './checkpoints'
import { chartForScale } from './ChartTiles'
import type { Model } from './model'

export type PaperLocation=Exclude<Original,{guide:number}>
export const edLabel={'2612':'29 Oct 2026 – 24 Dec 2026','2613':'24 Dec 2026 – 18 Feb 2027'}
export function pagesAt(p:Coord,terminal:boolean){
  const a=sheetAt(p,terminal)
  const b=sheetAt(p,!terminal)
  return Array.from(new Set([a,b])).flatMap(panel=>{
    if(!panel)return []
    const at=panel.xy(p)
    return [{sheet:panel.sheet.id,...at,ed:atlasEdition as SheetPosition['ed'],name:panel.name}]
  })
}
export function locationFor(m:Model,p?:Coord): PaperLocation {
  const center=p||m.view?.center
  const choice=center&&pagesAt(center,chartForScale(m.chart,m.view?.zoom||10)==='terminal')[0]
  if(choice)return choice
  const near=Array.from(atlasById.values()).filter(z=>!z.terminal).map(z=>{
    const b=z.bounds
    return {sheet:z.sheet.id, d:center?Math.hypot((b.east+b.west)*.5-center.lon,(b.north+b.south)*.5-center.lat):0}
  }).sort((a,b)=>a.d-b.d)[0]
  return {sheet:near.sheet}
}
export const flagSource=(mark:PrintedFlag):SheetPosition=>({
  ed:atlasEdition,sheet:mark.sheet,x:mark.head[0],y:mark.head[1],w:38,h:38,
})
export const paperSheet=(id:string)=>atlasById.get(id)?.sheet
export type PageCamera={x:number,y:number,k:number}
export type Dimensions={w:number,h:number}
export const fitSheet=(s:Sheet,v:Dimensions)=>Math.min((v.w-16)/s.size[0],(v.h-16)/s.size[1])
export function constrained(z:PageCamera,s:Sheet,v:Dimensions):PageCamera{
  const k=Math.min(5,Math.max(.005,fitSheet(s,v),z.k))
  const clamp=(offset:number,screen:number,length:number)=>{
    const padding=Math.min(screen*.04/k,length*.5)
    return screen>=length*k?length/2:Math.max(padding,Math.min(length-padding,offset))
  }
  return {x:clamp(z.x,v.w,s.size[0]),y:clamp(z.y,v.h,s.size[1]),k}
}
export function zoomAround(z:PageCamera,v:Dimensions,anchor:Pixel,k:number):PageCamera{
  const delta=1/z.k-1/k
  return {x:z.x+(anchor.x-v.w/2)*delta,y:z.y+(anchor.y-v.h/2)*delta,k}
}
export function toPaper(z:PageCamera,v:Dimensions,pt:Pixel){
  return {x:z.x+(pt.x-v.w/2)/z.k,y:z.y+(pt.y-v.h/2)/z.k}
}
export function onScreen(z:PageCamera,v:Dimensions,pt:Pixel){
  return {x:(pt.x-z.x)*z.k+v.w/2,y:(pt.y-z.y)*z.k+v.h/2}
}
export function paperTiles(s:Sheet,ed:SheetPosition['ed'],z:PageCamera,v:Dimensions,dpr:number):SheetTile[]{
  const res=z.k*Math.min(2,dpr)
  let level:1|4|16=res>.34?1:res>.09?4:16
  const w=v.w/z.k/2,h=v.h/z.k/2
  const box=[z.x-w,z.y-h,z.x+w,z.y+h]
  let tiles=pageTiles(s,level,box,ed)
  while(tiles.length>120&&level!==16) {
    level=level===1?4:16
    tiles=pageTiles(s,level,box,ed)
  }
  return tiles.sort((a,b)=>Math.hypot(a.x+a.w/2-z.x,a.y+a.h/2-z.y)-Math.hypot(b.x+b.w/2-z.x,b.y+b.h/2-z.y))
}
