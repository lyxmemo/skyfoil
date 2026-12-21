// Static Pages has no Node/SQLite service. Resolve pointer hits, spatial
// searches and prefix lookups in the browser. Only compact index shards and
// public sheet coordinates go into this build. No route is sent to a server.
import { gunzipSync, strFromU8 } from 'fflate'
import { obstacleScan, type ObstacleScope, type ObstacleSet } from '../obstacles'
import { distance, RAD } from '../earth'
import { siteUrl } from '../hosting'
import { request, inkPriority, kindsByTerm, normalize, slice, type Options } from '../mapQuery'
import {
  emptyResults,
  inkDistance,
  located,
  mapSource,
  type PlaceRecord,
  type StructureRecord,
  type PrintRecord,
  type ChartMark,
  type Matches,
} from '../chartObjects'
import pages from '../atlas-index.json'

const STRIDE = 100000
type Display = 'names' | 'dof'
type NameRow = [number, string, string, string, string, number, number, number]
type ObstacleRow = [
  string,
  string,
  string,
  string,
  number,
  number,
  number,
  number,
  number,
  number,
  string,
  string,
  string,
  string | null,
  string,
]
type Label = [
  number,
  number,
  number,
  number,
  number,
  number,
  string,
  string,
  number | null,
  number | null,
  string | null,
  number,
  ChartMark?,
]
type Term = [string, number, number, number | null, number | null, number, number]
type Kind = [number, number, number, number]
type Address = [number, number]
type ListMap = Record<string, number[]>
type Ref = { ref: number; score: number }
type FileCache = { promise: Promise<unknown>; loaded: boolean; bytes: number }

