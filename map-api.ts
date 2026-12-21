import type { IncomingMessage, ServerResponse } from 'node:http'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { join } from 'node:path'
import { chartRoot } from './atlas-api.js'
import { distance, RAD } from './app/earth.js'
import { states } from './app/states.js'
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

class BadQuery extends Error {}
function value(q:URLSearchParams,key:string,low:number,high:number,fallback?:number){
  const raw=q.get(key)
  if(raw==null && fallback!=null)return fallback
  if(!raw?.trim()||!Number.isFinite(+raw)||+raw<low||+raw>high)throw new BadQuery(key)
  return +raw
}
const normalize=(q:string)=>q.toUpperCase().normalize('NFKD').replace(/Ø/g,'0').replace(/[^A-Z0-9]/g,'')
const stateNames=Object.entries(states).flatMap(([id,name])=>[{word:name.toUpperCase(),id},{word:id,id}]).sort((a,b)=>b.word.length-a.word.length)
function request(u:URL) {
  const q=u.searchParams
  const mode=u.pathname.slice('/api/map/'.length)
  const ed=q.get('ed')||'2612'
  if(ed!=='2612'&&ed!=='2613')throw new BadQuery('ed')
  const text=(q.get('q')||'').trim().replace(/[\s,]+/g,' ').toUpperCase()
  const key=normalize(text)
  const suffix=stateNames.find(s=>text.endsWith(' '+s.word))
  const base=suffix?normalize(text.slice(0,-1-suffix.word.length)):key
  const sheet=q.get('sheet')||''
  if(!['near','search','view','pixel','block','facility'].includes(mode) ||
      (mode==='facility'&&!/^(?:[A-Z0-9]{2,6}|N:[A-Z0-9]{2,5}:[A-Z/ ]{2,16}:[A-Z]{0,3}|F:[A-Z0-9]{3,6})$/.test(text))||
      (mode==='search' && (key.length<2||text.length>140)) ||
      (sheet&&!/^[A-Za-z0-9_-]{1,75}_(SEC|TAC)$/.test(sheet)) ||
      (mode==='pixel'&&!sheet))throw new BadQuery('query')
  const pos={
    lat:value(q,'lat',-90,90,mode==='facility'||mode==='search'||mode==='pixel'||mode==='block'?39:undefined),
    lon:value(q,'lon',-180,180,mode==='facility'||mode==='search'||mode==='pixel'||mode==='block'?-98:undefined),
  }
  const scale=value(q,'nm',.01,35,1.5)
  const north=value(q,'north',-90,90,pos.lat+scale/59)
  const south=value(q,'south',-90,90,pos.lat-scale/59)
  const east=value(q,'east',-180,180,pos.lon+scale/(59*Math.max(.3,Math.cos(Math.max(Math.abs(south),Math.abs(north))*RAD))))
  const west=value(q,'west',-180,180,2*pos.lon-east)
  if(south>north||west>east||north-south>7||east-west>11)throw new BadQuery('bounds')
  const limit=mode==='block'?4000:Math.floor(value(q,'limit',1,mode==='view'?2400:100,mode==='view'?500:12))
  const offset=Math.floor(value(q,'offset',0,200000,0))
  const at=sheet && q.has('x') && q.has('y') ? {
    x:value(q,'x',-100,50000),y:value(q,'y',-100,50000),pad:mode==='block'?534:value(q,'pad',0,180,12)
  }:undefined
  if((mode==='pixel'||mode==='block')&&!at)throw new BadQuery('pixel')
  const kinds=new Set((q.get('show')||(mode==='facility'||mode==='pixel'||mode==='block'?'print':'names,dof,print')).split(','))
  for (const k of kinds)if(!Object.hasOwn(columns,k))throw new BadQuery('show')
  return {mode,ed,text,key,suffix,base,sheet,pos,scale,north,south,east,west,limit,offset,at,kinds}
}
type Options=ReturnType<typeof request>
function slice<T>(data:T[],o:Options):Matches<T>{
  return {count:data.length,items:data.slice(o.offset,o.offset+o.limit)}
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
const masts=['Obstruction','Group obstruction','Tall obstruction','Obstruction height']
const wind=['Wind turbine','Wind turbines','Wind farm elevation']
const ground=['Spot elevation','Local high point','Highest on chart','Printed elevation','Mountain pass','Lookout tower']
const kindsByTerm:Record<string,string[]>={
  HELIPORT:['Heliport'],SEAPLANE:['Seaplane base'],SEAPLANEBASE:['Seaplane base'],
  PRIVATEAIRPORT:['Restricted or private airport'],PVT:['Restricted or private airport'],
  ABANDONED:['Abandoned airport'],ABANDONEDAIRPORT:['Abandoned airport'],UNVERIFIED:['Unverified landing area'],
  UNVERIFIEDLANDINGAREA:['Unverified landing area'],OBJECTIONABLE:['Objectionable airport'],
  RUNWAY:['Runway pattern','Runway layout'],RUNWAYPATTERN:['Runway pattern'],RUNWAYLAYOUT:['Runway layout'],
  AIRPORTDATA:['Airport data group'],AIRPORTDATAGROUP:['Airport data group'],ULTRALIGHTFLIGHTPARK:['Ultralight flight park'],
  CAUTION:['Chart caution'],WARNING:['Chart caution'],CHARTCAUTION:['Chart caution'],
  NOTE:['Chart note','Communication note','Airspace note','Radio note','Chart caution','Magnetic disturbance','VFR transition'],
  APPROACH:['Communication note'],TRANSITION:['VFR transition'],NAVAIDBOX:['Navaid box'],COMMUNICATION:['Communication note','Radio note'],
  AIRSPACENOTE:['Airspace note'],MAGNETICDISTURBANCE:['Magnetic disturbance'],WEATHERBROADCAST:['Weather broadcast'],
  AIRWAY:['Victor airway','RNAV route','Helicopter route','Bahama route'],VICTOR:['Victor airway'],RNAV:['RNAV route'],
  MTR:['Military training route'],TRAINING:['Military training route'],MILITARYTRAININGROUTE:['Military training route'],
  RADIAL:['Printed radial'],BEARING:['Printed radial'],MILEAGE:['Airway mileage'],AIRWAYMILEAGE:['Airway mileage'],
  MEF:['Maximum elevation figure'],MAXIMUMELEVATION:['Maximum elevation figure'],MAXIMUMELEVATIONFIGURE:['Maximum elevation figure'],
  CLASSD:['Class D ceiling'],CLASSDCEILING:['Class D ceiling'],LIMITS:['Printed altitude limits'],ALTITUDELIMITS:['Printed altitude limits'],
  OBSTACLE:[...masts,...wind],OBSTRUCTION:[...masts,...wind],TOWER:masts,TALL:['Tall obstruction'],GROUP:['Group obstruction'],
  WIND:wind,TURBINE:wind,WINDTURBINE:wind,WINDFARM:['Wind farm elevation'],FARM:['Wind farm elevation'],
  ELEVATION:ground,TERRAIN:ground,SPOT:ground,SPOTELEVATION:ground,PASS:['Mountain pass'],MOUNTAINPASS:['Mountain pass'],
  LOOKOUT:['Lookout tower'],LOOKOUTTOWER:['Lookout tower'],HIGHEST:['Highest on chart'],HIGHESTTERRAIN:['Highest on chart'],
}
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
  if(o.mode==='block')return slice(data,o)
  const score=(p:PrintRecord)=>inkDistance(p,{x,y})
  const priority=(p:PrintRecord)=>p.glyph?.code==='aid'?(p.glyph.arc?1.5:3):p.glyph?2:p.link?1:0
  return slice(data.filter(p=>score(p)<=pad).sort((a,b)=>score(a)-score(b)||priority(b)-priority(a)||b.confidence-a.confidence||a.id-b.id),o)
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
