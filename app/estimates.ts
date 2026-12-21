import { bounds, paramError, type Route } from './core'
export type Estimate = keyof typeof bounds
export function invalidEstimates(r: Route, flags: Partial<Record<Estimate, number>>) {
  return (Object.keys(bounds) as Estimate[]).filter((k) => flags[k] === r[k])
}
export function parseEstimate(field: Estimate, raw: string) {
  const { min, max } = bounds[field]
  const error = paramError(raw, min, max)
  return error ? { error } : { error: '', value: Number(raw) }
}
