import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { Catalog, unpack, type Details } from '../app/core'
import { Overview, FullWeather } from '../app/AirportCard'
import { currentWeather } from '../app/freshness'
import { emptyWx, obs, type Metar, type Status } from '../app/weather'
import type { Model } from '../app/model'

const load = (k: string) => JSON.parse(unpack(readFileSync('public/aero/2612/' + k + '.bin')))
const cat = new Catalog(async (key) => load(key))
await cat.base()
const a = cat.indexed.get('0S9')!,
  d = load('WA')['0S9'] as Details
const now = Date.parse('2026-12-20T19:30:00Z')
const ready = { time: now, busy: false, error: false }
const cached = { ...ready, error: true, failedAt: now }
const sample = {
  ...a,
  id: 'K0S9',
  ms: now - 12 * 60000,
  raw: 'K0S9 QA SIMULATION',
  clouds: [],
  dir: 350,
  speed: 10,
  temp: 12,
  dew: 5,
  cat: 'VFR',
} as unknown as Metar

function render(metar: Status['metar'], report?: Metar) {
  const rawWx = emptyWx()
  if (report) rawWx.metar[report.id] = report
  const status = { metar }
  const wx = currentWeather(rawWx, status, now)
  const m = {
    wx,
    rawWx,
    status,
    now,
    cat,
    prefs: {},
    noticeFeed: {},
    online: true,
    library: { all: () => [], heads: new Map() },
    route: { pts: [], speed: 120, burn: 9, alt: 5500 },
  } as unknown as Model
  const args = { m, a, d, w: obs(a, wx, now) }
  return [
    renderToStaticMarkup(createElement(Overview, { ...args, tab: () => {}, zones: [] })),
    renderToStaticMarkup(createElement(FullWeather, args)),
  ]
}

test('T41 + R02: airport overview and weather distinguish seven retrieval states, station identity and failure', () => {
  const noReport = /No current observation|No recent observation/
  for (const [state, report, marker] of [
    [undefined, undefined, /METAR · Checking/],
    [{ ...cached, time: 0 }, undefined, /Unavailable/],
    [cached, undefined, /Cached/],
    [{ ...ready, time: now - 21 * 60000 }, undefined, /Out of date/],
    [ready, undefined, noReport],
    [ready, sample, /K0S9/],
    [cached, sample, /Cached/],
  ] as const) {
    for (const html of render(state, report)) {
      assert.match(html, marker)
      if (marker !== noReport) assert.doesNotMatch(html, noReport)
      if (state?.error) assert.match(html, /Retry/)
      if (report) assert.match(html, /ids=K0S9/)
      assert.match(html, /AWOS-3P/)
      assert.doesNotMatch(html, /D-ATIS|public D-ATIS/)
    }
  }
})
test('R02 + R13: stale K0S9 keeps its source link without supplying a current runway wind', () => {
  const [summary, details] = render(ready, { ...sample, ms: now - 90 * 60000 })
  assert.match(summary, /Archived/)
  assert.doesNotMatch(summary, /Headwind favored/)
  assert.match(details, /Other observation/)
  assert.match(details, /ids=K0S9/)
  assert.match(details, /No current observation for 0S9/)
})
