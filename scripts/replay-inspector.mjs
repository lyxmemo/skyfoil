// Run via node --import tsx scripts/replay-inspector.mjs [captured-logs-dir]
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Catalog, unpack, defaultFilters } from '../app/core.ts'
import { labelPoint } from '../app/airspace.ts'
import { Inspector } from '../app/Panels.tsx'
import { emptyWx, readers } from '../app/weather.ts'
import { allAdvisories, filterAdvisories } from '../app/gairmet.ts'
import { currentWeather } from '../app/freshness.ts'
const dir = process.argv[2]
const rawWx = emptyWx(),
  status = {}
if (dir)
  for (const key of ['tfr', 'notices', 'airmet', 'sigmet']) {
    const path = join(dir, key)
    const time = Date.parse(readFileSync(path + '.headers', 'utf8').match(/x-fetched-at: (.+)/i)[1])
    status[key] = { time }
    rawWx[key] = readers[key](unpack(readFileSync(path + '.bin')))
  }
const now = Date.parse('2026-12-20T19:30:59Z')
const wx = currentWeather(rawWx, status, now)
wx.airmet = filterAdvisories(wx.airmet, allAdvisories, now)
console.log('Weather layers', wx.airmet.length, wx.tfr.length, wx.sigmet.length)
for (const cycle of [2612, 2613]) {
  const cat = new Catalog(async (key) =>
    JSON.parse(unpack(readFileSync(new URL('../public/aero/' + cycle + '/' + key + '.bin', import.meta.url)))),
  )
  await cat.base()
  for (const k of ['controlled', 'transitions', 'sua']) await cat.add(k)
  const zones = cat.zones.filter((z) => z.type === 'sua')
  assert.equal(zones.length, 1386)
  for (const data of dir ? [emptyWx(), wx] : [emptyWx()]) {
    let pass = 0
    const m = {
      cat,
      wx: data,
      currentWx: data,
      rawWx: data,
      now,
      status,
      layers: defaultFilters,
      route: { pts: [], speed: 120, burn: 9, alt: 5500 },
      prefs: {},
      library: { custom: [], all: () => [] },
      noticeFeed: {},
      tfrDetails: {},
      schedule: {},
    }
    for (const z of zones) {
      const item = { type: 'point', p: labelPoint(z), zone: z }
      const html = renderToStaticMarkup(createElement(Inspector, { m, item }))
      const rows = [...html.matchAll(/class="zone-row( active)?"/g)]
      assert.equal(rows.filter((r) => r[1]).length, 1, z.n)
      assert.ok(rows[0][1], z.n)
      assert.ok(html.indexOf('zone-row active') < html.indexOf('Winds aloft'))
      assert.ok(html.includes('Activity unknown'))
      pass++
    }
    console.log(cycle, data === wx ? 'captured' : 'static', pass, 'of', zones.length, 'selected first')
  }
}
