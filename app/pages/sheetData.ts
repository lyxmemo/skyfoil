import { pages, siteUrl, staticChartVersion } from '../hosting'

type Revisions = Record<string, string>
let manifest: Promise<Revisions> | undefined

async function revisions() {
  if (!manifest) {
    manifest = fetch(siteUrl('sheets/index.json?v=' + staticChartVersion))
      .then((r) => {
        if (!r.ok) throw Error('VFR edition table unavailable')
        return r.json() as Promise<Revisions>
      })
      .catch((e) => {
        manifest = undefined
        throw e
      })
  }
  return manifest
}

export type ChartImage = HTMLImageElement | HTMLCanvasElement

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.decoding = 'async'
    image.onload = () => resolve(image)
    image.onerror = () => reject(Error('VFR sheet tile unavailable'))
    image.src = url
  })
}

// The December print is the base. Every October tile either shares
// the print, has an independent image, or carries a lossless overlay.
// Do not show the December background while the October overlay loads.
export function tileParts(url: string, types: Revisions) {
  const match = /\/([A-Za-z0-9_-]+)\/1-(\d+)-b\.avif(?:\?[^#]+)?#2612$/.exec(url)
  if (!match) return [url]
  const kind = types[match[1]]?.[Number(match[2])]
  const base = url.split('#')[0]
  if (kind === 'b') return [base]
  if (kind === 'a') return [base.replace('-b.avif', '-a.avif')]
  if (kind === 'p') return [base, base.replace('-b.avif', '-p.webp')]
  throw Error('VFR edition not available')
}
export async function loadTile(url: string): Promise<ChartImage> {
  if (!pages || !url.endsWith('#2612')) return loadImage(url)
  const parts = tileParts(url, await revisions())
  const [image, patch] = await Promise.all(parts.map(loadImage))
  if (!patch) return image
  if (image.naturalWidth !== patch.naturalWidth || image.naturalHeight !== patch.naturalHeight)
    throw Error('Wrong VFR overlay size')
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw Error('Canvas unavailable')
  ctx.drawImage(image, 0, 0)
  ctx.drawImage(patch, 0, 0)
  return canvas
}
