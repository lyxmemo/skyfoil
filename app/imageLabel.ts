import { zTime } from './core'
import { feedState } from './freshness'
import type { Status, Product } from './weather'
export function freshnessLabel(t: number | undefined, s: Status[Product], now: number) {
  const state = feedState(s, now)
  return t
    ? (state === 'Cached' ? 'Cached ' : '') +
        (new Date(t).getUTCDate() !== new Date(now).getUTCDate() ? new Date(t).getUTCDate() + '/' : '') +
        zTime(t)
    : state === 'Ready' || state === 'Cached'
      ? 'No recent frame'
      : state
}
