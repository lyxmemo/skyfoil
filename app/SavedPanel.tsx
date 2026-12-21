'use client'
import { Slot } from './PanelStack'
import { lazy, Suspense, useState } from 'react'
import { Star, X } from 'lucide-react'
import { MyPoints } from './PointLibrary'
import { RecentFields } from './FieldTools'
import { PlanLibrary } from './PlanLibrary'
import { LibraryTools } from './LibraryTools'
import { type Model } from './model'
import { type Airport } from './core'
import { IconButton, Result, PanelHead, Tabs, Loading } from './ui'
const ChecklistLibrary = lazy(() => import('./ChecklistLibrary'))
const TrackReview = lazy(() => import('./TrackReview'))
const Logbook = lazy(() => import('./Logbook'))
export default function Saved({ m }: { m: Model }) {
  const [sort, change] = useState(false)
  const [tab, select] = useState('Library')
  const pins = m.favorites.map((k) => m.cat.indexed.get(k)).filter(Boolean) as Airport[]
  return (
    <>
      <PanelHead title="Saved" sub="Stored in this browser" close={() => m.choose(null)} />
      <Tabs options={['Library', 'Logbook', 'Tracks', 'Checks']} value={tab} set={select} />
      <Slot name="library" show={tab === 'Library'}>
        <div className="scroll-pane detail-body saved">
          <LibraryTools m={m} />
          <RecentFields m={m} />
          <MyPoints m={m} />
          <div className="section-heading">
            <h3>Airports</h3>
            <span className="count">{pins.length}</span>
            {pins.length > 1 && (
              <button className="inline-link" onClick={() => change(!sort)}>
                {sort ? 'Recent' : 'Sort A–Z'}
              </button>
            )}
          </div>
          {pins.length ? (
            (sort ? [...pins].sort((a, b) => a.id.localeCompare(b.id)) : pins).map((p) => (
              <div className="saved-airport" key={p.id}>
                <Result m={m} p={p} onClick={() => m.show(p, undefined, true)} />
                <IconButton title={'Unsave ' + p.id} icon={X} click={() => m.toggleFav(p.id)} size={16} />
              </div>
            ))
          ) : (
            <div className="empty">
              <Star size={22} />
              Use the star on an airport to find it here.
              <button className="inline-link" onClick={() => m.activate('airports')}>
                Browse airports
              </button>
            </div>
          )}
          {m.favorites
            .filter((k) => !m.cat.indexed.has(k))
            .map((k) => (
              <div key={k} className="row-actions">
                <span>{k} · directory match unavailable</span>
                <button className="inline-link" onClick={() => m.toggleFav(k)}>
                  Remove
                </button>
              </div>
            ))}
          <PlanLibrary m={m} />
        </div>
      </Slot>
      <Slot name="track" show={tab === 'Tracks'}>
        <div className="scroll-pane detail-body">
          <Suspense fallback={<Loading>Opening track tools…</Loading>}>
            <TrackReview m={m} />
          </Suspense>
        </div>
      </Slot>
      <Slot name="checks" show={tab === 'Checks'}>
        <div className="scroll-pane detail-body">
          <Suspense fallback={<Loading>Opening checklists…</Loading>}>
            <ChecklistLibrary m={m} />
          </Suspense>
        </div>
      </Slot>
      <Slot name="logbook" show={tab === 'Logbook'}>
        <div className="scroll-pane detail-body">
          <Suspense fallback={<Loading>Opening logbook…</Loading>}>
            <Logbook m={m} />
          </Suspense>
        </div>
      </Slot>
    </>
  )
}
