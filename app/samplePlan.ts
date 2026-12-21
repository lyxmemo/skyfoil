import { cycle, bounds, toWay, routeError, paramError, type Airport, type Route } from './core'
export type SampleConfig = { origin: 'KPAO' | 'KHAF'; via: boolean; speed: string }
export const initialSample: SampleConfig = { origin: 'KPAO', via: true, speed: '120' }
// Only directory records and the practice form are inputs. No active plan,
// favorites, aircraft, history or personal files are read or written.
export function practicePlan(airports: Map<string, Airport>, sample: SampleConfig) {
  const ids = [sample.origin, ...(sample.via ? ['KWVI'] : []), 'KMRY']
  if (!ids.every((id) => airports.has(id)))
    return { error: 'Waiting for the sample airports. Check directory status if this continues.' }
  const limit = bounds.speed
  if (paramError(sample.speed, limit.min, limit.max))
    return { error: 'Choose a groundspeed from 1 to 1,000 kt.' }
  const route: Route = {
    pts: ids.map((id) => toWay(airports.get(id)!)),
    speed: +sample.speed,
    burn: 9,
    alt: 5500,
    sourceCycle: cycle.plateCycle,
  }
  const error = routeError(route, 2)
  return error ? { error } : { route }
}
