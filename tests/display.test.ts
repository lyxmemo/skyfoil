import test from 'node:test'
import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { type Airport, gpxtxt } from '../app/core'
import { initialSample, practicePlan } from '../app/samplePlan'
import { studyTable } from '../app/navlogExport'
import { quantity, clockAt, clockText, heightText, rangeText, speedText, temperature } from '../app/units'
import { validPrefs, initialPrefs } from '../app/library'

test('UI13: dual clocks never round observations into the next day, ETA rolls over at 30 seconds', () => {
  const utc = Date.parse('2026-12-31T23:59:45Z')
  assert.equal(clockAt(utc), '2026-12-31 23:59Z')
  assert.equal(clockText(utc, false, true), '2027-01-01 00:00Z')
  assert.match(clockText(utc, true), /^2026-12-31 23:59Z · Device /)
  assert.equal(clockAt(0), '1970-01-01 00:00Z')
  assert.equal(clockText(NaN, true), '—')
  assert.equal(rangeText(100, true), '185.2 km')
  assert.equal(heightText(1000, true, 'MSL'), '1,000 ft MSL · 305 m')
  assert.equal(heightText(null, true), '—')
  assert.equal(speedText(100, true), '100 kt · 185 km/h')
  assert.equal(temperature(0, true), '32°F')
  assert.equal(temperature(0, true, true), '0°F')
  assert.ok(validPrefs({ ...initialPrefs, metric: true, deviceTime: true }))
  assert.ok(!validPrefs({ ...initialPrefs, metric: 'false' }))
})
test('UI14: singular, plural and irregular result nouns', () => {
  assert.deepEqual(
    [0, 1, 2].map((v) => quantity(v, 'match', 'matches')),
    ['0 matches', '1 match', '2 matches'],
  )
  assert.deepEqual(
    [0, 1, 2].map((v) => quantity(v, 'feed issue')),
    ['0 feed issues', '1 feed issue', '2 feed issues'],
  )
})
for (const id of ['2612', '2613']) {
  test('UI15: ' + id + ' practice copy, alternate departure, export and immutable directory', () => {
    const fields = JSON.parse(
      gunzipSync(readFileSync('public/aero/' + id + '/airports.bin')).toString(),
    ) as Airport[]
    const airports = new Map(
      fields.filter((a) => ['KPAO', 'KHAF', 'KWVI', 'KMRY'].includes(a.id)).map((a) => [a.id, a]),
    )
    const before = structuredClone(airports)
    const sample = practicePlan(airports, initialSample).route!
    assert.deepEqual(
      sample.pts.map((v) => v.id),
      ['KPAO', 'KWVI', 'KMRY'],
    )
    const other = practicePlan(airports, { origin: 'KHAF', via: false, speed: '80' }).route!
    assert.deepEqual(
      other.pts.map((v) => v.id),
      ['KHAF', 'KMRY'],
    )
    assert.equal(sample.speed, 120)
    assert.equal((gpxtxt(sample).match(/<rtept /g) || []).length, 3)
    assert.ok(practicePlan(airports, { ...initialSample, speed: '0' }).error)
    assert.ok(practicePlan(new Map(), initialSample).error)
    assert.deepEqual(airports, before)
    const route = { ...sample, departure: '2026-12-19T23:57' }
    const original = structuredClone(route)
    const us = studyTable(route, {}),
      both = studyTable(route, { metric: true, deviceTime: true })
    assert.ok(!us.includes('Distance_km'))
    assert.match(both, /Distance_km,Groundspeed_km_h,Altitude_note_m_MSL/)
    assert.match(both, /ETA_UTC,ETA_device_time/)
    assert.match(both, /2026-12-20T00:/)
    assert.deepEqual(route, original)
    other.pts[0].name = 'Example'
    other.pts[0].id = '=SUM(2,4)'
    assert.ok(!studyTable(other, {}).includes('"=SUM'))
    assert.deepEqual(airports, before)
  })
}

import { matchIds, moveMatch, keyLabel, titled, mapKey } from '../app/keyboard'
import { type Waypoint } from '../app/core'

test('UI05: the active candidate survives an async reorder, IDs do not collide or contain whitespace', () => {
  const a: Waypoint = { id: 'AA', kind: 'nav', st: 'GA', type: 'NDB', lat: 33, lon: -84, name: 'A' }
  const b: Waypoint = { ...a, lat: 43, name: 'B' }
  const c: Waypoint = { ...a, id: '33.0N 84.0W', kind: 'point', type: undefined }
  const ids = matchIds('fpl', [a, b, c, a])
  assert.equal(new Set(ids).size, 4)
  assert.ok(ids.every((v) => !/\s/.test(v)))
  assert.equal(matchIds('fpl', [b, a])[1], ids[0])
  assert.notEqual(matchIds('places', [a])[0], ids[0])
  assert.equal(moveMatch(ids, '', 'ArrowUp'), ids.at(-1))
  assert.equal(moveMatch(ids, '', 'ArrowDown'), ids[0])
  assert.equal(moveMatch(ids, ids.at(-1)!, 'ArrowDown'), ids[0])
  assert.equal(moveMatch(ids, ids[0], 'ArrowUp'), ids.at(-1))
  assert.equal(moveMatch([], ids[0], 'ArrowUp'), '')
})
test('UI06: shortcut hints, Mac Option symbols and ignored compositions', () => {
  const key = {
    key: 'm',
    code: 'KeyM',
    altKey: false,
    shiftKey: false,
    isComposing: false,
    metaKey: false,
    ctrlKey: false,
    defaultPrevented: false,
  }
  const option = { ...key, key: 'µ', altKey: true }
  assert.equal(titled('off', 'Measure', 'M'), 'Measure')
  assert.equal(titled('alt', 'Measure', 'M'), 'Measure (Alt + M)')
  assert.equal(keyLabel(undefined, 'M'), 'M')
  assert.equal(keyLabel('off', 'Esc'), 'Esc')
  assert.equal(mapKey('off', key), '')
  assert.equal(mapKey('off', option), '')
  assert.equal(mapKey('alt', key), '')
  assert.equal(mapKey('letters', key), 'm')
  assert.equal(mapKey('alt', option), 'm')
  assert.equal(mapKey('alt', { ...option, code: 'Equal', key: '≠' }), '+')
  assert.equal(mapKey('alt', { ...option, code: 'Slash', shiftKey: true }), '?')
  for (const modifier of ['isComposing', 'defaultPrevented', 'ctrlKey', 'metaKey', 'altKey']) {
    assert.equal(mapKey('letters', { ...key, [modifier]: true }), '')
  }
})

