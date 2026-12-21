import { useState } from 'react'
import { number } from './core'
import { gapSummary } from './mapChecks'
import type { Model } from './model'

export function AirwayCoverage({ m, code }: { m: Model; code?: string }) {
  const [query, set] = useState(''),
    [more, take] = useState(10)
  const id = code || query.trim().toUpperCase()
  const gaps = m.cat.airwayGaps.filter((g) => !id || g.id === id)
  const kept = id ? m.cat.airways.get(id)?.length || 0 : m.cat.ways.length
  const layer = id
    ? /^[VT]/.test(id)
      ? m.layers.lowways
      : m.layers.highways
    : m.layers.lowways || m.layers.highways
  if (!m.cat.extensions.has('airways')) return <p className="muted">Airway index pending. Check data status.</p>
  return (
    <details className="transfer">
      <summary>
        {code ? code + ' coverage' : 'Airway coverage'} · {gaps.length} omitted
      </summary>
      {!code && (
        <input
          className="field"
          placeholder="Airway ID, e.g. J1"
          value={query}
          aria-label="Check airway coverage"
          onChange={(e) => {
            set(e.target.value)
            take(10)
          }}
        />
      )}
      {!kept && !gaps.length ? (
        <p>No records for this ID. Check the V, T, J or Q route number.</p>
      ) : (
        <>
          <p>
            {number(kept)} of {number(kept + gaps.length)} indexed segments retained.{' '}
            {layer
              ? (m.view?.zoom || 0) < 7.2
                ? 'Zoom in to level 7.2 for lines.'
                : 'Lines enabled. Labels depend on scale.'
              : 'Airway layer off.'}
          </p>
          <p>
            {gapSummary(gaps)
              .map((g) => g.reason + ' · ' + g.count)
              .join(' / ')}
          </p>
          {gaps.slice(0, more).map((g, i) => (
            <div className="study-item" key={i}>
              <b>
                {g.id} · {g.a} – {g.b}
              </b>
              <br />
              {g.reason}
            </div>
          ))}
          {gaps.length > more && (
            <button className="inline-link" onClick={() => take((n) => n + 20)}>
              Show more
            </button>
          )}
          <small>
            Partial NASR index. Explicitly gapped and out-of-scope source rows are excluded before indexing.
            Missing connections are never drawn.
          </small>
        </>
      )}
    </details>
  )
}
