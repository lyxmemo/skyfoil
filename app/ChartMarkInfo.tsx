import type {Model} from './model'
import {paperAnchor,type ChartMark,type PrintRecord} from './chartObjects'
import {cycle,type Coord} from './core'
import {adjacentSegment,routeDetail,type RouteMark} from './chartRoutes'
import {resolveFacility} from './chartLookup'
import {feet,markSummary} from './marks'

const obstructionKeys = {
  tower:'Obstruction under 1,000 ft AGL',
  group:'Group under 1,000 ft AGL',
  tall:'Obstruction at or above 1,000 ft AGL',
  groupTall:'Group with a structure at or above 1,000 ft AGL',
  doubleTall:'Group with two or more structures at or above 1,000 ft AGL',
  turbine:'Wind turbine',
  windPair:'Wind turbines',
  label:'Height label only. No unique symbol match.',
}

function Height({msl,agl}:{msl?:number,agl?:number}) {
  if(msl==null&&agl==null)return null
  return <div className="reference-number">
    {msl!=null&&<div><b>{msl.toLocaleString('en-US')}</b> ft MSL</div>}
    {agl!=null&&<div><b>{agl.toLocaleString('en-US')}</b> ft AGL</div>}
  </div>
}

const terrain={
  spot:'Black point · Spot elevation.',
  large:'Large point · Highest in the general area.',
  label:'The position marks the printed elevation. No unique point could be linked.',
  high:'Highest terrain elevation on this sheet.',
  highLabel:'Highest terrain elevation on this sheet. The position marks the printed number.',
  highLookout:'Highest elevation on this sheet · Lookout tower base.',
  lookout:'Lookout tower · The printed elevation refers to the base of the tower.',
}

