'use client'
import { useState, useMemo, useEffect } from 'react'
import { quantity, rangeText } from './units'
import DocumentLibrary from './DocumentLibrary'
import { PlateRow, Binder, OverlaySummary } from './PlateControls'
import { Search, ChevronRight } from 'lucide-react'
import { cycle, cycleEnd, cycleStart, bundle, distance, type Airport, type Plate } from './core'
import { PanelHead, Loading, External, Close, Tabs } from './ui'
import type { Model } from './model'

import { planRegion, overlayCount } from './planView'
import { plateGroups, plateMatch, plateTerms } from './plateIndex'
const sortPlate = (a: Plate, b: Plate) => +(b[0] === 'APD') - +(a[0] === 'APD') || a[1].localeCompare(b[1])
export default function Plates({ m }: { m: Model }) {
  const [catalog, set] = useState<Record<string, Plate[]>>()
  const [q, search] = useState(''),
    [tab, scope] = useState('All'),
    [code, group] = useState('')
  const [take, more] = useState(20),
    [error, fail] = useState(false),
    [retry, again] = useState(0)
  const [openId, show] = useState(m.selection?.type === 'airport' ? m.selection.p.id : '')
  const expired = m.now >= cycleEnd || (m.now > 0 && m.now < cycleStart)
  useEffect(() => {
    let running = true
    fail(false)
    bundle<Record<string, Plate[]>>('plates')
      .then((c) => {
        if (running) set(c)
      })
      .catch(() => {
        if (running) fail(true)
      })
    return () => {
      running = false
    }
  }, [retry])
  const view = m.view
  const rows = useMemo(() => {
    if (tab === 'Docs' || tab === 'Binder' || !catalog || !view) return []
    const terms = plateTerms(q)
    const fields =
      tab === 'Route'
        ? m.route.pts.filter((p) => p.kind === 'airport').map((p) => p.id)
        : tab === 'Saved'
          ? m.favorites
          : null
    const result: { a: Airport; list: Plate[]; dist: number; rank: number }[] = []
    for (const [id, plates] of Object.entries(catalog)) {
      const a = m.cat.indexed.get(id)
      if (!a || (fields && !fields.includes(a.id))) continue
      const label = id + ' ' + a.lid + ' ' + m.cat.labels.get(a)
      const other = terms.filter((t) => !label.includes(t))
      const list = plates.filter(
        (plate) =>
          (code === 'overlay' ? !!planRegion(a.id, plate[2], cycle.plateCycle) : !code || plate[0] === code) &&
          plateMatch(plate, terms, label),
      )
      if (!list.length) continue
      const rank = fields
        ? fields.indexOf(id)
        : terms.some((t) => t === id || t === a.lid)
          ? 0
          : other.length
            ? 2
            : 1
      result.push({ a, list, rank, dist: distance(view.center, a) })
    }
    return result.sort((a, b) => a.rank - b.rank || a.dist - b.dist)
  }, [catalog, tab, code, q, m.cat, m.rev, m.route.pts, m.favorites, view])
  return (
    <>
      <PanelHead
        title="Plates"
        sub={
          tab === 'Docs'
            ? 'Personal documents · stored locally'
            : tab === 'Binder'
              ? 'Personal chart binder'
              : !catalog || !view
                ? error
                  ? 'FAA index unavailable'
                  : 'Loading chart index…'
                : 'FAA ' +
                  cycle.plateCycle +
                  ' · ' +
                  quantity(rows.length, 'airport') +
                  ' · ' +
                  quantity(
                    rows.reduce((n, row) => n + row.list.length, 0),
                    'chart',
                  )
        }
        close={() => m.choose(null)}
      />
      <Tabs
        options={['All', 'Route', 'Saved', 'Binder', 'Docs']}
        value={tab}
        set={(k) => {
          scope(k)
          more(20)
          show('')
        }}
      />
      {tab !== 'Docs' && tab !== 'Binder' && (
        <div className="filter-block">
          <div className="input-wrap">
            <Search size={16} />
            <input
              placeholder="Airport, runway or procedure"
              aria-label="Search plates"
              value={q}
              spellCheck={false}
              onChange={(e) => {
                search(e.target.value)
                more(20)
                show('')
              }}
            />
            {q && <Close click={() => search('')} title="Clear plate search" />}
          </div>
          <select
            aria-label="Procedure type"
            value={code}
            onChange={(e) => {
              group(e.target.value)
              more(20)
              show('')
            }}
          >
            <option value="">All chart types</option>
            <option value="overlay">Reviewed map overlays</option>
            {Object.entries(plateGroups)
              .filter(([k]) => k !== 'CVFP')
              .map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
          </select>
        </div>
      )}
      <div className="scroll-pane plate-index" key={tab + q + code}>
        {tab === 'Docs' ? (
          <DocumentLibrary m={m} />
        ) : error ? (
          <div className="empty">
            Chart index unavailable.
            <button className="inline-link" onClick={() => again((x) => x + 1)}>
              Retry
            </button>
          </div>
        ) : !catalog ? (
          <Loading>Opening plate index…</Loading>
        ) : tab === 'Binder' ? (
          <Binder m={m} catalog={catalog} />
        ) : (
          <>
            {expired && (
              <div className="advisory">
                This index is outside its effective dates. Check the current FAA publication.
              </div>
            )}
            {rows.slice(0, take).map(({ a, list, dist }) => {
              const expanded = openId === a.id || rows.length === 1
              return (
                <div key={a.id} className="plate-group">
                  <button
                    className="plate-toggle"
                    aria-expanded={expanded}
                    onClick={() => show(expanded && rows.length > 1 ? '' : a.id)}
                  >
                    <span className="grow">
                      <strong>{a.id}</strong>
                      <small>
                        {quantity(list.length, 'chart')} ·{' '}
                        {quantity(overlayCount(a.id, list, m.now, m.clockWarning).eligible, 'overlay')} ·{' '}
                        {rangeText(dist, m.prefs.metric)}
                      </small>
                      <span className="result-name">
                        {a.name}, {a.st}
                      </span>
                    </span>
                    <ChevronRight size={16} />
                  </button>
                  {expanded && (
                    <div className="plates">
                      <OverlaySummary m={m} airport={a.id} plates={list} />
                      <button className="inline-link" onClick={() => m.show(a, 'Charts', true)}>
                        View {a.id} on map
                        <ChevronRight size={15} />
                      </button>
                      {[...list].sort(sortPlate).map(([k, name, file], i) =>
                        expired ? (
                          <p className="muted" key={file + i}>
                            {name}
                          </p>
                        ) : (
                          <PlateRow key={file + i} m={m} airport={a.id} plate={[k, name, file]} />
                        ),
                      )}
                    </div>
                  )}
                </div>
              )
            })}
            {!rows.length && (
              <div className="empty">
                {q || code ? (
                  <>
                    {code === 'overlay'
                      ? 'No reviewed overlays for this selection.'
                      : 'No charts match these filters.'}
                    <button
                      className="inline-link"
                      onClick={() => {
                        search('')
                        group('')
                        more(20)
                        show('')
                      }}
                    >
                      Clear filters
                    </button>
                  </>
                ) : tab === 'Route' ? (
                  <>
                    No charts indexed for the airports on this route.
                    <button className="inline-link" onClick={() => m.activate('route')}>
                      Review flight plan
                    </button>
                  </>
                ) : tab === 'Saved' ? (
                  <>
                    No charts indexed for your saved airports.
                    <button className="inline-link" onClick={() => m.activate('airports')}>
                      Browse airports
                    </button>
                  </>
                ) : (
                  <>
                    No indexed charts for this selection.{' '}
                    <button className="inline-link" onClick={() => again((x) => x + 1)}>
                      Reload index
                    </button>
                  </>
                )}
              </div>
            )}
            {rows.length > take && (
              <button className="more" onClick={() => more(take + 30)}>
                Show more airports
              </button>
            )}
          </>
        )}
      </div>
      {tab !== 'Docs' && (
        <div className="plate-valid">
          <span>
            {cycle.effective} – {cycle.next}
          </span>
          <External href="https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/dtpp/">
            FAA d-TPP
          </External>
        </div>
      )}
    </>
  )
}
