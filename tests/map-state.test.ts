import test from 'node:test'
import assert from 'node:assert/strict'
import { chartState, tacAirports, layerDefaults, layersFor } from '../app/chartState'
import { tileHealth } from '../app/ChartTiles'
import { sectional } from '../app/SectionalOverview'

test('MP03: empty successful transparent imagery, network failures, partial coverage and fallback are distinct', () => {
  assert.equal(tileHealth(10, 4, 2, 1), 'loading')
  assert.equal(tileHealth(10, 0, 10, 0), 'outside')
  assert.equal(tileHealth(10, 0, 3, 7), 'error')
  assert.equal(tileHealth(10, 9, 1, 0), 'partial')
  assert.equal(tileHealth(10, 10, 0, 0), 'ok')
  assert.equal(chartState('terminal', 10).shown, 'terminal')
  assert.equal(chartState('terminal', 10, { primary: 'outside', fallback: 'ok' }).shown, 'sectional')
  assert.match(chartState('terminal', 10, { primary: 'error', fallback: 'ok' }).reason, /request failed/)
  assert.equal(chartState('terminal', 10, { primary: 'outside', fallback: 'error' }).shown, 'aero')
  assert.equal(new Set(tacAirports).size, tacAirports.length)
})
test('MP04/05: selection remains intact on nationwide fit, layer configurations restore and alerts stay active', () => {
  for (const chart of ['sectional', 'terminal', 'low', 'high'] as const) {
    assert.equal(chartState(chart, 3).selected, chart)
    assert.equal(chartState(chart, 3).shown, ['terminal', 'sectional'].includes(chart) ? 'sectional' : 'aero')
    assert.equal(chartState(chart, 10).shown, chart)
  }
  const aero = layerDefaults('aero'),
    low = { ...layerDefaults('low'), nav: true, labels: true }
  const saved = { aero, low }
  const next = layersFor('low', saved, { ...aero, radar: true, tfr: true })
  assert.equal(next.nav, true)
  assert.equal(next.b, false)
  assert.equal(next.radar, true)
  assert.equal(layersFor('aero', saved, next).b, true)
  assert.equal(layersFor('aero', saved, next).nav, false)
})
test('DA05: transitions between dated mosaics, online imagery and missing tiles never inherit the wrong edition', () => {
  const now = Date.parse(sectional.effective + 'T12:00Z')
  assert.match(chartState('sectional', 4, undefined, now).edition, new RegExp(sectional.effective))
  assert.match(chartState('sectional', 4, undefined, Date.parse(sectional.next + 'T09:01Z')).edition, /Expired/)
  assert.match(chartState('sectional', 10, undefined, now).edition, /unknown/)
  assert.match(
    chartState('sectional', 8, { primary: 'error', fallback: 'ok' }, now).edition,
    new RegExp(sectional.effective),
  )
})
test('UI04: light panel and weather text remain above 4.5:1', () => {
  const lum = (s: string) =>
    s
      .match(/../g)!
      .map((n) => parseInt(n, 16) / 255)
      .map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4))
      .reduce((v, n, i) => v + n * [0.2126, 0.7152, 0.0722][i], 0)
  for (const [a, b] of [
    ...['146ea4', '0b547e', '12663e', '165ed3', 'c02639', 'ac209e', '586978'].map((c) => [c, 'ffffff']),
    ['09653e', 'd9f5e8'],
    ['155ebb', 'deedff'],
    ['b41b30', 'ffe0e4'],
    ['9a1b8c', 'fce0fb'],
    ['526478', 'e9edf1'],
    ['506273', 'e0e6ec'],
  ]) {
    assert.ok((lum(b) + 0.05) / (lum(a) + 0.05) >= 4.5, a + ' on ' + b)
  }
})

import { cycleState, drifted } from '../app/validity'
import { cycleStart, cycleEnd } from '../app/core'
test('DA04: clock jump, early, upcoming transition, exact expiry and no remaining package', () => {
  assert.equal(cycleState(cycleStart - 1).early, true)
  assert.equal(cycleState(cycleStart).expired, false)
  assert.ok(cycleState(cycleEnd - 1).soon)
  assert.ok(cycleState(cycleEnd).expired)
  assert.equal(cycleState(Date.parse('2027-02-01T00:00Z')).canSwitch, false)
  assert.equal(drifted(115000, 100000, 15000), false)
  assert.ok(drifted(1800000, 100000, 15000))
  assert.ok(drifted(10000, 100000, 15000))
})

