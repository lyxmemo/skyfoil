import type { Pixel, View } from './basemap'
import type { ChartPanel, SheetTile } from './atlas'

const rad = Math.PI / 180
const project = (v: View, lon: number, lat: number) => ({
  x: ((lon + 180) / 360) * v.scale - v.x0,
  y: ((1 - Math.asinh(Math.tan(lat * rad)) / Math.PI) / 2) * v.scale - v.y0,
})

export function clipPanel(ctx: CanvasRenderingContext2D, v: View, p: ChartPanel) {
  ctx.beginPath()
  for (const ring of p.rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = project(v, ring[i][0], ring[i][1])
      if (i === 0) ctx.moveTo(a.x, a.y)
      else ctx.lineTo(a.x, a.y)
    }
    ctx.closePath()
  }
  ctx.clip('evenodd')
}

type Grid = { panel: ChartPanel; cells: number; world: Float64Array }
export type TileSource = {
  grid?: Grid
  texture?: WebGLTexture
  image?: import('./pages/sheetData').ChartImage
}

function grid(p: ChartPanel, src: TileSource, tile: SheetTile, cells: number) {
  if (src.grid?.cells === cells && src.grid.panel === p) return src.grid.world
  const world = new Float64Array((cells + 1) ** 2 * 2)
  for (let j = 0, s = 0; j <= cells; j++) {
    for (let i = 0; i <= cells; i++) {
      const point = p.geo({
        x: tile.x - 0.5 + (i * tile.w) / cells,
        y: tile.y - 0.5 + (j * tile.h) / cells,
      })
      world[s++] = (point.lon + 180) / 360
      world[s++] = (1 - Math.asinh(Math.tan(point.lat * rad)) / Math.PI) / 2
    }
  }
  src.grid = { panel: p, cells, world }
  return world
}

function mesh(v: View, p: ChartPanel, src: TileSource, tile: SheetTile) {
  const cells = tile.level === 16 ? 20 : tile.level === 4 || v.zoom >= 13 ? 12 : 6
  const coord = grid(p, src, tile, cells)
  const vertices = new Float32Array(cells * cells * 24)
  const cols = cells + 1
  let n = 0
  function push(x: number, y: number) {
    const offset = (y * cols + x) * 2
    vertices[n++] = 2 * ((coord[offset] * v.scale - v.x0) / v.width) - 1
    vertices[n++] = 1 - 2 * ((coord[offset + 1] * v.scale - v.y0) / v.height)
    vertices[n++] = x / cells
    vertices[n++] = y / cells
  }
  for (let y = 0; y < cells; y++)
    for (let x = 0; x < cells; x++) {
      push(x, y)
      push(x+1, y)
      push(x, y+1)
      push(x, y+1)
      push(x+1, y)
      push(x+1, y+1)
    }
  return vertices
}

function cellPoint(v: View, coords: Float64Array, idx: number): Pixel {
  return { x: coords[2*idx] * v.scale - v.x0, y: coords[2*idx+1] * v.scale - v.y0 }
}

// A 2D fallback for browsers without a working hardware context. Keep the
// local projection even there, subdividing enough to follow meridian curvature.
function cpu(ctx: CanvasRenderingContext2D, v: View, p: ChartPanel, src: TileSource, tile: SheetTile) {
  const img = src.image!
  const cells = tile.level === 16 ? 12 : tile.level === 4 ? 7 : v.zoom >= 13 ? 8 : 4
  const pts = grid(p, src, tile, cells)
  const w = ('naturalWidth' in img?img.naturalWidth:img.width) / cells, h = ('naturalHeight' in img?img.naturalHeight:img.height) / cells
  for (let y = 0; y < cells; y++)
    for (let x = 0; x < cells; x++) {
      const i = y * (cells + 1) + x
      const a = cellPoint(v, pts, i)
      const b = cellPoint(v, pts, i + 1)
      const c = cellPoint(v, pts, i + cells + 1)
      const d = cellPoint(v, pts, i + cells + 2)
      if (Math.min(a.x,b.x,c.x,d.x)>v.width || Math.max(a.x,b.x,c.x,d.x)<0 ||
          Math.min(a.y,b.y,c.y,d.y)>v.height || Math.max(a.y,b.y,c.y,d.y)<0) continue
      const xx = (b.x-a.x+d.x-c.x)/(2*w), xy = (b.y-a.y+d.y-c.y)/(2*w)
      const yx = (c.x-a.x+d.x-b.x)/(2*h), yy = (c.y-a.y+d.y-b.y)/(2*h)
      const edge = Math.min(3, .65/Math.hypot(xx,xy))
      ctx.save()
      ctx.transform(xx,xy,yx,yy,a.x,a.y)
      ctx.drawImage(img,x*w,y*h,w,h,-edge,-edge,w+edge*2,h+edge*2)
      ctx.restore()
    }
}