function name([id, name, st, county, kind, lat, lon, importance]: NameRow): PlaceRecord {
  return { source: 'names', id, name, st, county, kind, lat, lon, importance }
}
function obstacle([
  oas,
  st,
  city,
  kind,
  lat,
  lon,
  qty,
  agl,
  msl,
  verified,
  lighting,
  accuracy,
  marking,
  study,
  updated,
]: ObstacleRow): StructureRecord {
  return {
    source: 'dof',
    oas,
    st,
    city,
    kind,
    lat,
    lon,
    qty,
    agl,
    msl,
    verified,
    lighting,
    accuracy,
    marking,
    study,
    updated,
  }
}
function label(cell: number, row: Label, o: Options): PrintRecord | undefined {
  const [a, b, x, y, w, h, name, kind, lat, lon, link, confidence, glyph] = row
  const ed = o.ed === '2613' ? '2613' : '2612'
  const id = ed === '2613' ? b : a
  if (!id) return
  const sheet = pages[Math.floor(cell / 100)].id
  return {
    source: 'print',
    id,
    ed,
    sheet,
    x,
    y,
    w,
    h,
    name,
    kind,
    lat,
    lon,
    link,
    confidence,
    ...(glyph ? { glyph } : {}),
  }
}
const edition = (o: Options, flags: number) => !!(flags & (o.ed === '2613' ? 2 : 1))
function unique<T>(rows: Iterable<T>) {
  return [...new Set(rows)]
}
function blocks(o: Options, deg: number) {
  const cells: number[] = []
  for (let y = Math.floor(o.south / deg); y <= Math.floor(o.north / deg); y++) {
    for (let x = Math.floor((o.west + 180) / deg); x <= Math.floor((o.east + 180) / deg); x++)
      cells.push(y * (200 / deg) + x)
  }
  return cells
}
function contains(p: { lat: number; lon: number }, o: Options) {
  return p.lat >= o.south && p.lat <= o.north && p.lon >= o.west && p.lon <= o.east
}
function spatial<T extends { lat: number; lon: number }>(rows: T[], o: Options, sort: (a: T, b: T) => number) {
  if (o.mode === 'view') return slice(rows.sort(sort), o)
  return slice(
    rows
      .map((item) => ({ item, d: distance(item, o.pos) }))
      .filter(({ d }) => d <= o.scale)
      .sort((a, b) => a.d - b.d)
      .map(({ item }) => item),
    o,
  )
}
const urlRoot = siteUrl('lookup/')
export class MapFiles {
  private inventory?: Promise<Record<string, string>>
  private cache = new Map<string, FileCache>()
  private total = 0
  private async read(path: string) {
    const response = await fetch(urlRoot + path, { signal: AbortSignal.timeout(25000), credentials: 'omit' })
    if (!response.ok) throw Error('Missing index block')
    return response
  }
  async get<T>(key: string): Promise<T> {
    if (!this.inventory)
      this.inventory = this.read('manifest.json')
        .then(async (r) => r.json())
        .catch((e) => {
          this.inventory = undefined
          throw e
        })
    const index = await this.inventory
    if (!Object.prototype.hasOwnProperty.call(index, key)) {
      if (key.startsWith('meta/')) throw Error('Missing index metadata')
      return [] as T
    }
    const present = this.cache.get(key)
    if (present) {
      this.cache.delete(key)
      this.cache.set(key, present)
      return present.promise as Promise<T>
    }
    const digest = index[key]
    const rec: FileCache = {
      loaded: false,
      bytes: 0,
      promise: this.read(key + '.bin?v=' + digest)
        .then(async (response) => {
          const blob = await response.arrayBuffer()
          if (blob.byteLength > 8000000) throw Error('Invalid index size')
          if (globalThis.crypto?.subtle) {
            const check = new Uint8Array(await crypto.subtle.digest('SHA-256', blob))
            const hex = [...check.slice(0, 6)].map((x) => x.toString(16).padStart(2, '0')).join('')
            if (hex !== digest) throw Error('Index version mismatch')
          }
          const raw = new Uint8Array(blob)
          if (raw[0] !== 31 || raw[1] !== 139) throw Error('Invalid index data')
          // Native streams avoid inflating the larger prefix lists on the UI thread.
          const text =
            typeof DecompressionStream === 'function'
              ? await new Response(
                  new Blob([blob]).stream().pipeThrough(new DecompressionStream('gzip')),
                ).text()
              : strFromU8(gunzipSync(raw))
          const parsed = JSON.parse(text)
          rec.loaded = true
          rec.bytes = text.length
          this.total += rec.bytes
          for (const [old, entry] of this.cache) {
            if (this.total < 13_000_000 && this.cache.size <= 120) break
            if (!entry.loaded || old === key || old.startsWith('meta/')) continue
            this.total -= entry.bytes
            this.cache.delete(old)
          }
          return parsed
        })
        .catch((e) => {
          this.cache.delete(key)
          throw e
        }),
    }
    this.cache.set(key, rec)
    return rec.promise as Promise<T>
  }
}
const files = new MapFiles()
export async function areaObstacles(
  scope: ObstacleScope,
  signal: AbortSignal,
  cache = files,
): Promise<ObstacleSet> {
  const [date] = await cache.get<[string, number]>('meta/dof')
  if (date !== mapSource.dof.date) throw Error('Obstacle data date mismatch.')
  const scan = obstacleScan(scope)
  const keys = unique(
    scan.cells.map(({ lat, lon }) => 'd/' + (Math.floor(lat / 2) * 100 + Math.floor((lon + 180) / 2))),
  )
  let i = 0
  async function next() {
    while (i < keys.length) {
      signal.throwIfAborted()
      const rows = await cache.get<ObstacleRow[]>(keys[i++])
      signal.throwIfAborted()
      for (const row of rows) {
        const p = obstacle(row)
        scan.record({
          id: p.oas,
          point: { lat: p.lat, lon: p.lon },
          kind: p.kind,
          ft: p.msl,
          agl: p.agl,
          verified: p.verified === 1,
          accuracy: p.accuracy,
          raw: [p.oas, p.city, p.st, p.kind, p.study].filter(Boolean).join(' · '),
        })
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(5, keys.length) }, next))
  signal.throwIfAborted()
  return { ...scan.finish(), read: Date.now() }
}
class Search {
  constructor(
    private o: Options,
    private data: MapFiles,
    private signal?: AbortSignal,
  ) {}
  private async read<T>(key: string): Promise<T> {
    this.signal?.throwIfAborted()
    const result = await this.data.get<T>(key)
    this.signal?.throwIfAborted()
    return result
  }
  private async batch<T>(keys: string[], parse: (rows: T, key: string) => void) {
    const todo = unique(keys)
    let i = 0
    const next = async () => {
      while (i < todo.length) {
        const k = todo[i++]
        parse(await this.read<T>(k), k)
      }
    }
    await Promise.all(Array.from({ length: Math.min(todo.length, 6) }, next))
  }
  private async geoPrefix(table: Display) {
    const o = this.o
    const { key, base, suffix, text, pos } = o
    const num = key.replace(/^(?:GNIS|ID)/, '')
    if (table === 'names' && /^\d{1,10}$/.test(num) && (/^(?:GNIS|ID)/.test(key) || /^\d{6,10}$/.test(text))) {
      const ids = await this.read<Address[]>('ni/' + Math.floor(+num / 100000))
      const ref = ids.find((r) => r[0] === +num)?.[1]
      if (ref != null) {
        const cells = await this.read<NameRow[]>('n/' + Math.floor(ref / STRIDE))
        const item = name(cells[ref % STRIDE])
        if (item.id === +num) return slice([item], o)
      }
    }
    if (table === 'names' && /^\d+$/.test(key) && /[^\d]/.test(text)) return slice([], o)
    const code = key.replace(/^(?:OAS|DOF)/, '')
    if (
      table === 'dof' &&
      (!/^\d{2,8}$/.test(code) ||
        !(/^(OAS|DOF)/.test(key) || /^\d{2}-?\d{6}$/.test(text) || o.kinds.size === 1))
    )
      return slice([], o)
    const words = table === 'dof' ? [code] : [key]
    if (table === 'names' && suffix && base.length >= 2) words.unshift(base)
    if (table === 'names') {
      const replacements = [
        [/^MT /, 'Mount '],
        [/^FT /, 'Fort '],
        [/^ST /, 'Saint '],
        [/^LK /, 'Lake '],
        [/ MTN$/, ' Mountain'],
        [/ RES$/, ' Reservoir'],
      ] as const
      for (const [test, expansion] of replacements)
        if (test.test(text)) words.push(normalize(text.replace(test, expansion)))
    }
    const found = new Map<string | number, { p: PlaceRecord | StructureRecord; score: number }>()
    for (const term of unique(words)) {
      const filter = suffix && term === base && term !== key
      const list = await this.read<(NameRow | ObstacleRow)[]>(table[0] + 's/' + term.slice(0, 2))
      let count = 0
      for (const r of list) {
        const k = normalize(table === 'dof' ? String(r[0]) : r[1])
        if (!k.startsWith(term) || (filter && r[2] !== suffix!.id)) continue
        const p = table === 'names' ? name(r as NameRow) : obstacle(r as ObstacleRow)
        const id = p.source === 'names' ? p.id : p.oas
        const score =
          (k === term ? 0 : 1e6) +
          (filter ? 0 : 1e4) +
          (p.source === 'names' ? p.importance * 120 : 0) +
          distance(pos, p)
        if (score < (found.get(id)?.score ?? Infinity)) found.set(id, { p, score })
        if (++count >= 6000) break
      }
    }
    return slice(
      [...found.values()].sort((a, b) => a.score - b.score).map((r) => r.p),
      o,
    )
  }
  async geo(table: Display) {
    const o = this.o
    const [date] = await this.read<[string, number]>('meta/' + table)
    if (date !== mapSource[table].date) throw Error('Data date mismatch')
    if (o.mode === 'search') return this.geoPrefix(table)
    const hits: (PlaceRecord | StructureRecord)[] = []
    const keys = blocks(o, 2).map((k) => table[0] + '/' + k)
    await this.batch<(NameRow | ObstacleRow)[]>(keys, (rows) => {
      for (const r of rows) {
        const p = table === 'names' ? name(r as NameRow) : obstacle(r as ObstacleRow)
        if (contains(p, o)) hits.push(p)
      }
    })
    return spatial(hits, o, (a, b) =>
      a.source === 'names' && b.source === 'names'
        ? a.importance - b.importance || a.id - b.id
        : a.source === 'dof' && b.source === 'dof'
          ? b.msl - a.msl || b.agl - a.agl || a.oas.localeCompare(b.oas)
          : 0,
    )
  }
  private async references(refs: number[]) {
    const items = new Map<number, PrintRecord>()
    const grouped = new Map<number, number[]>()
    for (const ref of refs) {
      const cell = Math.floor(ref / STRIDE)
      let keys = grouped.get(cell)
      if (!keys) grouped.set(cell, (keys = []))
      keys.push(ref)
    }
    await this.batch<Label[]>(
      [...grouped.keys()].map((k) => 'p/' + k),
      (rows, key) => {
        const cell = Number(key.slice(2))
        for (const ref of grouped.get(cell)!) {
          const row = label(cell, rows[ref % STRIDE], this.o)
          if (!row) throw Error('Sheet reference mismatch')
          items.set(ref, row)
        }
      },
    )
    return refs.map((ref) => items.get(ref)!)
  }
  private async ranked(refs: Ref[]) {
    const page = slice(
      refs.sort((a, b) => a.score - b.score || a.ref - b.ref),
      this.o,
    )
    return { count: page.count, items: await this.references(page.items.map((r) => r.ref)) }
  }
  private async printSearch() {
    const o = this.o
    const kinds = kindsByTerm[o.key] || kindsByTerm[o.key.replace(/S$/, '')]
    if (kinds) {
      const dict = await this.read<Record<string, number>>('meta/kinds')
      const { lat, lon } = o.pos
      const factor = Math.cos(lat * RAD) ** 2
      const refs: Ref[] = []
      await this.batch<Kind[]>(
        kinds.map((k) => 'k/' + dict[k]),
        (data) => {
          for (const [flag, ref, la, lo] of data)
            if (edition(o, flag)) {
              refs.push({ ref, score: (la / 1e6 - lat) ** 2 + (lo / 1e6 - lon) ** 2 * factor })
            }
        },
      )
      return this.ranked(refs)
    }
    const entries = await this.read<Term[]>('ps/' + o.key.slice(0, 2))
    const term = o.key.slice(2)
    const best = new Map<number, number>()
    for (const [k, e, ref, lat, lon, weight, confidence] of entries) {
      if (!k.startsWith(term) || !edition(o, e)) continue
      const sheet = pages[Math.floor(ref / (STRIDE * 100))].id
      const nm = lat == null || lon == null ? 1e5 : distance(o.pos, { lat: lat / 1e6, lon: lon / 1e6 })
      const score =
        (k === term ? 0 : 1e7) +
        (weight === 1 ? 1e4 : weight === 2 && /^(?:V|T|IR|VR|BR)\d+$/.test(o.key) ? 2 : 0) +
        nm +
        (sheet === o.sheet ? -8 : 0) -
        confidence * 0.012
      if (score < (best.get(ref) ?? Infinity)) best.set(ref, score)
      if (best.size >= 6000) break
    }
    return this.ranked([...best].map(([ref, score]) => ({ ref, score })))
  }
  private async printSpatial() {
    const o = this.o
    const index = await this.read<ListMap>('meta/areas')
    const cells = blocks(o, 1).flatMap((k) => index[k] || [])
    const rows: (PrintRecord & { lat: number; lon: number })[] = []
    await this.batch<Label[]>(
      cells.map((k) => 'p/' + k),
      (chunk, k) => {
        const cell = Number(k.slice(2))
        for (const row of chunk) {
          if (!row[12]) continue
          const p = label(cell, row, o)
          if (p && located(p) && (!o.sheet || p.sheet === o.sheet) && contains(p, o)) rows.push(p)
        }
      },
    )
    const dist = (a: (typeof rows)[number]) => Math.abs(a.lat - o.pos.lat) + Math.abs(a.lon - o.pos.lon)
    return spatial(rows, o, (a, b) => dist(a) - dist(b) || a.id - b.id)
  }
  async print(): Promise<Matches<PrintRecord>> {
    const o = this.o
    const [, sheets] = await this.read<[number[], string[]]>('meta/print')
    if (sheets.length !== pages.length || sheets.some((k, i) => k !== pages[i].id))
      throw Error('Invalid sheet list')
    if (o.mode === 'facility') {
      const link = o.text.includes(':') ? o.text[0].toLowerCase() + o.text.slice(1) : 'a:' + o.text
      const map = await this.read<Record<string, Address[]>>('meta/links')
      const refs = (map[link] || []).filter(([flag]) => edition(o, flag)).map(([, ref]) => ref)
      return slice(
        (await this.references(refs)).sort((a, b) => a.sheet.localeCompare(b.sheet) || a.id - b.id),
        o,
      )
    }
    if (o.mode === 'search') return this.printSearch()
    if (o.mode === 'view' || (!o.at && o.mode === 'near')) return this.printSpatial()
    if (!o.at) return slice([], o)
    const { x, y, pad } = o.at
    const tiles = await this.read<Record<string, ListMap>>('meta/blocks')
    const grid = tiles[o.sheet]
    if (!grid) throw Error('Unknown sheet')
    const reach = Math.max(0, pad - 22)
    const keys: string[] = []
    for (let i = Math.floor((x - reach) / 1024); i <= Math.floor((x + reach) / 1024); i++)
      for (let j = Math.floor((y - reach) / 1024); j <= Math.floor((y + reach) / 1024); j++) {
        for (const k of grid[j * 100 + i] || []) keys.push('p/' + k)
      }
    const hits: PrintRecord[] = []
    await this.batch<Label[]>(keys, (chunk, key) => {
      const cell = Number(key.slice(2))
      for (const row of chunk) {
        const [, , a, b, w, h] = row
        if (
          a - Math.floor(w / 2) > x + pad ||
          a + Math.ceil(w / 2) < x - pad ||
          b - Math.floor(h / 2) > y + pad ||
          b + Math.ceil(h / 2) < y - pad
        )
          continue
        const p = label(cell, row, o)
        if (p && p.sheet === o.sheet && (o.mode === 'block' || inkDistance(p, { x, y }) <= pad)) hits.push(p)
      }
    })
    if (o.mode === 'block')
      return slice(
        hits.sort((a, b) => a.id - b.id),
        o,
      )
    const score = (p: PrintRecord) => inkDistance(p, { x, y })
    return slice(
      hits.sort(
        (a, b) =>
          score(a) - score(b) || inkPriority(b) - inkPriority(a) || b.confidence - a.confidence || a.id - b.id,
      ),
      o,
    )
  }
}
export async function staticQuery(url: URL, signal?: AbortSignal, cache = files) {
  const options = request(url)
  const search = new Search(options, cache, signal)
  const out = emptyResults()
  await Promise.all(
    [...options.kinds].map(async (table) => {
      try {
        if (table === 'names') out.names = (await search.geo(table)) as Matches<PlaceRecord>
        if (table === 'dof') out.dof = (await search.geo(table)) as Matches<StructureRecord>
        if (table === 'print') out.print = await search.print()
      } catch {
        signal?.throwIfAborted()
        out.errors.push(table)
      }
    }),
  )
  signal?.throwIfAborted()
  return out
}
