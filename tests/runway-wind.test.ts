import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { unpack, type RunEnd, type Runway } from '../app/core'
import { variableWind, windParts, wind, preciseWind, type Metar } from '../app/weather'
import { windEnvelope, windComponent, windRanking, directionalArc } from '../app/runwayWind'
const t = Date.parse('2026-12-20T19:30:00Z')
const obs = (
  dir: number | null = 360,
  speed: number | null = 4,
  gust: number | null = null,
  raw = '',
  ms = t - 90000,
) => ({ id: 'KPAE', dir, speed, gust, raw, ms }) as Metar
const runways: Runway[] = JSON.parse(unpack(readFileSync('public/aero/2612/WA.bin'))).KPAE.r
const ends = runways.flatMap((r) => r.ends)
test('R13 T21: KPAE 34L and 34R share the wind direction ranking independently of heading, length or ILS', () => {
  for (const speed of [4, 8]) {
    const rank = windRanking(ends, obs(360, speed), t)
    assert.deepEqual(rank.best.sort(), ['34L', '34R'])
    assert.deepEqual(
      rank.rows.map((row) => Math.round(row.value!.steady.head)),
      [-speed, speed, -speed, speed],
    )
    assert.equal(rank.rows[1].value?.steady.cross, 0)
    assert.ok(rank.rows[3].value!.steady.cross > 0)
  }
  assert.equal(ends.find((e) => e.id === '34R')?.hdg, 360)
  assert.equal(ends.find((e) => e.id === '34L')?.hdg, 359)
})
test('R14: compare before display rounding, 0.5 kt inclusive, true headings only', () => {
  const a = { id: 'A', hdg: 0 } as RunEnd
  const one = (head: number) => ({ id: 'B', hdg: (Math.acos(head / 10) * 180) / Math.PI }) as RunEnd
  assert.equal(windRanking([a, one(9.5)], obs(0, 10), t).best.length, 2)
  assert.equal(windRanking([a, one(9.4999)], obs(0, 10), t).best.length, 1)
  for (const w of [
    obs(null, 0),
    obs(null, 14),
    obs(360, 4, null, 'TEST VRB04KT'),
    obs(0, null),
    obs(-1, 3),
    obs(50, 0),
    obs(20, 5, null, '', t + 1),
    obs(20, 4, null, '', t - 90 * 60000),
  ]) {
    assert.equal(windRanking(ends, w, t).best.length, 0)
  }
  assert.equal(variableWind(obs(null, 5, null, 'TEST VRB05G10KT SKC')), true)
  assert.match(wind(obs(null, 2)), /unknown/)
  assert.deepEqual(windParts(obs(null, 0), 360, t), { head: 0, cross: 0 })
  assert.equal(windParts(obs(), null, t), null)
  assert.equal(preciseWind(obs(), NaN, t), null)
  assert.equal(preciseWind(obs(0, 3, null, '', t - 89 * 60000), 0, t)?.head, 3)
  assert.equal(preciseWind(obs(0, 3, null, '', t - 91 * 60000), 0, t), null)
  assert.equal(windRanking([{ ...a, hdg: null }], obs(), t).best.length, 0)
})
test('R14: left/right reversal, gust and sector across north including interior extrema', () => {
  const w = obs(230, 15, 25, 'TEST 23015G25KT')
  assert.deepEqual(windParts(w, 180, t), { head: 10, cross: 11 })
  const a = windEnvelope(w, 180, t)!
  assert.ok(Math.abs(a.peak!.head - 16.06969) < 0.0001)
  assert.ok(Math.abs(a.peak!.cross - 19.15111) < 0.0001)
  assert.match(windComponent(a.peak!.cross, 'cross'), /Right/)
  assert.match(windComponent(windEnvelope(w, 0, t)!.peak!.cross, 'cross'), /Left/)
  const v = obs(350, 10, 20, 'TEST 35010G20KT 310V050')
  assert.equal(directionalArc(v)?.width, 100)
  const b = windEnvelope(v, 360, t)!
  assert.equal(b.head[1], 20)
  assert.ok(b.cross[0] < -15.3 && b.cross[1] > 15.3)
  assert.deepEqual(windEnvelope(v, 270, t)?.cross[1], 20)
  assert.equal(directionalArc(obs(320, 5, null, 'TEST 32005KT RMK 300V030')), undefined)
  assert.ok(directionalArc(obs(320, 5, null, 'TEST 32005KT 310V999'))?.issue)
})
