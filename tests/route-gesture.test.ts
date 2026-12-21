import test from 'node:test'
import assert from 'node:assert/strict'
import { geodesic, pointWay, type Waypoint, type Route } from '../app/core'
import { project, viewAt } from '../app/basemap'
import { type Drop } from '../app/legEdit'
import { bindRouteGesture } from '../app/routeGesture'
import { openEdit, pointPreview } from '../app/waypointEdit'
import { navlog } from '../app/performance'

const a: Waypoint = { id: 'KPAE', name: 'Paine Field', kind: 'airport', lat: 47.907318, lon: -122.282094 }
const b: Waypoint = { id: '0S9', name: 'Jefferson County', kind: 'airport', lat: 48.053806, lon: -122.810639 }
const p = pointWay({ lat: 48.038, lon: -122.403 })
const base: Route = { pts: [a, p, b], speed: 120, burn: 9, alt: 5500, departure: '2026-12-20T21:00' }
const view = viewAt(1111, 860, 10, p)
const pt = project(view, p),
  line = project(view, geodesic(p, b, 0.5))
const dest = project(view, { lat: 48.096578, lon: -122.493695 })
// Deterministic event targets use the same listeners and projections as ChartMap.
// A CSS transform on the container must not shift the release coordinate.
function setup() {
  const pan: boolean[] = [],
    reviews: Drop[] = []
  let captured: number | undefined
  let live: Waypoint[] | undefined = base.pts
  let task: (() => void) | undefined,
    due = 0,
    now = 0
  const win = Object.assign(new EventTarget(), {
    setTimeout(f: () => void, ms: number) {
      task = f
      due = now + ms
      return 1
    },
    clearTimeout() {
      task = undefined
    },
  })
  const panel = Object.assign(new EventTarget(), {
    ownerDocument: { defaultView: win },
    style: { cursor: '' },
    clientWidth: view.width,
    clientHeight: view.height,
    getBoundingClientRect: () => ({ left: 12, top: 26, width: view.width / 2, height: view.height / 2 }),
    setPointerCapture: (id: number) => {
      captured = id
    },
    hasPointerCapture: (id: number) => captured === id,
    releasePointerCapture: () => {
      captured = undefined
    },
  })
  const g = bindRouteGesture(panel as unknown as HTMLElement, {
    view: () => view,
    editableRoute: () => live,
    phaseHit: (pos) => pos.x < 5,
    pan: (v) => pan.push(v),
    hideTip: () => {},
    refresh: () => {},
    review: (d) => reviews.push(d),
  })
  function send(type: string, pos = pt, pointerType = 'touch', pointerId = 1, outside = false) {
    const e = Object.assign(new Event(type, { cancelable: true }), {
      pointerType,
      pointerId,
      isPrimary: pointerId === 1,
      button: 0,
      clientX: pos.x / 2 + 12,
      clientY: pos.y / 2 + 26,
    })
    if (type === 'pointerdown') win.dispatchEvent(e)
    if (!outside) panel.dispatchEvent(e)
    return e.defaultPrevented
  }
  function tick(ms: number) {
    now += ms
    if (task && now >= due) {
      const f = task
      task = undefined
      f()
    }
  }
  function preview() {
    const edit = { ...reviews[0], base }
    return pointPreview(edit, openEdit(edit), base).plan!
  }
  return {
    win,
    g,
    pan,
    reviews,
    send,
    tick,
    preview,
    captured: () => captured,
    changed: () => {
      live = [...base.pts]
    },
  }
}

