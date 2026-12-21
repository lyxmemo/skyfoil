import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { open } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { crc32, deflate, inflate } from 'node:zlib'

const here = dirname(fileURLToPath(import.meta.url))
export const chartRoot = join(basename(here) === 'runtime' ? dirname(here) : here, 'local-charts')
const compress = promisify(deflate)
const decompress = promisify(inflate)
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

type BlockTable = { offset?: number; ends: number[]; blocks: string[] }
type Entry = BlockTable & {
  id: string
  edition: string
  size: [number, number]
  sha: string
  format: number
  tile: number
  digest: string
  palette: string
  parent?: string
  parentSha?: string
  translation?: string
}
type Overview = { sha: string; levels: Record<4 | 16, BlockTable> }
type Bundle = { path: string; image: Entry; previews: Overview['levels']; palette: Buffer; lut?: Buffer }
type Manifest = { version: 1; files: Record<string, [number, string]> }
const files = new Map<string, Bundle>()
let manifest: Manifest | undefined

function index() {
  if (!manifest) {
    const data = JSON.parse(readFileSync(join(chartRoot, 'manifest.json'), 'utf8')) as Manifest
    if (data.version !== 1 || !data.files) throw Error('Unknown chart package')
    manifest = data
  }
  return manifest.files
}

function sheet(key: string) {
  const previous = files.get(key)
  if (previous) return previous
  const table = index()
  if (!/^\d{4}\/[a-zA-Z0-9_-]+_(?:SEC|TAC)$/.test(key) || !Object.hasOwn(table, key + '.json'))
    throw Error('Unknown sheet')
  const path = join(chartRoot, key)
  const read = (ext: string) => {
    const data = readFileSync(path + ext)
    if (hash(data) !== table[key + ext][1]) throw Error('Chart index mismatch')
    return JSON.parse(data.toString('utf8'))
  }
  const image: Entry = read('.json')
  const summary: Overview = read('.levels')
  const palette = Buffer.from(image.palette, 'hex')
  const lut = image.translation ? Buffer.from(image.translation, 'hex') : undefined
  if (
    image.format !== 1 ||
    image.tile !== 512 ||
    image.edition + '/' + image.id !== key ||
    image.sha !== summary.sha ||
    image.digest !== table[key + '.tiles'][1] ||
    palette.length !== 768 ||
    (image.parent && (image.parent !== '2612' || image.edition !== '2613' || lut?.length !== 256))
  ) throw Error('Unsupported chart index')
  for (const ext of ['.tiles', '.webpbin'])
    if (statSync(path + ext).size !== table[key + ext][0]) throw Error('Incomplete chart package')
  const record = { path, image, previews: summary.levels, palette, lut }
  files.set(key, record)
  return record
}

export function atlasStatus() {
  const failed: string[] = []
  let bytes = 0, count = 0
  try {
    const table = index()
    for (const name of Object.keys(table)) {
      if (!name.endsWith('.json')) continue
      const key = name.slice(0, -5)
      try {
        sheet(key)
        for (const ext of ['.json', '.levels', '.tiles', '.webpbin']) bytes += table[key + ext][0]
        count++
      } catch {
        failed.push(key)
      }
    }
  } catch {
    failed.push('manifest')
  }
  return { count, bytes, failed }
}

async function block(filename: string, meta: BlockTable, i: number) {
  const start = i === 0 ? meta.offset ?? 0 : meta.ends[i - 1]
  const size = meta.ends[i] - start
  if (!Number.isInteger(size) || size < 1 || size > 2000000) throw Error('Invalid tile length')
  const bytes = Buffer.allocUnsafe(size)
  const file = await open(filename, 'r')
  try {
    const result = await file.read(bytes, 0, size, start)
    if (result.bytesRead !== size || hash(bytes).slice(0, 24) !== meta.blocks[i])
      throw Error('Chart tile failed verification')
    return bytes
  } finally {
    await file.close()
  }
}

