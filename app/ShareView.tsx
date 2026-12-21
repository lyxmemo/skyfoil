import { pages, siteUrl } from './hosting'
import { useEffect, useRef, useState } from 'react'
import { charts, validPos, type Filters, type Chart, type Coord } from './core'
import { linkParams } from './viewLink'
import { validLayers } from './chartState'
import type { Model, Screen } from './model'
export function ViewLink({ m, level }: { m: Model; level: number | null }) {
  const [include, allow] = useState(false),
    [success, hint] = useState('')
  const v = m.view
  if (!v) return null
  const usable = validPos(v.center)
  const camera = include && usable ? { lat: v.center.lat, lon: v.center.lon, zoom: v.zoom } : undefined
  const params = linkParams({ camera, chart: m.chart, layers: m.layers, level })
  const url = location.origin + siteUrl('?') + params
  return (
    <details className="transfer">
      <summary>Preview a view link</summary>
      <p>
        {charts[m.chart].name} · {level != null ? level + ' ft filter' : 'No altitude filter'} ·{' '}
        {camera ? 'Includes map center and zoom' : 'US 48 extent'}
      </p>
      <label>
        <input
          type="checkbox"
          disabled={!usable}
          checked={!!camera}
          onChange={() => {
            allow(!include)
            hint('')
          }}
        />{' '}
        Include center and zoom
      </label>
      <p>
        Coordinates can reveal a location. The link excludes device samples, personal waypoints, quotes, routes
        and notes.{' '}
        {pages
          ? 'Anyone with this link can open the map view.'
          : 'Opens only on a computer running this local app.'}
      </p>
      <p>Public layer keys · {params.get('layers') || 'none'}</p>
      <textarea
        readOnly
        className="field link-preview"
        aria-label={pages ? 'Map view URL' : 'Local view URL'}
        rows={4}
        value={url}
        onFocus={(e) => e.target.select()}
      />
      <div className="row-actions">
        <button
          className="secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url)
              hint(pages ? 'Copied map link' : 'Copied local view link')
            } catch {
              hint('Select and copy the link manually.')
            }
          }}
        >
          Copy link
        </button>
        <a className="inline-link" href={url} target="_blank" rel="noreferrer">
          {pages ? 'Open map link' : 'Open locally'}
        </a>
      </div>
      <span role="status">{success}</span>
    </details>
  )
}
export type LocalView = {
  scope: 'skyfoil-map-v1'
  screen: Screen
  chart: Chart
  layers: Filters
  slot?: string
  airport?: string
  tab?: string
  level: number | null
  center?: Coord
  zoom?: number
}
const signature = (v: LocalView) => [v.screen, v.chart, v.airport, v.tab].join('|')
// Only store navigation metadata locally. No query or waypoint data is added
// when a user selects something or pans the map. Only explicit links have a camera.
export function useViewHistory(
  m: Model,
  enabled: boolean,
  level: number | null,
  restore: (state: LocalView) => void,
) {
  const last = useRef(''),
    ref = useRef(restore)
  // Camera state is kept only in this tab's memory. Do not serialize a GPS
  // position or a personal route location in browser history.
  const cameras = useRef(new Map<string, { center: Coord; zoom: number }>()),
    slot = useRef('')
  ref.current = restore
  const apt = m.screen === 'map' && m.selection?.type === 'airport' ? m.selection : undefined
  useEffect(() => {
    if (!enabled) return
    const state: LocalView = {
      scope: 'skyfoil-map-v1',
      screen: m.screen,
      chart: m.chart,
      layers: m.layers,
      airport: apt?.p.id,
      tab: apt?.tab,
      level,
    }
    const id = signature(state)
    if (!slot.current || last.current !== id) slot.current = crypto.randomUUID()
    state.slot = slot.current
    try {
      if (last.current && id !== last.current) history.pushState(state, '')
      else history.replaceState(state, '')
      last.current = id
    } catch {
      /* Some restricted windows do not expose the history API. */
    }
  }, [enabled, m.screen, m.chart, m.layers, level, apt?.p.id, apt?.tab])
  useEffect(() => {
    const v = m.view
    if (!enabled || !v || !slot.current || !validPos(v.center)) return
    const map = cameras.current
    map.set(slot.current, { center: v.center, zoom: v.zoom })
    if (map.size > 80) map.delete(map.keys().next().value!)
  }, [m.view, enabled, m.screen, m.chart, apt?.p.id, apt?.tab])
  useEffect(() => {
    function pop(e: PopStateEvent) {
      const state = e.state as LocalView
      if (
        state?.scope !== 'skyfoil-map-v1' ||
        !Object.hasOwn(charts, state.chart) ||
        !validLayers(state.layers) ||
        !['map', 'airports', 'plates', 'route', 'weather', 'saved'].includes(state.screen)
      )
        return
      last.current = signature(state)
      slot.current = state.slot || ''
      ref.current({ ...state, center: undefined, zoom: undefined, ...cameras.current.get(slot.current) })
    }
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [])
}