type MarkInfo={g:ChartMark,m:Model,record:PrintRecord & Coord}
function RouteInfo({g,m,record}:Omit<MarkInfo,'g'>&{g:RouteMark}) {
  const external=record.ed==='2612'?'f02750503edb4a69875cb1f744219370':'67beade99ec84985920ce0a5eccbfc90'
  return <>
    <div className="mark-value">{routeDetail(g)}</div>
    {g.shape==='training'?
      <p>{g.ids.map(id=>id+' · '+(id.startsWith('IR')?'IFR':'VFR')).join(' / ')}. The label shows the printed route identifier. Check current activity, route width and hours separately.</p>
      :g.shape==='mileage'?<>
        <p>Boxed distance · {g.text} nautical miles as printed.</p>
        {g.portion!=null&&<p><a href={'https://www.arcgis.com/home/item.html?id='+external} target="_blank" rel="noreferrer">FAA Route Portion ↗</a> · {g.portion.toFixed(2)} NM on {g.ids[0]}. A portion can span several fixes.</p>}
      </>:g.shape==='bearing'?<p>Charted radial · {g.text}°. Check the arrow and its navaid on the chart.</p>
      :g.ids.length>1?<p>Shared chart label · {g.ids.join(' / ')}</p>:null}
    {g.shape!=='training'&&record.ed===cycle.plateCycle&&g.ids.map(id=>{
      const leg=adjacentSegment(record,m.cat.airways.get(id))
      return leg?<button className="facility-row" key={id} onClick={()=>m.choose({type:'leg',p:leg})}>
        <span><b>{id} · {leg.from.id} – {leg.to.id}</b><small>Nearest NASR segment</small></span><span>Details ›</span>
      </button>:null
    })}
  </>
}
function PlacardInfo({g,m,record}:Omit<MarkInfo,'g'>&{g:Extract<ChartMark,{code:'placard'}>}) {
  const service=g.service
  const stations=record.ed===cycle.plateCycle?[g.station,g.shared].flatMap(key=>{
    if(!key)return []
    const [,id,kind,st]=key.split(':')
    const n=m.cat.navMatches.get(id)?.find(p=>p.type===kind&&p.st===st)
    return n?[n]:[]
  }):[]
  return <>
    <div className="mark-value">{markSummary(g)}</div>
    {g.shutdown&&<p className="warn-inline">Crosshatched figures indicate shutdown. Verify current FAA status before use.</p>}
    {stations.map(station=><button key={station.id+'-'+station.type} className="facility-row" onClick={()=>m.show(station,undefined,true,record)}>
      <span><b>{station.id} · {station.name}</b>
        <small>FAA NAV · {[station.type,station.freq,station.channel&&'Ch '+station.channel].filter(Boolean).join(' · ')}</small></span>
      <span>Details ›</span>
    </button>)}
    {service&&<div className="radio-source">
      <strong>{service.label} · {service.id}</strong>
      <div>{[service.type,service.center&&'FSS '+service.center,service.freq.join(' / ')].filter(Boolean).join(' · ')}</div>
      <small>FAA NASR frequency file · {record.ed}</small>
    </div>}
    {g.shape==='station'&&service&&<button className="communication-legend" onClick={()=>m.original({guide:26,at:paperAnchor(record)})}>FSS &amp; RCO legend ›</button>}
    <p className={g.shape==='caution'||g.shape==='magnetic'?'warn-inline':undefined}>The pin marks the printed box. Open the source image to check the full text{stations.length||service?', underlining, hours and frequency notes':''}.</p>
    {g.reading&&<details className="chart-reading">
      <summary>Search text · OCR</summary>
      <p>Machine reading can omit or misread letters and numbers. Use the original above.</p>
      <div>{g.reading}</div>
    </details>}
  </>
}
export function ChartMarkInfo({g,m,record}:MarkInfo){
  switch(g.code){
    case 'aid':{
      const airport=g.airport&&record.ed===cycle.plateCycle?resolveFacility(m.cat,record,g.airport):undefined
      return <>
        <div className="mark-value">{markSummary(g)}</div>
        {g.shutdown?<p className="warn-inline">The source edition shows shutdown. Check the station data box and current status.</p>:
          <p>{g.arc?'The compass rim is a chart reference. Its selected position is offset from any associated navaid.':'Verify identification, service status and frequency on the published chart.'}</p>}
        {airport&&'lid' in airport&&<button className="facility-row" onClick={()=>m.show(airport,undefined,true)}>
          <span><b>{airport.id} · {airport.name}</b><small>Airport under this symbol</small></span><span>Details ›</span>
        </button>}
      </>
    }
    case 'field': {
      const apt=g.facility&&record.ed===cycle.plateCycle?resolveFacility(m.cat,record,g.facility):undefined
      return <>
        <div className="mark-value">{markSummary(g)}</div>
        {g.shape==='X'?<p>Abandoned · Shown for visual identification. Do not treat as an operating airport.</p>:
          g.shape==='U'?<p>Unverified landing area · Check current conditions and status.</p>:
          g.shape==='objection'?<p className="warn-inline">OBJECTIONABLE · The airport may adversely affect airspace use. Check the FAA determination and published notices.</p>:
          <p>{[g.beacon&&'Beacon star',g.ticks&&'Fuel ticks','Check the printed chart and current facility status'].filter(Boolean).join(' · ')}.</p>}
        {apt&&'lid' in apt&&<button className="facility-row" onClick={()=>m.show(apt,undefined,true,record)}>
          <span><b>{apt.id} · {apt.name}</b><small>FAA airport record</small></span><span>Details ›</span>
        </button>}
      </>
    }
    case 'placard':return <PlacardInfo g={g} m={m} record={record}/>
    case 'route':return <RouteInfo g={g} m={m} record={record}/>
    case 'spot':return <>
      <Height msl={g.msl}/>
      <p>{g.shape==='lookout'&&g.msl==null?'Lookout tower · No base elevation reliably linked.':terrain[g.shape]}</p>
    </>
    case 'pass':{
      const fix=g.vp?m.cat.fixIndex.get(g.vp):undefined
      return <>
        <Height msl={g.msl}/>
        <p>Mountain pass · The symbol does not indicate a recommended route or safe crossing altitude.</p>
        {g.vp&&(fix?.type==='VFR'?<button className="facility-row" onClick={()=>m.show(fix,undefined,true)}>
          <b>{g.vp}</b><span>Open VFR waypoint ›</span>
        </button>:<p>Printed waypoint · {g.vp}</p>)}
      </>
    }
    case 'obstruction':return <>
      <Height msl={g.msl} agl={g.agl}/>
      <p>{obstructionKeys[g.shape]}{g.lit?' · High-intensity light symbol':''}</p>
      {g.overprint&&<p className="warn-inline">Heights overlap in the source image. Inspect the original.</p>}
      {g.uc&&<p className="warn-inline">UC · Under construction or reported position or elevation unverified.</p>}
      {!g.overprint&&g.msl==null&&<p>No height reliably linked. Inspect adjacent chart text.</p>}
    </>
    case 'farms':return <>
      <Height msl={g.msl}/>
      <p>Highest turbine in the charted wind farm. The box marks a label, not an individual tower.</p>
      {g.uc&&<p className="warn-inline">UC · Highest turbine unverified.</p>}
    </>
    case 'classD':return <>
      <div className="mark-value">{markSummary(g)}</div>
      <p>Dashed box · Class D upper limit{g.text.startsWith('-')?' with the indicated altitude excluded':''}. Check adjoining notes and hours. The boundaries below come from separate data at the label position.</p>
    </>
    case 'limits':return <>
      <div className="mark-limits"><b>{g.top}</b><b>{g.bottom}</b></div>
      <p>Upper and lower values as printed. Check the enclosing boundary, units and qualifying notes on this sheet. The airspace list uses separate boundary data at the label position.</p>
    </>
    case 'mef':return <>
      <Height msl={Number(g.text)*100}/>
      <p>Maximum elevation figure · Based on known terrain and obstacles in the chart quadrangle. This figure does not provide flight clearance.</p>
      {g.conflict&&<p className="warn-inline">Different figures appear in this quadrant on the same edition ({g.conflict.map(n=>feet(Number(n)*100)).join(' and ')}). Check both prints and FAA notices.</p>}
    </>
  }
}
