import { localFeed, pages } from './hosting'
import { quantity } from './units'
import { optionalFeeds } from './imagery'
import { useState } from 'react'
import { type Model } from './model'
import { zTime, tfrLink, type Zone } from './core'
import { type Product } from './weather'
import { feedState, period, sourceText } from './freshness'
import { External, Switch } from './ui'
import { advisoryHours, selectedHour } from './gairmet'
import { boundsOf, noticeGroups, detailLink, tfrPhase } from './tfr'

export function Feed({ m, k, always = false }: { m: Model; k: Product; always?: boolean }) {
  if (localFeed(k))
    return (
      <div className="feed-status needs-review">
        <span>{k === 'tfr' ? 'TFR boundaries' : 'TFR list'} · Unchecked</span>
        <External href={tfrLink}>Check FAA</External>
      </div>
    )
  const stamp = m.status[k],
    state = feedState(stamp, m.now)
  if (!stamp && optionalFeeds.some((f) => f === k))
    return (
      <div className="feed-status">
        <span>{k} · not loaded</span>
        <button className="inline-link" onClick={() => m.refresh(k)}>
          Check
        </button>
      </div>
    )
  if (state === 'Ready' && !always) return null
  return (
    <div
      className={'feed-status ' + (['Ready', 'Loading'].includes(state) ? '' : 'needs-review')}
      role="status"
    >
      <span>
        {sourceText(k, stamp, m.now)}
        {pages && k === 'taf' ? ' · Partial coverage' : ''}
        {pages && k === 'airmet' ? ' · Single forecast time' : ''}
      </span>
      {state !== 'Ready' && state !== 'Loading' && (
        <button className="inline-link" disabled={stamp?.busy} onClick={() => m.refresh(k)}>
          {stamp?.busy ? 'Checking…' : 'Retry'}
        </button>
      )}
    </div>
  )
}
export function showAreas(m: Model, areas: Zone[]) {
  if (!areas.length) return
  const z = areas[0]
  if (z.type === 'tfr' || z.type === 'airmet' || z.type === 'sigmet') m.layer(z.type, true)
  m.choose({ type: 'point', p: { lat: z.pos[1], lon: z.pos[0] }, zone: z })
  m.fit(boundsOf(areas))
}
export function TfrDetails({ id, m }: { id: string; m: Model }) {
  const entry = m.tfrDetails[id],
    data = entry?.data
  const notice = m.wx.notices.find((n) => n.notam_id === id)
  const valid =
    data &&
    notice &&
    data.mod === notice.mod_abs_time &&
    !entry.error &&
    data.fetched <= m.now + 60000 &&
    m.now - data.fetched < 1200000
  const areas = m.wx.tfr.filter((z) => z.id === id)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(id)
      m.notice('Copied FDC ' + id)
    } catch {
      m.notice('Select the notice number to copy it.')
    }
  }
  return (
    <div className="tfr-info">
      {areas.length > 1 && (
        <div className="chips">
          <button onClick={() => showAreas(m, areas)}>Fit all {areas.length}</button>
          {areas.map((area, i) => (
            <button key={i} onClick={() => showAreas(m, [area])}>
              Shape {i + 1}
            </button>
          ))}
        </div>
      )}
      <div className="row-actions">
        <External href={detailLink(id)}>FAA · FDC {id}</External>
        <button className="inline-link" onClick={copy}>
          Copy ID
        </button>
      </div>
      <button className="inline-link" disabled={entry?.busy} onClick={() => m.loadTfr(id)}>
        {entry?.busy
          ? 'Loading FAA text…'
          : entry?.error
            ? 'Retry FAA text'
            : data
              ? 'Refresh FAA text'
              : 'Load text and schedule'}
      </button>
      {entry?.error && <p className="warn-inline">FAA detail unavailable. Check the original notice.</p>}
      {!data ? (
        <p className="subtle">Schedule and vertical limits unverified.</p>
      ) : (
        <>
          <strong>{valid ? tfrPhase(data.windows, m.now) : 'Schedule unknown'}</strong>
          <p className="subtle">
            Issued {zTime(data.issued, true)} · checked {zTime(data.fetched, true)} · UTC
          </p>
          {!valid && <p className="warn-inline">Retained copy. Refresh to review the schedule.</p>}
          {valid &&
            data.windows.map((w, i) => (
              <div className="tfr-window" data-period={tfrPhase([w], m.now)} key={i}>
                <b>{w.label}</b> · {tfrPhase([w], m.now)}
                <div>
                  {zTime(w.from, true)} – {zTime(w.to, true)}
                </div>
                <div>
                  {w.low} – {w.high}
                </div>
              </div>
            ))}
          <p className="subtle">
            Shape numbers and published area names are independent. Review the original times, limits and
            exceptions.
          </p>
          <details>
            <summary>FAA notice text</summary>
            <div className="code-block">{data.raw}</div>
          </details>
        </>
      )}
    </div>
  )
}

