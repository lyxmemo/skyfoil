import { pages, siteUrl, sourceRepo } from './hosting'
import { quantity } from './units'
import { useEffect, useState } from 'react'
import { cycle, cycleStart, cycleEnd, number } from './core'
import { sectional, sectionalInDate } from './SectionalOverview'
import { browserPlate, plateURL, type PlateEntry } from './plateIndex'
import { asSize, available, cacheIndex, docEvent, keepCopy, removeCopy } from './offline'
import type { Model } from './model'
type Release = {
  id: string
  next: string
  effective: string
  notes: string[]
  counts: Record<string, number>
  delta: Record<string, number>
  shifted: string[]
  added: string[]
  dropped: string[]
  airways: Record<string, number>
}
export type Installed = { count: number; failures: string[]; bytes: number }
export function useInstalled() {
  const [status, set] = useState<Installed>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let active = true
    if (pages || import.meta.env.DEV) return
    fetch('/api/installation', { cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) throw Error()
        const result = await r.json()
        if (!Array.isArray(result.failures) || !result.count) throw Error()
        if (active) set(result)
      })
      .catch(() => {
        if (active) set({ count: 0, bytes: 0, failures: ['Local integrity report unavailable'] })
      })
    return () => {
      active = false
    }
  }, [attempt])
  return { status, retry: () => retry((t) => t + 1) }
}
export function OfflineTools({ m }: { m: Model }) {
  const [attempt, retry] = useState(0),
    [data, show] = useState<Release[]>(),
    [failed, fail] = useState(false)
  const [quota, space] = useState<number>(),
    [items, list] = useState<Awaited<ReturnType<typeof cacheIndex>>>()
  const [problem, warn] = useState(''),
    [working, wait] = useState('')
  const installed = m.installation.status
  useEffect(() => {
    let active = true
    fail(false)
    fetch(siteUrl('aero/release.json'), { cache: 'no-store' })
      .then((r) => r.json())
      .then((v) => {
        if (active) show(v.releases)
      })
      .catch(() => {
        if (active) fail(true)
      })
    function reload() {
      cacheIndex()
        .then((r) => {
          if (active) list(r)
        })
        .catch(() => {
          if (active) warn('PDF cache unavailable. Check browser storage settings.')
        })
      navigator.storage
        ?.estimate?.()
        .then((v) => {
          if (active && v.quota != null) space(v.quota - (v.usage || 0))
        })
        .catch(() => {})
    }
    reload()
    window.addEventListener(docEvent, reload)
    return () => {
      active = false
      window.removeEventListener(docEvent, reload)
    }
  }, [attempt])
  const ids = [...new Set(m.route.pts.filter((p) => p.kind === 'airport').map((p) => p.id))]
  const selected = m.library.all<PlateEntry>('plate/').filter((p) => p.bound && ids.includes(p.airport))
  const dateOK = m.now >= cycleStart && m.now < cycleEnd
  const valid = installed && !installed.failures.length
  async function toggle(url: string, item?: PlateEntry) {
    wait(url)
    warn('')
    try {
      if (item) await keepCopy(item)
      else await removeCopy(url)
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Cannot change the offline copy. Try again.')
    } finally {
      wait('')
    }
  }
  return (
    <>
      <h3>Local data &amp; offline access</h3>
      {pages ? (
        <p>
          Web edition · Data loads by area. The desktop server and its integrity checks run only on localhost.{' '}
          <a className="inline-link" href={sourceRepo} target="_blank" rel="noreferrer">
            Source and local setup
          </a>
        </p>
      ) : installed ? (
        <p className={valid ? '' : 'warn-inline'}>
          {quantity(installed.count, 'file')} checked at startup · {asSize(installed.bytes)}.{' '}
          {installed.failures.slice(0, 5).join(' · ')}
        </p>
      ) : (
        <p>Startup check {import.meta.env.DEV ? 'requires the local production server.' : 'pending.'}</p>
      )}
      <details className="transfer">
        <summary>Cycle changes and sources</summary>
        {failed && <p>Local manifest unavailable.</p>}
        {data?.map((r) => (
          <div className="study-item" key={r.id}>
            <b>
              {r.id} · {r.effective} – {r.next}
            </b>
            <p>{r.notes.join(' · ') || 'No differing record dates listed.'}</p>
            <details>
              <summary>Counts and changes</summary>
              <dl className="values">
                {Object.entries(r.counts).map(([k, n]) => (
                  <div key={k}>
                    <dt>{k === 'runways' ? 'Runway table rows (includes pads)' : k}</dt>
                    <dd>
                      {number(n)}{' '}
                      {r.delta[k] != null ? ' (' + (r.delta[k] > 0 ? '+' : '') + number(r.delta[k]) + ')' : ''}
                    </dd>
                  </div>
                ))}
              </dl>
              <p>
                Airway source rows ·{' '}
                {Object.entries(r.airways)
                  .map(([k, n]) => k + ' ' + number(n))
                  .join(' · ')}
              </p>
              {!!r.added.length && <p>New IDs · {r.added.join(', ')}</p>}
              {!!r.dropped.length && <p>Absent IDs · {r.dropped.join(', ')}</p>}
              {!!r.shifted.length && <p>Moved over 0.001° · {r.shifted.join(', ')}</p>}
              <a className="inline-link" href={siteUrl('aero/') + r.id + '/provenance.json'} download>
                Source dates and digests
              </a>
            </details>
          </div>
        ))}
      </details>
      <p>{ids.length ? ids.join(' → ') : 'No airports in plan.'}</p>
      <p>
        Directory, airspace, runway data and routes ·{' '}
        {dateOK
          ? pages
            ? 'web package'
            : valid
              ? 'installed'
              : 'check installation'
          : 'outside effective dates'}
        . Sectional overview through zoom 7 · {sectionalInDate(m.now) ? sectional.effective : 'expired'}.
      </p>
      <p>
        {pages
          ? 'Keep a network connection for charts, reference indexes, weather and plates. Personal changes are saved in this browser.'
          : 'Remain connected to the local server. Internet required for current weather, notices, high-resolution charts, radar and street tiles.'}{' '}
        Cached reports can expire.
      </p>
      <details className="transfer">
        <summary>Offline PDFs · {items?.length ?? '—'}</summary>
        <p>
          Pin plates in the binder.{' '}
          {pages
            ? 'Reviewed approach plans support offline copies. Use Docs to keep other downloaded PDFs.'
            : 'Choose files individually here or in the viewer.'}{' '}
          PDF limit 20 MB each. The browser may reclaim this space.
        </p>
        <p>
          Stored {items ? asSize(items.reduce((n, i) => n + i.bytes, 0)) : 'unknown'} · estimated space left{' '}
          {quota != null ? asSize(quota) : 'unknown'}
        </p>
        {problem && (
          <p className="warn-inline" role="alert">
            {problem}
          </p>
        )}
        {!selected.length && (
          <button className="inline-link" onClick={() => m.activate('plates')}>
            Choose route plates
          </button>
        )}
        {selected.map((p) => {
          const url = plateURL(p.plate, p.cycle),
            found = items?.find((x) => x.url === url),
            valid = available(p, m.now)
          return (
            <div className="study-item" key={p.airport + url}>
              <b>
                {p.airport} · {p.plate[1]}
              </b>
              <p>
                {p.cycle} ·{' '}
                {!valid ? 'Inactive' : found ? 'Local · ' + asSize(found.bytes) : 'Requires internet'}
              </p>
              {valid && browserPlate(p.plate[2], p.cycle) && (
                <a className="inline-link" target="_blank" rel="noreferrer" href={url}>
                  Open FAA PDF
                </a>
              )}
              {((valid && !browserPlate(p.plate[2], p.cycle)) || found) && (
                <button
                  className="secondary"
                  disabled={!items || !!working}
                  onClick={() => toggle(url, found ? undefined : p)}
                >
                  {working === url ? 'Working…' : found ? 'Remove copy' : 'Save offline'}
                </button>
              )}
            </div>
          )
        })}
        {items
          ?.filter((x) => !selected.some((p) => plateURL(p.plate, p.cycle) === x.url))
          .map((x) => (
            <div className="study-item" key={x.url}>
              <small>
                {x.cycle} · {x.file} · {asSize(x.bytes)}{' '}
                {x.cycle !== cycle.plateCycle || !dateOK ? '· Inactive' : ''}
              </small>
              <button className="inline-link" disabled={!!working} onClick={() => toggle(x.url)}>
                Remove copy
              </button>
            </div>
          ))}
      </details>
      <button
        className="inline-link"
        onClick={() => {
          m.installation.retry()
          warn('')
          retry((t) => t + 1)
        }}
      >
        {pages ? 'Refresh storage and dates' : 'Recheck local status'}
      </button>
    </>
  )
}
