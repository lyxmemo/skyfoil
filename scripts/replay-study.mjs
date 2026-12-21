// Usage: node --import tsx scripts/replay-study.mjs /path/to/logs [/path/to/other/logs]
// Read-only. Use the original response bodies and their X-Fetched-At headers.
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { unpack, toWay, distance } from '../app/core.ts'
import { emptyWx, readers, obs } from '../app/weather.ts'
import { currentWeather } from '../app/freshness.ts'
import { study } from '../app/flights.ts'
const airportFile = new URL('../public/aero/2612/airports.bin', import.meta.url)
const airports = JSON.parse(unpack(readFileSync(airportFile))).filter((a) => a.kind === 'A' && a.pub)
const at = (id) => airports.find((a) => a.id === id)
assert(process.argv[2], 'Pass one or more directories of captured .bin and .headers files.')
for (const dir of process.argv.slice(2)) {
  const rawWx = emptyWx(),
    status = {}
  for (const key of ['metar', 'taf', 'pirep', 'tfr', 'notices', 'airmet', 'sigmet']) {
    const path = join(dir, key)
    if (!existsSync(path + '.bin')) continue
    const time = Date.parse(readFileSync(path + '.headers', 'utf8').match(/x-fetched-at: (.+)/i)[1])
    assert(Number.isFinite(time))
    status[key] = { time }
    rawWx[key] = readers[key](unpack(readFileSync(path + '.bin')))
  }
  const now = Math.max(...Object.values(status).map((s) => s.time))
  const currentWx = currentWeather(rawWx, status, now)
  // Derive expected stations from the archived observations independently.
  // If both the card and the flight lose an alias, a card-only oracle would
  // simply exclude that airport from the replay.
  assert(now - status.metar.time <= 20 * 60000)
  const reports = []
  for (const a of airports) {
    const ids = [a.id]
    if (/^[A-Z0-9]{3}$/.test(a.id)) ids.push('K' + a.id)
    const r = ids
      .map((id) => rawWx.metar[id])
      .find((report) => report && report.ms <= now && now - report.ms < 90 * 60000 && distance(a, report) < 5)
    assert.equal(obs(a, currentWx, now), r, 'Unexpected card result at ' + a.id)
    if (r) reports.push([a, r])
  }
  const direct = reports.filter(([a, r]) => a.id === r.id)
  assert(direct.length > 0)
  const counts = {
    '2026-12-20T03:23:49.057Z': [1821, 298],
    '2026-12-20T19:30:42.627Z': [1823, 292],
  }[new Date(now).toISOString()]
  if (counts) assert.deepEqual([direct.length, reports.length - direct.length], counts)
  const failures = []
  let checks = 0
  for (const [dest, report] of reports) {
    let from = at(dest.id === 'KPAE' ? 'KSEA' : 'KPAE')
    if (report.id !== dest.id) {
      let best = Infinity
      for (const [other] of direct) {
        const nm = distance(dest, other)
        if (nm >= 8 && nm < best) {
          best = nm
          from = other
        }
      }
    }
    const other = [at('KSEA'), at('KPAE'), at('KPDX')].find((a) => a.id !== dest.id && a.id !== from.id)
    for (const [area, list, alternate] of [
      ['Destination', [from, dest]],
      ['Departure', [dest, from]],
      ['En route', [from, dest, other]],
      ['Alternate', [from, other], toWay(dest)],
    ]) {
      const route = {
        pts: list.map(toWay),
        departure: '2026-12-20T21:00',
        alt: 5500,
        speed: 120,
        burn: 9,
      }
      const trip = { route, alternate, version: 'test', key: 'test', cycle: '2612', rules: 'VFR', buffer: 20 }
      const { rows } = study(trip, { currentWx, rawWx, status, now, tfrDetails: {} }, [])
      const matches = rows.filter((r) => r.key === 'metar/' + report.id && !r.missing)
      const missing = rows.some((r) => r.area === area && r.key === 'metar/' + dest.id && r.missing)
      if (
        matches.length !== 1 ||
        matches[0].area !== area ||
        matches[0].raw !== report.raw ||
        !matches[0].label.includes(report.id) ||
        missing
      )
        failures.push(dest.id + ' · ' + area)
      checks++
    }
  }
  console.log(
    new Date(now).toISOString(),
    direct.length,
    'direct',
    reports.length - direct.length,
    'aliased',
    checks,
    'role checks',
    failures.length,
    'mismatches',
  )
  assert.deepEqual(failures, [])
}
