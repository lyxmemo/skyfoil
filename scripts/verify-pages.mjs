// Smoke-test the published static path or a matching Vite preview. These
// checks exercise the same project-relative URLs and lookup decoders as the
// app. No account, browser data or real flight plan is required.
import { readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import registrations from '../app/registrations.json' with { type: 'json' }
import cycles from '../app/cycles.json' with { type: 'json' }
import overviews from '../app/sectional.json' with { type: 'json' }

const site = new URL(process.env.SKYFOIL_PAGES_URL || 'https://lyxmemo.github.io/skyfoil/')
assert.ok(site.pathname.endsWith('/') && !site.search && !site.hash)
const local = ['127.0.0.1', 'localhost', '[::1]'].includes(site.hostname)
assert.ok(site.protocol === 'https:' || local)
Object.assign(globalThis, { __SKYFOIL_BASE__: site.pathname, location: { origin: site.origin } })
const { atlasById, pageTiles, sheetAt } = await import('../app/atlas.ts')
const { states } = await import('../app/states.ts')
const { tileParts } = await import('../app/pages/sheetData.ts')
const { staticQuery, areaObstacles } = await import('../app/pages/mapData.ts')
const { mapUrl } = await import('../app/chartLookup.ts')
const { exactSites } = await import('../app/checkpoints.ts')
const { flagsAtPixel } = await import('../app/flagGeometry.ts')
const out = 'pages-dist'
const read = (k) => readFileSync(join(out, k))
const checked = new Set()
let bytes = 0
const send = globalThis.fetch
const sha = (data) => createHash('sha256').update(data).digest('hex')
async function check(url, options = {}) {
  const link = new URL(url, site)
  assert.equal(link.origin, site.origin)
  assert.ok(link.pathname.startsWith(site.pathname) && !link.pathname.includes('/api/'), link.href)
  assert.ok(!options.method || options.method === 'GET')
  const path = decodeURIComponent(link.pathname.slice(site.pathname.length)) || 'index.html'
  for (let i = 0; i < 3; i++) {
    try {
      const reply = await send(link, {
        ...options,
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
      })
      assert.equal(reply.status, 200, link.href)
      const type = reply.headers.get('content-type') || ''
      if (/\.m?js$/.test(path)) assert.match(type, /javascript|ecmascript/i)
      if (/\.css$/.test(path)) assert.match(type, /text\/css/i)
      if (path.endsWith('.pdf')) assert.match(type, /application\/pdf/i)
      if (path.endsWith('.html')) assert.match(type, /text\/html/i)
      if (path.endsWith('.webp')) assert.match(type, /image\/webp/i)
      if (path.endsWith('.avif')) assert.match(type, /image\/avif/i)
      const data = Buffer.from(await reply.arrayBuffer())
      assert.equal(sha(data), sha(read(path)), path + ' does not match the build')
      checked.add(path)
      bytes += data.length
      return new Response(data, { headers: { 'content-type': type } })
    } catch (e) {
      if (i === 2) throw e
      await new Promise((resolve) => setTimeout(resolve, (i + 1) * 1350))
    }
  }
}
// Chart lookups use relative fetch paths, so give the decoder this same
// origin guard and compare every response with its release artifact.
globalThis.fetch = check
const html = await (await check('')).text()
assert.match(html, /<html lang="en"/)
assert.match(html, /Skyfoil/)
assert.doesNotMatch(html, /localhost|@vite|\/api\/|openai\.com|chatgpt\.site/i)
for (const params of ['?us=1&chart=sectional', '?checkpoint=royal-city-wa', '?airport=KPAE&tab=Weather']) {
  assert.equal(await (await check(params)).text(), html)
}
const work = new Set([...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]))
for (const asset of readdirSync(join(out, 'assets'))) work.add(site.pathname + 'assets/' + asset)
for (const ed of cycles) {
  const id = ed.plateCycle
  for (const key of ['airports', 'fixes', 'controlled', 'plates']) work.add('aero/' + id + '/' + key + '.bin')
  const plate = Object.entries(registrations).find(([, record]) => record.checked[id])
  assert.ok(plate)
  work.add('plates/' + id + '/' + plate[0])
}
for (const edition of overviews) {
  for (const z of [3, 4, 5, 6, 7]) {
    const item = edition.tiles.find((s) => s.startsWith(z + '-'))
    assert.ok(item)
    work.add('sectional/' + edition.effective + '/' + item + '.webp')
  }
}
const types = await (await check('sheets/index.json')).json()
assert.equal(Object.keys(types).length, atlasById.size)
for (const [name, { sheet }] of atlasById) {
  const size = sheet.size
  assert.equal(types[name].length, Math.ceil(size[0] / 1024) * Math.ceil(size[1] / 1024))
  const point = [Math.floor(size[0] / 2), Math.floor(size[1] / 2)]
  for (const ed of ['2612', '2613']) {
    for (const level of [
      16,
      ...(['Seattle_SEC', 'Seattle_TAC', 'Miami_SEC', 'New_York_SEC'].includes(name) ? [1, 4] : []),
    ]) {
      const tile = pageTiles(sheet, level, [...point, point[0] + 1, point[1] + 1], ed)[0]
      for (const src of tileParts(tile.url, types)) work.add(src)
    }
  }
}
// Test detail at a real field in every jurisdiction, independently of the
// center of a chart or the examples linked from the README.
assert.equal(Object.keys(states).length, 49)
for (const ed of ['2612', '2613']) {
  const fields = JSON.parse(gunzipSync(read('aero/' + ed + '/airports.bin')))
  fields.sort((a, b) => Number(b.pub) - Number(a.pub) || b.rwy - a.rwy)
  for (const st of Object.keys(states)) {
    const field = fields.find((f) => f.st === st)
    assert.ok(field, 'Missing directory entry in ' + st)
    const panel = sheetAt(field, false)
    assert.ok(panel, 'Missing sectional in ' + st)
    const { x, y } = panel.xy(field)
    const tiles = pageTiles(panel.sheet, 1, [x, y, x + 1, y + 1], ed)
    assert.ok(tiles.length, st + ' · ' + field.id)
    for (const tile of tiles) {
      for (const src of tileParts(tile.url, types)) work.add(src)
    }
  }
}
for (const label of ['Royal City', 'Priest Point']) {
  const site = exactSites(label)[0]
  assert.equal(site.name, label)
  const {
    sheet,
    base: [x, y],
  } = site.marks[0]
  assert.ok(flagsAtPixel(sheet, { x, y }, 0).some((r) => r.site.key === site.key))
  const s = atlasById.get(sheet).sheet
  for (const ed of ['2612', '2613']) {
    const tile = pageTiles(s, 1, [x, y, x + 1, y + 1], ed)[0]
    for (const src of tileParts(tile.url, types)) work.add(src)
  }
}
work.add('charts/guide-vfr.pdf')
work.add('THIRD-PARTY-NOTICES.txt')
const queue = [...work]
async function next() {
  while (queue.length) await check(queue.shift())
}
await Promise.all(Array.from({ length: local ? 6 : 4 }, next))
console.log('Verified app assets, PDFs and both editions on', atlasById.size, 'VFR sheets.')
const query = async (mode, params) => {
  const results = await staticQuery(new URL(mapUrl(mode, params), site))
  assert.deepEqual(results.errors, [])
  return results
}
for (const ed of ['2612', '2613']) {
  const center = { lat: 46.898359, lon: -119.618989, ed }
  const place = await query('search', { ...center, q: 'Royal City WA' })
  assert.ok(place.names.items.some((p) => p.st === 'WA' && p.name === 'Royal City'))
  const result = await query('pixel', { ...center, sheet: 'Seattle_SEC', x: 11836, y: 5646 })
  assert.ok(result.print.items.some((item) => item.ed === ed && item.glyph))
  const nearby = await query('near', { ...center, nm: 12 })
  assert.ok(nearby.dof.count > 0 && nearby.names.count > 0 && nearby.print.count > 0)
  const airports = JSON.parse(gunzipSync(read('aero/' + ed + '/airports.bin')))
  for (const name of ['KSEA', 'KPAE', '0S9', 'KSFO', 'KJFK']) assert.ok(airports.some((a) => a.id === name))
}
const obstacles = await areaObstacles(
  {
    points: [
      { lat: 47.45, lon: -122.31 },
      { lat: 47.91, lon: -122.28 },
    ],
    width: 3,
  },
  new AbortController().signal,
)
assert.ok(obstacles.matches > 10)
console.log('Verified detail at fields across all 48 states and Washington, DC.')
console.log('Verified search, native chart hits and regional obstacle queries.')
console.log('Matched', checked.size, 'files ·', bytes, 'bytes ·', site.href)
