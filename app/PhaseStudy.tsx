import { useState } from 'react'
import { Download, ArrowUpRight } from 'lucide-react'
import type { Model } from './model'
import { cycle, distance, type Waypoint } from './core'
import { activeUnits, phaseInfo, navlog, profileName } from './performance'
import { validVertical, studyEnds, type VerticalStudy } from './phaseModel'
import { phaseTable } from './navlogExport'
import { download } from './transfer'

export function PhaseSummary({
  m,
  settings,
  detail = false,
}: {
  m: Model
  settings: () => void
  detail?: boolean
}) {
  const { log, marker } = m.profileCursor
  const units = activeUnits(m.route)
  if (!log.rows.length) return null
  return (
    <section className="phase-summary">
      <div className="phase-heading">
        <button className="inline-link" title="Review aircraft and phase inputs" onClick={settings}>
          {log.markers.length ? log.model : log.warning ? 'Review fallback' : 'Set up climb & descent'}
          <ArrowUpRight size={14} />
        </button>
        {detail && (
          <button
            title="Export phase detail CSV"
            className="inline-link no-print"
            onClick={() => download('Skyfoil-study-phases.csv', phaseTable(m.route), 'text/csv')}
          >
            <Download size={14} />
            Phase CSV
          </button>
        )}
      </div>
      {!!log.markers.length && (
        <div className="phase-events">
          {log.markers.map((p) => {
            const selected = p.name === marker?.name
            return (
              <button
                key={p.name}
                type="button"
                aria-pressed={selected}
                aria-label={phaseInfo(p, units)}
                title={phaseInfo(p, units)}
                onClick={() => m.showPhase(p)}
              >
                <strong>{p.name}</strong>
                <b>{p.nm.toFixed(2)} NM</b>
                <span>
                  {(p.hours * 60).toFixed(2)} min · {(p.fuel * units.vol).toFixed(3)} {units.volName}
                </span>
                {p.time != null && (
                  <span>
                    {new Date(Math.round(p.time / 1000) * 1000).toISOString().slice(0, 19).replace('T', ' ')}Z
                  </span>
                )}
              </button>
            )
          })}
        </div>
      )}
      {!detail && log.markers.length > 0 && (
        <small>
          {log.vertical ? 'From reviewed rate inputs' : 'Fixed times · no vertical path'} ·{' '}
          {profileName(m.route)}
        </small>
      )}
      {detail && (
        <small>
          Source · {log.source} · {log.model}
          {log.markers.length ? ' · measured from start' : ''}
        </small>
      )}
    </section>
  )
}

export function RateStudy({ m }: { m: Model }) {
  const r = m.route,
    p = r.profile
  const [message, note] = useState('')
  if (!p || r.pts.length < 2) return null
  const mode = p.aircraft.modes[p.power],
    saved = p.vertical
  const ends = studyEnds(r)
  const prior = saved?.ends === ends ? saved : undefined
  function elevation(point: Waypoint) {
    const a = point.kind === 'airport' ? m.cat.indexed.get(point.id) : undefined
    if (a && distance(a, point) < 0.01) return a.elev ?? undefined
  }
  const first = r.pts[0],
    last = r.pts.at(-1)!
  const input = (
    key: Exclude<keyof VerticalStudy, 'ends' | 'source'>,
    label: string,
    min: number,
    max: number,
    seed?: number,
  ) => (
    <label>
      {label}
      <input
        className="field"
        type="number"
        step="any"
        required
        name={key}
        min={min}
        max={max}
        defaultValue={prior?.[key] ?? seed}
        placeholder="Required"
      />
    </label>
  )
  const use = (study?: VerticalStudy) => {
    const updated = {
      ...r,
      profile: { aircraft: p.aircraft, power: p.power, ...(study ? { vertical: study } : {}) },
    }
    const next = navlog(updated)
    if (study && next.warning) {
      note(next.warning + ' Plan unchanged.')
      return
    }
    if (m.changeRoute(updated, study ? 'apply rate study' : 'restore timed phases'))
      note(study ? 'Rate inputs saved with the active plan.' : 'Rate study removed.')
  }
  const current = navlog(r)
  return (
    <details className="transfer vertical-input" open={!!saved || undefined}>
      <summary>Vertical study · {saved ? current.model : 'optional rates & wind'}</summary>
      {saved && (
        <div className={current.warning ? 'warn-inline' : 'muted'}>
          {current.warning || current.assumptions}
          <button className="inline-link" onClick={() => use()}>
            Return to timed phases
          </button>
        </div>
      )}
      {!mode.climb || !mode.descent ? (
        <p className="muted">
          Add climb and descent to the active aircraft mode, including fuel flow. Apply that version first.
        </p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const values = new FormData(e.currentTarget)
            const read = (s: string) => String(values.get(s) || '').trim()
            const num = (s: string) => (read(s) ? Number(read(s)) : NaN)
            const v = {
              ends,
              startFt: num('startFt'),
              finishFt: num('finishFt'),
              climbFpm: num('climbFpm'),
              descentFpm: num('descentFpm'),
              climbTas: num('climbTas'),
              cruiseTas: num('cruiseTas'),
              descentTas: num('descentTas'),
              windFrom: num('windFrom'),
              windKt: num('windKt'),
              source: read('source'),
            }
            if (!validVertical(v)) {
              note('Check rates, elevations, TAS, wind and source.')
              return
            }
            use(v)
          }}
        >
          <p>
            Active plan · {profileName(r)} · target {r.alt.toLocaleString('en-US')} ft MSL. Verify elevations
            from directory {cycle.plateCycle} or supply both. Confirm every value.
          </p>
          <p>
            Uses phase fuel flows and constant rates. Enter TAS and one wind for all legs. Use 0 kt for calm.
            Climb and descent times and groundspeeds are recalculated.
          </p>
          <div className="number-grid">
            {input('startFt', first.id + ' · ft MSL', -1500, 30000, elevation(first))}
            {input('finishFt', last.id + ' · ft MSL', -1500, 30000, elevation(last))}
            {input('climbFpm', 'Climb · fpm', 1, 20000)}
            {input('descentFpm', 'Descent · fpm', 1, 20000)}
            {input('climbTas', 'Climb TAS · kt', 1, 1000)}
            {input('cruiseTas', 'Cruise TAS · kt', 1, 1000)}
            {input('descentTas', 'Descent TAS · kt', 1, 1000)}
            {input('windFrom', 'Wind from · °T', 0, 360)}
            {input('windKt', 'Wind speed · kt', 0, 350)}
          </div>
          <label>
            Source and wind time
            <input className="field" required name="source" defaultValue={prior?.source} maxLength={250} />
          </label>
          <button type="submit" className="secondary">
            Apply rate study
          </button>
        </form>
      )}
      {message && <p role="status">{message}</p>}
    </details>
  )
}
