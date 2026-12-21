import { PhaseSummary, RateStudy } from './PhaseStudy'
import { nameOfPoint } from './waypointEdit'
import { lazy, Suspense, useState, useEffect, useRef, type FormEvent } from 'react'
import { Download, Printer, Plus, Pencil, Trash2 } from 'lucide-react'
import {
  activeUnits,
  unitFactors,
  navlog,
  profileName,
  utcValue,
  setProfile,
  validAircraft,
  numeric,
  type Budget,
  type Aircraft,
  type Phase,
  type Power,
} from './performance'
import { type Model } from './model'
import { cycle, deg, duration, zTime, type Route } from './core'
import { studyTable } from './navlogExport'
import { download } from './transfer'
import { clockText, rangeText, heightText, speedText, kmPerNm } from './units'
import { IconButton } from './ui'

const TripPlanner = lazy(() => import('./TripPlanner'))
const fmt = (v: number | undefined, f = 1) => (v == null ? 'Unknown' : (v * f).toFixed(1))
const pretty = (n: number | undefined, f = 1) => (n == null ? '' : String(Number((n * f).toFixed(5))))
export function Summary({ r, metric, warning = true }: { r: Route; metric?: boolean; warning?: boolean }) {
  const log = navlog(r),
    u = activeUnits(r)
  return (
    <>
      <div className="summary">
        <div>
          <span>Distance</span>
          <b>
            {(log.nm * (metric ? kmPerNm : 1)).toLocaleString('en-US', {
              minimumFractionDigits: 1,
              maximumFractionDigits: 1,
            })}{' '}
            <small>{metric ? 'km' : 'NM'}</small>
          </b>
        </div>
        <div>
          <span>ETE</span>
          <b>{duration(log.hours)}</b>
        </div>
        <div>
          <span>Trip fuel</span>
          <b>
            {fmt(log.fuel, u.vol)} <small>{u.volName}</small>
          </b>
        </div>
      </div>
      {warning && log.warning && <p className="warn-inline">{log.warning}</p>}
    </>
  )
}
export function Departure({ m }: { m: Model }) {
  const r = m.route
  const [error, warn] = useState('')
  return (
    <label className="time-field">
      Departure · UTC
      <input
        className="field"
        type="datetime-local"
        step="60"
        aria-label="Departure UTC"
        value={r.departure || ''}
        onChange={(e) => {
          const next = e.target.value
          if (e.target.validity.badInput || (next && utcValue(next) == null)) {
            warn('Use a complete UTC date and time.')
            return
          }
          warn('')
          m.changeRoute({ ...r, departure: next || undefined, timeSource: undefined }, 'departure time')
        }}
      />
      {error && <span role="alert">{error}</span>}
    </label>
  )
}
function BudgetField({ m, k, label }: { m: Model; k: keyof Budget; label: string }) {
  const u = activeUnits(m.route),
    mass = k === 'payload',
    factor = mass ? u.mass : u.vol
  const value = m.route.budget?.[k]
  const [raw, set] = useState(pretty(value, factor))
  useEffect(() => set(pretty(value, factor)), [value, factor])
  const invalid = !!raw.trim() && (!numeric(raw) || +raw / factor > 1e7)
  function commit() {
    if (invalid || raw === pretty(value, factor)) return
    const budget = { ...m.route.budget }
    if (raw.trim()) budget[k] = +raw / factor
    else delete budget[k]
    m.changeRoute({ ...m.route, budget }, label.toLowerCase())
  }
  return (
    <label>
      {label} · {mass ? u.massName : u.volName}
      <input
        type="text"
        className="field"
        inputMode="decimal"
        aria-label={label}
        placeholder="Unknown"
        value={raw}
        aria-invalid={invalid}
        onChange={(e) => set(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            e.stopPropagation()
            set(pretty(value, factor))
          }
        }}
      />
      {invalid && (
        <em className="warn-inline" role="alert">
          Use a nonnegative amount. Last value retained.
        </em>
      )}
    </label>
  )
}
export function BudgetPanel({ m }: { m: Model }) {
  const r = m.route,
    u = activeUnits(r),
    a = r.profile?.aircraft
  const { budget: b, fuel } = navlog(r)
  const amount = (v?: number, mass = false) =>
    v == null ? 'Unknown' : mass ? fmt(v, u.mass) + ' ' + u.massName : fmt(v, u.vol) + ' ' + u.volName
  const rows = [
    ['Usable capacity', amount(a?.capacity)],
    ['After taxi', amount(b.off)],
    ['Trip fuel', amount(fuel)],
    ['Arrival fuel', amount(b.arrival)],
    ['Total with allowances', amount(b.required)],
    ['Margin after allowances', amount(b.margin)],
    ['Takeoff mass', amount(b.weight, true)],
    ['Entered limit', amount(a?.grossLb, true)],
    ['Mass margin', amount(b.massMargin, true)],
  ]
  return (
    <section className="budget">
      <div className="mini-title">Fuel &amp; loading</div>
      <div className="number-grid">
        <BudgetField m={m} k="start" label="Start fuel" />
        <BudgetField m={m} k="taxi" label="Taxi" />
        <BudgetField m={m} k="alternate" label="Alternate" />
        <BudgetField m={m} k="reserve" label="Reserve" />
        <BudgetField m={m} k="payload" label="Payload" />
      </div>
      <p className="muted">
        Enter zero explicitly if applicable. Blank means unknown. Payload includes people and bags.
      </p>
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {b.warnings.map((w) => (
        <p key={w} className="warn-inline" role="alert">
          {w}
        </p>
      ))}
      <p className="muted">
        {a ? 'Input source · ' + a.source : 'Choose an aircraft for fuel capacity and mass inputs.'} No center
        of gravity or aircraft limits are inferred.
      </p>
    </section>
  )
}
export function Navlog({ m, settings }: { m: Model; settings: () => void }) {
  const r = m.route,
    log = navlog(r),
    u = activeUnits(r)
  const probe = m.profileCursor
  const cursor = (probe.open || probe.selected) && probe.active
  function locate(i: number) {
    probe.move(log.rows.slice(0, i + 1).reduce((n, row) => n + row.nm, 0))
    if (probe.open) m.go(log.rows[i].to, 10)
    else m.fit([log.rows[i].to], true, 10)
  }
  const [trip, begin] = useState(false)
  const [note, change] = useState(r.note || '')
  useEffect(() => {
    change(r.note || '')
  }, [r.note])
  function commit() {
    if (note !== (r.note || '')) m.changeRoute({ ...r, note }, 'plan note')
  }
  return (
    <>
      <div className="navlog-actions">
        <Departure m={m} />
        <IconButton
          title="Export navlog CSV"
          icon={Download}
          disabled={!log.rows.length}
          click={() => download('Skyfoil-study-navlog.csv', studyTable(r, m.prefs), 'text/csv')}
        />
        <IconButton
          title="Print navlog"
          icon={Printer}
          disabled={!log.rows.length}
          click={() => window.print()}
        />
      </div>
      <div className="log-print">
        <h2 className="print-only">Skyfoil · Study navlog · Not for navigation</h2>
        <p className="log-source">
          {profileName(r)} · {heightText(r.alt, m.prefs.metric, 'MSL')} · {r.sourceCycle || cycle.plateCycle}
        </p>
        <p className="log-source">
          {log.departure != null
            ? clockText(log.departure, m.prefs.deviceTime) +
              ' → ' +
              clockText(log.eta, m.prefs.deviceTime, true)
            : 'Enter departure UTC for arrival times.'}
        </p>
        <Summary r={r} metric={m.prefs.metric} />
        <PhaseSummary m={m} settings={settings} detail />
        <p className="muted">
          {log.assumptions} Initial courses are true.{' '}
          {log.vertical ? 'Wind is held constant.' : 'No automatic wind correction.'} Times are rounded for
          display only.
        </p>
        {!!log.rows.length && (
          <div className="log-cursor no-print">
            <button className="inline-link" onClick={() => m.toggleProfile(!probe.open)}>
              {probe.open ? 'Close profile' : 'Route profile'}
            </button>
            {cursor ? (
              <span>
                Leg {cursor.leg + 1} · {probe.marker?.name || 'Cursor'} {probe.nm.toFixed(2)} NM ·{' '}
                {(cursor.hours * 60).toFixed(2)} min · {(cursor.fuel * u.vol).toFixed(3)} {u.volName}
                {cursor.time != null &&
                  ' · ' +
                    new Date(Math.round(cursor.time / 1000) * 1000)
                      .toISOString()
                      .slice(0, 19)
                      .replace('T', ' ') +
                    'Z'}
              </span>
            ) : (
              <span>Select a leg to inspect its endpoint.</span>
            )}
          </div>
        )}
        <div className="log-rows">
          {!log.rows.length && (
            <p className="empty">Add a departure and destination in Route to build the navlog.</p>
          )}
          {log.rows.map((row, i) => (
            <section key={i} className={'log-leg' + (cursor && cursor.leg === i ? ' inspecting' : '')}>
              <button
                onClick={() => locate(i)}
                className="log-title"
                aria-pressed={!!cursor && cursor.leg === i}
                title="Locate leg endpoint"
              >
                <b>
                  #{i + 1} {nameOfPoint(row.from, i)} → #{i + 2} {nameOfPoint(row.to, i + 1)}
                </b>
                <span>
                  {rangeText(row.nm)}
                  {m.prefs.metric && <small>{rangeText(row.nm, true)}</small>}
                </span>
              </button>
              <div className="log-cells">
                <div>
                  <small>Course</small>
                  {row.course != null ? deg(row.course) + 'T' : 'Undefined'}
                </div>
                <div>
                  <small>GS</small>
                  {speedText(row.speed, m.prefs.metric)}
                </div>
                <div>
                  <small>ETE</small>
                  {duration(row.hours)}
                </div>
                <div>
                  <small>Elapsed</small>
                  {duration(row.elapsed)}
                </div>
                <div>
                  <small>Leg · {u.volName}</small>
                  {fmt(row.fuel, u.vol)}
                </div>
                <div>
                  <small>Used · {u.volName}</small>
                  {fmt(row.used, u.vol)}
                </div>
                <div className={row.remaining != null && row.remaining < 0 ? 'warn-inline' : ''}>
                  <small>Left · {u.volName}</small>
                  {fmt(row.remaining, u.vol)}
                </div>
              </div>
              <div className="log-eta">ETA · {clockText(row.eta, m.prefs.deviceTime, true)}</div>
              {r.profile &&
                row.phases.map((s) => (
                  <p key={s.phase} className="muted">
                    {s.phase} · {rangeText(s.nm, m.prefs.metric)} · {speedText(s.speed, m.prefs.metric)} ·{' '}
                    {fmt(s.burn, u.vol)} {u.flow} · {(s.hrs * 60).toFixed(2)} min ·{' '}
                    {(s.fuel * u.vol).toFixed(3)} {u.volName}
                  </p>
                ))}
            </section>
          ))}
        </div>
        <BudgetPanel m={m} />
        <details
          className="transfer no-print"
          onToggle={(e) => {
            if (e.currentTarget.open) begin(true)
          }}
        >
          <summary>Trip planner · arrival &amp; stops</summary>
          {trip && (
            <Suspense fallback={<p>Opening trip planner…</p>}>
              <TripPlanner m={m} />
            </Suspense>
          )}
        </details>
        <label className="note-editor">
          Plan notes
          <textarea
            className="field"
            rows={3}
            maxLength={10000}
            aria-label="Plan notes"
            value={note}
            onChange={(e) => change(e.target.value)}
            onBlur={commit}
          />
        </label>
        <p className="print-only">{note}</p>
      </div>
    </>
  )
}

