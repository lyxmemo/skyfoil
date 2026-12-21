import {SheetImage} from './SheetImage'
import {highlightBoxes} from './chartRoutes'
import {useEffect,useLayoutEffect,useRef,useState, type PointerEvent as ReactPointer} from 'react'
import {BookOpen, ExternalLink, Focus, Maximize2, Minus, Plus, Map as MapIcon, X, Crosshair} from 'lucide-react'
import {GuidePages} from './GuidePages'
import {atlasById,atlasEdition,includesPoint,panelAtPixel,sheetName,type Sheet} from './atlas'
import type {Pixel} from './basemap'
import {coords,validPos} from './core'
import {type Model} from './model'
import {pages as webEdition} from './hosting'
import {type Original,type PrintRecord} from './chartObjects'
import {flagsAtPixel} from './flagGeometry'
import {chartPoint} from './checkpoints'
import {activityAt} from './activities'
import {markHint,referencePage} from './marks'
import {labelDistance,getMap,mapUrl,resolveLabel,printedFacility} from './chartLookup'
import {paperTiles,toPaper,onScreen,edLabel,constrained,fitSheet,zoomAround,paperSheet,locationFor,
  type PaperLocation,type PageCamera,type Dimensions} from './paper'
import './paper.css'

function frameSize(el:HTMLElement) {
  return {w:Math.max(50,el.clientWidth),h:Math.max(50,el.clientHeight)}
}
function midpoint(a:Pixel,b:Pixel){return {x:(a.x+b.x)/2,y:(a.y+b.y)/2}}
function separation(a:Pixel,b:Pixel){return Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))}
const allPages=Array.from(atlasById.values()).sort((a,b)=>a.name.localeCompare(b.name,'en'))
function ChartReader({m,origin,s,change,guide}:{m:Model,origin:PaperLocation,s:Sheet,change:(a:PaperLocation)=>void,guide:(page:number)=>void}){
  const ed=origin.ed||atlasEdition
  const [width,height]=s.size
  const positioned=origin.x!=null&&origin.y!=null
  const start={x:origin.x??width/2,y:origin.y??height/2}
  const [camera,move]=useState<PageCamera>({...start,k:positioned?1:0})
  const [size,resize]=useState<Dimensions>({w:0,h:0})
  const [target,pick]=useState<Pixel|undefined>(positioned?start:undefined)
  const [area,setArea]=useState<PrintRecord[]>([])
  const [unavailable,error]=useState('')
  const [refresh,repeat]=useState(0)
  const [missing,lost]=useState(false)
  const view=useRef<HTMLDivElement>(null)
  const pointers=useRef(new Map<number,Pixel>())
  const tap=useRef<Pixel|null>(null)
  const z=constrained(camera,s,size)
  useLayoutEffect(()=>{
    const el=view.current!
    const onResize=()=>{if(el.clientWidth>0&&el.clientHeight>0)resize(frameSize(el))}
    const observer=new ResizeObserver(onResize)
    observer.observe(el)
    onResize()
    if(el.clientWidth>0)el.focus({preventScroll:true})
    const wheel=(e:WheelEvent)=>{
      e.preventDefault()
      const box=el.getBoundingClientRect(),v=frameSize(el)
      const pointer={x:e.clientX-box.left,y:e.clientY-box.top}
      const delta=e.deltaY*(e.deltaMode===1?17:e.deltaMode===2?250:1)
      move(prev=>{
        const cur=constrained(prev,s,v)
        const k=Math.max(fitSheet(s,v),Math.min(5,cur.k*2**Math.max(-.75,Math.min(.75,-delta/(e.ctrlKey?110:330)))))
        return constrained(zoomAround(cur,v,pointer,k),s,v)
      })
    }
    el.addEventListener('wheel',wheel,{passive:false})
    return ()=>{observer.disconnect();el.removeEventListener('wheel',wheel)}
  },[s])
  useEffect(()=>{
    setArea([])
    error('')
    if(!target)return
    const c=new AbortController()
    const url=mapUrl('pixel',{sheet:s.id,ed,...target,pad:14,limit:16})
    getMap(url,c.signal).then(data=>{if(!c.signal.aborted)setArea(data.print.items)})
      .catch(()=>{if(!c.signal.aborted)error('Text index unavailable')})
    return ()=>c.abort()
  },[ed,s,target])
  const zoom=(k:number)=>move(constrained(zoomAround(z,size,{x:size.w/2,y:size.h/2},Math.min(5,Math.max(k,fitSheet(s,size)))),s,size))
  const tiles=size.w?paperTiles(s,ed,z,size,window.devicePixelRatio):[]
  const local=(e:ReactPointer<HTMLDivElement>)=>{
    const box=e.currentTarget.getBoundingClientRect()
    return {x:e.clientX-box.left,y:e.clientY-box.top}
  }
  function drag(e:ReactPointer<HTMLDivElement>) {
    const prev=pointers.current.get(e.pointerId)
    if(!prev)return
    const next=local(e)
    if(tap.current && separation(tap.current,next)>5)tap.current=null
    const other=[...pointers.current].find(([id])=>id!==e.pointerId)?.[1]
    pointers.current.set(e.pointerId,next)
    const a=other?midpoint(prev,other):prev
    const b=other?midpoint(next,other):next
    const ratio=other?separation(next,other)/separation(prev,other):1
    move(old=>{
      const cur=constrained(old,s,size)
      const k=constrained({...cur,k:cur.k*ratio},s,size).k
      const dest=zoomAround(cur,size,a,k)
      return constrained({x:dest.x+(a.x-b.x)/k,y:dest.y+(a.y-b.y)/k,k},s,size)
    })
  }
  function select(pt:Pixel) {
    if(pt.x>=0&&pt.y>=0&&pt.x<width&&pt.y<height)pick(pt)
  }
  const p=target||{x:z.x,y:z.y}
  const panel=panelAtPixel(s,p)
  const coord=panel.geo(p)
  const mapped=validPos(coord)&&includesPoint(panel,coord)
  const active=ed===atlasEdition
  const flag=target&&flagsAtPixel(s.id,p,3,ed)[0]
  const operation=target&&!flag?activityAt(s.id,p,4,ed):undefined
  const best=!flag&&!operation&&target?area.find(r=>labelDistance(r,p)<5):undefined
  const nav=!active||!target||operation?undefined:flag?chartPoint(m.cat,flag.site.key):
    (best&&resolveLabel(m.cat,best))||(!best?.glyph&&mapped&&printedFacility(m.cat,coord,panel,3,panel.terminal,false))
  const title=flag?.site.name||operation?.name||(nav?nav.id+' · '+('name' in nav?nav.name:nav.type):best&&markHint(best))
  const legend=flag?33:operation?31:best?.glyph?referencePage(best):nav?'lid' in nav?23:nav.type==='VFR'?33:25:best?referencePage(best):undefined
  const rec=flag?undefined:operation||(best?.glyph?best:nav?undefined:best)
  const pos=nav||(rec?.lat!=null&&rec.lon!=null?{lat:rec.lat,lon:rec.lon}:coord)
  const outlines=highlightBoxes(rec?.glyph,[rec?.x??p.x,rec?.y??p.y,rec?.w||origin.w||0,rec?.h||origin.h||0])
  function show(){
    m.original(null)
    if(nav)m.show(nav,undefined,true,best?.glyph?best:undefined)
    else if(mapped){
      m.choose({type:'point',p:pos,reference:rec&&active?{...rec,...pos}:undefined})
      m.go(pos,panel.terminal?12.5:11.5)
    }
  }
  return <>
    <div className="paper-tools">
      <select aria-label="Original chart" value={s.id} onChange={e=>change({sheet:e.target.value,ed})}>
        {[false,true].map(t=><optgroup key={String(t)} label={t?'Terminal area charts':'Sectional charts'}>
          {allPages.filter(a=>a.terminal===t).map(a=><option key={a.sheet.id} value={a.sheet.id}>{a.name}</option>)}
        </optgroup>)}
      </select>
      <select aria-label="Chart edition" value={ed} onChange={e=>change({sheet:s.id,...(target||{x:z.x,y:z.y}),ed:e.target.value as PrintRecord['ed']})}>
        {(['2612','2613'] as const).map(d=><option key={d} value={d}>{edLabel[d]} {d===atlasEdition?'· In use':'· Compare'}</option>)}
      </select>
      <div className="paper-break"/>
      <button aria-label="Zoom out" disabled={z.k<=fitSheet(s,size)} onClick={()=>zoom(z.k/1.6)}><Minus/></button>
      <button className="paper-pct" title="Native size · 100%" onClick={()=>zoom(1)}>{z.k<.1?(z.k*100).toFixed(1):Math.round(z.k*100)}%</button>
      <button aria-label="Zoom in" disabled={z.k>=5} onClick={()=>zoom(z.k*1.6)}><Plus/></button>
      <button title="Fit entire chart" aria-label="Fit entire chart" onClick={()=>move({x:width/2,y:height/2,k:0})}><Maximize2/><span>Fit</span></button>
      <button title="Return to selection" aria-label="Return to selection" disabled={!target} onClick={()=>move({...p,k:1})}><Focus/></button>
      <a href={s.sources[ed].url} target="_blank" rel="noreferrer" aria-label="FAA source ZIP" title="Download original FAA GeoTIFF"><ExternalLink/><span>FAA ZIP</span></a>
    </div>
    <div className="paper-viewport" ref={view} tabIndex={0} role="region" aria-label={'Original '+sheetName(s)+' · drag to pan, scroll to zoom'}
      onPointerDown={e=>{
        if(e.button!==0)return
        e.currentTarget.setPointerCapture(e.pointerId)
        pointers.current.set(e.pointerId,local(e))
        tap.current=pointers.current.size===1?local(e):null
      }}
      onPointerMove={drag}
      onPointerCancel={e=>{pointers.current.delete(e.pointerId);tap.current=null}}
      onPointerUp={e=>{
        if(tap.current&&separation(local(e),tap.current)<=5)select(toPaper(z,size,tap.current))
        pointers.current.delete(e.pointerId)
        tap.current=null
      }}
      onDoubleClick={e=>{
        const box=e.currentTarget.getBoundingClientRect()
        move(constrained(zoomAround(z,size,{x:e.clientX-box.left,y:e.clientY-box.top},Math.min(5,z.k*2.4)),s,size))
      }}
      onKeyDown={e=>{
        const d=120/z.k
        switch(e.key){
          case '+':case '=':zoom(z.k*1.6);break
          case '-':zoom(z.k/1.6);break
          case '1':zoom(1);break
          case '0':move({x:width/2,y:height/2,k:0});break
          case 'Enter':select({x:z.x,y:z.y});break
          case 'ArrowLeft':move(constrained({...z,x:z.x-d},s,size));break
          case 'ArrowRight':move(constrained({...z,x:z.x+d},s,size));break
          case 'ArrowUp':move(constrained({...z,y:z.y-d},s,size));break
          case 'ArrowDown':move(constrained({...z,y:z.y+d},s,size));break
          default:return
        }
        e.preventDefault()
      }}>
      <div className="paper-tiles" key={refresh} style={{width,height,transform:'translate('+(size.w/2-z.x*z.k)+'px,'+(size.h/2-z.y*z.k)+'px) scale('+z.k+')'}}>
        {tiles.map(t=><SheetImage key={t.url} src={t.url} onError={()=>lost(true)}
          style={{left:t.x,top:t.y,width:t.w,height:t.h}}/>)}
      </div>
      {target&&outlines.map(([x,y,w,h,angle],i)=>{
        const at=onScreen(z,size,{x,y})
        return <div key={i} className="paper-select" style={{borderRadius:rec?.glyph?.code==='aid'&&rec.glyph.arc?'50%':undefined,transform:'translate(-50%,-50%) rotate('+angle+'rad)',left:at.x,top:at.y,width:Math.max(20,w*z.k+9),height:Math.max(20,h*z.k+9)}}/>
      })}
      {!target&&<Crosshair className="paper-center" size={22}/>}
      {!active&&<div className="paper-compare">Comparison edition · map uses {edLabel[atlasEdition]}</div>}
    </div>
    {missing&&<button className="paper-missing" onClick={()=>{lost(false);repeat(n=>n+1)}}>Chart tile unavailable · Retry</button>}
    <div className="paper-caption">
      <div>
        <b>{title||unavailable||(target?'Selected chart location':'Click a symbol or label · Scroll to zoom')}</b>
        <span>{mapped?coords(pos,5,m.prefs.dms)+' · '+panel.name:'Original sheet · No map position assigned'}
        {' · '}{Math.round(p.x)}, {Math.round(p.y)} px{rec?.glyph?' · Verify on chart':best&&!nav?' · OCR, verify on chart':''}</span>
      </div>
      {legend&&<button className="caption-guide" onClick={()=>guide(legend)} title="Open matching chart legend" aria-label="Open matching chart legend"><BookOpen size={16}/><span>Legend · {legend}</span></button>}
      {(mapped||nav)&&<button disabled={!active} title={active?'Locate on the moving map':'Select the in-use edition to return to the map'} onClick={show}>
        <MapIcon size={16}/>{nav?'Open '+nav.id:'Show on map'}
      </button>}
    </div>
  </>
}
export default function OriginalChart({m,page}:{m:Model,page:Original}){
  const dlg=useRef<HTMLDialogElement>(null)
  const [original,change]=useState<PaperLocation>(()=>'sheet' in page?page:page.at||locationFor(m))
  const [legend,toggle]=useState('guide' in page)
  const selectedPage=useRef('guide' in page?page.guide:23)
  const guide=(n:number)=>{selectedPage.current=n;toggle(true)}
  const s=paperSheet(original.sheet)!
  useEffect(()=>{
    const el=dlg.current!
    if(!el.open)el.showModal()
    return ()=>el.close()
  },[])
  return <dialog ref={dlg} className="original-dialog" aria-label="FAA VFR chart library"
    onCancel={()=>m.original(null)}>
    <header>
      <strong>FAA VFR</strong>
      <button aria-pressed={!legend} onClick={()=>toggle(false)}><MapIcon size={17}/>{webEdition?'FAA charts · web copy':'Original charts'}</button>
      <button aria-pressed={legend} onClick={()=>toggle(true)}><BookOpen size={17}/>Legend</button>
      <button aria-label="Close chart library" title="Close" onClick={()=>m.original(null)}><X size={21}/></button>
    </header>
    <div className="paper-sheet" hidden={legend}>
      <ChartReader key={JSON.stringify(original)} m={m} origin={original} s={s} change={change} guide={guide}/>
    </div>
    {legend&&<GuidePages initial={selectedPage.current} onPage={n=>{selectedPage.current=n}}/>}
  </dialog>
}