async function native(record: Bundle, i: number, size: number): Promise<Buffer> {
  const { image, path, lut } = record
  const data = await decompress(await block(path + '.tiles', image, i), { maxOutputLength: size })
  if (data.byteLength !== size) throw Error('Invalid native tile')
  if (image.parent) {
    const parent = sheet(image.parent + '/' + image.id)
    if (!lut || parent.image.sha !== image.parentSha || parent.image.parent)
      throw Error('Wrong chart base edition')
    const base = await native(parent, i, size)
    for (let j = 0; j < size; j++) data[j] ^= lut[base[j]]
  }
  return data
}

function chunk(tag: string, bytes: Buffer) {
  const buf = Buffer.allocUnsafe(12 + bytes.length)
  buf.writeUInt32BE(bytes.length, 0)
  buf.write(tag, 4, 4, 'ascii')
  bytes.copy(buf, 8)
  buf.writeUInt32BE(crc32(buf.subarray(4, -4)), buf.length - 4)
  return buf
}

// Expose an indexed PNG with the FAA palette intact. Each scanline uses filter zero.
async function png(record: Bundle, i: number) {
  const [w, h] = record.image.size
  const columns = Math.ceil(w / 512)
  const width = Math.min(512, w - (i % columns) * 512)
  const height = Math.min(512, h - Math.floor(i / columns) * 512)
  if (width <= 0 || height <= 0) throw Error('Outside chart')
  const raw = await native(record, i, width * height)
  const filtered = Buffer.alloc(height * (width + 1))
  for (let y = 0; y < height; y++)
    raw.copy(filtered, y * (width + 1) + 1, y * width, (y + 1) * width)
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 3
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('PLTE', record.palette),
    chunk('IDAT', await compress(filtered, { level: 2 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const pending = new Map<string, Promise<Buffer>>()
const cache = new Map<string, Buffer>()
const byteLimit = 24 * 1024 * 1024
let byteSize = 0

async function render(url: string, source: () => Promise<Buffer>) {
  const hit = cache.get(url)
  if (hit) {
    cache.delete(url)
    cache.set(url, hit)
    return hit
  }
  const task = pending.get(url)
  if (task) return task
  if (pending.size >= 96) throw Error('Local decode queue full')
  const request = source()
  pending.set(url, request)
  try {
    const bytes = await request
    cache.set(url, bytes)
    byteSize += bytes.byteLength
    while (byteSize > byteLimit || cache.size > 640) {
      const oldest = cache.entries().next().value!
      byteSize -= oldest[1].byteLength
      cache.delete(oldest[0])
    }
    return bytes
  } finally {
    pending.delete(url)
  }
}

export async function atlasRequest(req: IncomingMessage, res: ServerResponse, path: string) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end()
    return
  }
  if (path === '/api/atlas/status') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify(atlasStatus()))
    return
  }
  const m = /^\/api\/atlas\/(\d{4}\/[A-Za-z0-9_-]{1,52}_(?:TAC|SEC))\/([0-9a-f]{12})\/(1|4|16)\/(0|[1-9]\d{0,4})\.(png|webp)$/.exec(path)
  if (!m || (m[3] === '1') !== (m[5] === 'png')) {
    res.writeHead(404).end()
    return
  }
  const [, key, revision, scale, i, format] = m
  try {
    if (!Object.hasOwn(index(), key + '.json')) {
      res.writeHead(404).end()
      return
    }
    const record = sheet(key)
    const k = Number(scale) as 1 | 4 | 16
    const level = k === 1 ? record.image : record.previews[k]
    if (record.image.sha.slice(0, 12) !== revision || Number(i) >= level.ends.length) {
      res.writeHead(404).end()
      return
    }
    const etag = '"' + revision + '-' + level.blocks[Number(i)] + '"'
    const cached = req.headers['if-none-match'] === etag
    const body = cached ? undefined : await render(path, () =>
      k === 1 ? png(record, Number(i)) : block(record.path + '.webpbin', level, Number(i)),
    )
    res.setHeader('ETag', etag)
    res.setHeader('Cache-Control', 'private, max-age=2592000, immutable')
    if (body) res.setHeader('Content-Length', body.length)
    res.writeHead(cached ? 304 : 200, { 'Content-Type': 'image/' + format })
    res.end(req.method === 'HEAD' ? undefined : body)
  } catch {
    res.writeHead(503, { 'Content-Type': 'text/plain' }).end('Verified chart tile unavailable')
  }
}
