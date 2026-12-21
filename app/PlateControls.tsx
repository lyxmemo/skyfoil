import { useState, useEffect } from 'react'
import { ExternalLink, FileText, Bookmark, ArrowUpRight } from 'lucide-react'
import { cycle, cycleEnd, cycleStart, plateLink, type Plate } from './core'
import { type Model } from './model'
import { planRegion, overlayReason, overlayCount } from './planView'
import { browserPlate, plateId, type PlateEntry, plateMatch, plateTerms } from './plateIndex'
import { cacheIndex, docEvent, asSize } from './offline'
import { FieldNotices } from './NoticeEvidence'
import { IconButton } from './ui'

export function currentEntry(m: Model, airport: string, plate: Plate): PlateEntry {
  const item = m.library.heads.get(plateId(airport, plate[2]))?.[0].value as PlateEntry | undefined
  return item?.cycle === cycle.plateCycle
    ? item
    : { airport, plate, cycle: cycle.plateCycle, bound: false, page: 1 }
}
export function OverlaySummary({ m, airport, plates }: { m: Model; airport: string; plates: Plate[] }) {
  const { approaches, reviewed, eligible } = overlayCount(airport, plates, m.now, m.clockWarning)
  if (!plates.length) return null
  return (
    <div className="overlay-summary">
      <b>
        Plan overlays · {eligible} of {approaches} approaches
      </b>
      <small>
        {!approaches
          ? 'No approach plates in this list.'
          : reviewed && !eligible
            ? 'Review clock and edition before placing charts.'
            : !reviewed
              ? 'No reviewed plan crops for this edition.'
              : 'Page 1 only · PDF checked on open.'}
        {approaches > reviewed && reviewed > 0 ? ' Other crops unverified.' : ''}
      </small>
    </div>
  )
}
export function PlateRow({ m, airport, plate }: { m: Model; airport: string; plate: Plate }) {
  const [k, name, file] = plate
  const current = currentEntry(m, airport, plate)
  if (m.now < cycleStart || m.now >= cycleEnd)
    return <p className="warn-inline">{name} · Check current edition</p>
  const key = plateId(airport, file)
  const index = m.library.heads.get(key)?.[0].value as PlateEntry | undefined
  const reason = overlayReason(current, m.now, 1, m.clockWarning)
  const stale = index?.bound && index.cycle !== current.cycle
  return (
    <>
      <div className="plate-row">
        <button className="read-plate" onClick={() => m.openPlate(current)} title={'Read ' + name}>
          <FileText size={15} />
          <span className="grow">
            {name}
            {!reason ? (
              <small className="reviewed-crop">Plan view overlay · reviewed</small>
            ) : (
              <small>
                {browserPlate(file, current.cycle) ? 'FAA PDF' : 'Read only'} · {reason}
              </small>
            )}
            {stale && <small>Binder has an older edition</small>}
          </span>
          <small>{k}</small>
        </button>
        <IconButton
          icon={Bookmark}
          active={current.bound}
          title={(current.bound ? 'Unpin ' : 'Pin ') + name}
          size={16}
          click={() => m.library.put(key, { ...current, bound: !current.bound })}
        />
        <a
          href={plateLink(file)}
          target="_blank"
          rel="noreferrer"
          aria-label={'FAA PDF · ' + name}
          title="FAA PDF"
        >
          <ExternalLink size={15} />
        </a>
      </div>
      {m.cat.indexed.has(airport) && <FieldNotices brief m={m} a={m.cat.indexed.get(airport)!} plate={plate} />}
    </>
  )
}
export function Binder({ m, catalog }: { m: Model; catalog: Record<string, Plate[]> }) {
  const [filter, set] = useState('')
  const [local, read] = useState<Awaited<ReturnType<typeof cacheIndex>>>()
  useEffect(() => {
    let active = true
    const update = () => {
      cacheIndex()
        .then((items) => {
          if (active) read(items)
        })
        .catch(() => {})
    }
    update()
    window.addEventListener(docEvent, update)
    return () => {
      active = false
      window.removeEventListener(docEvent, update)
    }
  }, [])
  const ids = m.route.pts.filter((w) => w.kind === 'airport').map((p) => p.id)
  const order = (p: PlateEntry) => (ids.includes(p.airport) ? ids.indexOf(p.airport) : Infinity)
  const items = m.library
    .all<PlateEntry>('plate/')
    .filter((v) => v.bound || v.bookmarks?.length || v.note || v.notices?.length)
    .sort((a, b) => order(a) - order(b) || a.airport.localeCompare(b.airport))
  const terms = plateTerms(filter)
  const matches = items.filter((p) =>
    plateMatch(p.plate, terms, [p.airport, p.note, p.folder].join(' ').toUpperCase()),
  )
  return (
    <div className="plate-binder">
      <div className="input-wrap">
        <input
          aria-label="Search binder notes or charts"
          placeholder="Chart, airport, folder or note"
          value={filter}
          onChange={(e) => set(e.target.value)}
        />
      </div>
      <p className="muted">
        In flight plan order, then by airport. Use Save offline when available, or add a downloaded PDF in Docs.
        Dates still apply.
      </p>
      {matches.map((v) => {
        const key = plateId(v.airport, v.plate[2])
        const valid =
          m.now >= cycleStart &&
          m.now < cycleEnd &&
          v.cycle === cycle.plateCycle &&
          catalog[v.airport]?.some((p) => p[2] === v.plate[2])
        const cached = local?.find((x) => x.file === v.plate[2] && x.cycle === v.cycle)
        return (
          <section key={key} className="revision">
            <b>
              {v.airport} · {v.folder || 'My plates'}
            </b>{' '}
            <small>
              · {v.cycle} · p. {v.page} ·{' '}
              {cached ? 'Local ' + asSize(cached.bytes) : local ? 'Online required' : 'Offline status unknown'}
            </small>
            {valid ? (
              <PlateRow m={m} airport={v.airport} plate={v.plate} />
            ) : (
              <>
                <p className="warn-inline">{v.plate[1]} · Edition unavailable. Review the current index.</p>
                {cached && planRegion(v.airport, v.plate[2], v.cycle) && (
                  <button className="inline-link" onClick={() => m.openPlate(v)}>
                    Read archived copy · {v.cycle}
                  </button>
                )}
                {m.cat.indexed.has(v.airport) && (
                  <button
                    className="inline-link"
                    onClick={() => m.show(m.cat.indexed.get(v.airport)!, 'Charts')}
                  >
                    Review {v.airport}
                    <ArrowUpRight size={14} />
                  </button>
                )}
                <button
                  className="inline-link"
                  onClick={() =>
                    m.library.put(key, { ...v, bound: false, notices: [], bookmarks: [], folder: '', note: '' })
                  }
                >
                  Remove from binder
                </button>
              </>
            )}
            {v.note && <p>{v.note}</p>}
          </section>
        )
      })}
      {!matches.length && (
        <div className="empty">
          {items.length ? 'No matching charts.' : 'Pin a plate or add a note to collect it here.'}
        </div>
      )}
    </div>
  )
}