for (const kind of ['touch', 'mouse', 'pen'])
  test('R05: ' + kind + ' drag of PT 2 reviews one replacement, with suppression of the trailing click', () => {
    const t = setup()
    assert.equal(t.send('pointerdown', pt, kind), kind !== 'touch')
    if (kind === 'touch') {
      t.tick(359)
      assert.equal(t.g.preview(), undefined)
      assert.equal(t.send('contextmenu', pt, kind), true)
      t.tick(1)
    }
    assert.equal(t.captured(), 1)
    assert.equal(t.g.preview()?.replace, true)
    assert.equal(t.g.preview()?.at, 1)
    t.send('pointermove', dest, kind)
    assert.equal(t.reviews.length, 0)
    assert.ok(Math.abs(t.g.preview()!.point.lat - 48.096578) < 1e-9)
    t.send('pointerup', dest, kind)
    assert.equal(t.g.preview(), undefined)
    assert.ok(t.g.blockClick())
    assert.equal(t.captured(), undefined)
    assert.deepEqual(t.pan, kind === 'touch' ? [false, true] : [])
    assert.equal(t.reviews.length, 1)
    const plan = t.preview()
    assert.equal(plan.next.length, 3)
    assert.equal(plan.next[0], a)
    assert.equal(plan.next[2], b)
    assert.equal(plan.label, 'Move #2 → 48.096578, -122.493695')
    assert.equal(plan.nm.toFixed(1), '27.2')
    const next = navlog({ ...base, pts: plan.next }),
      old = navlog(base)
    assert.notEqual(next.fuel, old.fuel)
    assert.notEqual(next.eta, old.eta)
    assert.ok(next.rows.every((r, i) => r.nm !== old.rows[i].nm))
    assert.equal(base.pts[1], p)
    assert.equal(t.send('contextmenu', dest, kind), true)
    assert.equal(t.reviews.length, 1)
    t.g.dispose()
  })
test('R05: a quick pan or an ordinary tap does not claim the map or open the editor', () => {
  for (const action of ['tap', 'pan', 'mapDrag', 'blur', 'escape']) {
    const t = setup()
    t.send('pointerdown')
    t.tick(100)
    if (action === 'tap') t.send('pointerup')
    if (action === 'pan') assert.equal(t.send('pointermove', { ...pt, x: pt.x + 8 }), false)
    if (action === 'mapDrag') t.g.cancelHold()
    if (action === 'blur') t.win.dispatchEvent(new Event('blur'))
    if (action === 'escape') t.win.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }))
    t.tick(500)
    assert.equal(t.captured(), undefined)
    t.send('pointerup', dest)
    assert.deepEqual(t.pan, [])
    assert.deepEqual(t.reviews, [])
    t.g.dispose()
  }
})
test('R05: a second contact before or after the hold, including outside the map, yields to pinch', () => {
  for (const elapsed of [90, 365])
    for (const outside of [true, false]) {
      const t = setup()
      t.send('pointerdown')
      t.tick(elapsed)
      if (elapsed > 360) t.send('pointermove', dest)
      assert.equal(t.send('pointerdown', line, 'touch', 2, outside), false)
      assert.equal(t.captured(), undefined)
      assert.equal(t.g.preview(), undefined)
      t.tick(800)
      assert.equal(t.send('pointermove', dest), false)
      t.send('pointerup', line, 'touch', 2, outside)
      t.send('pointerup', dest)
      assert.deepEqual(t.reviews, [])
      assert.deepEqual(t.pan, elapsed > 360 ? [false, true] : [])
      t.g.dispose()
    }
})
test('R05: lost capture, cancellation, Escape, revision, blur and unmount never review a partial drag', () => {
  for (const action of ['pointercancel', 'lostpointercapture', 'escape', 'changed', 'blur', 'unmount']) {
    const t = setup()
    t.send('pointerdown')
    t.tick(360)
    t.send('pointermove', dest)
    if (action === 'escape') t.win.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }))
    else if (action === 'blur') t.win.dispatchEvent(new Event('blur'))
    else if (action === 'changed') t.changed()
    else if (action === 'unmount') t.g.dispose()
    else t.send(action)
    t.send('pointerup', dest)
    assert.deepEqual(t.pan, [false, true])
    assert.equal(t.captured(), undefined)
    assert.deepEqual(t.reviews, [])
    assert.equal(t.g.preview(), undefined)
    t.g.dispose()
    t.send('pointerdown', pt, 'mouse')
    assert.equal(t.g.preview(), undefined)
  }
})
test('R05: a leg creates an insertion, a published endpoint never becomes a draggable free point', () => {
  for (const kind of ['touch', 'mouse']) {
    const t = setup()
    t.send('pointerdown', project(view, a), kind)
    t.tick(500)
    t.send('pointerup', dest, kind)
    assert.equal(t.reviews.length, 0)
    t.send('pointerdown', line, kind)
    t.tick(500)
    assert.equal(t.g.preview()?.replace, false)
    t.send('pointerup', dest, kind)
    assert.equal(t.reviews.length, 1)
    const plan = t.preview()
    assert.equal(plan.at, 2)
    assert.equal(plan.next.length, 4)
    assert.deepEqual(plan.next, [a, p, plan.point, b])
    t.g.dispose()
  }
})