function brightness(hex: string) {
  const rgb = (hex === 'white' ? 'ffffff' : hex.replace(/^#/, '').replace(/^(.)(.)(.)$/, '$1$1$2$2$3$3')).match(
    /../g,
  )!
  assert.equal(rgb.length, 3)
  return rgb.reduce((sum, v, i) => {
    const srgb = parseInt(v, 16) / 255
    return (
      sum +
      [0.2126, 0.7152, 0.0722][i] * (srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4))
    )
  }, 0)
}
function swatch(sheet: string, selector: string, property: string) {
  const blocks = Array.from(sheet.replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]+)\}/g))
  const found = blocks.filter(([, names]) => {
    const normalized = names.replace(/\s/g, ''),
      key = selector.replace(/\s/g, '')
    return normalized === key || normalized.split(',').includes(key)
  })
  const value = found
    .flatMap(([, , body]) =>
      body
        .split(';')
        .map((s) => s.trim())
        .filter((s) => s.startsWith(property + ':'))
        .map((s) => s.split(':')[1].trim()),
    )
    .at(-1)
  assert.ok(value, selector + ' ' + property)
  return value
}

test('UI04: CSS color pairs for active text, hover, disabled, focus and all weather categories', () => {
  const workbench = readFileSync('app/workbench.css', 'utf8'),
    base = readFileSync('app/globals.css', 'utf8')
  const ratio = (color: string, background: string) => {
    const a = brightness(color) + 0.05,
      b = brightness(background) + 0.05
    const actual = Math.max(a, b) / Math.min(a, b)
    assert.ok(actual >= 4.5, color + ' on ' + background + ' gives ' + actual)
  }
  const active = '.app .tabs button.active'
  const action = swatch(workbench, active, 'background')
  assert.equal(action, '#146ea4')
  ratio(swatch(workbench, active, 'color'), action)
  ratio('white', swatch(workbench, '.reader-tools>button:hover', 'background'))
  ratio('white', swatch(workbench, '.map-add.active', 'background'))
  ratio('white', swatch(workbench, '.app.low-light .tabs button.active:hover', 'background'))
  ratio(swatch(workbench, '.app.low-light input::placeholder', 'color'), '#182c3d')
  ratio('#ffcf62', '#125685')
  for (const cls of ['.app', '.app.low-light']) {
    const disabled = cls + ' :is(button,input,select):disabled'
    ratio(swatch(workbench, disabled, 'color'), swatch(workbench, disabled, 'background'))
  }
  ratio(swatch(workbench, '.app .wx-badge.VFR', 'color'), '#d9f5e8')
  ratio('white', swatch(workbench, '.app .code-heading .wx-badge.VFR', 'background'))
  for (const category of ['MVFR', 'IFR', 'LIFR', 'Unknown']) {
    const badge = '.wx-badge.' + category
    const plain = base.slice(0, base.indexOf('.code-heading .wx-badge'))
    ratio(swatch(plain, badge, 'color'), swatch(plain, badge, 'background'))
    ratio('white', swatch(base, '.code-heading ' + badge, 'background'))
  }
})

import { box, leaderSegments } from '../app/draw'
test('R28 • short national-scale TOC / TOD callouts cannot cross a route label or its border', () => {
  const a = { x: 85, y: 289 },
    b = { ...a, y: 345 }
  const label = box(65, 320, 57, 21)
  const path = leaderSegments(a, b, [label])
  assert.equal(path.length, 2)
  assert.equal(path[0].b.y, label.top - 3)
  assert.equal(path[1].a.y, label.bottom + 3)
  assert.deepEqual(
    leaderSegments(b, a, [label]),
    path.reverse().map((p) => ({ a: p.b, b: p.a })),
  )
  assert.deepEqual(leaderSegments(a, b, [box(40, 320, 55, 21)]), [{ a, b }])
  const diagonal = leaderSegments({ x: 0, y: 0 }, { x: 100, y: 100 }, [
    box(72, 72, 6, 3),
    box(32, 32, 20, 4),
    box(36, 34, 16, 5),
  ])
  assert.equal(diagonal.length, 3)
  assert.equal(diagonal[1].b.x, 67.5)
})
