import {routeDetail} from './chartRoutes'
import {isActivity} from './activities'
import type {ChartMark,PrintRecord,Reference} from './chartObjects'

export function referencePage(p:PrintRecord){
  if(isActivity(p))return 31
  const g=p.glyph
  if(g){
    switch(g.code){
      case 'aid':return 25
      case 'field':return g.shape==='label'||g.shape==='S'||g.shape==='objection'?24:23
      case 'placard':return g.shape==='station'?25:g.shape==='magnetic'?32:g.shape==='caution'?31:
        g.shape==='approach'&&g.ink==='magenta'?27:g.shape==='note'||g.shape==='transition'?30:26
      case 'route':return g.shape==='training'?31:28
      case 'mef':return 12
      case 'pass':return 41
      case 'spot':return g.shape==='lookout'||g.shape==='highLookout'?36:41
      case 'classD':return 27
      case 'limits':return g.ink==='magenta'?27:g.ink==='black'?32:26
      case 'obstruction':
      case 'farms':return 33
    }
  }
  if(p.kind==='Fix'||p.kind==='Navaid'||p.kind==='Navaid data')return 25
  if(p.link?.startsWith('a:'))return 24
  if(p.kind==='VFR waypoint'||p.kind==='Blue text'&&/\d/.test(p.name))return 33
  if(/\b[A-Z]?\d{3,5}\s*(?:\/|SFC|FL)\b/.test(p.name))return 27
  return p.kind==='Number'?41:34
}
export const legendFor=(r:Reference)=>r.source==='print'?referencePage(r):r.source==='dof'?33:
  /(?:Stream|Lake|Swamp|Bay|Reservoir|Channel|Falls|Rapids|Bend|Canal|Spring|Beach)/i.test(r.kind)?37:
  /(?:Summit|Ridge|Range|Cliff|Valley|Peak|Gap|Hill|Pillar|Basin|Mountain)/i.test(r.kind)?41:34
export const feet=(value:number)=>value.toLocaleString('en-US')+' ft'
export function markSummary(m:ChartMark){
  switch(m.code){
    case 'aid':return m.shutdown?'Shutdown · Check chart':m.shape==='rose'?'Compass rose':
      m.shape==='rosette'?'Compass rosette':m.shape==='shared'?'Navaid at airport':'Navaid symbol'
    case 'field':return ({
      R:'Restricted or private airport',H:'Heliport',S:'Seaplane base',M:'Military airport',F:'Ultralight flight park',
      X:'Abandoned airfield',U:'Unverified landing area',solid:'Runway pattern',large:'Runway pattern',
      open:'Open airport circle',runways:'Runway layout',label:'Airport data group',objection:'Charted airport notice',
    })[m.shape]
    case 'placard':return ({
      station:m.shutdown?'Shutdown · Check chart':m.shared?'Shared navaid box':m.service?'Navaid & RCO':'Navaid data box',rco:'Remote communications outlet',
      weather:'Weather broadcast',approach:'Communication note',caution:'Chart caution',magnetic:'Magnetic disturbance',
      airspace:'Printed airspace note',note:'Printed chart note',radio:'Radio note',transition:'VFR transition',
    })[m.shape]
    case 'route':return routeDetail(m)
    case 'mef':return feet(Number(m.text)*100)+' MSL'
    case 'pass':return (m.msl!=null?feet(m.msl)+' MSL':'Mountain pass')+(m.vp?' · '+m.vp:'')
    case 'spot':return m.msl!=null?(m.shape==='lookout'||m.shape==='highLookout'?'Base · ':'')+feet(m.msl)+' MSL':'Lookout symbol'
    case 'classD':return (m.text.startsWith('-')?'Below ':'')+feet(Math.abs(Number(m.text))*100)+' MSL'
    case 'limits':return 'Printed altitude limits'
    case 'farms':return 'Highest turbine · '+feet(m.msl)+' MSL'
    case 'obstruction':return m.overprint?'Overprinted heights':m.shape==='label'?'Printed height only':m.lit?'High-intensity light symbol':'Obstruction symbol'
  }
}

export function markHint(p:PrintRecord) {
  return p.glyph?p.name+' · '+markSummary(p.glyph)+(p.glyph.code==='mef'&&p.glyph.conflict?' · Check chart':''):p.name
}