import { tileResponse } from '../app/ChartTiles'
test('MP03: the same KSLN area returns a transparent z10 cell and missing z11/12 cells. Neither is a server outage', () => {
  assert.equal(tileResponse(404), 'outside')
  assert.equal(tileResponse(204), 'outside')
  assert.equal(tileResponse(403), 'error')
  assert.equal(tileResponse(503), 'error')
  assert.equal(tileResponse(200), 'image')
})

import { describeLayers, keepAdvisories } from '../app/displayLayers'
import { initialPrefs, validPrefs } from '../app/library'
test('DA05/MP03: regional tiles can be mixed, missing or have no local fallback', () => {
  const now = Date.parse(sectional.effective + 'T14:00Z')
  const mixed = chartState('sectional', 8, { primary: 'partial', fallback: 'ok' }, now)
  assert.ok(mixed.mixed)
  assert.match(mixed.edition, /Online .*unknown/)
  assert.match(mixed.edition, new RegExp(sectional.effective))
  const blank = chartState('sectional', 8, { primary: 'error', fallback: 'outside' }, now)
  assert.equal(blank.shown, 'aero')
  assert.ok(!blank.local && !blank.mixed)
  assert.doesNotMatch(blank.edition, new RegExp(sectional.effective))
  assert.equal(chartState('sectional', 8, { primary: 'partial', fallback: 'outside' }, now).mixed, false)
  assert.match(
    chartState('terminal', 8, { primary: 'outside', fallback: 'ok' }, now).edition,
    new RegExp(sectional.effective),
  )
  assert.equal(chartState('terminal', 10, { primary: 'outside', fallback: 'partial' }, now).shown, 'sectional')
  assert.match(
    chartState('terminal', 10, { primary: 'outside', fallback: 'partial' }, now).reason,
    /Partial Sectional/,
  )
  assert.equal(chartState('terminal', 10, { primary: 'error', fallback: 'outside' }, now).shown, 'aero')
})
test('MP05: density choices round-trip, preset restores preserve notices, scale limits are explicit', () => {
  const before = { ...layerDefaults('aero'), airmet: true, pirep: true, sigmet: true, tfr: true }
  const restored = keepAdvisories(before, {
    ...layerDefaults('sectional'),
    tfr: false,
    nav: true,
    lowways: true,
    private: true,
  })
  assert.ok(restored.pirep && restored.tfr && restored.airmet && restored.sigmet && restored.nav)
  const v = describeLayers(restored, 'sectional', 4.75)
  assert.ok(v.enabled.includes('TFRs') && v.scaled.includes('Navaids') && v.scaled.includes('Low airways'))
  const small = describeLayers(restored, 'aero', 8.75, 'Sparse')
  const large = describeLayers(restored, 'aero', 8.75, 'Detailed')
  assert.ok(small.scaled.includes('Private') && large.enabled.includes('Private'))
  assert.ok(describeLayers({ ...restored, airports: false }, 'aero', 9).inactive.includes('Private'))
  assert.ok(validPrefs({ ...initialPrefs, presets: [{ name: 'Test', layers: restored, density: 'Detailed' }] }))
  assert.ok(!validPrefs({ ...initialPrefs, density: 'not a choice' }))
  assert.ok(!validPrefs({ ...initialPrefs, presets: [{ name: 'Test', layers: restored, density: 999999 }] }))
})

import { draftStore, flightDraftKey } from '../app/validity'
test('DA02/04: detect blocked, silent and incomplete session writes ahead of a cycle reload', () => {
  let blocked = false,
    full = true,
    raw: string | null = 'KPAO'
  const disk = {
    getItem: () => raw,
    setItem: (k: string, v: string) => {
      assert.equal(k, flightDraftKey)
      if (!full) raw = v
    },
    removeItem: () => {
      if (!full) raw = null
    },
  }
  const open = () => {
    if (blocked) throw Error('blocked')
    return disk
  }
  const state = draftStore(open)
  assert.equal(state.read(), 'KPAO')
  assert.equal(state.write('KPAO KHAF'), false)
  assert.equal(state.unsaved(), true)
  assert.equal(state.read(), 'KPAO KHAF')
  assert.equal(raw, 'KPAO')
  blocked = true
  assert.equal(state.write('KPAO KHAF KMRY'), false)
  assert.equal(state.read(), 'KPAO KHAF KMRY')
  full = false
  blocked = false
  assert.equal(state.write(state.read()), true)
  assert.equal(state.unsaved(), false)
  assert.equal(draftStore(open).read(), 'KPAO KHAF KMRY')
  full = true
  assert.equal(state.write(''), false)
  assert.equal(state.read(), '')
  full = false
  assert.equal(state.write(''), true)
  assert.equal(draftStore(open).read(), '')
})
