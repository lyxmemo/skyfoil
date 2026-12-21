import {SheetImage} from './SheetImage'
import {useMemo,useState} from 'react'
import {ArrowUpRight, BookOpen, ChevronRight, Map, ScanSearch} from 'lucide-react'
import { type Model } from './model'
import { coords,distance,type Airport,type Navaid,type Coord,type NavPoint } from './core'
import {chartForScale} from './ChartTiles'
import {atlasById,pageTiles,sheetName} from './atlas'
import {type PaperLocation,edLabel,flagSource,pagesAt} from './paper'
import {mapSource,recordKey,located,paperAnchor,type ChartMark,type Positioned,type Reference,type StructureRecord} from './chartObjects'
import {isActivity,nearbyActivity} from './activities'
import {chartPoint,locations,type Site} from './checkpoints'
import {labelDistance,mapUrl,nearbyFacilities,recordName,sheetCoord} from './chartLookup'
import {openReference,ReferenceResult,useLocalMap} from './ChartSearch'
import {legendFor,markSummary,referencePage} from './marks'
import {highlightBoxes} from './chartRoutes'
import {ChartMarkInfo} from './ChartMarkInfo'
import {tolerance} from './obstacles'

const english=(n:number)=>n.toLocaleString('en-US')
const lighting:Record<string,string>={R:'Red',D:'Medium white strobe + red',H:'High white strobe + red',M:'Medium white strobe',S:'High white strobe',F:'Flood',C:'Dual medium catenary',W:'Synchronized red',L:'Lighted, type unknown',N:'None',U:'Unknown'}
const marking:Record<string,string>={P:'Orange or orange / white',W:'White paint',M:'Marked',F:'Flag',S:'Spherical marker',N:'None',U:'Unknown'}
function dateOfDay(s:string) {
  if(!/^\d{7}$/.test(s)||+s.slice(4)<1||+s.slice(4)>366)return s
  return new Date(Date.UTC(+s.slice(0,4),0,+s.slice(4))).toISOString().slice(0,10)
}

export function PaperLinks({m,p,site}:{m:Model,p:Coord,site?:Site}){
  const pages=site?site.marks.map(mark=>({...flagSource(mark),name:sheetName(mark.sheet)})):
    pagesAt(p,chartForScale(m.chart,m.view?.zoom||10)==='terminal')
  if(!pages.length)return null
  return <div className="source-sheets">
    {pages.map((page,i)=><button key={page.sheet+'/'+i} onClick={()=>m.original(page)} title="Open the full FAA chart at this position">
      <Map size={16}/><span>{page.name}</span><small>Original</small><ChevronRight size={14}/>
    </button>)}
  </div>
}

export function Excerpt({m,location,glyph}:{m:Model,location:PaperLocation,glyph?:ChartMark}){
  const p=atlasById.get(location.sheet)?.sheet
  const {x,y,w,h}=location
  const size=Math.max(338,(w||0)*1.25,(h||0)*2.6)
  const height=size*.49
  const [missing,fail]=useState(false)
  if(!p||x==null||y==null)return null
  const l=x-size/2,t=y-height/2
  const tiles=pageTiles(p,1,[l,t,l+size,t+height],location.ed)
  const boxes=highlightBoxes(glyph,[x,y,w||25,h||25])
  const open=glyph?{ed:location.ed,sheet:location.sheet,x:glyph.at[0],y:glyph.at[1]}:location
  return <button className="paper-excerpt" title="Open the complete chart" onClick={()=>m.original(open)}>
    <span className="clip">
      {tiles.map(r=><SheetImage key={r.url} src={r.url} onError={()=>fail(true)}
        style={{left:(r.x-l)/size*100+'%',top:(r.y-t)/height*100+'%',width:r.w/size*100+'%',height:r.h/height*100+'%'}}/>)}
      {boxes.map(([cx,cy,bw,bh,angle],i)=><i key={i} style={{borderRadius:glyph?.code==='aid'&&glyph.arc?'50%':undefined,transform:'translate(-50%,-50%) rotate('+angle+'rad)',left:(cx-l)/size*100+'%',top:(cy-t)/height*100+'%',width:Math.min(95,(bw+8)/size*100)+'%',height:Math.min(95,(bh+8)/height*100)+'%'}}/>)}
      {missing&&<b>Source image unavailable</b>}
    </span>
    <span className="source-caption"><Map size={15}/>{sheetName(p)}<ArrowUpRight size={15}/></span>
  </button>
}

type ChartDetail=Extract<ChartMark,{code:'field'|'aid'|'placard'}>
function printPart(g:ChartDetail){
  if(g.code==='placard')return 'Printed data'
  if(g.code==='aid')return g.arc?'Compass':'Symbol'
  return g.shape==='label'?'Printed data':g.shape==='objection'?'Notice':'Symbol'
}