export function TfrList({ m, term, query }: { m: Model; term: string; query: (t: string) => void }) {
  const [missing, onlyMissing] = useState(false)
  const [opened, open] = useState('')
  if (pages)
    return (
      <div className="aside-body">
        <h3>Temporary flight restrictions</h3>
        <p className="warn-inline">TFR coverage is unchecked. The web map does not show restrictions.</p>
        <p>Review the FAA map, notices and effective times. A blank map does not mean the airspace is clear.</p>
        <External href={tfrLink}>Open FAA TFR map and list</External>
      </div>
    )
  const ready = feedState(m.status.tfr, m.now) === 'Ready'
  const groups = noticeGroups(m.wx.notices, m.wx.tfr)
  const noShape = groups.filter((g) => !g.areas.length).length
  const search = term
    .toLowerCase()
    .trim()
    .replace(/^fdc\s*/, '')
  const rows = groups.filter(
    ({ notice: n, areas }) =>
      (!missing || !areas.length) &&
      [n.notam_id, n.type, n.description, n.facility, n.state].join(' ').toLowerCase().includes(search),
  )
  return (
    <>
      <div className="option-row">
        <span>TFR boundaries</span>
        <Switch label="TFR boundaries" checked={m.layers.tfr} toggle={() => m.layer('tfr')} />
      </div>
      <Feed k="notices" m={m} always />
      <Feed k="tfr" m={m} always />
      <p className="subtle">
        FAA list · {quantity(groups.length, 'notice')} ·{' '}
        {ready
          ? groups.length - noShape + ' mapped · ' + noShape + ' without shapes'
          : 'map coverage unconfirmed'}
      </p>
      <External href={tfrLink}>FAA TFR list</External>
      <input
        type="search"
        className="field"
        placeholder="State, FDC number or facility"
        value={term}
        aria-label="Filter TFRs"
        onChange={(e) => query(e.target.value)}
      />
      <div className="option-row">
        <span>Without a mapped shape</span>
        <Switch label="Only without a mapped shape" checked={missing} toggle={() => onlyMissing(!missing)} />
      </div>
      <p className="subtle">
        Dotted boundaries have unverified schedules. Dashes indicate future or intermittent windows. Solid lines
        indicate a published window. Check the original text.
      </p>
      {rows.map(({ notice: n, areas }) => (
        <section key={n.notam_id} className="notice-group">
          <button
            className="notice-row"
            onClick={() => {
              if (!m.tfrDetails[n.notam_id]?.data) m.loadTfr(n.notam_id)
              if (areas.length) showAreas(m, areas)
              else open(opened === n.notam_id ? '' : n.notam_id)
            }}
          >
            <b>
              {n.state || 'US'} · FDC {n.notam_id}
            </b>
            <span>{n.description}</span>
            <small>
              {n.type} ·{' '}
              {areas.length
                ? areas.length === 1
                  ? 'View 1 shape'
                  : 'Fit all ' + areas.length + ' shapes'
                : ready
                  ? 'Unmapped · view notice'
                  : 'Map unconfirmed · view notice'}
            </small>
            {areas[0]?.phase && <small>{areas[0].phase}</small>}
          </button>
          {areas.length > 0 && (
            <button
              className="inline-link"
              aria-expanded={opened === n.notam_id}
              onClick={() => {
                open(opened === n.notam_id ? '' : n.notam_id)
                if (opened !== n.notam_id && !m.tfrDetails[n.notam_id]?.data) m.loadTfr(n.notam_id)
              }}
            >
              {opened === n.notam_id ? 'Close schedule' : 'Text, schedule and shapes'}
            </button>
          )}
          {opened === n.notam_id && <TfrDetails id={n.notam_id} m={m} />}
        </section>
      ))}
      {!rows.length && feedState(m.status.notices, m.now) === 'Ready' && (!missing || ready) && (
        <p className="empty">
          {search || missing ? 'No matches in the loaded list.' : 'The latest list returned no notices.'}{' '}
          {search || missing ? (
            <button
              className="inline-link"
              onClick={() => {
                query('')
                onlyMissing(false)
              }}
            >
              Clear filters
            </button>
          ) : (
            <button className="inline-link" onClick={() => m.refresh('notices')}>
              Refresh list
            </button>
          )}
        </p>
      )}
    </>
  )
}

