import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { cycle, pointWay, type Route } from '../app/core'
import { isRoute } from '../app/library'
import {
  changeNote,
  codedJoin,
  codedLine,
  parseCifp,
  procedurePoints,
  procedureWarning,
  type Procedure,
  type ProcedureNote,
  type Published,
} from '../app/procedures'

const load = <T>(edition: string, name: string): Record<string, T[]> =>
  JSON.parse(gunzipSync(readFileSync('public/aero/' + edition + '/' + name + '.bin')).toString())
for (const edition of ['2612', '2613']) {
  test('FP09: ' + edition + ' uses only published connected bodies, runway and transition associations', () => {
    const index = load<Procedure>(edition, 'procedures')
    const p = index.KSFO.find((v) => v.code.startsWith('SSTIK'))!
    assert.deepEqual(p.runways, ['01L', '01R'])
    assert.deepEqual(
      procedurePoints(
        p,
        p.transitions.find((x) => x.code.endsWith('.NTELL')),
      )?.map((x) => x[0]),
      ['SSTIK', 'PORTE', 'UTOOB', 'NTELL'],
    )
    assert.equal(procedurePoints(p, { name: 'bad', code: 'bad', path: [['PORTE', 'RP', 'XX']] }), undefined)
    const counts = { DP: 0, STAR: 0 }
    for (const v of Object.values(index).flat()) {
      assert.ok(v.runways.length && v.path.length)
      for (const t of v.transitions) {
        assert.equal(procedurePoints(v, t)?.length, v.path.length + t.path.length - 1)
        counts[v.mode]++
      }
    }
    assert.ok(counts.DP > 1000 && counts.STAR > 1000)
  })
  test('FP10: ' + edition + ' keeps reported lengths apart from computed or missing ones', () => {
    const db = load<Published>(edition, 'preferred')
    assert.ok(db['KJFK-KLAX'].some((v) => v.kind === 'CDR' && v.nm! > 2000))
    assert.ok(db['KABE-KACY'].some((v) => v.kind === 'PFR' && v.route.includes('FJC') && !v.nm))
  })
}
test('FP09: a reference is versioned, reversible, and excluded from the flight line', () => {
  const p = { ...pointWay({ lat: 37, lon: -122 }), id: 'KSFO', kind: 'airport' as const }
  const r: Route = { pts: [p], speed: 100, burn: 5, alt: 100 }
  const note: ProcedureNote = {
    source: 'NASR',
    stage: 'DP',
    cycle: cycle.plateCycle,
    date: cycle.effective,
    code: 'X',
    body: 'A-B',
    airport: 'KSFO',
    transition: 'C',
    runway: '01L',
    legs: ['A', 'B', 'C'],
  }
  const withProc = changeNote(r, note)
  assert.equal(withProc.pts, r.pts)
  assert.equal(isRoute(withProc), true)
  assert.equal(procedureWarning(withProc, note), '')
  assert.match(procedureWarning({ ...r, pts: [] }, note), /Endpoint/)
  assert.match(procedureWarning(withProc, { ...note, cycle: '2401' }), /edition/)
  assert.equal(changeNote(withProc, note, true).procedures.length, 0)
  assert.equal(isRoute({ ...r, procedures: [note, note] }), false)
})
test('FP09: CIFP checks edition, length, direction and joins, retaining missed and vector legs', () => {
  const hdr = 'HDR01FAACIFP18'.padEnd(24) + '013200000042612'
  function line(seq: string, id: string, path: string, tr: boolean, miss = false) {
    const words = Array(132).fill(' ')
    function set(pos: number, v: string) {
      words.splice(pos, v.length, ...v)
    }
    set(0, 'SUSAP KZZZK2FI12')
    set(19, tr ? 'AALPHA' : 'I')
    set(26, seq)
    set(29, id)
    set(34, 'K2PC0')
    set(47, path)
    if (miss) set(41, 'M')
    return words.join('')
  }
  const raw = [
    hdr.padEnd(132),
    line('010', 'ALPHA', 'IF', true),
    line('020', 'BRAVO', 'TF', true),
    line('010', 'BRAVO', 'IF', false),
    line('020', '', 'VM', false, true),
  ].join('\r\n')
  const groups = parseCifp(raw, '2612', ['KZZZ']).KZZZ
  assert.equal(codedJoin(groups[0], groups[1]), true)
  assert.equal(codedJoin(groups[1], groups[0]), false)
  assert.match(codedLine(groups[1].legs[1]), /MISSED VM/)
  assert.throws(() => parseCifp(raw, '2613', ['KZZZ']), /cycle/)
  assert.throws(() => parseCifp(raw.slice(0, -3), '2612', ['KZZZ']), /Incomplete/)
  assert.throws(() => parseCifp(raw.slice(0, -134), '2612', ['KZZZ']), /count/)
  assert.deepEqual(parseCifp(raw, '2612', ['OTHER']), {})
})
