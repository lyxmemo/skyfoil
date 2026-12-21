// Usage: node --import tsx scripts/replay-grid.mjs /path/to/retest
// Requires the original logs/dem.json, ref/*.webp and Python 3 with Pillow.
// Decode into memory only. Never query today's terrain for historical tests.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { unpack } from '../app/core.ts'
import { worldX, worldY } from '../app/basemap.ts'
import { sampleRoute } from '../app/profile.ts'
import { planTerrain, tileId, traverseTerrain, surfaceFacts, readHeight } from '../app/terrainGrid.ts'
const dir = process.argv[2]
assert(dir, 'Provide the original T32 capture folder')
const log = JSON.parse(readFileSync(join(dir, 'logs/dem.json')))
const airports = JSON.parse(unpack(readFileSync(new URL('../public/aero/2612/airports.bin', import.meta.url))))
const apt = (id) => airports.find((a) => a.id === id)
const pts = [apt('KPAE'), { lat: 48.038, lon: -122.403 }, apt('0S9'), apt('S18')]
const plan = planTerrain(pts)
const tiles = new Map()
assert.equal(plan.z, log.z)
assert.equal(plan.tiles.length, 9)
for (const { x, y } of plan.tiles) {
  const file = [plan.z, x, y].join('_') + '.webp'
  const path = join(dir, 'ref', file)
  assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'), log.tileIDs[file])
  const data = execFileSync(
    'python3',
    [
      '-c',
      'from PIL import Image; import sys; sys.stdout.buffer.write(Image.open(sys.argv[1]).convert("RGBA").tobytes())',
      path,
    ],
    { maxBuffer: 2 ** 21 },
  )
  tiles.set(tileId(x, y), data)
}
const scan = traverseTerrain(plan, tiles),
  a = surfaceFacts(scan, 5500),
  b = surfaceFacts(scan, 5700)
assert.equal(a.gaps.length, 0)
assert.equal(scan.valid, scan.cells)
assert.equal(a.firstSample.ft, 5643)
assert.equal(a.firstSample.nm.toFixed(3), '51.853')
assert.equal(a.legacy.ft - 5500, 143)
assert.equal(a.highest.ft, 5764)
assert.equal(5700 - b.highest.ft, -64)
assert.equal(b.firstSample, undefined)
assert.ok(b.first)
for (const { nodes, highestFt } of log.tests) {
  const sample = sampleRoute(pts, nodes - 1)
  const scale = 512 * 2 ** plan.z
  let slice = 0,
    peak = -Infinity
  sample.points.forEach((p, i) => {
    const x = Math.floor(worldX(p.lon) * scale),
      y = Math.floor(worldY(p.lat) * scale)
    const ft = readHeight(tiles.get(tileId(Math.floor(x / 512), Math.floor(y / 512))), x, y)
    const pos = (i * sample.len) / (nodes - 1)
    while (scan.slices[slice].to + 1e-9 < pos) slice++
    assert.ok(ft <= scan.slices[slice].peak.ft, 'Native envelope must include every historical sample')
    peak = Math.max(peak, ft)
  })
  assert.equal(peak, highestFt)
}
const partial = surfaceFacts(traverseTerrain(planTerrain(pts, 1), tiles), 5500)
assert.ok(partial.gaps.length)
console.log(
  JSON.stringify(
    {
      cells: scan.cells,
      tiles: scan.tiles,
      legacy: a.legacy,
      peak: a.highest,
      first: a.first,
      spans: a.affected,
      gapsOnWiderScan: partial.gaps.length,
      verifiedSeries: log.tests.length,
    },
    null,
    2,
  ),
)
