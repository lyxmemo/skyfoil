import { pages } from './hosting'
import { atlasEdition, type ChartPanel, type Sheet, sheetAt, sheetName } from './atlas'
import { activityAt,isActivity } from './activities'
import { type Pixel } from './basemap'
import type { Catalog, NavPoint } from './core'
import { validPos, distance, type Coord } from './earth'
import {markHint,markSummary} from './marks'
import { inkDistance,located, type Reference, type LocalResults, type PrintRecord, type Positioned } from './chartObjects'

export type MapQuery = {
  lat?:number
  lon?:number
  north?:number
  south?:number
  west?:number
  east?:number
  nm?:number
  ed?:string
  sheet?:string
  x?:number
  y?:number
  pad?:number
  limit?:number
  offset?:number
  q?:string
  show?:string
}
export function mapUrl(mode:'search'|'near'|'pixel'|'block'|'view'|'facility',query:MapQuery){
  const params=new URLSearchParams()
  for(const [k,v] of Object.entries({ed:atlasEdition,...query})) {
    if(v!==undefined)params.set(k,String(typeof v==='number'?+v.toFixed(7):v))
  }
  return '/api/map/'+mode+'?'+params
}
export async function getMap(url:string,signal?:AbortSignal):Promise<LocalResults>{
  if(pages) {
    const {staticQuery}=await import('./pages/mapData')
    signal?.throwIfAborted()
    return staticQuery(new URL(url,location.origin),signal)
  }
  const response=await fetch(url,{signal})
  if(!response.ok)throw Error('Local index unavailable')
  return response.json()
}

