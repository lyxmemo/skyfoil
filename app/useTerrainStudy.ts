import { pages } from './hosting'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Model } from './model'
import type { ObstacleSet } from './obstacles'
import type { TerrainResult } from './terrainRead'
import { surfaceFacts } from './terrainGrid'
import { terrainJob } from './terrainJob'

type Status<T> = { id: string; data?: T; error?: string }
export function useTerrainStudy(m: Model) {
  const [width, selectWidth] = useState(0),
    [fine, higher] = useState(false),
    [attempt, retry] = useState(0)
  const { open } = m.profileCursor
  // Altitude, wind, time, aircraft and labels do not change the footprints.
  const coordinates = JSON.stringify(m.route.pts.map(({ lat, lon }) => ({ lat, lon })))
  const points = useMemo(() => JSON.parse(coordinates) as { lat: number; lon: number }[], [coordinates])
  const id = JSON.stringify([coordinates, width, fine, attempt]),
    key = JSON.stringify([coordinates, width])
  const [terrain, save] = useState<Status<TerrainResult>>()
  const [obstacles, report] = useState<Status<ObstacleSet>>()
  const pending = useRef<AbortController | undefined>(undefined)
  const prior = terrain?.id === id ? terrain : undefined
  const obstacle = obstacles?.id === key ? obstacles : undefined
  const data = prior?.data
  const facts = useMemo(() => (data ? surfaceFacts(data, m.route.alt) : undefined), [data, m.route.alt])
  useEffect(() => {
    if (!open || prior || points.length < 2) return
    const cancel = new AbortController()
    const { signal } = cancel
    // Debounce edits so repeated nudges cancel before any new tile downloads.
    const timer = setTimeout(() => {
      terrainJob({ points, width, fine }, signal)
        .then((data) => {
          if (!signal.aborted) save({ id, data })
        })
        .catch(() => {
          if (!signal.aborted) save({ id, error: 'Terrain unavailable. Check tile access and retry.' })
        })
    }, 120)
    return () => {
      clearTimeout(timer)
      cancel.abort()
    }
  }, [open, id, points, prior, width, fine])
  useEffect(() => {
    // A cancelled fetch is never a still-running check when the user returns
    // to this route or width. Keep completed checks available by footprint.
    report((prior) => (prior && !prior.data && !prior.error ? undefined : prior))
    return () => {
      pending.current?.abort()
      pending.current = undefined
    }
  }, [key])
  async function loadObstacles() {
    if (pending.current) return
    const cancel = new AbortController()
    pending.current = cancel
    report({ id: key })
    try {
      if (pages) {
        const { areaObstacles } = await import('./pages/mapData')
        const data = await areaObstacles({ points, width }, cancel.signal)
        if (!cancel.signal.aborted) report({ id: key, data })
        return
      }
      const response = await fetch('/api/study/obstacles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Skyfoil-Study': '1' },
        cache: 'no-store',
        signal: AbortSignal.any([AbortSignal.timeout(65000), cancel.signal]),
        body: JSON.stringify({ points, width }),
      })
      const result = await response.json()
      if (!response.ok || !Array.isArray(result.items) || !Number.isFinite(result.read))
        throw Error(result.error || 'Malformed FAA data.')
      if (!cancel.signal.aborted) report({ id: key, data: result })
    } catch (e) {
      if (!cancel.signal.aborted)
        report({
          id: key,
          error: (e instanceof Error ? e.message : 'Source unavailable.') + ' No obstacle assessment.',
        })
    } finally {
      if (pending.current === cancel) pending.current = undefined
    }
  }
  return {
    id,
    data,
    facts,
    error: prior?.error,
    busy: open && !prior,
    stale: !!terrain && !prior,
    width,
    selectWidth,
    fine,
    higher,
    retry: () => retry((n) => n + 1),
    obstacle,
    loadObstacles,
  }
}
export type TerrainStudy = ReturnType<typeof useTerrainStudy>
