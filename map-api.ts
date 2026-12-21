import type { IncomingMessage, ServerResponse } from 'node:http'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { join } from 'node:path'
import { chartRoot } from './atlas-api.js'
import { distance, RAD } from './app/earth.js'
import {BadQuery, inkPriority, kindsByTerm, normalize, request, slice, type Options} from './app/mapQuery.js'
import {
  emptyResults, mapSource, inkDistance, located, type PlaceRecord, type StructureRecord,
  type Matches, type PrintRecord,
} from './app/chartObjects.js'

const columns = {
  names: "f.id,f.name,f.st,f.county,f.kind,f.lat,f.lon,f.importance,'names' AS source",
  dof: "f.oas,f.st,f.city,f.kind,f.lat,f.lon,f.qty,f.agl,f.msl,f.verified,f.lighting,f.accuracy,f.marking,f.study,f.updated,'dof' AS source",
  print: "f.id,f.ed,f.sheet,f.x,f.y,f.w,f.h,f.name,f.kind,f.lat,f.lon,f.link,f.confidence,f.glyph,'print' AS source",
}
type Display = 'names'|'dof'
const connections = new Map<string,DatabaseSync>()
function local(file:'geography'|'printed'){
  const cached=connections.get(file)
  if(cached)return cached
  const db = new DatabaseSync(join(chartRoot,file+'.sqlite'),{readOnly:true,allowExtension:false})
  try {
    db.exec('PRAGMA query_only=ON; PRAGMA temp_store=MEMORY; PRAGMA cache_size=-24000;')
    if(db.prepare('PRAGMA user_version').get()?.user_version!==(file==='printed'?2:1))throw Error('Unknown data format')
    if(file==='geography'){
      for(const name of ['names','dof'] as const) {
        const meta=JSON.parse(String(db.prepare('SELECT data FROM meta WHERE source=?').get(name)?.data))
        if(meta.date!==mapSource[name].date)throw Error('Reference date mismatch')
      }
    }
    connections.set(file,db)
    return db
  } catch(e){db.close();throw e}
}

