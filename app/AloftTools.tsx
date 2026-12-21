import { lazy, Suspense, useState } from 'react'
import type { Model } from './model'
import type { Coord } from './core'
const Grid = lazy(() => import('./WindGrid'))
export function AloftTools({ m, p, expanded = false }: { m: Model; p: Coord; expanded?: boolean }) {
  const [shown, set] = useState(expanded)
  const grid = shown && (
    <Suspense fallback={<p>Opening wind profile…</p>}>
      <Grid m={m} p={p} />
    </Suspense>
  )
  return expanded ? (
    grid
  ) : (
    <details
      className="transfer"
      onToggle={(e) => {
        if (e.currentTarget.open) set(true)
      }}
    >
      <summary>Winds aloft · GFS point forecast</summary>
      {grid}
    </details>
  )
}
