import { Component, Suspense, memo, useLayoutEffect, useRef, type ReactNode } from 'react'
import { ArrowLeft, Pin, PinOff, LocateFixed } from 'lucide-react'
import { type Model, type Screen } from './model'
import { profileName, navlog } from './performance'
import { distance, duration, type Coord } from './core'
import { project } from './basemap'
import { IconButton } from './ui'

// Local updates replace the asset set. Keep the active map and the other open
// panels alive if a tab from an older build asks for a chunk that no longer exists.
export class PaneLoader extends Component<{ children: ReactNode; close?: () => void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (this.state.failed)
      return (
        <div className="load-error" role="alert">
          <b>Panel unavailable</b>
          <p>Check the local server. Save or export open work before reloading this page.</p>
          {this.props.close && (
            <button className="secondary" onClick={this.props.close}>
              Close
            </button>
          )}
          <button className="secondary" onClick={() => location.reload()}>
            Reload page
          </button>
        </div>
      )
    return (
      <Suspense
        fallback={
          <div className="pending-panel" role="status">
            Opening panel…
          </div>
        }
      >
        {this.props.children}
      </Suspense>
    )
  }
}
// Keep the user's drafts, list size, selection and scroll offsets while inspecting a detail.
// Hidden lists do not re-run directory searches or profile sampling on every map move.
export const Slot = memo(
  function Slot({ show, name, children }: { show: boolean; name: string; children: ReactNode }) {
    const seen = useRef(false),
      root = useRef<HTMLDivElement>(null)
    const positions = useRef(new Map<Element, number>())
    if (show) seen.current = true
    useLayoutEffect(() => {
      if (!show) return
      for (const [el, top] of positions.current) if (el.isConnected) el.scrollTop = top
    }, [show])
    if (!seen.current) return null
    return (
      <div
        ref={root}
        className={'dock-page ' + name + '-page'}
        hidden={!show}
        onScrollCapture={(e) => {
          const el = e.target as HTMLElement
          if (!show || !el.matches?.('.scroll-pane,.dock-page')) return
          for (const node of positions.current.keys()) if (!node.isConnected) positions.current.delete(node)
          positions.current.set(el, el.scrollTop)
        }}
      >
        <PaneLoader>{children}</PaneLoader>
      </div>
    )
  },
  (a, b) => a.name === b.name && !a.show && !b.show,
)
const names: Record<Screen, string> = {
  map: 'Map',
  airports: 'Airport results',
  weather: 'Weather results',
  plates: 'Plate results',
  route: 'Flight plan',
  saved: 'Saved',
}
export function DetailBar({
  m,
  back,
  pinned,
  pin,
  restore,
}: {
  m: Model
  back: Screen | null
  pinned: boolean
  pin: () => void
  restore: () => void
}) {
  const s = m.selection
  if (!s) return null
  const p: Coord = s.type === 'leg' ? s.p.from : s.p
  const v = m.view,
    pos = v && project(v, p)
  const outside = v && pos && (pos.x < 0 || pos.y < 0 || pos.x > v.width || pos.y > v.height)
  return (
    <div className="detail-bar">
      {back && (
        <button className="return-link" onClick={restore}>
          <ArrowLeft size={15} />
          {names[back]}
        </button>
      )}
      <span className="grow">
        {outside && v
          ? distance(p, v.center).toFixed(0) + ' NM from center'
          : pinned
            ? 'Pinned'
            : !back
              ? 'Map selection'
              : ''}
      </span>
      <IconButton
        icon={LocateFixed}
        title="Locate selected object"
        click={() => m.go(p, Math.max(9, m.view?.zoom || 0))}
        size={16}
      />
      <IconButton
        icon={pinned ? PinOff : Pin}
        title={pinned ? 'Unpin selection' : 'Pin selection'}
        click={pin}
        active={pinned}
        size={15}
      />
    </div>
  )
}
export function RouteStrip({ m }: { m: Model }) {
  const r = m.route
  const { nm: total, hours } = navlog(r)
  return (
    <div className="route-strip">
      <b>
        {r.pts[0]?.id || 'No origin'} → {r.pts.length > 1 ? r.pts.at(-1)?.id : 'No destination'}
      </b>
      <span>
        {profileName(r)} · {r.speed} kt · {total.toFixed(1)} NM · {duration(hours)}
      </span>
    </div>
  )
}
