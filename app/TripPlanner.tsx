import { useMemo, useState } from 'react'
import type { Model } from './model'
import { fuelNames, duration, cycle, type Airport } from './core'
import { useFields } from './FieldTools'
import { clockText, rangeText } from './units'
import { utcValue, profileName, activeUnits } from './performance'
import { copyPlan } from './library'
import { tripPlan, optionsForTrip, tripFields, validTrip, type TripInputs } from './trip'
const groundFields = {
  from: 'To departure',
  to: 'From arrival',
  waiting: 'Preflight wait',
  stop: 'Wait at stop',
  limit: 'Max per leg',
  runway: 'Min runway · ft',
}
export default function TripPlanner({ m }: { m: Model }) {
  const r = m.route,
    first = r.pts[0],
    last = r.pts.at(-1)!
  const [form, change] = useState<Record<string, string>>({ fuel: 'Any', runway: '0' })
  const [aID, start] = useState(''),
    [bID, end] = useState('')
  const [submitted, compare] = useState('')
  const [saved, record] = useState<string[]>([])
  const { info, error, retry } = useFields(true)
  const num = (k: string) => (/^\d{1,5}$/.test(form[k]) ? +form[k] : NaN)
  const v: TripInputs = {
    from: num('from'),
    to: num('to'),
    waiting: num('waiting'),
    stop: num('stop'),
    limit: num('limit'),
    runway: num('runway'),
    target: utcValue(form.target || '') ?? NaN,
    fuel: form.fuel as TripInputs['fuel'],
  }
  const fields = useMemo(
    () => [first, last].map((p) => (p ? tripFields(m.cat.airports, p, v.runway) : [])),
    [m.cat, first, last, v.runway],
  )
  const [from, to] = fields
  const a = from.find((item) => item.a.id === aID)?.a || from[0]?.a,
    b = to.find((item) => item.a.id === bID)?.a || to[0]?.a
  const valid = a && b && a !== b && validTrip(v) && (v.fuel === 'Any' || !!info)
  const key = JSON.stringify([first, last, a?.id, b?.id, r.profile, r.speed, r.burn, r.alt, v])
  const active = valid && submitted === key
  const choices = useMemo(
    () => (active ? optionsForTrip(a, b, m.cat.airports, info, r, v) : []),
    [active, key, m.cat, info],
  )
  const u = activeUnits(r)
  function update(k: string, value: string) {
    change({ ...form, [k]: value })
    compare('')
  }
  function minutes(k: keyof typeof groundFields) {
    return (
      <label>
        {groundFields[k]}
        <input
          name={k}
          aria-label={groundFields[k]}
          className="field"
          placeholder={k === 'runway' ? 'Feet' : 'Minutes'}
          inputMode="numeric"
          maxLength={5}
          value={form[k] || ''}
          onChange={(e) => update(k, e.target.value)}
        />
      </label>
    )
  }
  function selector(
    list: typeof from,
    airport: Airport | undefined,
    choose: (s: string) => void,
    label: string,
  ) {
    return (
      <label className="pair-label">
        {label}
        <select
          value={airport?.id || ''}
          onChange={(e) => {
            choose(e.target.value)
            compare('')
          }}
        >
          {!list.length && <option value="">No nearby field</option>}
          {list.map(({ a, d }) => (
            <option value={a.id} key={a.id}>
              {a.id} · {d.toFixed(1)} NM · {a.rwy} ft
            </option>
          ))}
        </select>
      </label>
    )
  }
  if (r.pts.length < 2) return <p className="muted">Choose two points in Route to compare trips.</p>
  return (
    <section className="trip-study">
      <p>
        {first.id} → {last.id} · {profileName(r)}
      </p>
      <p className="muted">
        Uses only the first and last points as ground locations. Up to six public airports within 50 NM of each.
        Distances are direct, not driving routes.
      </p>
      {!r.profile && (
        <p className="warn-inline">
          Simple mode · {r.speed} kt and {r.burn} gph. Select a model under Aircraft for phase estimates.
        </p>
      )}
      <label className="time-field">
        Arrive at final location · UTC
        <input
          className="field"
          type="datetime-local"
          aria-label="Trip arrival UTC"
          step={60}
          value={form.target || ''}
          onChange={(e) => update('target', e.target.value)}
        />
      </label>
      <p>Enter ground and wait times in minutes. Use 0 only when none is needed.</p>
      <div className="compact-fields">
        {minutes('from')}
        {minutes('to')}
      </div>
      <div className="compact-fields">
        {minutes('waiting')}
        {minutes('stop')}
      </div>
      <div className="compact-fields">
        {minutes('limit')}
        {minutes('runway')}
      </div>
      {selector(from, a, start, 'Departure')}
      {selector(to, b, end, 'Arrival')}
      <label className="pair-label">
        Stop fuel
        <select value={v.fuel} onChange={(e) => update('fuel', e.target.value)}>
          <option value="Any">Any / unknown</option>
          <option>100LL</option>
          <option>Jet A</option>
        </select>
      </label>
      {error && (
        <button className="inline-link" onClick={retry}>
          Fuel listings unavailable · retry
        </button>
      )}
      <div className="row-actions">
        <button className="primary" disabled={!valid} onClick={() => compare(key)}>
          Compare trips
        </button>
      </div>
      {!valid && (
        <p className="muted">
          {a && b && a === b
            ? 'Choose distinct airports.'
            : !from.length || !to.length
              ? 'Check the runway minimum or choose closer endpoints.'
              : 'Complete all times. Maximum per leg 1–1,440 minutes. Allowances 0–2,880 minutes. Runway 0–30,000 ft.'}
        </p>
      )}
      {active && (
        <>
          <p>
            Direct and up to five one-stop results by total time. FAA {cycle.plateCycle}. No route clearance,
            endurance, taxi fuel or reserve check.
          </p>
          <p className="warn-inline">
            Verify runway suitability, access, fuel grade, availability and hours at every stop. Missing
            services are unknown.
          </p>
          {!choices.length && (
            <p>
              No result fits the selected limits. Check leg duration, phase lengths, airport and fuel filters.
            </p>
          )}
          {choices.map((s, i) => {
            const stop = s.stop,
              used = stop && info?.[stop.id],
              price = stop && m.prices.get(stop.id)
            return (
              <section className="study-item" key={stop?.id || 'direct'}>
                <strong>
                  {stop ? 'Via ' + stop.id : 'Direct'} · {duration(s.total / 60)} total
                </strong>
                <p>
                  Leave {clockText(s.start, m.prefs.deviceTime, true)}
                  <br />
                  Arrive {clockText(v.target, m.prefs.deviceTime, true)}
                </p>
                <p>
                  {s.ground} min ground · {s.waiting} min wait · {duration(s.air / 60)} air
                </p>
                <p>
                  {rangeText(s.nm, m.prefs.metric)} · {(s.fuel * u.vol).toFixed(1)} {u.volName} en route
                </p>
                {i > 0 && <p>Time vs first result · {Math.round(s.total - choices[0].total)} min</p>}
                {stop && (
                  <p>
                    FAA fuel · {(used && fuelNames(used.fuel)) || 'Unknown'}.{' '}
                    {price?.quote && <>Local retail entry · {price.quote.grade} · check source in Field.</>}
                  </p>
                )}
                <div className="row-actions">
                  {[a, ...(stop ? [stop] : []), b].map((p) => (
                    <button className="inline-link" key={p.id} onClick={() => m.show(p, 'Field', true)}>
                      {p.id} field
                    </button>
                  ))}
                </div>
                {s.legs.map((leg) => {
                  const name = leg.plan.pts.map((p) => p.id).join(' → '),
                    id = name + leg.takeoff
                  return (
                    <div className="trip-leg" key={id}>
                      <b>
                        {name} · {duration(leg.log.hours)}
                      </b>
                      <p>
                        {clockText(leg.takeoff, m.prefs.deviceTime, true)} →{' '}
                        {clockText(leg.landing, m.prefs.deviceTime, true)}
                      </p>
                      <button
                        className="inline-link"
                        disabled={saved.includes(id)}
                        onClick={() => {
                          if (m.savePlan(copyPlan(tripPlan(leg, v.target), 'Study · ' + name))) {
                            m.notice('Saved a separate leg. Active route unchanged.')
                            record([...saved, id])
                          }
                        }}
                      >
                        {saved.includes(id) ? 'Leg saved' : 'Save separate leg'}
                      </button>
                    </div>
                  )
                })}
              </section>
            )
          })}
        </>
      )}
    </section>
  )
}