type AnyGeo = PlaceRecord|StructureRecord
function searchGeo<T extends AnyGeo>(db:DatabaseSync,name:Display,o:Options):Matches<T>{
  const {key,base,suffix,text,pos}=o
  const num=key.replace(/^(?:GNIS|ID)/,'')
  if(name==='names'&&/^\d{1,10}$/.test(num)&&(/^(?:GNIS|ID)/.test(key)||/^\d{6,10}$/.test(text))){
    const item=db.prepare('SELECT '+columns.names+' FROM names f WHERE id=?').get(+num)
    if(item)return slice([item as T],o)
  }
  if(name==='names'&&/^\d+$/.test(key)&&/[^\d]/.test(text))return slice([],o)
  const code=key.replace(/^(?:OAS|DOF)/,'')
  if(name==='dof'&&(!/^\d{2,8}$/.test(code)||!(/^(OAS|DOF)/.test(key)||/^\d{2}-?\d{6}$/.test(text)||o.kinds.size===1)))return slice([],o)
  const words=name==='dof'?[code]:[key]
  if(name==='names'&&suffix&&base.length>=2)words.unshift(base)
  if(name==='names'){
    const replacements=[[/^MT /,'Mount '],[/^FT /,'Fort '],[/^ST /,'Saint '],[/^LK /,'Lake '],[/ MTN$/,' Mountain'],[/ RES$/,' Reservoir']] as const
    for(const [test, expansion]of replacements)if(test.test(text))words.push(normalize(text.replace(test,expansion)))
  }
  const found=new Map<string|number,{item:T,score:number}>()
  // Prefix index lookups touch a small range. Keep short searches bounded.
  for(const term of new Set(words)){
    const args:SQLInputValue[]=[term,term+'[']
    const filter=suffix&&term===base&&term!==key?' AND st=?':''
    if(filter)args.push(suffix!.id)
    const rows=db.prepare('SELECT '+columns[name]+',f.key FROM '+name+' f WHERE key>=? AND key<?'+filter+' ORDER BY key,st LIMIT 6000').all(...args)
    for(const row of rows){
      const {key:k,...rest}=row
      const p=rest as T
      const id=p.source==='names'?p.id:p.oas
      const score=(k===term?0:1e6)+(filter?0:1e4)+(p.source==='names'?p.importance*120:0)+distance(pos,p)
      if(score<(found.get(id)?.score??Infinity))found.set(id,{item:p,score})
    }
  }
  return slice([...found.values()].sort((a,b)=>a.score-b.score).map(r=>r.item),o)
}
function geo<T extends AnyGeo>(name:Display,o:Options):Matches<T>{
  const db=local('geography')
  if(o.mode==='search')return searchGeo<T>(db,name,o)
  const {east,west,north,south,pos}=o
  // R*Tree lower and upper bounds are rounded outwards. Refine with
  // the original coordinates, then use a great circle radius on taps.
  const params=[east,west,north,south,west,east,south,north]
  const sql=' FROM '+name+'_map b CROSS JOIN '+name+' f ON f.rowid=b.id'+
      ' WHERE b.l<=? AND b.r>=? AND b.b<=? AND b.t>=? AND f.lon BETWEEN ? AND ? AND f.lat BETWEEN ? AND ?'
  if(o.mode==='view'){
    const count=Number(db.prepare('SELECT COUNT(*) as total'+sql).get(...params)?.total)
    const order=name==='names'?'f.importance,f.id':'f.msl DESC,f.agl DESC,f.oas'
    const items=db.prepare('SELECT '+columns[name]+sql+' ORDER BY '+order+' LIMIT ? OFFSET ?').all(...params,o.limit,o.offset) as T[]
    return {count,items}
  }
  const ranked=(db.prepare('SELECT '+columns[name]+sql).all(...params) as T[])
    .map(item=>({item,nm:distance(pos,item)})).filter(r=>r.nm<=o.scale).sort((a,b)=>a.nm-b.nm)
  return slice(ranked.map(r=>r.item),o)
}
function decodePrint(row:Record<string,unknown>):PrintRecord{
  const {glyph,key,...rest}=row
  return (typeof glyph==='string'?{...rest,glyph:JSON.parse(glyph)}:rest) as PrintRecord
}
const selectPrint='SELECT '+columns.print
function rankedMarks(db:DatabaseSync,o:Options,kinds:string[]){
  // A prefix scan for a common symbol would favor the first chart alphabetically.
  // Use the covering index to rank occurrences nationwide, then fetch only
  // the requested page of full records with their source-pixel rectangles.
  const shape=' FROM labels WHERE glyph IS NOT NULL AND ed=? AND kind IN ('+kinds.map(()=>'?').join(',')+') AND lat IS NOT NULL'
  const filters=[o.ed,...kinds]
  const count=Number(db.prepare('SELECT COUNT(*) AS total'+shape).get(...filters)?.total)
  const {lat,lon}=o.pos
  const by=' ORDER BY (lat-?)*(lat-?) + (lon-?)*(lon-?)*?,id LIMIT ? OFFSET ?'
  const ranked=db.prepare('SELECT id'+shape+by).all(...filters,lat,lat,lon,lon,Math.cos(lat*RAD)**2,o.limit,o.offset)
  const lookup=db.prepare(selectPrint+' FROM labels f WHERE id=?')
  const items=ranked.map(r=>decodePrint(lookup.get(r.id as number)!))
  return {items,count}
}
function searchPrint(db:DatabaseSync,o:Options):Matches<PrintRecord>{
  const kinds=kindsByTerm[o.key]||kindsByTerm[o.key.replace(/S$/,'')]
  if(kinds)return rankedMarks(db,o,kinds)
  // Keep the original OCR, signed and parenthesized readings, and the
  // human-friendly alternatives (MEF / 3800 / obstruction 871) searchable.
  const args=[o.ed,o.key,o.key+'[']
  const direct=db.prepare(selectPrint+',f.key FROM labels f WHERE ed=? AND key>=? AND key<? ORDER BY key LIMIT 3000').all(...args)
  const alternate=db.prepare(selectPrint+',a.key FROM aliases a CROSS JOIN labels f ON f.id=a.record WHERE a.ed=? AND a.key>=? AND a.key<? ORDER BY a.key LIMIT 3000').all(...args)
  const found=new Map<number,{p:PrintRecord,score:number}>()
  for(const row of [...direct,...alternate]){
    const p=decodePrint(row)
    const nm=p.lat===null||p.lon===null?1e5:distance({lat:p.lat,lon:p.lon},o.pos)
    const associated=p.glyph?.code==='route'&&(p.glyph.shape==='mileage'||p.glyph.shape==='bearing')&&p.glyph.ids.includes(o.key)
    const score=(row.key===o.key?0:1e7)+(associated?2:0)+(p.glyph||p.link?0:1e4)+nm+(p.sheet===o.sheet?-8:0)-p.confidence*.012
    if(score<(found.get(p.id)?.score??Infinity))found.set(p.id,{p,score})
  }
  return slice([...found.values()].sort((a,b)=>a.score-b.score).map(r=>r.p),o)
}