export const isVfrChart=(chart:string)=>chart==='sectional'||chart==='terminal'
export function sheetCoord(p:Coord,terminal:boolean) {
  const panel=sheetAt(p,terminal)
  if(panel)return {sheet:panel.sheet.id,...panel.xy(p)}
}
export const atSheet=(sheet:Sheet,z:Pixel)=>({sheet:sheet.id,x:Math.round(z.x),y:Math.round(z.y)})
export function recordName(p:Reference){
  if(p.source==='dof')return p.kind+' · '+p.msl.toLocaleString('en-US')+' ft MSL'
  return p.name
}
export function recordInfo(p:Reference) {
  if(p.source==='names')return [p.kind,p.county,p.st].filter(Boolean).join(' · ')
  if(p.source==='dof')return p.oas+' · '+p.city+', '+p.st+' · '+p.agl+' ft AGL'+(!p.verified?' · Unverified':'')
  if(p.glyph)return markSummary(p.glyph)+' · '+sheetName(p.sheet)
  return (isActivity(p)?'Chart symbol':p.link?'Chart label':'Chart text · OCR')+' · '+sheetName(p.sheet)
}
export function resolveLabel(cat:Catalog,p:Reference): NavPoint|undefined {
  if(p.source!=='print'||p.ed!==atlasEdition||!p.link)return
  if(p.glyph?.code==='aid'){
    if(p.glyph.shutdown||p.glyph.facility!==p.link||!p.link.startsWith('n:'))return
    const [,id,kind,state]=p.link.split(':')
    const aid=cat.navMatches.get(id)?.find(f=>f.type===kind&&f.st===state)
    if(!aid||located(p)&&distance(aid,p)>15)return
    return aid
  }
  if(p.glyph?.code==='field'){
    if(p.glyph.shape==='objection'||p.link!==p.glyph.facility)return
    // Long leader lines can put a published data group well away from
    // the surveyed field. Only an explicit edition-bound link qualifies.
    if(p.glyph.shape==='label'&&p.link.startsWith('a:')){
      const airport=cat.indexed.get(p.link.slice(2))
      // A complete printed data group may extend into the margin outside
      // the georeferenced neatline. It can open its linked FAA record there.
      if(airport&&p.link==='a:'+airport.id&&(!located(p)||distance(airport,p)<25))return airport
    }
  }
  if(located(p))return resolveFacility(cat,p,p.link)
}
export function resolveFacility(cat:Catalog,p:Coord,link:string):NavPoint|undefined {
  const [kind,id,type,st]=link.split(':')
  const found=kind==='a'?cat.indexed.get(id):kind==='f'?cat.fixIndex.get(id):kind==='n'?
      cat.navMatches.get(id)?.find(z=>z.type===type&&z.st===st):undefined
  if(!found||found.id!==id||distance(found,p)>(kind==='f'?5:15))return
  return found
}
const key=(p:Coord)=>Math.floor(p.lat*4)*4096+Math.floor(p.lon*4)
const spatial=new WeakMap<Catalog,{version:string,groups:Map<number,NavPoint[]>}>()
export function nearbyFacilities(cat:Catalog,p:Coord,nm:number){
  const version=[cat.airports.length,cat.navs.length,cat.fixes.length].join('/')
  let stored=spatial.get(cat)
  if(!stored||stored.version!==version) {
    const groups=new Map<number,NavPoint[]>()
    for(const a of [...cat.airports,...cat.navs,...cat.fixes.filter(z=>z.type==='VFR')]){
      const k=key(a)
      let g=groups.get(k)
      if(!g)groups.set(k,g=[])
      g.push(a)
    }
    stored={groups,version}
    spatial.set(cat,stored)
  }
  const near:{p:NavPoint,d:number}[]=[]
  const span=Math.ceil(nm/8)
  const k=key(p)
  for(let i=-span;i<=span;i++)for(let j=-span;j<=span;j++){
    const bucket=stored.groups.get(k+4096*i+j)
    if(!bucket)continue
    for(const a of bucket){
      const d=distance(a,p)
      if(d<=nm)near.push({p:a,d})
    }
  }
  return near.sort((a,b)=>a.d-b.d)
}
export function printedFacility(cat:Catalog,p:Coord,panel:ChartPanel,px:number,terminal:boolean,visibleOnly=true) {
  const z=panel.xy(p)
  const radius=panel.terminal||panel.inset&&panel.inset.grid[5]>4600?.66:1.28
  for (const {p:f} of nearbyFacilities(cat,p,radius)){
    const q=panel.xy(f)
    const size='lid' in f? f.kind==='H'?17:26 : 'freq' in f?22:13
    if(Math.hypot(q.x-z.x,q.y-z.y)<=size+px && (!visibleOnly||sheetAt(f,terminal)===panel))return f
  }
}
export const labelDistance=inkDistance
export function labelAt(items:PrintRecord[],z:Pixel,pad=3){
  let best=Infinity,hit:PrintRecord|undefined
  for(const p of items){
    const d=labelDistance(p,z)
    if(d>pad || !located(p))continue
    const strength=p.glyph?.code==='aid'?(p.glyph.arc?5:7):p.glyph?6:p.link?4:0
    const score=d*4-strength-p.confidence*.01+Math.min(.99,p.w*p.h/19000)
    if(score<best){hit=p;best=score}
  }
  return hit
}
export type PaperTarget={info:{type:'nav';p:NavPoint;print?:PrintRecord}|{type:'reference';p:Positioned};hint:string}
export function printedTarget(catalog:Catalog,panel:ChartPanel,here:Coord,terminal:boolean,pad:number,items:PrintRecord[],readText=true):PaperTarget|undefined {
  const z=panel.xy(here)
  const act=activityAt(panel.sheet.id,z,pad)
  if(act)return {info:{type:'reference',p:act},hint:act.name+' · '+panel.name}
  const label=labelAt(items,z,pad)
  if(label?.glyph&&located(label)&&validPos(label)&&(readText||labelDistance(label,z)<2)){
    if(label.glyph.code==='field'||label.glyph.code==='aid'){
      const facility=resolveLabel(catalog,label)
      if(facility)return {info:{type:'nav',p:facility,print:label},hint:markHint(label)}
    }
    return {info:{type:'reference',p:label},hint:markHint(label)}
  }
  const target=label && resolveLabel(catalog,label)
  const nav=target||printedFacility(catalog,here,panel,pad,terminal)
  if(nav)return {info:{type:'nav',p:nav},hint:nav.id+' · '+('name' in nav?nav.name:nav.type)}
  if(label&&readText&&label.confidence>=50&&located(label)&&validPos(label))return {info:{type:'reference',p:label},hint:label.name+' · Chart text · Verify on chart'}
}
// Load only the active area under the pointer. A phone tap can await the
// first block. Movement on a cached block requires no network request.
export class PrintedBlocks{
  private ready=new Map<string,PrintRecord[]>()
  private pending=new Map<string,Promise<PrintRecord[]>>()
  private controller=new AbortController()
  private url(sheet:string,z:Pixel){
    return mapUrl('block',{sheet,x:Math.floor(z.x/1024)*1024+512,y:Math.floor(z.y/1024)*1024+512})
  }
  peek(sheet:string,z:Pixel){
    return this.ready.get(this.url(sheet,z))
  }
  read(sheet:string,z:Pixel){
    const url=this.url(sheet,z)
    const rows=this.ready.get(url)
    if(rows)return Promise.resolve(rows)
    let task=this.pending.get(url)
    if(!task){
      task=getMap(url,this.controller.signal).then(data=>{
        if(data.errors.includes('print')||data.print.items.length<data.print.count)throw Error()
        this.ready.set(url,data.print.items)
        if(this.ready.size>36)this.ready.delete(this.ready.keys().next().value!)
        return data.print.items
      }).catch(()=>[]).finally(()=>this.pending.delete(url))
      this.pending.set(url,task)
    }
    return task
  }
  dispose(){this.controller.abort();this.ready.clear();this.pending.clear()}
}
