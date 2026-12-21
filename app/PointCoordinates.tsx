import { useId } from 'react'
import { type DecimalPair, nudgeCoordinate, readDecimalPair } from './coordinates'

type Props = { value: DecimalPair; onChange: (v: DecimalPair) => void }
export function PointCoordinates({ value, onChange }: Props) {
  const id = useId()
  const { error } = readDecimalPair(value)
  function set(i: number, text: string) {
    const next: DecimalPair = [...value]
    next[i] = text
    onChange(next)
  }
  return (
    <>
      <div className="edit-coords">
        {['Latitude', 'Longitude'].map((label, i) => (
          <label key={label}>
            {label}
            <input
              type="text"
              autoComplete="off"
              className="field"
              value={value[i]}
              aria-describedby={id}
              aria-invalid={!!error}
              spellCheck={false}
              onChange={(e) => set(i, e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
                e.preventDefault()
                const next = nudgeCoordinate(value[i], e.key === 'ArrowUp', e.shiftKey)
                if (next !== value[i]) set(i, next)
              }}
            />
          </label>
        ))}
      </div>
      <p id={id} className={error ? 'warn-inline' : 'subtle'}>
        {error || 'WGS84 · ↑ ↓ adjusts 0.0001°. Hold Shift for 0.001°.'}
      </p>
    </>
  )
}