function ProfileEditor({ m, base, done }: { m: Model; base?: Aircraft; done: (a?: Aircraft) => void }) {
  const [units, setUnit] = useState<Aircraft['units']>(base?.units || 'US')
  const [modes, set] = useState<(Power & { key: string })[]>(() =>
    (base?.modes || [{ name: 'Cruise', speed: m.route.speed, burn: m.route.burn }]).map((p) => ({
      ...p,
      key: crypto.randomUUID(),
    })),
  )
  const [error, alert] = useState('')
  const form = useRef<HTMLFormElement>(null)
  const u = unitFactors(units)
  const field = (k: string, label: string, v?: number, factor = 1, req = false) => (
    <label>
      {label}
      <input
        type="number"
        step="any"
        min="0"
        max={1e7 * factor}
        required={req}
        name={k}
        className="field"
        placeholder={req ? 'Required' : 'Unknown'}
        defaultValue={pretty(v, factor)}
        data-scale={factor}
      />
    </label>
  )
  function convert(next: Aircraft['units']) {
    const v = unitFactors(next)
    for (const input of form.current!.querySelectorAll<HTMLInputElement>('input[data-scale]')) {
      if (!input.value) continue
      const key = input.name
      const f =
        key === 'density'
          ? v.mass / v.vol
          : key === 'emptyLb' || key === 'grossLb'
            ? v.mass
            : key === 'capacity' || key.endsWith('burn')
              ? v.vol
              : 1
      input.value = pretty(+input.value / Number(input.dataset.scale), f)
    }
    setUnit(next)
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const text = (k: string) => String(data.get(k) || '').trim()
    const num = (k: string, f = 1) => (text(k) === '' ? undefined : Number(text(k)) / f)
    function phase(k: string): Phase | undefined {
      const speed = num(k + 'speed'),
        burn = num(k + 'burn', u.vol),
        minutes = num(k + 'minutes')
      if ([speed, burn, minutes].every((v) => v == null)) return
      return { speed: speed!, burn: burn!, minutes: minutes! }
    }
    const a: Aircraft = {
      name: text('name'),
      key: base?.key || crypto.randomUUID(),
      ts: Date.now(),
      units,
      source: text('source'),
      capacity: num('capacity', u.vol),
      emptyLb: num('emptyLb', u.mass),
      grossLb: num('grossLb', u.mass),
      density: num('density', u.mass / u.vol),
      modes: modes.map(({ key: k }) => ({
        name: text(k + 'name'),
        speed: num(k + 'speed')!,
        burn: num(k + 'burn', u.vol)!,
        climb: phase(k + 'climb'),
        descent: phase(k + 'descent'),
      })),
    }
    if (!validAircraft(a)) {
      alert(
        'Check mode names, positive speeds (1–1,000 kt), burn (0.1–9,999 gph) and mass limits. Each phase needs all three values or none.',
      )
      return
    }
    if (m.library.put('aircraft/' + a.key, a)) m.notice('Aircraft profile saved')
    done(a)
  }
  return (
    <form ref={form} onSubmit={save} className="aircraft-form">
      <h3>{base ? 'Edit aircraft' : 'New aircraft'}</h3>
      <p className="muted">
        Study inputs only. Use measured or documented values. Saving creates a new version and preserves plan
        snapshots.
      </p>
      <label>
        Aircraft name
        <input className="field" name="name" required maxLength={80} defaultValue={base?.name} />
      </label>
      <label>
        Data source
        <input
          className="field"
          name="source"
          required
          maxLength={250}
          defaultValue={base?.source || 'Personal estimate'}
        />
      </label>
      <label className="pair-label">
        Units
        <select value={units} onChange={(e) => convert(e.target.value as Aircraft['units'])}>
          <option value="US">US gal · lb</option>
          <option value="Metric">Liters · kg</option>
        </select>
      </label>
      <div className="number-grid">
        {field('capacity', 'Usable fuel · ' + u.volName, base?.capacity, u.vol)}
        {field('density', 'Fuel density · ' + u.massName + '/' + u.volName, base?.density, u.mass / u.vol)}
        {field('emptyLb', 'Empty · ' + u.massName, base?.emptyLb, u.mass)}
        {field('grossLb', 'Takeoff limit · ' + u.massName, base?.grossLb, u.mass)}
      </div>
      {modes.map((p, i) => (
        <fieldset key={p.key}>
          <legend>Mode {i + 1}</legend>
          <label>
            Mode name
            <input className="field" required name={p.key + 'name'} defaultValue={p.name} maxLength={64} />
          </label>
          <div className="number-grid">
            {field(p.key + 'speed', 'Cruise GS · kt', p.speed, 1, true)}
            {field(p.key + 'burn', 'Burn · ' + u.flow, p.burn, u.vol, true)}
          </div>
          {(['climb', 'descent'] as const).map((k) => (
            <div key={k}>
              <p className="muted">{k === 'climb' ? 'Climb' : 'Descent'} · optional</p>
              <div className="number-grid three">
                {field(p.key + k + 'minutes', 'Minutes', p[k]?.minutes)}
                {field(p.key + k + 'speed', 'GS · kt', p[k]?.speed)}
                {field(p.key + k + 'burn', u.flow, p[k]?.burn, u.vol)}
              </div>
            </div>
          ))}
          {modes.length > 1 && (
            <button className="inline-link" type="button" onClick={() => set(modes.filter((x) => x !== p))}>
              Remove mode
            </button>
          )}
        </fieldset>
      ))}
      {modes.length < 8 && (
        <button
          type="button"
          className="inline-link"
          onClick={() =>
            set([
              ...modes,
              {
                key: crypto.randomUUID(),
                name: 'Mode ' + (modes.length + 1),
                speed: m.route.speed,
                burn: m.route.burn,
              },
            ])
          }
        >
          <Plus size={14} />
          Add mode
        </button>
      )}
      {error && (
        <p className="warn-inline" role="alert">
          {error}
        </p>
      )}
      <div className="row-actions">
        <button className="primary">Save aircraft</button>
        <button type="button" className="secondary" onClick={() => done()}>
          Cancel
        </button>
      </div>
    </form>
  )
}
export function AircraftPanel({ m }: { m: Model }) {
  const r = m.route
  const profiles = m.library.all<Aircraft>('aircraft/')
  const [key, pick] = useState(r.profile?.aircraft.key || ''),
    [power, change] = useState(r.profile?.power || 0)
  const [editing, editor] = useState<Aircraft | null | undefined>(undefined),
    [remove, confirm] = useState('')
  const selected = profiles.find((a) => a.key === key)
  const mode = selected?.modes[power] ? power : 0,
    next = setProfile(r, selected, mode)
  const before = navlog(r),
    after = navlog(next)
  if (editing !== undefined)
    return (
      <ProfileEditor
        m={m}
        base={editing || undefined}
        done={(a) => {
          editor(undefined)
          if (a) {
            pick(a.key)
            change(0)
          }
        }}
      />
    )
  return (
    <div className="aircraft-form">
      <h3>Active · {profileName(r)}</h3>
      <p className="muted">
        {r.profile
          ? 'Snapshot ' + zTime(r.profile.aircraft.ts, true) + ' · ' + r.profile.aircraft.source
          : 'Simple mode uses the constant groundspeed and fuel burn in Route.'}
      </p>
      <RateStudy key={JSON.stringify([r.profile?.aircraft.ts, r.profile?.power, m.profileCursor.path])} m={m} />
      <label className="pair-label">
        Aircraft
        <select
          value={selected?.key || ''}
          onChange={(e) => {
            pick(e.target.value)
            change(0)
            confirm('')
          }}
        >
          <option value="">Simple mode</option>
          {profiles.map((a) => (
            <option key={a.key} value={a.key}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      {selected && (
        <label className="pair-label">
          Mode
          <select value={mode} onChange={(e) => change(+e.target.value)}>
            {selected.modes.map((v, i) => (
              <option key={i} value={i}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <section className="compare">
        <b>Preview · {profileName(next)}</b>
        <p>
          {r.speed} → {next.speed} kt · {r.burn.toFixed(1)} → {next.burn.toFixed(1)} gph
        </p>
        <p>
          {duration(before.hours)} → {duration(after.hours)} · {fmt(before.fuel)} → {fmt(after.fuel)} gal
        </p>
        {selected && (
          <small>
            {selected.source} · version {zTime(selected.ts, true)}
          </small>
        )}
        {r.profile?.vertical && !next.profile?.vertical && (
          <p className="warn-inline">Applying this version clears the active rate study.</p>
        )}
        {after.warning && <p className="warn-inline">{after.warning}</p>}
        <button
          className="primary"
          onClick={() => {
            if (m.changeRoute(next, 'aircraft profile')) m.notice('Applied ' + profileName(next))
          }}
        >
          Apply to plan
        </button>
      </section>
      <div className="row-actions">
        <button className="secondary" onClick={() => editor(null)}>
          <Plus size={16} />
          New aircraft
        </button>
        {selected && (
          <>
            <IconButton icon={Pencil} title="Edit aircraft" click={() => editor(selected)} />
            <IconButton icon={Trash2} title="Remove aircraft" click={() => confirm(selected.key)} />
          </>
        )}
      </div>
      {selected && remove === selected.key && (
        <div className="confirm">
          <span>Delete profile? Plan snapshots stay intact.</span>
          <button
            onClick={() => {
              m.library.put('aircraft/' + remove, null)
              pick('')
              confirm('')
            }}
          >
            Delete
          </button>
          <button onClick={() => confirm('')}>Cancel</button>
        </div>
      )}
      <p className="muted">
        Select a profile and apply it to change this plan. Existing trips keep the version and input units they
        used.
      </p>
      <BudgetPanel m={m} />
    </div>
  )
}