export function AirportPrint({m,a,expanded=false}:{m:Model,a:Airport,expanded?:boolean}){
  return <FacilityPrint m={m} a={a} expanded={expanded}/>
}
export function FacilityPrint({m,a,expanded=false}:{m:Model,a:Airport|Navaid,expanded?:boolean}){
  const airport='lid' in a
  const q=airport?a.id:['n',a.id,a.type,a.st].join(':')
  const value=useLocalMap(mapUrl('facility',{q,show:'print',limit:50}))
  const sel=(m.selection?.type==='airport'||m.selection?.type==='nav')&&m.selection.p===a?m.selection.print:undefined
  const [choice,select]=useState<number>()
  const marks=(value?.data.print.items||[]).flatMap(r=>{
    const g=r.glyph
    if(g?.code==='field'||g?.code==='aid'||g?.code==='placard')return [{...r,glyph:g as ChartDetail}]
    return []
  })
  if(!marks.length)return null
  const printed=marks.find(r=>r.id===sel?.id)
  const picked=marks.find(r=>r.id===choice)||printed
  const pages=pagesAt(a,chartForScale(m.chart,m.view?.zoom||10)==='terminal')
  const sheets=Array.from(new Set(marks.map(r=>r.sheet)))
  const sheet=picked?.sheet||pages.find(p=>sheets.includes(p.sheet))?.sheet||sheets[0]
  const onPage=marks.filter(r=>r.sheet===sheet).sort((r,s)=>printPart(r.glyph).localeCompare(printPart(s.glyph),'en'))
  const alert=marks.find(r=>r.glyph.shape==='objection')
  const part=picked||onPage.find(r=>r.glyph.shape==='objection')||onPage.find(r=>printPart(r.glyph)==='Printed data')||onPage[0]
  const emblem=onPage.find(r=>printPart(r.glyph)==='Symbol')?.glyph
  const legend=emblem?.code==='field'?[emblem.beacon&&'Beacon star',emblem.ticks&&'Fuel ticks'].filter(Boolean).join(' · '):''
  const field=emblem?.code==='aid'&&emblem.airport?m.cat.indexed.get(emblem.airport.slice(2)):undefined
  return <details className="field-print" open={!!printed||!!alert||expanded||undefined}>
    <summary>VFR chart <span>{alert?'Objectionable':sheetName(sheet)}</span></summary>
    {sheets.length>1&&<select aria-label="Source chart" value={sheet} onChange={e=>{
      const list=marks.filter(r=>r.sheet===e.target.value)
      select((list.find(r=>printPart(r.glyph)===printPart(part.glyph))||list[0]).id)
    }}>
      {sheets.map(id=><option key={id} value={id}>{sheetName(id)}</option>)}
    </select>}
    <div className="print-controls">
      {onPage.map(r=>{
        const title=printPart(r.glyph)
        const copies=onPage.filter(z=>printPart(z.glyph)===title)
        return <button key={r.id} aria-pressed={part===r} onClick={()=>select(r.id)}>
          {title}{copies.length>1?' '+(copies.indexOf(r)+1):''}
        </button>
      })}
      <button onClick={()=>m.original({guide:referencePage(part),at:paperAnchor(part)})}><BookOpen size={14}/> Legend</button>
    </div>
    <Excerpt m={m} key={part.id} location={part} glyph={part.glyph}/>
    {alert&&<p className="warn-inline">OBJECTIONABLE · The chart flags a possible adverse effect on airspace use.
      {part.id!==alert.id&&<button onClick={()=>select(alert.id)}> View notice ›</button>}</p>}
    {field&&<button className="facility-row" onClick={()=>m.show(field,undefined,true)}>
      <span><b>{field.id} · {field.name}</b><small>Airport under this symbol</small></span><span>Details ›</span>
    </button>}
    {part.glyph.code==='placard'&&located(part)&&<button className="facility-row" onClick={()=>openReference(m,part)}>
      <span><b>{part.name}</b><small>Station box and communication notes</small></span><span>Details ›</span>
    </button>}
    <p>{[markSummary(part.glyph),legend].filter(Boolean).join(' · ')}. Verify symbols and service availability. FAA VFR {part.ed}.</p>
  </details>
}

