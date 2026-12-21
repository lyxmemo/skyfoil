// Only enumerated public records are allowed in the static package. Never
// copy a local install, cache, notes, environment or private document root.
import {
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import atlas from '../app/atlas-index.json' with { type: 'json' }
import plans from '../app/registrations.json' with { type: 'json' }
import cycles from '../app/cycles.json' with { type: 'json' }

const source = resolve(process.env.SKYFOIL_PAGES_PACK || '.cache/pages')
const out = resolve('pages-dist')
const json = (file) => JSON.parse(readFileSync(join(source, file), 'utf8'))
const sha = (file) =>
  createHash('sha256')
    .update(readFileSync(join(source, file)))
    .digest('hex')
const folders = new Set()
function copy(file, base = source) {
  const a = join(base, file)
  const b = join(out, file)
  const size = lstatSync(a)
  assert(size.isFile() && size.size > 0, 'Missing ' + file)
  if (!folders.has(dirname(b))) {
    mkdirSync(dirname(b), { recursive: true })
    folders.add(dirname(b))
  }
  copyFileSync(a, b, constants.COPYFILE_FICLONE)
  return size.size
}

assert(existsSync(join(out, 'index.html')), 'Run the Pages Vite build first')
assert(existsSync(join(source, 'sheets', 'index.json')), 'Missing static chart pack. See docs/GitHub-Pages.md')
const manifest = json('sheets/index.json')
assert.equal(Object.keys(manifest).length, atlas.length)
for (const sheet of atlas) {
  const {
    id,
    size: [w, h],
  } = sheet
  assert.match(id, /^[A-Za-z0-9_-]+$/)
  const dir = 'sheets/' + id + '/'
  const info = json(dir + 'info.json')
  assert.equal(info.id, id)
  assert.deepEqual(
    info.build[2],
    Object.values(sheet.sources).map((s) => s.sha),
  )
  assert.equal(manifest[id], info.types, id)
  assert.match(info.types, /^[abp]+$/)
  const count = (unit) => Math.ceil(w / unit) * Math.ceil(h / unit)
  assert.equal(info.types.length, count(1024), id)
  const sizes = [0, 0, 0, 0]
  for (let i = 0; i < info.types.length; i++) {
    sizes[0] += copy(dir + '1-' + i + '-b.avif')
    if (info.types[i] === 'p') sizes[1] += copy(dir + '1-' + i + '-p.webp')
    if (info.types[i] === 'a') sizes[1] += copy(dir + '1-' + i + '-a.avif')
  }
  for (const level of [4, 16]) {
    for (let i = 0; i < count(512 * level); i++) {
      for (const key of ['a', 'b'])
        sizes[level === 4 ? 2 : 3] += copy(dir + level + '-' + i + '-' + key + '.avif')
    }
  }
  assert.deepEqual(sizes, info.size, 'Wrong image sizes in ' + id)
  copy(dir + 'info.json')
}
copy('sheets/index.json')
copy('charts/guide-vfr.pdf')
const index = json('lookup/manifest.json')
for (const key of ['areas', 'blocks', 'dof', 'names', 'print', 'links', 'kinds'])
  assert.ok(index['meta/' + key])
for (const [key, token] of Object.entries(index)) {
  assert.match(key, /^(d|ds|k|meta|n|ni|ns|p|ps)\/[A-Za-z0-9_-]+$/)
  const file = 'lookup/' + key + '.bin'
  assert.equal(sha(file).slice(0, 12), token, 'Index mismatch ' + key)
  copy(file)
}
copy('lookup/manifest.json')
let registered = 0
for (const { plateCycle: cycle } of cycles)
  for (const [name, { checked }] of Object.entries(plans)) {
    if (!checked[cycle]) continue
    assert.match(name, /^[A-Za-z0-9_-]+\.PDF$/)
    const file = 'plates/' + cycle + '/' + name
    assert.equal(sha(file), checked[cycle], 'Review PDF ' + file)
    copy(file)
    registered++
  }
copy('THIRD-PARTY-NOTICES.txt', process.cwd())
writeFileSync(join(out, '.nojekyll'), '')
let bytes = 0,
  files = 0
for (const file of readdirSync(out, { recursive: true, withFileTypes: true })) {
  assert(!file.isSymbolicLink())
  if (!file.isFile()) continue
  const size = lstatSync(join(file.parentPath, file.name)).size
  assert(size < 100 * 1024 * 1024)
  bytes += size
  files++
}
console.log(
  'Static site ·',
  files,
  'files ·',
  bytes,
  'bytes ·',
  atlas.length,
  'VFR sheets × 2 ·',
  registered,
  'registered approaches',
)
assert(bytes < 1_000_000_000, 'Static package too large for Pages')
