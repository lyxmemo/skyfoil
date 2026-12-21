import { useEffect, useRef, useState } from 'react'
import { type Model } from './model'
import { initialSample, practicePlan } from './samplePlan'
import { duration, cycle, cycleStart, cycleEnd, coords, notams, chartGuide, gpxtxt } from './core'
import { clockAt, navlog } from './performance'
import { Feed } from './WeatherTools'
import { External } from './ui'
import { download } from './transfer'

const steps = [
  'Explore an airport',
  'Make a route',
  'Read a weather report',
  'Check chart sources',
  'Export the example',
]
export default function Practice({ m, finish }: { m: Model; finish: () => void }) {
  const [step, jump] = useState(0),
    [sample, set] = useState(initialSample)
  const [reviewed, check] = useState(false)
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    title.current?.focus({ preventScroll: true })
    const panel = title.current?.closest('.scroll-pane')
    if (panel) panel.scrollTop = 0
  }, [step])
  const a = m.cat.indexed.get(sample.origin)
  const { route, error } = practicePlan(m.cat.indexed, sample)
  const log = route && navlog(route)
  const w = m.currentWx.metar.KMRY,
    t = m.currentWx.taf.KMRY
  const valid = m.now >= cycleStart && m.now < cycleEnd && !m.clockWarning
  return (
    <div className="practice personal-tools">
      <div className="pair-label">
        <b>Practice · {step + 1} / 5</b>
        <button className="inline-link" onClick={finish}>
          Exit practice
        </button>
      </div>
      <div className="practice-progress">
        {steps.map((s, i) => (
          <button
            key={s}
            title={s}
            aria-label={'Step ' + (i + 1) + ' · ' + s}
            aria-current={step === i ? 'step' : undefined}
            onClick={() => jump(i)}
          >
            {i + 1}
          </button>
        ))}
      </div>
      <h3 ref={title} tabIndex={-1}>
        {steps[step]}
      </h3>
      <p className="entry-status">
        Separate study example. Your active plan and saved items stay unchanged. You can skip any step.
      </p>
      {step === 0 && (
        <>
          <p>In Airports, search by code or city. For practice, choose a Bay Area departure.</p>
          <div className="row-actions">
            {(['KPAO', 'KHAF'] as const).map((origin) => (
              <button
                className={origin === sample.origin ? 'primary' : 'secondary'}
                key={origin}
                aria-pressed={origin === sample.origin}
                onClick={() => {
                  set({ ...sample, origin })
                  check(false)
                }}
              >
                {origin}
              </button>
            ))}
          </div>
          {a && (
            <section className="revision">
              <b>
                {a.id} · {a.name}
              </b>
              <p>
                {a.city}, {a.st} · {coords(a, 4, m.prefs.dms)}
              </p>
              <p>
                {a.elev == null ? 'Field elevation unknown' : a.elev + ' ft MSL'} ·{' '}
                {a.rwy
                  ? 'Longest listed runway ' + a.rwy.toLocaleString('en-US') + ' ft'
                  : 'Runway length unknown'}
              </p>
              <p>
                FAA NASR snapshot · {cycle.plateCycle} · {valid ? 'Within directory dates' : 'Check validity'}
              </p>
            </section>
          )}
        </>
      )}
      {step === 1 && (
        <>
          <p>
            FPL connects ordered points. Try adding Watsonville or changing the assumed groundspeed. The
            estimates use a simple 9 US gal/h model.
          </p>
          <label className="source-confirm">
            <input
              type="checkbox"
              checked={sample.via}
              onChange={(e) => {
                set({ ...sample, via: e.target.checked })
                check(false)
              }}
            />{' '}
            Via KWVI
          </label>
          <label className="pair-label">
            Groundspeed · kt
            <input
              className="field"
              inputMode="decimal"
              maxLength={7}
              value={sample.speed}
              onChange={(e) => {
                set({ ...sample, speed: e.target.value })
                check(false)
              }}
            />
          </label>
          {log?.rows.map((v) => (
            <div className="pair-label" key={v.to.id}>
              <b>
                {v.from.id} → {v.to.id}
              </b>
              <span>
                {v.nm.toFixed(1)} NM · {duration(v.hours)}
              </span>
            </div>
          ))}
        </>
      )}
      {step === 2 && (
        <>
          <p>
            Compare the observation time with the forecast period. These are the available AWC reports for KMRY,
            separate from the hypothetical route.
          </p>
          <Feed m={m} k="metar" always />
          {w ? (
            <>
              <p>
                Observed {clockAt(w.ms)} · {w.cat}
              </p>
              <pre className="study-legs">{w.raw}</pre>
            </>
          ) : (
            <p>No current station observation loaded.</p>
          )}
          <Feed m={m} k="taf" always />
          {t ? (
            <>
              <p>
                Forecast {clockAt(t.from)} – {clockAt(t.to)}
              </p>
              <pre className="study-legs">{t.raw}</pre>
            </>
          ) : (
            <p>No current station forecast loaded.</p>
          )}
        </>
      )}
      {step === 3 && (
        <>
          <p>
            In Plates, search for KMRY. Compare the chart cycle and effective dates to the FAA publication.
            General notices require a separate check.
          </p>
          <p>
            Local d-TPP index {cycle.plateCycle} · {cycle.effective} to {cycle.next} at 0901Z
          </p>
          {!valid && <p className="warn-inline">Check the directory dates and clock.</p>}
          <b>External references · open in a new tab</b>
          <div className="links">
            <External href={chartGuide}>FAA chart guide</External>
            <External href="https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/dtpp/">
              FAA d-TPP
            </External>
            <External href={notams}>FAA NOTAM Search</External>
          </div>
        </>
      )}
      {route && log && (
        <section className="summary-box">
          <b>{route.pts.map((p) => p.id).join(' → ')}</b>
          <br />
          {log.nm.toFixed(1)} NM · {duration(log.hours)} · {log.fuel.toFixed(1)} US gal
        </section>
      )}
      {error && (
        <p className="warn-inline">
          {error}{' '}
          <button className="inline-link" onClick={() => jump(1)}>
            Review example
          </button>
        </p>
      )}
      {step === 4 && (
        <>
          <p>
            The GPX example contains public airport coordinates in order. No aircraft data, weather reports or
            private plans are included. Nothing is filed.
          </p>
          <label className="source-confirm">
            <input type="checkbox" checked={reviewed} onChange={(e) => check(e.target.checked)} /> I checked the
            sample route.
          </label>
          <button
            className="secondary"
            disabled={!route || !reviewed || !valid}
            onClick={() => route && download('Skyfoil-study-example.gpx', gpxtxt(route), 'application/gpx+xml')}
          >
            Download sample GPX
          </button>
          {!valid && (
            <p className="warn-inline">Review the active directory dates before exporting this sample.</p>
          )}
        </>
      )}
      <div className="row-actions">
        {step > 0 && (
          <button className="secondary" onClick={() => jump(step - 1)}>
            Back
          </button>
        )}
        <button className="primary" onClick={() => (step === 4 ? finish() : jump(step + 1))}>
          {step === 4 ? 'Finish' : 'Next'}
        </button>
      </div>
    </div>
  )
}