function ObstacleInfo({p}:{p:StructureRecord}){
  const t=tolerance(p.accuracy,!!p.verified)
  return <>
    <div className="reference-number">
      <div><b>{english(p.msl)}</b> ft MSL</div>
      <div><b>{english(p.agl)}</b> ft AGL</div>
    </div>
    <dl className="values">
      <div><dt>Obstacle ID</dt><dd>{p.oas}</dd></div>
      <div><dt>Location</dt><dd>{p.city}, {p.st}</dd></div>
      <div><dt>Quantity</dt><dd>{p.qty}</dd></div>
      <div><dt>Lighting</dt><dd>{lighting[p.lighting]||p.lighting||'Unknown'}</dd></div>
      <div><dt>Marking</dt><dd>{marking[p.marking]||p.marking||'Unknown'}</dd></div>
      <div><dt>DOF status</dt><dd>{p.verified?'Verified':'Unverified'}</dd></div>
      <div><dt>Accuracy code</dt><dd>{p.accuracy||'Unknown'}</dd></div>
      <div><dt>Horizontal</dt><dd>{t.horizontal!=null?'±'+Math.round(t.horizontal*1852/.3048)+' ft':'Unknown'}</dd></div>
      <div><dt>Vertical</dt><dd>{t.vertical!=null?'±'+t.vertical+' ft':'Unknown'}</dd></div>
      {p.study&&<div><dt>FAA study</dt><dd>{p.study}</dd></div>}
      <div><dt>Record date</dt><dd>{dateOfDay(p.updated)}</dd></div>
    </dl>
    <p className="warn-inline">Local snapshot. Verify the latest FAA file. New, changed and unreported obstacles may be absent.</p>
  </>
}
export function openLegend(m:Model,p:Positioned){
  m.original({guide:legendFor(p),at:p.source==='print'?paperAnchor(p):pagesAt(p,chartForScale(m.chart,m.view?.zoom||10)==='terminal')[0]})
}

export function ReferencePanel({m,p}:{m:Model,p:Positioned}){
  const symbol=p.source==='print'&&isActivity(p)
  const src=mapSource[p.source]
  const chart=p.source==='print'
  const date=chart?edLabel[p.ed]:mapSource[p.source].date
  return <section className="reference-panel">
    <div className="source-strip">{src.label} · {date}</div>
    {chart?<><Excerpt m={m} location={p} glyph={p.glyph}/>
      {p.glyph?<><ChartMarkInfo m={m} g={p.glyph} record={p}/>{p.glyph.code!=='placard'&&<p>Machine-read chart mark. Verify the symbol and any associated numbers on the original.</p>}</>:symbol?<p>Printed symbol position only. Verify current activity, airspace and NOTAMs before flight.</p>:
        <p>Machine-read chart text. Check the original above. Coordinates refer to the label, which can be offset from the feature.</p>}
      {p.link?.startsWith('g:')&&<p>Possible USGS feature · GNIS {p.link.slice(2)}</p>}
    </>:p.source==='dof'?<ObstacleInfo p={p}/>:<>
      <dl className="values">
        <div><dt>Feature</dt><dd>{p.kind}</dd></div>
        <div><dt>County / state</dt><dd>{p.county}, {p.st}</dd></div>
        <div><dt>GNIS ID</dt><dd>{p.id}</dd></div>
      </dl>
      <p>USGS geographic name. This point can differ from a charted VFR checkpoint.</p>
    </>}
    <div className="reference-actions">
      <button onClick={()=>openLegend(m,p)}><BookOpen size={15}/> Chart legend</button>
      <a href={src.href} target="_blank" rel="noreferrer">Source <ArrowUpRight size={14}/></a>
    </div>
    {!chart&&<PaperLinks m={m} p={p}/>}
  </section>
}

export const referenceTitle=(r:Positioned)=>r.source==='dof'?r.kind:recordName(r)
export const referenceSub=(r:Positioned,dms:boolean)=>coords(r,5,dms)+' · '+(r.source==='print'?(isActivity(r)||r.glyph?'Chart symbol':'OCR'):r.source==='dof'?'Obstacle':'Place')
const navTitle=(p:NavPoint)=>('name' in p?p.name:p.type)
function NavLink({m,item,d}:{m:Model,item:NavPoint,d:number}){
  return <button className="facility-row" onClick={()=>m.show(item,undefined,true)}>
    <span><b>{item.id}</b><small>{navTitle(item)}{'lid' in item&&!item.pub?' · Private':''}</small></span>
    <span>{d.toFixed(1)} NM</span><ChevronRight size={13}/></button>
}

