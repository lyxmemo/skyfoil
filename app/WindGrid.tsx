import { pages } from './hosting'
import { useState } from 'react'
import { activeUnits, navlog, numeric } from './performance'
import { coords, deg, distance, duration, zTime, type Coord } from './core'
import {
  cruiseSample,
  gridKey,
  gridRun,
  gridTimes,
  snapGrid,
  windVector,
  type WindLevel,
  type GridProfile,
} from './aloft'
import type { Model } from './model'
import { temperature } from './units'
import { External } from './ui'
const height = (l: WindLevel) =>
  l.height == null ? '—' : Math.round(l.height / 0.3048).toLocaleString('en-US') + ' ft'
function wind(l: WindLevel) {
  const vector = windVector(l)
  if (!vector) return '—'
  return vector.from == null ? 'Calm' : deg(vector.from) + 'T ' + vector.speed.toFixed(1) + ' kt'
}
const diff = (n: number, d = 1) => (n > 0 ? '+' : '') + n.toFixed(d)
function Comparison({ m, profile, level }: { m: Model; profile: GridProfile; level: WindLevel }) {
  const u = activeUnits(m.route)
  const options = profile.levels.filter(
    (l) => l.pressure !== level.pressure && l.height != null && windVector(l),
  )
  const [other, compare] = useState(
    options.find((l) => l.pressure < level.pressure)?.pressure || options.at(-1)?.pressure,
  )
  const [inputs, edit] = useState<Record<string, string>>({})
  const [index, choose] = useState(0)
  const legs = navlog(m.route).rows
  const leg = legs[index] || legs[0]
  const candidate = options.find((l) => l.pressure === other) || options[0]
  if (!leg || leg.course == null || !candidate || !windVector(level) || level.height == null)
    return <p className="muted">To compare levels, add a route leg and select a level with wind and height.</p>
  const entry = (p: number, key: string, label: string) => {
    const id = p + key
    return (
      <label>
        {label}
        <input
          className="field"
          aria-label={p + ' hPa ' + label}
          inputMode="decimal"
          maxLength={9}
          placeholder="Required"
          value={inputs[id] || ''}
          onChange={(e) => edit({ ...inputs, [id]: e.target.value })}
        />
      </label>
    )
  }
  const pair = [level, candidate]
  const results = pair.map((l) => {
    const a = inputs[l.pressure + 'tas'] || '',
      b = inputs[l.pressure + 'flow'] || ''
    if (!numeric(a) || !numeric(b)) return
    return cruiseSample(l, leg.course!, leg.nm, { tas: +a, flow: +b / u.vol })
  })
  const [a, b] = results
  return (
    <details className="transfer">
      <summary>Compare two levels · simple cruise</summary>
      <p className="warn-inline">
        One forecast point held constant for the initial true course. No routing, climb, descent or aircraft
        limits. The navlog stays unchanged.
      </p>
      <label className="pair-label">
        Leg
        <select value={leg === legs[index] ? index : 0} onChange={(e) => choose(+e.target.value)}>
          {legs.map((row, i) => (
            <option value={i} key={i}>
              {row.from.id} → {row.to.id} · {row.nm.toFixed(1)} NM
            </option>
          ))}
        </select>
      </label>
      <p className="subtle">
        Grid is {distance(profile, leg.from).toFixed(1)} NM from {leg.from.id} and{' '}
        {distance(profile, leg.to).toFixed(1)} NM from {leg.to.id}. Initial track {deg(leg.course)}T.
      </p>
      <label className="pair-label">
        Against
        <select value={candidate.pressure} onChange={(e) => compare(+e.target.value)}>
          {options.map((l) => (
            <option value={l.pressure} key={l.pressure}>
              {l.pressure} hPa · {height(l)}
            </option>
          ))}
        </select>
      </label>
      <p className="muted">
        Source · manual TAS and flow{m.route.profile ? ' for ' + m.route.profile.aircraft.name : ''}. No
        verified performance table connected. Enter both values from a reference for each level.
      </p>
      {pair.map((l, i) => {
        const r = results[i]
        return (
          <div className="study-item" key={l.pressure}>
            <strong>
              {l.pressure} hPa · {height(l)}
            </strong>
            <p>GFS · {wind(l)}</p>
            <div className="compact-fields">
              {entry(l.pressure, 'tas', 'TAS · kt')}
              {entry(l.pressure, 'flow', 'Flow · ' + u.flow)}
            </div>
            {r ? (
              <p>
                {r.gs.toFixed(1)} kt GS · {duration(r.hours)} · {(r.fuel * u.vol).toFixed(1)} {u.volName}
              </p>
            ) : (
              <small>Enter positive speeds and flow. No result for an infeasible wind correction.</small>
            )}
          </div>
        )
      })}
      {a && b && (
        <strong>
          Second minus first · {diff((b.hours - a.hours) * 60)} min · {diff((b.fuel - a.fuel) * u.vol)}{' '}
          {u.volName}
        </strong>
      )}
    </details>
  )
}

