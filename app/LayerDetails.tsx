import type { Model } from './model'
import { charts } from './core'
import { describeLayers } from './displayLayers'
import { quantity } from './units'
import { chartState } from './chartState'

export function LayerDetails({ m }: { m: Model }) {
  if (!m.view) return null
  const { shown } = chartState(m.chart, m.view.zoom, m.health, m.now)
  const sets = describeLayers(m.layers, shown, m.view.zoom, m.prefs.density)
  const n = sets.scaled.length + sets.inactive.length
  return (
    <details className="layer-details">
      <summary>
        {quantity(sets.enabled.length + n, 'layer')} on{n ? ' · ' + n + ' limited' : ''} ·{' '}
        {m.prefs.density || 'Standard'} density
      </summary>
      <p>
        <b>
          {charts[shown].name} · zoom {+m.view.zoom.toFixed(2)}
        </b>
      </p>
      <p>{sets.enabled.length ? sets.enabled.join(' · ') : 'No additional layers enabled at this scale.'}</p>
      {!!sets.scaled.length && (
        <p>
          <b>Limited by scale or chart</b>
          <br />
          {sets.scaled.join(' · ')}
        </p>
      )}
      {!!sets.inactive.length && (
        <p>
          <b>Parent layer off</b>
          <br />
          {sets.inactive.join(' · ')}
        </p>
      )}
      <p className="subtle">Symbols may be hidden to prevent overlap. See Status for data availability.</p>
    </details>
  )
}
