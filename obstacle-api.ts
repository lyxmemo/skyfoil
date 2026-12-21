import type { IncomingMessage } from 'node:http'
import { crc32, createInflateRaw } from 'node:zlib'
import { readObstacleScope, obstacleScan, type ObstacleScope } from './app/obstacles.js'
import { failure, jsonResponse } from './study-api.js'

const file = 'https://aeronav.faa.gov/Obst_Data/DAILY_DOF_CSV.ZIP'
type Download = { bytes: Buffer; read: number; modified?: number }
let cached: Download | undefined
let pending: Promise<Download> | undefined
const maxCompressed = 35000000
// Only the current FAA single-file archive is accepted. Never extract to disk.
export async function decodeObstacleFile(bytes: Buffer, scope: ObstacleScope) {
  if (
    bytes.length < 80 ||
    bytes.length > maxCompressed ||
    bytes.readUInt32LE(0) !== 0x04034b50 ||
    bytes.readUInt16LE(6) !== 0 ||
    bytes.readUInt16LE(8) !== 8
  )
    throw Error('Invalid DDOF archive')
  const crc = bytes.readUInt32LE(14),
    size = bytes.readUInt32LE(18),
    output = bytes.readUInt32LE(22)
  const len = bytes.readUInt16LE(26),
    begin = 30 + len + bytes.readUInt16LE(28)
  const end = begin + size
  if (
    !output ||
    output > 160000000 ||
    bytes.subarray(30, 30 + len).toString() !== 'DOF.CSV' ||
    end + 46 > bytes.length ||
    bytes.readUInt32LE(end) !== 0x02014b50 ||
    bytes.readUInt32LE(end + 16) !== crc ||
    bytes.readUInt32LE(end + 20) !== size ||
    bytes.readUInt32LE(end + 24) !== output ||
    bytes.readUInt32LE(bytes.length - 22) !== 0x06054b50 ||
    bytes.readUInt16LE(bytes.length - 12) !== 1 ||
    bytes.readUInt32LE(bytes.length - 6) !== end
  )
    throw Error('Unexpected DDOF file')
  const stream = createInflateRaw({ chunkSize: 65536 })
  stream.end(bytes.subarray(begin, end))
  const scan = obstacleScan(scope)
  let check = 0,
    count = 0,
    partial = ''
  for await (const chunk of stream) {
    count += chunk.byteLength
    if (count > output) throw Error('Invalid DDOF size')
    check = crc32(chunk, check)
    const lines = (partial + chunk.toString('latin1')).split(/\r?\n/)
    partial = lines.pop() || ''
    if (partial.length > 2048) throw Error('DDOF line too long')
    for (const line of lines) scan.line(line)
  }
  if (check !== crc || count !== output) throw Error('Incomplete DDOF')
  if (partial) scan.line(partial)
  return scan.finish()
}
export async function fetchObstacleFile(send: typeof fetch = fetch): Promise<Download> {
  // Fixed public URL. Request parameters and coordinates stay on localhost.
  const r = await send(file, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(55000) })
  if (!r.ok || !r.body || Number(r.headers.get('Content-Length')) > maxCompressed)
    throw Error('DDOF unavailable')
  const chunks: Uint8Array[] = []
  let total = 0
  const reader = r.body.getReader()
  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      if ((total += chunk.value.length) > maxCompressed) throw Error('DDOF too large')
      chunks.push(chunk.value)
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  const time = Date.parse(r.headers.get('Last-Modified') || '')
  return { bytes: Buffer.concat(chunks), modified: Number.isFinite(time) ? time : undefined, read: Date.now() }
}
async function obstacleFile() {
  if (cached && Date.now() >= cached.read && Date.now() - cached.read < 30 * 60000) return cached
  pending ??= fetchObstacleFile().finally(() => {
    pending = undefined
  })
  return (cached = await pending)
}
let busy = false
export async function obstacleRequest(req: IncomingMessage) {
  if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json')
    return failure('JSON POST required.', 405)
  let scope: ObstacleScope
  try {
    const bytes: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
      if ((size += chunk.length) > 8192) return failure('Scope too large.', 413)
      bytes.push(chunk)
    }
    scope = readObstacleScope(JSON.parse(Buffer.concat(bytes).toString('utf8')))
  } catch {
    return failure('Invalid obstacle study area.', 400)
  }
  if (busy) return failure('Another obstacle scan is running. Retry shortly.', 429)
  busy = true
  try {
    const { bytes, read, modified } = await obstacleFile()
    return jsonResponse({ ...(await decodeObstacleFile(bytes, scope)), read, modified })
  } catch {
    cached = undefined
    return failure('FAA Daily DOF unavailable or unreadable. Obstacle coverage unknown.')
  } finally {
    busy = false
  }
}