export default function Aloft({ m, p }: { m: Model; p: Coord }) {
  if (pages)
    return (
      <section className="wind-profile">
        <h3>Winds &amp; temperatures aloft</h3>
        <p>
          Grid sampling requires the local Skyfoil server. Open Aviation Weather Center for current products.
        </p>
        <External href="https://aviationweather.gov/gfa/">Open NOAA Graphical Forecasts</External>
      </section>
    )
  return <LocalAloft m={m} p={p} />
}
function LocalAloft({ m, p }: { m: Model; p: Coord }) {
  const times = gridTimes(m.now)
  const [time, setTime] = useState(times[0]),
    [pressure, select] = useState(850)
  const [data, sample] = useState<GridProfile>()
  const [error, fail] = useState(''),
    [busy, wait] = useState(false)
  const query = { ...snapGrid(p), time: times.includes(time) ? time : times[0], run: gridRun(m.now) }
  const q = gridKey(query)
  const match = data && gridKey(data) === q && data.received <= m.now + 60000
  const level = data?.levels.find((l) => l.pressure === pressure)
  async function load() {
    fail('')
    wait(true)
    try {
      const params = new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)]))
      const r = await fetch('/api/aloft?' + params, { signal: AbortSignal.timeout(27000) })
      if (r.status === 429) {
        fail('Another lookup is in progress. Wait a few seconds and retry.')
        return
      }
      if (!r.ok) throw Error()
      const info: GridProfile = await r.json()
      if (gridKey(info) !== q || !info.levels.length) throw Error()
      sample(info)
    } catch {
      fail('Forecast unavailable at this grid and time. Retry or choose another time.')
    } finally {
      wait(false)
    }
  }
  return (
    <section className="wind-profile">
      <h3>Winds & temperatures aloft</h3>
      <p>
        NOAA GFS · 0.25° model forecast
        <br />
        Run {zTime(query.run, true)} · UTC
      </p>
      <label className="pair-label">
        Valid at
        <select
          value={query.time}
          disabled={busy}
          onChange={(e) => {
            setTime(+e.target.value)
            fail('')
          }}
        >
          {times.map((t) => (
            <option value={t} key={t}>
              {zTime(t, true)}
            </option>
          ))}
        </select>
      </label>
      <p className="subtle">
        Grid {coords(query, 2, m.prefs.dms)} · {distance(query, p).toFixed(1)} NM from point
      </p>
      <p className="muted">
        Load sends this grid and forecast time to NSF Unidata. Education and research only.
      </p>
      <div className="row-actions">
        <button className="secondary" disabled={busy || !!match || m.clockWarning} onClick={load}>
          {busy ? 'Loading model…' : match ? 'Grid loaded' : error ? 'Retry forecast' : 'Load forecast'}
        </button>
        <External href="https://www.unidata.ucar.edu/data/guidelines-data-use">Data use</External>
      </div>
      {m.clockWarning && <p className="warn-inline">Check the system clock before loading model data.</p>}
      {error && (
        <p role="alert" className="warn-inline">
          {error}
        </p>
      )}
      {!match && data && !error && !busy && (
        <p className="muted">Point, time or model run changed. Load the new selection.</p>
      )}
      {match && level && (
        <>
          <p className="subtle">
            Received {zTime(data.received, true)} · valid only at {zTime(data.time, true)}. No time or route
            interpolation.
          </p>
          <label className="pair-label">
            Level
            <select value={pressure} onChange={(e) => select(+e.target.value)}>
              {data.levels.map((l) => (
                <option key={l.pressure} value={l.pressure}>
                  {l.pressure} hPa · {l.pressure >= data.surface ? 'Below surface' : height(l)}
                </option>
              ))}
            </select>
          </label>
          {level.pressure >= data.surface ? (
            <p className="warn-inline">
              At or below model surface ({data.surface.toFixed(1)} hPa). Choose a lower pressure.
            </p>
          ) : (
            <p>
              <b>
                {wind(level)} · {temperature(level.celsius, m.prefs.fahrenheit, false, 1)}
              </b>
            </p>
          )}
          <p className="muted">
            Approximate geopotential height in feet. Wind from true north in kt. A dash means no value.
          </p>
          <div className="level-list">
            {data.levels.map(
              (l) =>
                l.pressure < data.surface && (
                  <button key={l.pressure} aria-pressed={level === l} onClick={() => select(l.pressure)}>
                    <b>{l.pressure}</b>
                    <span>{height(l)}</span>
                    <span>{wind(l)}</span>
                    <span>{temperature(l.celsius, m.prefs.fahrenheit)}</span>
                  </button>
                ),
            )}
          </div>
          <Comparison m={m} profile={data} level={level} key={[q, uKey(m)].join('-')} />
        </>
      )}
      <External href="https://aviationweather.gov/gfa/">AWC · Graphical Forecasts for Aviation</External>
    </section>
  )
}
function uKey(m: Model) {
  return [m.route.profile?.aircraft.key, m.route.profile?.aircraft.ts, activeUnits(m.route).flow].join('/')
}