function ReferenceGroup({m,title,count,rows,center,open,more}:{m:Model,title:string,count:number,rows:Reference[],center:Coord,open?:boolean,more?:()=>void}) {
  if(!rows.length)return null
  return <details className="reference-group" open={open||undefined}>
    <summary>{title}<span>{english(count)}</span></summary>
    {rows.map(r=><ReferenceResult item={r} center={center} key={recordKey(r)} onPick={()=>openReference(m,r)}/>)}
    {more&&<button className="text-button" onClick={more}>Show more</button>}
  </details>
}
export function Around({m,center,selected,nav}:{m:Model,center:Coord,selected?:Positioned,nav?:NavPoint}){
  const [radius,range]=useState(3)
  const [limit,expand]=useState(12)
  const terminal=chartForScale(m.chart,m.view?.zoom||10)==='terminal'
  const print=selected?.source==='print'?selected:undefined
  const here=print?{sheet:print.sheet,x:print.glyph?.at[0]??print.x,y:print.glyph?.at[1]??print.y}:sheetCoord(center,terminal)
  const url=mapUrl('near',{lat:center.lat,lon:center.lon,...here,pad:28,nm:radius,limit})
  const value=useLocalMap(url)
  const data=value?.data
  const glyphs=useLocalMap(mapUrl('near',{lat:center.lat,lon:center.lon,sheet:here?.sheet,nm:radius,limit,show:'print'}))?.data.print
  const nearby=useMemo(()=>{
    const points=nearbyFacilities(m.cat,center,radius).filter(r=>r.p!==nav)
    for(const s of locations) {
      if(Math.abs(s.lat-center.lat)>radius/59||Math.abs(s.lon-center.lon)>radius/34)continue
      const p=chartPoint(m.cat,s.key)
      const d=distance(s,center)
      if(p&&p!==nav&&d<=radius&&!points.some(v=>v.p===p))points.push({p,d})
    }
    const symbols=nearbyActivity(center,radius,terminal)
    return {points:points.sort((a,b)=>a.d-b.d),symbols}
  },[center.lat,center.lon,m.cat,m.rev,nav,radius,terminal])
  const include=(p:Reference)=>(!selected||recordKey(p)!==recordKey(selected))&&
    !(p.source==='print'&&nav&&'lid' in nav&&p.link==='a:'+nav.id&&p.glyph?.code==='field')
  const names=data?.names.items.filter(include)||[]
  const dof=data?.dof.items.filter(include)||[]
  const marks=glyphs?.items.filter(include)||[]
  const items=(data?.print.items||[]).filter((p,i,a)=>{
    if(p.glyph||!include(p)||!here||labelDistance(p,here)>28||!located(p)||p.confidence<50)return false
    return !a.slice(0,i).some(q=>!q.glyph&&q.name===p.name)
  })
  const symbols=nearby.symbols.filter(include)
  const more=()=>expand(n=>Math.min(100,n+25))
  if(!data&&value?.error)return <p className="muted">Local map references unavailable.</p>
  return <section className="near-sources">
    <div className="reference-top">
      <ScanSearch size={16}/><h3>Chart & vicinity</h3>
      <select value={radius} aria-label="Nearby radius" onChange={e=>{range(+e.target.value);expand(12)}}>
        {[.5,1,3,5,10].map(n=><option value={n} key={n}>{n} NM</option>)}
      </select>
    </div>
    <ReferenceGroup m={m} title="Text at selection · OCR" rows={items} count={items.length} center={center} open={!nav&&!selected}/>
    <ReferenceGroup m={m} title="Printed chart symbols" count={(glyphs?.count||0)-(glyphs?.items.length||0)+marks.length} rows={marks} center={center}
      more={glyphs&&glyphs.count>limit&&limit<100?more:undefined}/>
    {!!nearby.points.length&&<details className="reference-group">
      <summary>Airports, navaids & VFR points<span>{nearby.points.length}</span></summary>
      {nearby.points.slice(0,limit).map(({p,d})=><NavLink m={m} key={[p.id,p.lat,p.lon,'visual' in p?p.visual:''].join('/')} item={p} d={d}/>)}
      {nearby.points.length>limit&&limit<100&&<button className="text-button" onClick={more}>Show more</button>}
    </details>}
    <ReferenceGroup m={m} title="Activity symbols" count={symbols.length} rows={symbols} center={center}/>
    <ReferenceGroup m={m} title="Geographic names · USGS" rows={names} count={(data?.names.count||0)-(data?.names.items.length||0)+names.length}
      center={center} more={data&&data.names.count>limit&&limit<100?more:undefined}/>
    <ReferenceGroup m={m} title="Obstacles · FAA DOF" rows={dof} count={(data?.dof.count||0)-(data?.dof.items.length||0)+dof.length}
      center={center} more={data&&data.dof.count>limit&&limit<100?more:undefined}/>
    {!data&&<p>Checking chart indexes…</p>}
    {!!data?.errors.length&&<p className="warn-inline">Some indexes could not be read.</p>}
    {data&&glyphs&&!marks.length&&!items.length&&!nearby.points.length&&!symbols.length&&!dof.length&&!names.length&&<p>No indexed records nearby. Check the original sheet.</p>}
    <p>Reference layers may include features absent from the chart. DOF snapshot · {mapSource.dof.date}.</p>
  </section>
}
