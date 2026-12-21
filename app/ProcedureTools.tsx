import { useEffect, useMemo, useState } from 'react'
import { bundle, cycle, routeLength, type Plate, type Waypoint } from './core'
import {
  changeNote,
  codedJoin,
  codedLine,
  procedurePoints,
  procedureWarning,
  publishedPreview,
  type Stage,
  type Procedure,
  type ProcedureNote,
  type CodedIndex,
  type Published,
  type CodedGroup,
} from './procedures'
import { plateMatch, plateTerms } from './plateIndex'
import type { Model } from './model'

function useData<T>(key: string) {
  const [value, set] = useState<T>(),
    [error, warn] = useState(false),
    [tries, retry] = useState(0)
  useEffect(() => {
    let active = true
    warn(false)
    bundle<T>(key)
      .then((data) => {
        if (active) set(data)
      })
      .catch(() => {
        if (active) warn(true)
      })
    return () => {
      active = false
    }
  }, [key, tries])
  const pending = error ? (
    <button className="secondary" onClick={() => retry((n) => n + 1)}>
      Load failed · Retry
    </button>
  ) : !value ? (
    <p role="status">Loading {key}…</p>
  ) : null
  return { value, pending }
}
function Select({
  label,
  options,
  index,
  onChange,
}: {
  label: string
  options: string[]
  index: number
  onChange: (n: number) => void
}) {
  return (
    <label className="pair-label">
      {label}
      <select value={index} onChange={(e) => onChange(+e.target.value)}>
        {options.map((v, i) => (
          <option value={i} key={i}>
            {v}
          </option>
        ))}
      </select>
    </label>
  )
}
function Attach({ m, n }: { m: Model; n: ProcedureNote }) {
  const prev = m.route.procedures?.find((p) => p.stage === n.stage)
  return (
    <button
      className="secondary"
      disabled={JSON.stringify(prev) === JSON.stringify(n)}
      onClick={() => {
        if (m.changeRoute(changeNote(m.route, n), 'attach ' + n.stage)) m.notice(n.code + ' attached for study')
      }}
    >
      {prev ? 'Replace' : 'Attach'} {n.stage} reference
    </button>
  )
}
function ProcedureOptions({ m, stage, airport }: { m: Model; stage: Stage; airport: string }) {
  const { value, pending } = useData<Record<string, Procedure[]>>('procedures')
  const [i, choose] = useState(0),
    [t, select] = useState(0),
    [rw, runway] = useState(0)
  const entries = value?.[airport]?.filter((p) => p.mode === stage) ?? []
  const p = entries[i]
  if (!p)
    return (
      pending || (
        <p>
          No NASR {stage} bodies indexed for {airport}.
        </p>
      )
    )
  const trans = p.transitions[t - 1],
    sequence = procedurePoints(p, trans)
  return (
    <>
      <Select
        label={stage}
        index={i}
        options={entries.map((e) => e.code + ' · ' + e.body)}
        onChange={(v) => {
          choose(v)
          select(0)
          runway(0)
        }}
      />
      <Select label="Runway" options={p.runways} index={rw} onChange={runway} />
      <Select
        label="Transition"
        options={['Body only', ...p.transitions.map((e) => e.name + ' · ' + e.code)]}
        index={t}
        onChange={select}
      />
      <p className="muted">
        {p.type} {p.rnav === 'Y' ? '· RNAV' : ''} · NASR {cycle.plateCycle} · Record {p.date}
      </p>
      {sequence ? (
        <>
          <p className="chain">{sequence.map((q) => q[0]).join(' → ')}</p>
          <Attach
            m={m}
            n={{
              stage,
              airport,
              source: 'NASR',
              code: p.code,
              date: p.date,
              cycle: cycle.plateCycle,
              body: p.body,
              runway: p.runways[rw],
              transition: trans?.code || '',
              legs: sequence.map((x) => x.join(' ')),
            }}
          />
        </>
      ) : (
        <p role="alert">Transition is disconnected. Choose another.</p>
      )}
    </>
  )
}
function Approaches({ m, airport }: { m: Model; airport: string }) {
  const { value, pending } = useData<Record<string, Plate[]>>('plates')
  const [i, choose] = useState(0),
    [q, set] = useState('')
  const matches = (value?.[airport] || []).filter((p) => p[0] === 'IAP' && plateMatch(p, plateTerms(q)))
  const selected = matches[i]
  return (
    <>
      <input
        className="field"
        placeholder="Runway or title, e.g. 28R"
        aria-label="Filter approach charts"
        value={q}
        onChange={(e) => {
          set(e.target.value)
          choose(0)
        }}
      />
      {!selected ? (
        pending || <p>No matching approach chart.</p>
      ) : (
        <>
          <Select label="Approach" index={i} options={matches.map((p) => p[1])} onChange={choose} />
          <div className="row-actions">
            <button
              className="secondary"
              onClick={() =>
                m.openPlate({ airport, plate: selected, cycle: cycle.plateCycle, bound: false, page: 1 })
              }
            >
              View plate
            </button>
            <Attach
              m={m}
              n={{
                source: 'd-TPP',
                cycle: cycle.plateCycle,
                stage: 'Approach',
                airport,
                code: selected[1],
                date: cycle.effective,
                body: selected[2],
                transition: '',
                legs: [],
                runway: '',
              }}
            />
          </div>
          <small>Chart reference only. For coded transitions, open a local CIFP below.</small>
        </>
      )}
    </>
  )
}
function Coded({
  m,
  stage,
  airport,
  groups,
}: {
  m: Model
  stage: Stage
  airport: string
  groups: CodedGroup[]
}) {
  const [proc, pick] = useState(0),
    [segment, set] = useState(0),
    [t, trans] = useState(0)
  const index = groups.filter((g) => g.stage === stage && g.routeType !== 'A')
  const codes = Array.from(new Set(index.map((g) => g.code))).sort()
  const list = index.filter((g) => g.code === codes[proc]),
    selected = list[segment]
  if (!selected)
    return (
      <p>
        No {stage} entries in this import for {airport}.
      </p>
    )
  const choices = groups.filter((g) => g.routeType === 'A' && g.stage === stage && g.code === selected.code)
  const tr = choices[t - 1]
  const bad = tr && !codedJoin(tr, selected)
  const lines = [...(tr ? tr.legs.map(codedLine) : []), ...selected.legs.map(codedLine)]
  const runway = selected.transition.startsWith('RW')
    ? selected.transition.slice(2)
    : selected.legs.find((l) => l.type === 'PG')?.fix.slice(2) || ''
  return (
    <>
      <Select
        label="CIFP"
        options={codes}
        index={proc}
        onChange={(v) => {
          pick(v)
          set(0)
          trans(0)
        }}
      />
      <Select
        label="Segment"
        index={segment}
        options={list.map((g) => (g.transition || 'Main') + ' · type ' + g.routeType)}
        onChange={(v) => {
          set(v)
          trans(0)
        }}
      />
      {choices.length > 0 && (
        <Select
          label="Transition"
          options={['Main only', ...choices.map((g) => g.transition)]}
          index={t}
          onChange={trans}
        />
      )}
      <p>
        Runway {runway || 'not specified'} · {lines.length} coded legs · cycle {cycle.plateCycle}
      </p>
      <small>
        Sequence, path, fix, region, section and raw altitude / speed fields. Selected segment only. Other
        constraints may apply.
      </small>
      <pre className="study-legs">{lines.join('\n')}</pre>
      {bad ? (
        <p role="alert">No verified join to the main segment. Select a different transition.</p>
      ) : (
        <Attach
          m={m}
          n={{
            airport,
            stage,
            code: selected.code,
            body: 'Type ' + selected.routeType,
            source: 'CIFP',
            cycle: cycle.plateCycle,
            date: cycle.effective,
            transition: tr?.transition || selected.transition,
            runway,
            legs: lines,
          }}
        />
      )}
    </>
  )
}
function Browser({ m, start, end }: { m: Model; start: string; end: string }) {
  const [stage, pick] = useState<Stage>(start ? 'DP' : 'STAR')
  const [file, set] = useState<File>(),
    [error, warn] = useState(''),
    [index, ready] = useState<CodedIndex>()
  const airport = stage === 'DP' ? start : end
  useEffect(() => {
    if (!file) return
    const worker = new Worker(new URL('./cifp.worker.ts', import.meta.url), { type: 'module' })
    ready(undefined)
    warn('')
    worker.onmessage = (e) => {
      ready(e.data.index)
      warn(e.data.error || '')
      worker.terminate()
    }
    worker.onerror = () => {
      warn('CIFP reader unavailable. Try reopening the file.')
      worker.terminate()
    }
    worker.postMessage({ file, cycle: cycle.plateCycle, airports: [start, end] })
    return () => worker.terminate()
  }, [file, start, end])
  return (
    <>
      <div className="chips">
        {(['DP', 'STAR', 'Approach'] as const).map((x) => (
          <button
            key={x}
            disabled={!(x === 'DP' ? start : end)}
            aria-pressed={stage === x}
            className={stage === x ? 'active' : ''}
            onClick={() => pick(x)}
          >
            {x}
          </button>
        ))}
      </div>
      <b>{airport}</b>
      {stage === 'Approach' ? (
        <Approaches m={m} airport={airport} />
      ) : (
        <ProcedureOptions key={stage} m={m} stage={stage} airport={airport} />
      )}
      <details className="transfer">
        <summary>Local CIFP · {file?.name || 'Open file'}</summary>
        <small>
          Use an authorized, uncompressed FAACIFP18 from{' '}
          <a
            className="inline-link"
            href="https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/cifp/"
            target="_blank"
            rel="noreferrer"
          >
            FAA CIFP
          </a>
          . Reads these airports in memory. Only attached notes are saved.
        </small>
        <input
          className="field"
          type="file"
          aria-label="Open FAACIFP18"
          onChange={(e) => {
            const f = e.currentTarget.files?.[0]
            if (f) {
              ready(undefined)
              set(f)
            }
            e.target.value = ''
          }}
        />
        {file &&
          (error ? (
            <p role="alert">{error}</p>
          ) : index ? (
            <Coded
              key={stage + airport + file.lastModified}
              m={m}
              stage={stage}
              airport={airport}
              groups={index[airport] || []}
            />
          ) : (
            <p role="status">Reading local file…</p>
          ))}
      </details>
      <small>
        For study only. These references are separate from the route line and Navlog. No paths are guessed for
        vectors, holds or gaps.
      </small>
    </>
  )
}
function ends(pts: Waypoint[]) {
  const a = pts[0],
    b = pts.at(-1)
  return { start: a?.kind === 'airport' ? a.id : '', end: pts.length > 1 && b?.kind === 'airport' ? b.id : '' }
}
export function ProcedureTools({ m }: { m: Model }) {
  const [open, toggle] = useState(false)
  const { start, end } = ends(m.route.pts)
  const notes = m.route.procedures || []
  if (!start && !end && !notes.length) return null
  const warnings = notes.map((n) => procedureWarning(m.route, n))
  return (
    <details className="transfer" onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>
        Procedures{notes.length ? ' · ' + notes.map((n) => n.code).join(', ') : ''}
        {warnings.some(Boolean) && ' · Review'}
      </summary>
      {notes.map((n, i) => (
        <details className="study-item" key={n.stage}>
          <summary>
            {n.stage} · {n.airport} · {n.code}
          </summary>
          {warnings[i] && <p className="warn-inline">{warnings[i]}</p>}
          <p>
            {[n.source, n.cycle, n.date, n.body, n.runway && 'RW ' + n.runway, n.transition]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <pre className="study-legs">{n.legs.join('\n')}</pre>
          <button
            className="inline-link"
            onClick={() => m.changeRoute(changeNote(m.route, n, true), 'detach ' + n.stage)}
          >
            Remove reference
          </button>
        </details>
      ))}
      {open && (start || end) && <Browser key={start + '-' + end} m={m} start={start} end={end} />}
    </details>
  )
}
function Alternatives({ m, pair }: { m: Model; pair: string }) {
  const { value, pending } = useData<Record<string, Published[]>>('preferred')
  const [limit, more] = useState(6)
  const current = routeLength(m.route.pts)
  const delta = (n: number) => (n > current ? '+' : '') + (n - current).toFixed(1) + ' NM'
  const local = useMemo(() => {
    const freq = new Map<string, { points: Waypoint[]; at: number; count: number }>()
    for (const p of m.plans) {
      if (p.pts.length < 2) continue
      const { start, end } = ends(p.pts)
      if (start + '-' + end !== pair) continue
      const k = p.pts.map((x) => x.id + ':' + x.lat + ',' + x.lon).join('/')
      const prev = freq.get(k)
      if (prev) {
        prev.count++
        prev.at = Math.max(prev.at, p.ts)
      } else freq.set(k, { points: p.pts, at: p.ts, count: 1 })
    }
    return [...freq.values()].sort((a, b) => b.count - a.count || b.at - a.at)
  }, [m.plans, pair])
  const records = value?.[pair] || []
  return (
    <>
      <div className="study-item">
        <b>Current · {current.toFixed(1)} NM</b>
        <p>{m.route.pts.map((p) => p.id).join(' → ')}</p>
      </div>
      {local.map(({ points, count, at }, i) => (
        <div key={i} className="study-item">
          <b>
            Local · {count} saved {count === 1 ? 'plan' : 'plans'} · {delta(routeLength(points))}
          </b>
          <p>{points.map((p) => p.id).join(' → ')}</p>
          <small>
            Last saved {new Date(at).toISOString().slice(0, 10)} · {routeLength(points).toFixed(1)} NM
          </small>
          <button className="inline-link" onClick={() => m.activate('saved')}>
            Review saved plans
          </button>
        </div>
      ))}
      {pending || (
        <p>
          {records.length
            ? records.length.toLocaleString('en-US') +
              ' FAA route ' +
              (records.length === 1 ? 'record' : 'records') +
              ' · NASR ' +
              cycle.plateCycle
            : 'No published route indexed for this airport pair. Keep or edit the current route.'}
        </p>
      )}
      {records.slice(0, limit).map((p, i) => {
        const result = publishedPreview(m.cat, m.route, p),
          nm = p.nm ?? result.nm
        return (
          <details key={i} className="study-item">
            <summary>
              {p.kind} {p.id} · {nm != null ? nm.toFixed(1) + ' NM (' + delta(nm) + ')' : 'Distance unresolved'}
            </summary>
            <p>{p.route}</p>
            <small>
              {p.limits} · {p.date ? 'Record ' + p.date : 'Release ' + cycle.effective + ' · row date unknown'}{' '}
              · {p.nm ? 'published distance' : 'local geometry'}
            </small>
            {result.pts ? (
              <>
                <p>{result.pts.map((x) => x.id).join(' → ')}</p>
                <button
                  className="secondary"
                  onClick={() => {
                    if (
                      result.pts &&
                      m.changeRoute({ ...m.route, pts: result.pts, procedures: undefined }, 'apply ' + p.id)
                    )
                      m.fit(result.pts)
                  }}
                >
                  Replace route and clear procedures
                </button>
              </>
            ) : (
              <p className="warn-inline">{result.error}</p>
            )}
          </details>
        )
      })}
      {limit < records.length && (
        <button className="inline-link" onClick={() => more((x) => x + 10)}>
          Show more routes
        </button>
      )}
      <p className="muted">
        PFR includes preferred and TEC routes. CDR lists coded departure routes. Usage frequency is unavailable
        for published routes. No authorization or clearance is implied.
      </p>
    </>
  )
}
export function SuggestedRoutes({ m }: { m: Model }) {
  const [open, toggle] = useState(false)
  const { start, end } = ends(m.route.pts),
    pair = start + '-' + end
  if (!start || !end) return null
  return (
    <details className="transfer" onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>Compare routes · {pair}</summary>
      {open && <Alternatives key={pair} m={m} pair={pair} />}
    </details>
  )
}
