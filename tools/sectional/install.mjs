// Install only the indexed tiles after reviewing the output of atlas.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const [input, effective, next] = process.argv.slice(2)
assert(
  input &&
    [effective, next].every((d) => /^\d{4}-\d\d-\d\d$/.test(d)) &&
    Date.parse(next) > Date.parse(effective),
  'Use node install.mjs folder YYYY-MM-DD YYYY-MM-DD',
)
const root = fileURLToPath(new URL('../../', import.meta.url))
const manifest = join(root, 'app/sectional.json')
const out = join(root, 'public/sectional', effective)
const tiles = JSON.parse(readFileSync(join(input, 'tiles.json'), 'utf8'))
assert(Array.isArray(tiles) && tiles.length === new Set(tiles).size)
const editions = existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : []
const releases = [...editions.filter((x) => x.effective !== effective), { effective, next, tiles }].sort(
  (a, b) => a.effective.localeCompare(b.effective),
)
for (let i = 1; i < releases.length; i++)
  assert.equal(releases[i - 1].next, releases[i].effective, 'Check dates for gaps or overlaps')
for (let z = 3; z <= 7; z++) assert(tiles.some((k) => k.startsWith(z + '-')))
for (const k of tiles) {
  assert(/^[3-7]-\d+-\d+$/.test(k))
  const buf = readFileSync(join(input, k + '.webp'))
  assert(
    buf.toString('ascii', 0, 4) === 'RIFF' &&
      buf.toString('ascii', 8, 12) === 'WEBP' &&
      buf.readUInt32LE(4) + 8 === buf.length,
    k,
  )
}
mkdirSync(out, { recursive: true })
for (const k of tiles) copyFileSync(join(input, k + '.webp'), join(out, k + '.webp'))
writeFileSync(manifest + '.tmp', JSON.stringify(releases) + '\n')
renameSync(manifest + '.tmp', manifest)
console.log('Installed', effective, tiles.length, 'tiles in', out)
