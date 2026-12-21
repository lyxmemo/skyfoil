import { createHash } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { extname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { api } from './local-api.js'

const args = process.argv.slice(2)
const i = args.indexOf('--port')
const port = Number(i >= 0 ? args[i + 1] : process.env.SKYFOIL_PORT || 5386)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Invalid local port')
const root = fileURLToPath(new URL('../dist/', import.meta.url))
const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.pbf': 'application/octet-stream',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
}

// Keep the small compiled client and the two compressed cycles in memory.
// A lookup can only return files in this fixed build, never source or host paths.
const files = new Map<string, { body: Buffer; etag: string }>()
for (const name of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
  if (name.split(sep).some((s) => s.startsWith('.'))) continue
  if (!mime[extname(name)] && !/\.(br|gz)$/.test(name)) continue
  const file = join(root, name)
  const stat = statSync(file)
  if (!stat.isFile()) continue
  files.set('/' + name.split(sep).join('/'), {
    body: readFileSync(file),
    etag: '"' + stat.size.toString(16) + '-' + Math.round(stat.mtimeMs).toString(16) + '"',
  })
}
if (!files.has('/index.html')) throw Error('Build the client first with npm run build.')
// Compare bytes before exposing an installation as ready. Directory,
// terrain and sectional health stay independent of external feeds.
function installation() {
  const failures: string[] = []
  const data = files.get('/aero/release.json')
  if (!data) return { failures: ['Missing data index'], count: 0, bytes: 0 }
  try {
    const manifest = JSON.parse(data.body.toString()) as {
      files: Record<string, { bytes: number; sha256: string }>
    }
    let count = 0,
      bytes = 0
    for (const [name, info] of Object.entries(manifest.files)) {
      if (!name.startsWith('public/')) continue
      const body = files.get(name.slice(6))?.body
      if (
        !body ||
        body.length !== info.bytes ||
        createHash('sha256').update(body).digest('hex') !== info.sha256
      )
        failures.push(name)
      else {
        count++
        bytes += body.length
      }
    }
    if (!count) failures.push('Empty data index')
    return { failures, count, bytes }
  } catch {
    return { failures: ['Invalid data index'], count: 0, bytes: 0 }
  }
}
const installed = JSON.stringify(installation())
const local = new Set(['localhost', '127.0.0.1', '[::1]'].flatMap((h) => [h, h + ':' + port]))
async function handle(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  if (
    !local.has((req.headers.host || '').toLowerCase()) ||
    !req.url?.startsWith('/') ||
    req.url.startsWith('//') ||
    req.url.includes('\\')
  ) {
    res.writeHead(403).end('Local access only')
    return
  }
  const query = req.method === 'POST' && (req.url === '/api/study/notams' || req.url === '/api/study/obstacles')
  if (req.method !== 'GET' && req.method !== 'HEAD' && !query) {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end()
    return
  }
  if (req.url === '/api/installation') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(req.method === 'HEAD' ? undefined : installed)
    return
  }
  if (
    req.url.startsWith('/api/') &&
    (await api(req, res, (cycle) => files.get('/aero/' + cycle + '/plates.bin')!.body))
  )
    return
  const path = req.url.split('?')[0]
  const name = path === '/' ? '/index.html' : path
  const type = mime[extname(name)]
  const entry = files.get(name)
  if (!type || !entry) {
    res.writeHead(404, { 'Cache-Control': 'no-store' }).end('Not found')
    return
  }
  let item = entry
  const accepted = (req.headers['accept-encoding'] || '')
    .split(',')
    .map((x) => x.trim())
    .filter((x) => !/(?:^|;)\s*q=0(?:\.0*)?$/.test(x))
    .map((x) => x.split(';')[0].trim())
  for (const [key, suffix] of [
    ['br', '.br'],
    ['gzip', '.gz'],
  ]) {
    const compressed = files.get(name + suffix)
    if (compressed && accepted.includes(key)) {
      res.setHeader('Content-Encoding', key)
      item = compressed
      break
    }
  }
  // The distributed FAA and terrain bundles are already gzip streams.
  // Let the browser expand them away from the map's rendering thread.
  if (
    accepted.includes('gzip') &&
    (name.endsWith('.bin') || name.endsWith('.pbf')) &&
    item.body[0] === 31 &&
    item.body[1] === 139
  ) {
    res.setHeader('Content-Encoding', 'gzip')
  }
  res.setHeader(
    'Content-Type',
    name.endsWith('.bin') && res.hasHeader('Content-Encoding') ? 'application/json' : type,
  )
  res.setHeader('Vary', 'Accept-Encoding')
  res.setHeader('ETag', item.etag)
  res.setHeader(
    'Cache-Control',
    name === '/index.html'
      ? 'no-cache'
      : name.startsWith('/aero/')
        ? 'private, no-cache'
        : name.startsWith('/assets/')
          ? 'private, max-age=31536000, immutable'
          : 'private, max-age=3600',
  )
  if (req.headers['if-none-match'] === item.etag) {
    res.writeHead(304).end()
    return
  }
  res.setHeader('Content-Length', item.body.length)
  res.writeHead(200).end(req.method === 'HEAD' ? undefined : item.body)
}
function listen(host: string) {
  const http = createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(500)
      res.end('Request failed')
    })
  })
  http.keepAliveTimeout = 15000
  http.on('error', (err: NodeJS.ErrnoException) => {
    if (host === '::1' && ['EADDRNOTAVAIL', 'EAFNOSUPPORT'].includes(err.code || '')) return
    console.error('Unable to bind ' + host + ' on port ' + port + ' (' + err.code + ').')
    process.exit(1)
  })
  http.listen(port, host, () => {
    if (host === '127.0.0.1')
      console.log(
        'Skyfoil is available at http://localhost:' + port + ' and http://127.0.0.1:' + port + ' (local only).',
      )
  })
  return http
}
const servers = [listen('127.0.0.1'), listen('::1')]
function finish() {
  for (const s of servers) {
    s.close()
    s.closeAllConnections()
  }
}
process.once('SIGINT', finish)
process.once('SIGTERM', finish)
