import type { Prefs } from './model'
import type { Waypoint } from './core'

export function matchIds(group: string, points: Waypoint[]) {
  const seen = new Map<string, number>()
  return points.map((p) => {
    const stem =
      group + '-' + encodeURIComponent(JSON.stringify([p.kind, p.uid, p.id, p.type, p.lat, p.lon, p.st]))
    const occurrence = seen.get(stem) || 0
    seen.set(stem, occurrence + 1)
    return occurrence ? stem + '-' + occurrence : stem
  })
}

export function moveMatch(ids: string[], current: string, key: string) {
  if (!ids.length) return ''
  const down = key === 'ArrowDown',
    i = ids.indexOf(current)
  if (i === -1) return down ? ids[0] : ids.at(-1)!
  return ids[(i + (down ? 1 : -1) + ids.length) % ids.length]
}

type Setting = Prefs['shortcuts']
export function keyLabel(setting: Setting, key: string) {
  if (key === 'Esc') return key
  if (setting === 'off') return ''
  return (setting === 'alt' ? 'Alt + ' : '') + key
}
export function titled(setting: Setting, title: string, key: string) {
  const hint = keyLabel(setting, key)
  return hint ? title + ' (' + hint + ')' : title
}

type Input = Pick<
  KeyboardEvent,
  'key' | 'altKey' | 'code' | 'shiftKey' | 'isComposing' | 'metaKey' | 'ctrlKey' | 'defaultPrevented'
>
export function mapKey(setting: Setting, e: Input) {
  if (
    setting === 'off' ||
    e.altKey !== (setting === 'alt') ||
    e.isComposing ||
    e.metaKey ||
    e.ctrlKey ||
    e.defaultPrevented
  )
    return ''
  // Option on macOS produces symbols, not the Latin letters on the keys.
  if (e.altKey) {
    if (e.code.startsWith('Key')) return e.code.slice(3).toLowerCase()
    if (e.code === 'Equal' || e.code === 'NumpadAdd') return '+'
    if (e.code === 'Minus' || e.code === 'NumpadSubtract') return '-'
    if (e.code === 'Slash') return e.shiftKey ? '?' : '/'
  }
  return e.key.toLowerCase()
}
