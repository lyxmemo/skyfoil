import { pages, localFeed } from './hosting'
import { version } from '../package.json'
import { optionalFeeds } from './imagery'
import { LayerDetails } from './LayerDetails'
import { quantity } from './units'
import { OfflineTools } from './OfflineTools'
import { useState } from 'react'
import { RefreshCw, Info, TriangleAlert } from 'lucide-react'
import type { Model } from './model'
import { routeLength, zTime, number } from './core'
import { SourceReview } from './SourceReview'
import { type Product } from './weather'
import { Feed } from './WeatherTools'
import { feedState, sourceNames } from './freshness'
import { chartState } from './chartState'
import { cycleState, readFlightDraft, draftAtRisk } from './validity'

const feeds = Object.keys(sourceNames) as Product[]
export function StatusButton({ m }: { m: Model }) {
  const cycle = cycleState(m.now)
  const map = chartState(m.chart, m.view?.zoom ?? 4, m.health, m.now)
  const info = !m.online ? 'Offline' : map.mixed ? 'Mixed map sources' : map.reason ? 'Map fallback' : ''
  const gap = feeds.filter(
    (k) =>
      !localFeed(k) &&
      (!optionalFeeds.some((name) => name === k) || m.layers[k as (typeof optionalFeeds)[number]]) &&
      ['Cached', 'Unavailable', 'Out of date', 'Partial'].includes(feedState(m.status[k], m.now)),
  ).length
  const warning =
    m.installation.status?.failures.length ||
    draftAtRisk() ||
    m.library.broken ||
    gap ||
    info ||
    cycle.warning ||
    m.clockWarning ||
    m.library.pending ||
    m.library.conflicts.size ||
    m.library.unavailable ||
    m.health.primary === 'error'
  const Icon = warning ? TriangleAlert : Info
  return (
    <button
      aria-label="Data status and sources"
      onClick={() => m.open('status')}
      className={warning ? 'status-alert' : ''}
    >
      <Icon size={14} />
      <span>
        {m.clockWarning
          ? 'Check system clock'
          : !m.online
            ? 'Offline'
            : cycle.warning
              ? cycle.title
              : gap
                ? quantity(gap, 'feed issue')
                : info || (cycle.soon ? cycle.title : 'Data status')}
      </span>
      <em>
        {!m.online
          ? 'Offline'
          : cycle.early || m.clockWarning
            ? 'Clock'
            : cycle.canSwitch
              ? 'Update'
              : cycle.warning
                ? 'Expired'
                : gap
                  ? 'Feeds ' + gap
                  : 'Status'}
      </em>
    </button>
  )
}
export function StatusTools({ m }: { m: Model }) {
  const c = cycleState(m.now)
  const [confirm, ask] = useState(false)
  const r = m.route
  const alerts = feeds.filter((k) => !['Loading', 'Ready'].includes(feedState(m.status[k], m.now)))
  const draft = readFlightDraft()
  const invalid = document.querySelectorAll('.route-page [aria-invalid="true"]').length
  return (
    <div className="scroll-pane aside-body status-sheet">
      <h3>{c.title}</h3>
      <p>
        Skyfoil {version} · {pages ? 'Web study edition' : 'Local study edition'}
      </p>
      {pages && (
        <p>
          Chart images are compressed for the web. Weather loads directly from NOAA and NWS. TFRs and live
          NOTAMs are unchecked. Confirm current products with official sources.
        </p>
      )}
      {m.clockWarning && (
        <p className="warn-inline">
          Device time changed. Check UTC against an independent source. Weather and chart dates depend on this
          clock.
        </p>
      )}
      <p>
        UTC {new Date(m.now).toISOString().slice(0, 10)} · {zTime(m.now)}
      </p>
      <p>Next package · {c.next ? c.next.plateCycle + ' included' : 'None installed'}</p>
      {c.warning && (
        <p className="warn-inline">
          Confirm publication dates. Charts outside their effective dates must be treated as archived.
        </p>
      )}
      {c.canSwitch && (
        <div>
          <p>
            Automatic reload is off. The active plan and saved FPL text stay local. Finish other edits before
            switching.
          </p>
          {!confirm ? (
            <button className="secondary" onClick={() => ask(true)}>
              Review switch
            </button>
          ) : (
            <div className="row-actions">
              <button
                className="primary"
                disabled={
                  !!m.installation.status?.failures.length ||
                  !!m.library.pending ||
                  m.library.unavailable ||
                  !!invalid ||
                  draftAtRisk()
                }
                onClick={() => location.reload()}
              >
                Load next cycle
              </button>
              <button className="secondary" onClick={() => ask(false)}>
                Later
              </button>
            </div>
          )}
        </div>
      )}
      <SourceReview m={m} />
      <h3>Map layers</h3>
      <LayerDetails m={m} />
      <button className="inline-link" onClick={() => m.open('chart')}>
        Change chart
      </button>
      <h3>Plan &amp; local data</h3>
      <p>
        {r.pts.length} / 75 points · {routeLength(r.pts).toFixed(1)} NM · altitude note {number(r.alt)} ft
      </p>
      {draftAtRisk() && (
        <p className="warn-inline">
          An entry could not be saved in this tab. Return to Flight plan to retry before switching.
        </p>
      )}
      {draft && <p className="warn-inline">Unsubmitted entry · {draft}</p>}
      {!!invalid && (
        <p className="warn-inline">
          Check {quantity(invalid, 'invalid estimate field')}. Calculations use the last valid values.
        </p>
      )}
      <div className="row-actions">
        <button className="secondary" onClick={() => m.activate('route')}>
          Flight plan
        </button>
        <button className="secondary" onClick={() => m.activate('saved')}>
          {m.library.unavailable ? 'Export changes' : 'Saved & backup'}
        </button>
      </div>
      <OfflineTools m={m} />
      <h3>Weather &amp; notices</h3>
      <p>
        {alerts.length
          ? quantity(alerts.length, 'source') + (alerts.length === 1 ? ' needs' : ' need') + ' attention.'
          : 'Source times are shown in UTC.'}{' '}
        Product validity is checked separately.
      </p>
      {[...alerts, ...feeds.filter((k) => !alerts.includes(k))].map((k) => (
        <Feed m={m} k={k} key={k} always />
      ))}
      <div className="row-actions">
        <button className="secondary" onClick={() => m.refresh()}>
          <RefreshCw size={14} />
          Refresh all
        </button>
        <button className="secondary" onClick={() => m.open('help')}>
          Sources &amp; help
        </button>
      </div>
    </div>
  )
}