function spatialMarks(db:DatabaseSync,o:Options) {
  const {east,west,north,south}=o
  let sql=' FROM mark_map b CROSS JOIN labels f ON f.id=b.id WHERE b.l<=? AND b.r>=? AND b.t<=? AND b.b>=? AND f.ed=? AND f.lon BETWEEN ? AND ? AND f.lat BETWEEN ? AND ?'
  const params:SQLInputValue[]=[east,west,north,south,o.ed,west,east,south,north]
  if(o.sheet){sql+=' AND f.sheet=?';params.push(o.sheet)}
  if(o.mode==='view'){
    const count=Number(db.prepare('SELECT COUNT(*) AS n'+sql).get(...params)?.n)
    const list=db.prepare(selectPrint+sql+' ORDER BY abs(f.lat-?)+abs(f.lon-?),f.id LIMIT ? OFFSET ?').all(...params,o.pos.lat,o.pos.lon,o.limit,o.offset)
    return {count,items:list.map(decodePrint)}
  }
  const list=db.prepare(selectPrint+sql).all(...params).map(decodePrint)
    .flatMap(p=>located(p)?[{p,nm:distance(o.pos,p)}]:[])
    .filter(t=>t.nm<=o.scale).sort((a,b)=>a.nm-b.nm)
  return slice(list.map(t=>t.p),o)
}
function printed(o:Options):Matches<PrintRecord>{
  const db=local('printed')
  if(o.mode==='facility'){
    const link=o.text.includes(':')?o.text[0].toLowerCase()+o.text.slice(1):'a:'+o.text
    const list=db.prepare(selectPrint+" FROM chart_links k JOIN labels f ON f.id=k.record WHERE k.ed=? AND k.link=? ORDER BY f.sheet,f.id").all(o.ed,link)
    return slice(list.map(decodePrint),o)
  }
  if(o.mode==='search')return searchPrint(db,o)
  if(o.mode==='view'||(!o.at&&o.mode==='near'))return spatialMarks(db,o)
  if(!o.at)return slice([],o)
  const {x,y,pad}=o.at
  const page=db.prepare('SELECT id FROM sheets WHERE sheet=? AND ed=?').get(o.sheet,o.ed)?.id
  if(!page)throw new BadQuery('sheet')
  const data=db.prepare(selectPrint+' FROM boxes b CROSS JOIN labels f ON f.id=b.id WHERE b.l<=? AND b.r>=? AND b.t<=? AND b.b>=? AND b.a<=? AND b.z>=? AND f.page=?').all(x+pad,x-pad,y+pad,y-pad,page,page,page).map(decodePrint)
  if(o.mode==='block')return slice(data.sort((a,b)=>a.id-b.id),o)
  const score=(p:PrintRecord)=>inkDistance(p,{x,y})
  return slice(data.filter(p=>score(p)<=pad).sort((a,b)=>score(a)-score(b)||inkPriority(b)-inkPriority(a)||b.confidence-a.confidence||a.id-b.id),o)
}
export function queryMap(u:URL) {
  const o=request(u)
  const result=emptyResults()
  for (const table of o.kinds) {
    try {
      if(table==='names')result.names=geo<PlaceRecord>(table,o)
      if(table==='dof')result.dof=geo<StructureRecord>(table,o)
      if(table==='print')result.print=printed(o)
    } catch(e) {
      if(e instanceof BadQuery)throw e
      result.errors.push(table)
    }
  }
  return result
}

export function mapRequest(req:IncomingMessage,res:ServerResponse,u:URL){
  if(req.method!=='GET'&&req.method!=='HEAD'){
    res.writeHead(405,{Allow:'GET, HEAD'}).end()
    return
  }
  let code=200
  let json
  try {
    const result=queryMap(u)
    json=JSON.stringify(result)
    if (result.errors.length&&result.errors.length===(u.searchParams.get('show')||'names,dof,print').split(',').length)code=503
  }catch(e){
    code=e instanceof BadQuery?400:503
    json=JSON.stringify({error:code===400?'Invalid map query':'Local chart index unavailable'})
  }
  res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Content-Length':Buffer.byteLength(json)})
  res.end(req.method==='HEAD'?undefined:json)
}
