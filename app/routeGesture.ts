import { inverse, type Pixel, type View } from './basemap'
import type { Waypoint } from './core'
import { legAt, routeHit, type Drop } from './legEdit'

type Drag = {
  id: number
  drop: Drop
  route: Waypoint[]
  start: Pixel
  moved: boolean
  touch: boolean
}
type RouteMap = {
  view: () => View | undefined
  editableRoute: () => Waypoint[] | undefined
  phaseHit: (pos: Pixel) => boolean
  pan: (enabled: boolean) => void
  hideTip: () => void
  refresh: () => void
  review: (drop: Drop) => void
}

// A drag can only request a preview. A route edit is never committed here.
// The same handlers run on mouse, pen and touch input. Leaflet owns a touch
// until the stationary hold finishes, and gets it back on a second contact.
export function bindRouteGesture(panel: HTMLElement, map: RouteMap) {
  const win = panel.ownerDocument.defaultView!
  let pointer: Drag | undefined,
    hold: Drag | undefined,
    timer = 0,
    skipClick = 0
  const blockClick = () => performance.now() < skipClick
  function cursor(e: MouseEvent) {
    const rect = panel.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) * panel.clientWidth) / rect.width,
      y: ((e.clientY - rect.top) * panel.clientHeight) / rect.height,
    }
  }
  function cancelHold() {
    win.clearTimeout(timer)
    hold = undefined
  }
  function begin(d: Drag) {
    if (map.editableRoute() !== d.route) return
    try {
      panel.setPointerCapture(d.id)
    } catch {
      return
    }
    pointer = d
    if (d.touch) map.pan(false)
    map.hideTip()
    panel.style.cursor = 'grabbing'
    map.refresh()
  }
  function stop(review = false) {
    if (!pointer) return
    const { drop, id, route, moved, touch } = pointer
    pointer = undefined
    if (touch) map.pan(true)
    if (!review || moved) skipClick = performance.now() + 400
    if (panel.hasPointerCapture(id)) panel.releasePointerCapture(id)
    if (review && moved && route === map.editableRoute()) map.review(drop)
    panel.style.cursor = 'grab'
    map.refresh()
  }
  function cancel() {
    cancelHold()
    stop()
  }
  function otherContact(e: PointerEvent) {
    const pending = hold || pointer
    if (pending && pending.id !== e.pointerId && e.pointerType === 'touch') cancel()
  }
  function start(e: PointerEvent) {
    if (!e.isPrimary || hold || pointer) {
      cancel()
      return
    }
    if (e.button !== 0) return
    const view = map.view(),
      route = map.editableRoute()
    if (!view || !route) return
    const pos = cursor(e),
      touch = e.pointerType === 'touch'
    if (map.phaseHit(pos)) return
    const target = routeHit(view, route, pos, touch)
    if (!target) return
    const d: Drag = {
      id: e.pointerId,
      route,
      drop: { ...target, point: inverse(view, pos), dragged: true },
      start: pos,
      moved: false,
      touch,
    }
    if (touch) {
      hold = d
      timer = win.setTimeout(() => {
        if (hold !== d) return
        cancelHold()
        begin(d)
      }, 360)
    } else {
      e.preventDefault()
      e.stopPropagation()
      begin(d)
    }
  }
  function move(e: PointerEvent) {
    const pending = hold || pointer
    if (!pending || pending.id !== e.pointerId) return
    const view = map.view()
    if (!view || pending.route !== map.editableRoute()) return cancel()
    const pos = cursor(e)
    const moved = Math.hypot(pending.start.x - pos.x, pending.start.y - pos.y)
    if (hold) {
      if (moved > 7) cancelHold()
      return
    }
    e.preventDefault()
    e.stopPropagation()
    if (moved >= 3) pending.moved = true
    pending.drop.point = inverse(view, pos)
    map.refresh()
  }
  function finish(e: PointerEvent) {
    if (e.pointerId === hold?.id) cancelHold()
    if (e.pointerId !== pointer?.id) return
    if (e.type === 'pointerup') move(e)
    stop(e.type === 'pointerup')
  }
  function esc(e: KeyboardEvent) {
    if ((pointer || hold) && e.key === 'Escape') {
      e.stopImmediatePropagation()
      e.preventDefault()
      cancel()
    }
  }
  function context(e: MouseEvent) {
    if (hold || pointer || blockClick() || ('pointerType' in e && e.pointerType === 'touch')) {
      e.preventDefault()
      return
    }
    const view = map.view(),
      route = map.editableRoute()
    if (!view || !route) return
    const pos = cursor(e),
      at = legAt(view, route, pos, Infinity, false)
    if (at < 1) return
    e.preventDefault()
    e.stopPropagation()
    map.review({ at, point: inverse(view, pos), dragged: true })
  }
  const capture = { capture: true, passive: false }
  panel.addEventListener('pointerdown', start, capture)
  panel.addEventListener('pointermove', move, capture)
  panel.addEventListener('pointerup', finish, capture)
  panel.addEventListener('pointercancel', finish, capture)
  panel.addEventListener('lostpointercapture', finish, capture)
  panel.addEventListener('contextmenu', context, capture)
  win.addEventListener('pointerdown', otherContact, capture)
  win.addEventListener('keydown', esc, capture)
  win.addEventListener('blur', cancel)
  return {
    preview: () => pointer?.drop,
    cancelHold,
    blockClick,
    dispose() {
      cancel()
      panel.removeEventListener('pointerdown', start, capture)
      panel.removeEventListener('pointermove', move, capture)
      panel.removeEventListener('pointerup', finish, capture)
      panel.removeEventListener('pointercancel', finish, capture)
      panel.removeEventListener('lostpointercapture', finish, capture)
      panel.removeEventListener('contextmenu', context, capture)
      win.removeEventListener('pointerdown', otherContact, capture)
      win.removeEventListener('keydown', esc, capture)
      win.removeEventListener('blur', cancel)
    },
  }
}