export function AdvisoryList({ m }: { m: Model }) {
  const all = m.currentWx.airmet,
    filter = m.advisoryFilters
  const set = (change: Partial<typeof filter>) => m.setAdvisoryFilters({ ...filter, ...change })
  const hours = advisoryHours(all)
  const hour = selectedHour(all, filter.hour, m.now)
  const cards = (zones: Zone[]) =>
    zones.map((z, i) => (
      <section key={z.type + '-' + z.id + i} className="notice-group">
        <button className="notice-row" onClick={() => showAreas(m, [z])}>
          <b>{z.n}</b>
          <span>
            {z.lo} – {z.hi}
          </span>
          <small>{z.hours}</small>
        </button>
        <details>
          <summary>Source report</summary>
          <div className="code-block">{z.raw || z.remarks}</div>
        </details>
      </section>
    ))
  const older = m.rawWx.sigmet.filter((z) => !m.wx.sigmet.includes(z))
  return (
    <>
      <h3>SIGMETs</h3>
      <Feed k="sigmet" m={m} always />
      {cards(m.wx.sigmet)}
      {!m.wx.sigmet.length && feedState(m.status.sigmet, m.now) === 'Ready' && (
        <p className="subtle">No current polygons in the feed.</p>
      )}
      {older.length > 0 && (
        <details>
          <summary>Other reports ({older.length})</summary>
          {older.map((z, i) => (
            <div key={i} className="code-block">
              {period(z, m.now)} · {z.hours}
              {'\n'}
              {z.remarks}
            </div>
          ))}
        </details>
      )}
      <h3>G-AIRMETs</h3>
      <Feed k="airmet" m={m} always />
      <p className="subtle">
        Contiguous US · forecast snapshots. Unknown heights remain visible. Freezing level lines have no
        enclosed area.
      </p>
      <label className="pair-label">
        Forecast (UTC)
        <select
          value={hours.includes(filter.hour!) ? filter.hour! : ''}
          onChange={(e) => set({ hour: e.target.value ? +e.target.value : null })}
        >
          <option value="">Auto · {zTime(hour ?? NaN, true)}</option>
          {hours.map((h) => (
            <option value={h} key={h}>
              {zTime(h, true)}
            </option>
          ))}
        </select>
      </label>
      <label className="pair-label">
        Hazard
        <select value={filter.hazard} onChange={(e) => set({ hazard: e.target.value })}>
          <option value="">All hazards</option>
          {[...new Set([...all.map((z) => z.hazard), filter.hazard])]
            .filter(Boolean)
            .sort()
            .map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
        </select>
      </label>
      <div className="compact-fields">
        {(['low', 'high'] as const).map((k) => (
          <label key={k}>
            {k === 'low' ? 'From' : 'To'} · ft MSL
            <input
              className="field"
              type="number"
              min="0"
              max="60000"
              placeholder="Any"
              value={filter[k] ?? ''}
              onChange={(e) => set({ [k]: e.target.value === '' ? null : +e.target.value })}
            />
          </label>
        ))}
      </div>
      {filter.low != null && filter.high != null && filter.low > filter.high && (
        <p className="warn-inline">The lower limit exceeds the upper limit.</p>
      )}
      <p className="subtle">
        {m.wx.airmet.length} of {all.length} forecast features · {zTime(hour ?? NaN, true)}
      </p>
      {cards(m.wx.airmet)}
    </>
  )
}
