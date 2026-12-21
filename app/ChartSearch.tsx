import {useEffect, useMemo, useState} from 'react'
import type { Model } from './model'
import type { Coord } from './earth'
import { distance } from './earth'
import { sheetCoord, getMap, mapUrl,recordName,recordInfo,resolveLabel } from './chartLookup'
import { emptyResults, located, paperAnchor,recordKey, type LocalResults,type Reference } from './chartObjects'
import { isActivity, nearbyActivity, searchActivity } from './activities'
import { ChartNoAxesColumn, Flag, MapPin, RadioTower } from 'lucide-react'

export function useLocalMap(url:string,delay=0) {
  const [last,update]=useState<{url:string,data:LocalResults,error?:boolean}>()
  useEffect(()=>{
    if(!url)return
    const c=new AbortController()
    const id=setTimeout(()=>{
      getMap(url,c.signal).then(data=>{if(!c.signal.aborted)update({url,data})}).catch(()=>{
        if(!c.signal.aborted)update({url,data:emptyResults(),error:true})
      })
    },delay)
    return ()=>{c.abort();clearTimeout(id)}
  },[url,delay])
  return last?.url===url?last:undefined
}

export function openReference(m:Model,p:Reference,center=true){
  const target=resolveLabel(m.cat,p)
  if(target){m.show(target,undefined,center,p.source==='print'&&p.glyph?p:undefined);return}
  if(!located(p)){
    if(p.source==='print')m.original(paperAnchor(p))
    return
  }
  const coord={lat:p.lat,lon:p.lon}
  m.choose({type:'point',p:coord,reference:p})
  if(center)m.go(coord,p.source==='print'&&p.sheet.endsWith('_TAC')?12.6:p.source==='dof'?12:11.4)
}

export type SearchSource='all'|'print'|'names'|'dof'
export function useChartSearch(m:Model,query:string,center:Coord,source:SearchSource='all',active=true) {
  const q=query.trim().replace(/[øØ]/g,'0')
  const chars=q.normalize('NFKD').replace(/[^A-Za-z0-9]/g,'')
  const focused=source!=='all'
  const around=focused&&!q
  const eligible=active&&(around||chars.length>=(focused||/^\d{2}$/.test(chars)?2:3))
  const terminal=m.chart==='terminal'
  const near=sheetCoord(center,terminal)
  const url=eligible?mapUrl(around?'near':'search',{q,sheet:near?.sheet,lat:center.lat,lon:center.lon,nm:around?12:undefined,
    show:focused?source:undefined,limit:focused?60:16}):''
  const hit=useLocalMap(url,120)
  const data=hit?.data
  const found=useMemo(()=>{
    if(!eligible)return []
    const results:Reference[]=[]
    const queryKey=q.toUpperCase().replace(/[^A-Z0-9]/g,'')
    const activities=source==='all'||source==='print'?around?nearbyActivity(center,12,terminal):searchActivity(q,center,focused?20:6):[]
    const prior=new Set<string>()
    const places=data?.names.items||[]
    const exact=places.filter(p=>p.name.toUpperCase().replace(/[^A-Z0-9]/g,'')===queryKey)
    const raw=data?.print.items||[]
    const linked=new Set(raw.flatMap(p=>p.link&&p.glyph?[p.sheet+'-'+p.link]:[]))
    const printed=raw.filter(p=>{
      if(p.link?.startsWith('g:')&&places.some(g=>String(g.id)===p.link!.slice(2)))return false
      const k=p.sheet+'-'+(p.link||p.name+'-'+Math.floor(p.x/80)+'-'+Math.floor(p.y/80))
      if(!p.glyph&&linked.has(k))return false
      if(prior.has(k)||(!p.link&&!p.glyph&&p.confidence<55))return false
      prior.add(k)
      return true
    })
    if(source==='names')return places
    if(source==='dof')return data?.dof.items||[]
    if(source==='print') {
      const items=[...activities,...printed]
      return !around?items:items.sort((a,b)=>(located(a)?distance(center,a):Infinity)-(located(b)?distance(center,b):Infinity))
    }
    results.push(...(data?.dof.items||[]),...exact.slice(0,4),...activities,...printed.slice(0,7))
    results.push(...places.filter(p=>!results.includes(p)).slice(0,9),...printed.slice(7))
    return results.slice(0,24)
  },[q,eligible,data,center.lat,center.lon,source,around,terminal,focused])
  return {found,busy:!!url&&!hit,error:hit?.error||!!data?.errors.length}
}

export const referenceId=(r:Reference)=>'local-'+recordKey(r).replace(/[^A-Za-z0-9_-]/g,'-')
export function ReferenceResult({item,onPick,option,highlight,center}:{item:Reference;onPick:()=>void;option?:string;highlight?:boolean;center?:Coord}) {
  const Icon=item.source==='names'?MapPin:item.source==='dof'||item.glyph?.code==='obstruction'?RadioTower:isActivity(item)?Flag:ChartNoAxesColumn
  return <button type="button" id={option} role={option?'option':undefined}
    aria-selected={option?highlight:undefined} tabIndex={option?-1:0}
    onMouseDown={e=>{if(option)e.preventDefault()}}
    className={'lookup-result reference-result'+(highlight?' pointed':'')} onClick={onPick}>
    <Icon size={18}/>
    <span className="grow">
      <strong>{recordName(item)}</strong>
      <span className="result-name">{recordInfo(item)}</span>
    </span>
    {center&&located(item)&&<span className="ref-dist">{distance(center,item).toFixed(1)} NM</span>}
  </button>
}
