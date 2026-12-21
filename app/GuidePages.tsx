import { pages as hosted,siteUrl } from './hosting'
import { useEffect,useRef,useState } from 'react'
import { ChevronLeft,ChevronRight,ExternalLink,Minus,Plus,Search } from 'lucide-react'
import terms from './guide-terms.json'

const guide=hosted ? siteUrl('charts/guide-vfr.pdf') : '/api/atlas/cug-complete_20260709.pdf'
const sourceGuide=hosted?'https://aeronav.faa.gov/user_guide/cug-complete_20260709.pdf':guide
const subjects:Record<number,string>={
  10:'Reading the terrain',11:'Tints, contours & obstacles',12:'Maximum elevation figures',13:'MEF examples & terrain',
  14:'Radio aids & airport types',15:'Airport symbols & lighting',16:'Traffic patterns & classes',17:'Surface areas & special use',
  18:'Special airspace & routes',19:'Military route information',20:'Terminal coverage & services',21:'Tower & frequency tables',
  23:'Airports & landing facilities',24:'Runways & airport data',25:'VOR, DME, NDB & fixes',26:'Weather, radios & Class B',
  27:'Class C, D & E',28:'Airways & Class E',29:'Parks & conservation areas',30:'Special use & flight rules',
  31:'TFR sites & flight activity',32:'Transition routes & TRSA',33:'Checkpoints, lights & towers',
  34:'Chart limits, towns & roads',35:'Rail, bridges & landmarks',36:'Boundaries & structures',
  37:'Lakes & shorelines',38:'Rivers, canals & wetlands',39:'Rapids & water features',40:'Ice, rock & terrain',41:'Elevations & relief',
}
const pages=Object.keys(subjects).map(Number)
const index:Record<number,string>=terms
const words:Record<number,string>={
  12:'mef',13:'mef',23:'private airport runway heliport abandoned closed',24:'private airport traffic pattern ctaf runway length',
  25:'navigation beacon',26:'class b bravo',27:'class c class d class e charlie delta echo',30:'restricted prohibited moa warning alert',
  31:'drone uas skydiving acrobatics parachuting gliders hang gliding stadium rocket launch',
  33:'visual reference point vrp vp flag flags checkpoint waypoint power wind turbines tower obstruction obstacle mef lights',
  34:'cities highway railroad',35:'railroad water tower highway',36:'power line fence pipeline',41:'peaks contour',
}
export function GuidePages({initial,onPage}:{initial:number,onPage:(n:number)=>void}){
  const [page,go]=useState(initial in subjects?initial:23)
  useEffect(()=>onPage(page),[page,onPage])
  const [query,set]=useState('')
  const [zoom,scale]=useState(1)
  const [pdf,loaded]=useState<import('pdfjs-dist').PDFDocumentProxy>()
  const [status,statusText]=useState('Opening FAA guide…')
  const canvas=useRef<HTMLDivElement>(null)
  const active=useRef<HTMLButtonElement>(null)
  const q=query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const list=pages.filter(p=>{
    const text=(subjects[p]+' '+index[p]+' '+(words[p]||'')+' '+p).toLowerCase()
    return q.every(w=>text.includes(w))
  })
  useEffect(()=>{
    let disposed=false
    let job:import('pdfjs-dist').PDFDocumentLoadingTask|undefined
    Promise.all([import('pdfjs-dist'),import('pdfjs-dist/build/pdf.worker.min.mjs?url')]).then(async([api,worker])=>{
      if(disposed)return
      api.GlobalWorkerOptions.workerSrc=worker.default
      job=api.getDocument({url:guide,disableAutoFetch:true,disableStream:true,rangeChunkSize:262144})
      const reader=await job.promise
      if(!disposed)loaded(reader)
    }).catch(()=>{if(!disposed)statusText('The FAA guide could not be read. Open the source PDF.')})
    return ()=>{disposed=true;void job?.destroy()}
  },[])
  useEffect(()=>{
    active.current?.scrollIntoView({block:'nearest'})
    if(!pdf||!canvas.current)return
    const el=canvas.current
    let disposed=false,task:import('pdfjs-dist').RenderTask|undefined
    el.replaceChildren()
    el.scrollTo(0,0)
    statusText('Reading page '+page+'…')
    pdf.getPage(page).then(async p=>{
      if(disposed)return
      const base=p.getViewport({scale:1})
      const width=Math.max(280,Math.min(el.clientWidth-24,860))*zoom
      const ratio=Math.min(2.5,Math.max(1.45,window.devicePixelRatio||1),2940/width)
      const view=p.getViewport({scale:width*ratio/base.width})
      const c=document.createElement('canvas')
      c.width=Math.ceil(view.width);c.height=Math.ceil(view.height)
      c.style.width=width+'px'
      c.setAttribute('aria-label','FAA Chart Users’ Guide · '+subjects[page]+', page '+page)
      task=p.render({canvas:c,viewport:view})
      await task.promise
      if(disposed)return
      el.replaceChildren(c)
      statusText('')
    }).catch(()=>{if(!disposed)statusText('Unable to display this page. Open the source PDF.')})
    return ()=>{disposed=true;task?.cancel()}
  },[page,zoom,pdf])
  const i=pages.indexOf(page)
  return <div className="guide-pages">
    <aside>
      <label><Search size={16}/><input aria-label="Find a VFR symbol" placeholder="Find a symbol or term" value={query}
        onChange={e=>set(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&list.length)go(list[0])}}/></label>
      <div className="guide-index">
        {list.map(p=><button key={p} aria-current={p===page?'page':undefined} ref={p===page?active:undefined}
            onClick={()=>go(p)}><span>{p}</span>{subjects[p]}</button>)}
        {!list.length&&<p>No matches. Try “airport”, “flag” or “obstacle”.</p>}
      </div>
      <div className="guide-caption">FAA Chart Users’ Guide<br/>9 July 2026 · VFR section</div>
    </aside>
    <section>
      <div className="paper-tools">
        <select value={page} aria-label="Guide page" onChange={e=>go(Number(e.target.value))}>{pages.map(p=><option key={p} value={p}>{p} · {subjects[p]}</option>)}</select>
        <button aria-label="Previous page" disabled={!i} onClick={()=>go(pages[i-1])}><ChevronLeft/></button>
        <button aria-label="Next page" disabled={i===pages.length-1} onClick={()=>go(pages[i+1])}><ChevronRight/></button>
        <button aria-label="Zoom out" disabled={zoom<=.75} onClick={()=>scale(z=>Math.max(.75,z-.25))}><Minus/></button>
        <button className="paper-pct" title="Fit width" onClick={()=>scale(1)}>{Math.round(zoom*100)}%</button>
        <button aria-label="Zoom in" disabled={zoom>=3.5} onClick={()=>scale(z=>Math.min(3.5,z+.25))}><Plus/></button>
        <a href={sourceGuide+'#page='+page} title={hosted?"Open full FAA guide":"Open full local PDF"} target="_blank" rel="noreferrer"><ExternalLink/> <span>Full PDF</span></a>
      </div>
      <div ref={canvas} className="guide-paper"/>
      {!!status&&<span className="paper-loading" role="status">{status}</span>}
    </section>
  </div>
}