function prepare() {
  if (typeof document === 'undefined') return
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: true, depth: false, stencil: false })
  if (!gl) return
  const program = gl.createProgram()!
  function add(type: number, code: string) {
    const shader = gl!.createShader(type)!
    gl!.shaderSource(shader, code)
    gl!.compileShader(shader)
    if (!gl!.getShaderParameter(shader, gl!.COMPILE_STATUS)) throw Error('Chart shader could not compile')
    gl!.attachShader(program, shader)
    gl!.deleteShader(shader)
  }
  add(gl.VERTEX_SHADER, '#version 300 es\nlayout(location=0) in vec4 coords;\nout vec2 uv;\nvoid main(){uv=coords.zw;gl_Position=vec4(coords.xy,0.,1.);}')
  add(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;\nin vec2 uv;\nuniform sampler2D page;\nout vec4 color;\nvoid main(){color=texture(page,uv);}')
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return
  gl.useProgram(program)
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0)
  gl.clearColor(0, 0, 0, 0)
  return { gl, canvas, program, buffer }
}

// One private WebGL surface per map. Share the final 2D viewport with the
// vector overlays. Geometry is in the same geographic reference as the hits.
export class ChartSurface {
  private state?: ReturnType<typeof prepare>
  private started = false
  constructor(private reset: () => void) {}
  begin(ctx: CanvasRenderingContext2D, v: View, p: ChartPanel) {
    if (!this.started) {
      this.started = true
      try { this.state = prepare() } catch { this.state = undefined }
      this.state?.canvas.addEventListener('webglcontextlost', () => {
        this.state = undefined
        this.reset()
      })
    }
    ctx.save()
    clipPanel(ctx, v, p)
    if (this.state) {
      const { gl, canvas } = this.state
      if (canvas.width !== ctx.canvas.width || canvas.height !== ctx.canvas.height) {
        canvas.width = ctx.canvas.width
        canvas.height = ctx.canvas.height
        gl.viewport(0, 0, canvas.width, canvas.height)
      }
      gl.clear(gl.COLOR_BUFFER_BIT)
    } else {
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
    }
  }
  paint(ctx: CanvasRenderingContext2D, v: View, p: ChartPanel, src: TileSource, tile: SheetTile) {
    if (!this.state) {
      if (src.image) cpu(ctx, v, p, src, tile)
      return
    }
    const { gl } = this.state
    if (!src.texture && src.image) {
      src.texture = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, src.texture)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,src.image)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.generateMipmap(gl.TEXTURE_2D)
      src.image = undefined
    } else if (src.texture) gl.bindTexture(gl.TEXTURE_2D, src.texture)
    else return
    const vertices = mesh(v, p, src, tile)
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STREAM_DRAW)
    gl.drawArrays(gl.TRIANGLES, 0, vertices.length / 4)
  }
  finish(ctx: CanvasRenderingContext2D, v: View) {
    if (this.state) ctx.drawImage(this.state.canvas, 0, 0, v.width, v.height)
    ctx.restore()
  }
  release(src: TileSource) {
    if (src.texture && this.state) this.state.gl.deleteTexture(src.texture)
    src.texture = undefined
  }
  destroy() {
    if (this.state) {
      const { gl, program, buffer, canvas } = this.state
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
      canvas.width = canvas.height = 1
      this.state = undefined
    }
  }
}
