import { type ChartPanel, type Level, type SheetTile, includesPoint, intersects, pageTiles,
  pixelScale, sectionalPanels, terminalPanels, viewFrame } from './atlas'
import type { View } from './basemap'
import { ChartSurface, type TileSource } from './ChartSurface'
import type { TileHealth } from './ChartTiles'

type Record = TileSource & { used: number; pending?: HTMLImageElement; failed?: number }
type Task = { url: string; distance: number }
type Display = { page: ChartPanel; tiles: SheetTile[]; primary: boolean }
type Counts = { total: number; ready: number; error: number }

export function atlasLevel(scale: number, width: number, height: number, dpr: number): Level {
  // Select the same detail throughout a pan. Native mipmaps look best at
  // regional scales, but a 4K display must not queue hundreds of full sheets.
  for (const k of [1,4] as const) {
    const d = 512 * k * scale
    const count = (Math.ceil(width/d)+1) * (Math.ceil(height/d)+1)
    if (count <= 116 && scale*k*Math.max(dpr,1.5) >= .3) return k
  }
  return 16
}

function visible(v: View, page: ChartPanel, dpr: number, primary: boolean): Display {
  const k = atlasLevel(pixelScale(page,v),v.width,v.height,dpr)
  const tiles = pageTiles(page.sheet, k, viewFrame(page,v))
  return { page, tiles, primary }
}

export function atlasView(v: View, terminal: boolean, dpr: number) {
  const focus = terminal ? terminalPanels.filter((a)=>intersects(a,v)) : []
  const full = focus.some((t) => !t.sheet.mask && !t.inset?.notch && [v.west,v.east].every((lon) =>
    [v.north,v.south].every((lat) => includesPoint(t,{lon,lat}))))
  const under = full ? [] : sectionalPanels.filter((a)=>intersects(a,v))
  return [...under.map((p)=>visible(v,p,dpr,!terminal)), ...focus.map((p)=>visible(v,p,dpr,true))]
}

function health(stats: Counts): TileHealth {
  if (!stats.total) return 'outside'
  if (stats.ready + stats.error < stats.total) return 'loading'
  if (stats.error) return stats.ready ? 'partial' : 'error'
  return 'ok'
}

export class AtlasTiles {
  private surface: ChartSurface
  private images = new Map<string,Record>()
  private tasks: Task[] = []
  private frame = 0
  private busy = 0
  private paintTimer?: ReturnType<typeof setTimeout>
  private disposed = false
  private signature = ''
  private active: Display[] = []
  constructor(private update: () => void) {
    this.surface = new ChartSurface(() => {
      if (this.disposed) return
      this.images.clear()
      this.update()
    })
  }
  private schedule() {
    if (this.paintTimer !== undefined || this.disposed) return
    this.paintTimer = setTimeout(()=>{
      this.paintTimer = undefined
      if (!this.disposed && this.active.length) this.update()
    },24)
  }
  private pump() {
    while (!this.disposed && this.busy < 8 && this.tasks.length) {
      const { url } = this.tasks.shift()!
      const rec = this.images.get(url)
      if (!rec || rec.pending || rec.texture || rec.image || rec.used !== this.frame) continue
      const img = new Image()
      rec.pending = img
      this.busy++
      const end = (ok: boolean) => {
        this.busy--
        rec.pending = undefined
        img.onload = img.onerror = null
        if (this.disposed) return
        if (ok) rec.image = img
        else rec.failed = Date.now()
        if (rec.used===this.frame) this.schedule()
        this.pump()
      }
      img.decoding = 'async'
      img.onload = () => end(true)
      img.onerror = () => end(false)
      img.src = url
    }
  }
  private trim() {
    if (this.images.size <= 96) return
    const batch = [...this.images.entries()].filter(([,v])=>v.used!==this.frame && !v.pending)
      .sort((a,b)=>a[1].used-b[1].used)
    for (const [url,rec] of batch.slice(0,Math.max(0,this.images.size-96))) {
      this.surface.release(rec)
      this.images.delete(url)
    }
  }
  paint(ctx: CanvasRenderingContext2D,v: View,terminal: boolean,dpr: number) {
    const view = [terminal,dpr,v.x0,v.y0,v.width,v.height,v.scale].join(':')
    if (view!==this.signature) {
      this.signature=view
      this.active=atlasView(v,terminal,dpr)
    }
    this.frame++
    const primary: Counts = { total:0,ready:0,error:0 }
    const fallback: Counts = { ...primary }
    this.tasks=[]
    for (const { page,tiles,primary: main } of this.active) {
      const stats = main ? primary : fallback
      const c = page.xy(v.center)
      const scale = pixelScale(page,v)
      const ready: [Record,SheetTile][]=[]
      const previews = new Map<string,[Record,SheetTile]>()
      for (const tile of tiles) {
        stats.total++
        let img=this.images.get(tile.url)
        if (!img) {
          img={used:this.frame}
          this.images.set(tile.url,img)
        }
        img.used=this.frame
        if (img.texture || img.image) {
          stats.ready++
          ready.push([img,tile])
          continue
        }
        if (img.failed && Date.now()-img.failed<30000) stats.error++
        else if (!img.pending) {
          img.failed=undefined
          const d = Math.hypot(tile.x+tile.w/2-c.x,tile.y+tile.h/2-c.y)*scale
          this.tasks.push({ url: tile.url, distance: d+(main?0:120) })
        }
        if (tile.level===16) continue
        const coarse=pageTiles(page.sheet,tile.level===1?4:16,[tile.x,tile.y,tile.x+1,tile.y+1])[0]
        if (!coarse) continue
        const source=this.images.get(coarse.url)
        if (source && (source.image || source.texture)) {
          source.used=this.frame
          previews.set(coarse.url,[source,coarse])
        }
      }
      if (ready.length || previews.size) {
        this.surface.begin(ctx,v,page)
        for (const [source,tile] of previews.values()) this.surface.paint(ctx,v,page,source,tile)
        for (const [source,tile] of ready) this.surface.paint(ctx,v,page,source,tile)
        this.surface.finish(ctx,v)
      }
    }
    this.trim()
    this.tasks.sort((a,b)=>a.distance-b.distance)
    this.pump()
    const status=health(primary), under=health(fallback)
    return { health: status, outside: under, loading: status==='loading'||under==='loading' }
  }
  cancel() {
    this.tasks=[]
    this.active=[]
    this.signature=''
    if (this.paintTimer!==undefined) clearTimeout(this.paintTimer)
    this.paintTimer=undefined
  }
  retry() {
    for(const [key,img] of this.images) if(img.failed)this.images.delete(key)
  }
  destroy() {
    this.disposed=true
    this.cancel()
    for (const rec of this.images.values()) this.surface.release(rec)
    this.images.clear()
    this.surface.destroy()
  }
}
