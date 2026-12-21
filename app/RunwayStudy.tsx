import { useState } from 'react'
import { type Model } from './model'
import { deg, cycle, cycleStart, cycleEnd, type Airport, type RunEnd, type Plate, type Details } from './core'
import { surfaceKind } from './fields'
import { type Metar, stale, realAngle, variableWind, wind, awcLink, obs } from './weather'
import { clockAt } from './units'
import { windRanking, tieKt, windComponent, directionalArc } from './runwayWind'
import { endName, procedureIndex } from './endUse'
import { currentEntry } from './PlateControls'
import { fieldAlerts } from './NoticeEvidence'

function Windsock({ w }: { w?: Metar }) {
  const active = w && w.speed != null && w.speed > 0 && realAngle(w.dir) && !variableWind(w)
  return (
    <svg
      role="img"
      aria-label={
        active ? 'Windsock points downwind · north up' : w?.speed === 0 ? 'Calm' : 'Wind direction unavailable'
      }
      width="45"
      height="45"
      viewBox="0 0 50 50"
      className="wind-sock"
    >
      <circle cx="25" cy="25" r="23" fill="none" stroke="currentColor" strokeOpacity=".26" />
      <path d="M25 2v5M25 43v5M2 25h5m36 0h5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      {active ? (
        <g transform={'rotate(' + w.dir + ' 25 25)'}>
          <path d="M20 23L30 23L27 44L23 44Z" fill="#fff" stroke="#9c3819" strokeWidth="1" />
          <path d="M20 23H30L29.3 28H20.7ZM21.2 32H28.8L28.2 36H21.8ZM22.4 40H27.6L27 44H23Z" fill="#e15a20" />
          <circle cx="25" cy="22" r="1.7" fill="currentColor" />
        </g>
      ) : (
        <text x="25" y="30" textAnchor="middle" fontSize="14" fill="currentColor">
          {w?.speed === 0 ? '0' : '?'}
        </text>
      )}
    </svg>
  )
}
export function EndCharts({ m, a, list, id }: { m: Model; a: Airport; list?: Plate[]; id: string }) {
  const [more, toggle] = useState(false)
  const unavailable = m.now < cycleStart || m.now >= cycleEnd || m.clockWarning
  if (!list?.length) return <small>{list ? 'No IAP indexed for ' + id : 'IAP index unavailable'}</small>
  return (
    <div className="end-plates">
      <button className="inline-link" aria-expanded={more} onClick={() => toggle(!more)}>
        {id} · {list.length} indexed IAP{list.length > 1 ? 's' : ''} · {cycle.plateCycle}
      </button>
      {more &&
        list.map((p) => (
          <button
            className="inline-link"
            disabled={unavailable}
            key={p[2]}
            onClick={() => m.openPlate(currentEntry(m, a.id, p))}
          >
            Read {p[1]}
            {unavailable ? ' · check cycle' : ''}
          </button>
        ))}
    </div>
  )
}
export const equipment = (e: RunEnd) => e.ils || (e.loc ? 'LOC · I-' + e.loc[0] : 'No ILS / LOC listed')
export function RunwayStudy({ m, a, d, w }: { m: Model; a: Airport; d: Details; w?: Metar }) {
  const [more, show] = useState(false),
    [picked, pick] = useState('')
  const all = d.r.filter((r) => surfaceKind(r) === 'Runway')
  const ends = all.flatMap((r) => r.ends)
  if (!ends.length) return null
  const raw = w || obs(a, m.rawWx)
  const current = !m.clockWarning && w && !stale(w, m.now) ? w : undefined
  const summary = windRanking(ends, current, m.now)
  const { best, reason } = summary
  const iaps = procedureIndex(d.plates, cycle.plateCycle, a.id)
  const outdated = m.now < cycleStart || m.now >= cycleEnd || m.clockWarning
  const sector = current && directionalArc(current)
  const ranked = [...summary.rows].sort((a, b) => Number(best.includes(b.e.id)) - Number(best.includes(a.e.id)))
  const available = ranked.filter((x) => x.value).length
  const rows = more ? ranked : ranked.slice(0, Math.max(4, best.length))
  const expanded = rows.find((r) => r.e.id === picked)
  const charts = iaps.byEnd.get(endName(picked)) || []
  const alerts = fieldAlerts(m, a)
  return (
    <div className="wind-study">
      <div className="wind-source">
        <Windsock w={current} />
        <div className="grow">
          <a href={awcLink(raw?.id || a.id)} target="_blank" rel="noreferrer">
            {raw ? 'METAR ' + raw.id + ' · ' + clockAt(raw.ms) : 'Field METAR unavailable'}
          </a>
          <b>
            {current
              ? wind(current) +
                (realAngle(current.dir) && !!current.speed ? ' true' : '') +
                (sector ? ' · ' + deg(sector.start) + '–' + deg(sector.stop) : '')
              : raw
                ? 'Archived · no comparison'
                : 'Wind unknown'}
          </b>
          <div>{reason || 'Headwind favored · ' + best.join(' / ') + (best.length > 1 ? ' · tie' : '')}</div>
        </div>
      </div>
      <div className="wind-grid">
        <div className="wind-cells wind-labels">
          <span>RWY</span>
          <span>True</span>
          <span>Along kt</span>
          <span>From kt</span>
          <span>IAP</span>
        </div>
        {rows.map(({ e, value }) => {
          const match = iaps.byEnd.get(endName(e.id)) || []
          const marked = alerts.some(
            (x) => x.current && x.facility === 'Runway' && (!x.ends.length || x.ends.includes(endName(e.id))),
          )
          return (
            <button
              key={e.id}
              className={'wind-cells' + (best.includes(e.id) ? ' favored' : '')}
              aria-expanded={e.id === picked}
              aria-label={[
                'Runway ' + e.id,
                marked ? 'Notice' : '',
                realAngle(e.hdg) ? deg(e.hdg) + ' true' : 'True heading unknown',
                value
                  ? windComponent(value.steady.head, 'head') +
                    ' kt · Crosswind from ' +
                    windComponent(value.steady.cross, 'cross') +
                    ' kt'
                  : 'Components unknown',
                match.length + ' indexed approach' + (match.length === 1 ? '' : 'es'),
                best.includes(e.id) ? 'Headwind favored' : '',
              ]
                .filter(Boolean)
                .join(' · ')}
              onClick={() => pick(picked === e.id ? '' : e.id)}
            >
              <b>
                {e.id}
                {marked && <span className="impact-mark"> !</span>}
              </b>
              <span>{realAngle(e.hdg) ? deg(e.hdg) : '—'}</span>
              <span>{value ? windComponent(value.steady.head, 'head') : '—'}</span>
              <span>{value ? windComponent(value.steady.cross, 'cross') : '—'}</span>
              <span>{match.length} ›</span>
            </button>
          )
        })}
      </div>
      {ranked.length > Math.max(4, best.length) && (
        <button className="inline-link" onClick={() => show(!more)}>
          {more ? 'Show fewer' : 'All ' + ranked.length + ' ends'}
        </button>
      )}
      {expanded && (
        <div className="wind-open">
          <b>
            RWY {picked} · {equipment(expanded.e)}
          </b>
          <div>
            {a.id} · d-TPP {iaps.cycle} ·{' '}
            {outdated ? 'Check edition' : charts.length + (charts.length === 1 ? ' IAP' : ' IAPs') + ' indexed'}
          </div>
          {charts.map((plate) => (
            <button
              className="inline-link"
              key={plate[2]}
              disabled={outdated}
              onClick={() => m.openPlate(currentEntry(m, a.id, plate))}
            >
              Read {plate[1]}
            </button>
          ))}
          <div>
            {all.find((r) => r.ends.includes(expanded.e))?.length.toLocaleString('en-US') || '—'} ft runway
            length · verify notices
          </div>
        </div>
      )}
      {(sector || current?.gust) && (
        <details className="wind-envelope" open>
          <summary>Gust and direction range · kt</summary>
          {sector?.issue && <div className="warn-inline">{sector.issue}</div>}
          {rows.map(
            ({ e, value: v }) =>
              v && (
                <div key={e.id}>
                  <b>{e.id}</b>
                  <span>
                    {v.peak &&
                      'Gust ' +
                        windComponent(v.peak.head, 'head') +
                        ' · ' +
                        windComponent(v.peak.cross, 'cross') +
                        ' '}
                    {v.sector &&
                      !v.sector.issue &&
                      [
                        windComponent(v.head[0], 'head') + ' to ' + windComponent(v.head[1], 'head'),
                        windComponent(v.cross[0], 'cross') + ' to ' + windComponent(v.cross[1], 'cross'),
                      ].join(' · ')}
                  </span>
                </div>
              ),
          )}
          <small>
            Possible component extremes across the reported sector and gust speed. Peaks may occur separately.
          </small>
        </details>
      )}
      <small>
        Steady headwind · {tieKt} kt tie band · {available}/{ends.length} ends compared. Wind only. Verify
        closures and ATC instructions.
      </small>
      {!!iaps.unassigned.length && <EndCharts m={m} a={a} list={iaps.unassigned} id="No named runway" />}
    </div>
  )
}
