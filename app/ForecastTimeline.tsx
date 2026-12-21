import { useMemo, useState } from 'react'
import { zTime } from './core'
import { groupLabel, tafAt, tafTimeline } from './taf'
import type { Taf } from './weather'

export function ForecastTimeline({ report: t, now, arrival }: { report: Taf; now: number; arrival?: number }) {
  const groups = useMemo(() => tafTimeline(t), [t])
  const [mark, set] = useState<number | 'now' | 'eta'>(now >= t.from && now < t.to ? 'now' : t.from)
  const time =
    mark === 'eta' && arrival != null
      ? Math.floor(arrival / 60000) * 60000
      : typeof mark === 'number'
        ? mark
        : now
  const matching = tafAt(groups, time)
  const pct = (ms: number) => (100 * ms) / (t.to - t.from) + '%'
  const full = (
    <div className="code-block">{t.raw.replace(/\s+(?=(?:FM\d{6}|PROB\d{2}|TEMPO|BECMG)\b)/g, '\n')}</div>
  )
  if (!groups.length)
    return (
      <>
        <p className="muted">Forecast periods could not be matched. Check the original TAF.</p>
        {full}
      </>
    )
  return (
    <section className="taf-view" aria-label="Forecast periods">
      <div className="row-actions">
        <strong>{zTime(time, true)}</strong>
        <button className="inline-link" aria-pressed={mark === 'now'} onClick={() => set('now')}>
          Now
        </button>
        {arrival != null && (
          <button className="inline-link" aria-pressed={mark === 'eta'} onClick={() => set('eta')}>
            ETA {zTime(arrival)}
          </button>
        )}
      </div>
      <div className="taf-tracks">
        {groups.map((g, i) => (
          <div className="taf-lane" key={i} data-change={g.change}>
            <button
              aria-label={g.change + ' ' + zTime(g.start, true) + ' through ' + zTime(g.end, true)}
              aria-pressed={matching.includes(g)}
              onClick={() => set(g.start)}
            >
              <span>{g.probability ? 'P' + g.probability : g.change}</span>
              <span className="taf-line">
                <span
                  className="taf-bar"
                  style={{ left: pct(g.start - t.from), width: pct(g.end - g.start) }}
                />
                {!!g.becoming && (
                  <span
                    className="taf-phase"
                    style={{ left: pct(g.start - t.from), width: pct(g.becoming - g.start) }}
                  />
                )}
                {matching.length > 0 && <i style={{ left: pct(time - t.from) }} />}
              </span>
            </button>
          </div>
        ))}
        <input
          aria-label="Forecast time UTC"
          type="range"
          min={t.from}
          max={t.to - 60000}
          step={60000}
          aria-valuetext={zTime(time, true)}
          value={Math.floor(Math.max(t.from, Math.min(time, t.to - 60000)) / 60000) * 60000}
          onChange={(e) => set(+e.target.value)}
        />
      </div>
      <div aria-live="polite">
        {!matching.length && (
          <p className="warn-inline">Outside the validity window. Select a time on the chart.</p>
        )}
        {matching.map((g, i) => {
          const prev = g.becoming && time < g.becoming ? g.before : undefined
          return (
            <div className="taf-match" key={i}>
              <b>{groupLabel(g, time)}</b>
              <p className="subtle">
                {zTime(g.start, true)} – {zTime(g.end, true)}
              </p>
              {g.becoming && (
                <p>Elements change by {zTime(g.becoming, true)}. Unchanged elements carry forward.</p>
              )}
              {prev && <div className="code-block">Before · {prev}</div>}
              <div className="code-block">{g.text}</div>
            </div>
          )
        })}
      </div>
      <details>
        <summary>Full TAF · {t.id}</summary>
        {full}
      </details>
    </section>
  )
}
