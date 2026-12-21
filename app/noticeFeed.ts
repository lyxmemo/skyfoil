// Wire contract for a licensed distribution adapter. Does not import UI code.
export type NoticeScope = {
  from: number
  to: number
  buffer: number
  departure: string
  destination?: string
  alternate?: string
  route: [number, number][]
}
export type FeedPage = {
  kind?: 'relay'
  scope: NoticeScope
  source: string
  generated?: number
  received: number
  complete: boolean
  total: number
  features: unknown[]
  warning: string
}
export const maxAge = 10 * 60 * 1000
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const validTime = (v: unknown) =>
  typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= 8640000000000000
const field = (v: unknown) => typeof v === 'string' && /^[A-Z0-9]{2,10}$/.test(v)
export function readScope(raw: unknown): NoticeScope {
  if (record(raw)) {
    const { from, to, departure, destination, alternate, buffer, route } = raw
    if (
      typeof from === 'number' &&
      typeof to === 'number' &&
      validTime(from) &&
      validTime(to) &&
      from < to &&
      to - from <= 31 * 86400000 &&
      field(departure) &&
      (destination == null || field(destination)) &&
      (alternate == null || (destination != null && field(alternate))) &&
      Array.isArray(route) &&
      route.length >= 1 &&
      route.length <= 75 &&
      Boolean(destination) === route.length >= 2 &&
      route.every(
        (p) =>
          Array.isArray(p) &&
          p.length === 2 &&
          p.every((x) => typeof x === 'number' && Number.isFinite(x)) &&
          p[0] >= -132 &&
          p[0] <= -59 &&
          p[1] >= 20 &&
          p[1] <= 53,
      ) &&
      typeof buffer === 'number' &&
      Number.isFinite(buffer) &&
      buffer >= 1 &&
      buffer <= 100
    )
      return {
        from,
        to,
        departure: departure as string,
        destination: (destination as string) || undefined,
        alternate: (alternate as string) || undefined,
        buffer,
        route,
      }
  }
  throw Error('Choose a valid local airport or flight and a UTC window up to 31 days.')
}
export const scopeKey = (s: NoticeScope) => JSON.stringify(readScope(s))
export function queryDescription(s: NoticeScope) {
  const time = (t: number) => new Date(t).toISOString().slice(0, 19).replace('T', ' ') + 'Z'
  return [
    s.departure + (s.destination ? ' → ' + s.destination : ''),
    s.alternate && 'Alternate ' + s.alternate,
    s.destination ? s.buffer + ' NM either side' : 'Airport',
    time(s.from) + ' – ' + time(s.to),
  ]
    .filter(Boolean)
    .join(' · ')
}
export function normalizeFeed(raw: unknown, scope: NoticeScope, received: number, isFile = false): FeedPage {
  if (
    !record(raw) ||
    raw.type !== 'FeatureCollection' ||
    !Array.isArray(raw.features) ||
    !record(raw.coverage) ||
    raw.crs != null
  )
    throw Error('Invalid GeoJSON response.')
  const { source, generated, complete, total, region, query, from, to } = raw.coverage
  if (
    typeof source !== 'string' ||
    !source.trim() ||
    source.length > 110 ||
    /[\x00-\x1F]/.test(source) ||
    !validTime(generated) ||
    typeof generated !== 'number' ||
    !validTime(received) ||
    generated > received + 60000
  )
    throw Error('Invalid source metadata.')
  // Files can be generated for a single exported query or an entire
  // region. Never use a broad region to override a mismatched query.
  const hasRegion = region !== undefined || from !== undefined || to !== undefined
  const inRegion =
    region === 'CONUS' &&
    typeof from === 'number' &&
    typeof to === 'number' &&
    validTime(from) &&
    validTime(to) &&
    from <= scope.from &&
    to >= scope.to
  const range =
    isFile && query === undefined
      ? inRegion
      : (!isFile || !hasRegion || inRegion) && scopeKey(readScope(query)) === scopeKey(scope)
  if (!range) throw Error('Response outside the requested scope.')
  if (raw.features.length > 300 || JSON.stringify(raw.features).length > 2000000)
    throw Error('Provider page exceeds the supported size. Narrow the query.')
  const count = raw.features.length
  const more = (v: Record<string, unknown>) =>
    !!v.next ||
    !!v.nextPage ||
    !!v.nextPageToken ||
    !!v.hasMore ||
    (Array.isArray(v.links) && v.links.some((link) => record(link) && link.rel === 'next')) ||
    (record(v.links) && !!v.links.next)
  const covered =
    complete === true &&
    total === count &&
    raw.coverage.truncated === false &&
    !more(raw) &&
    !more(raw.coverage) &&
    raw.truncated !== true &&
    !raw.error &&
    !(Array.isArray(raw.errors) && raw.errors.length > 0)
  return {
    scope,
    source: source.trim(),
    generated,
    received,
    complete: covered,
    total: typeof total === 'number' && Number.isSafeInteger(total) && total >= count ? total : count,
    features: raw.features,
    warning: covered ? '' : 'Partial or unconfirmed provider coverage.',
  }
}
export function feedValidity(feed: FeedPage | undefined, s: NoticeScope, now: number) {
  if (!feed) return 'No provider result for this query.'
  if (scopeKey(feed.scope) !== scopeKey(s)) return 'Route, station or UTC window changed. Refresh.'
  if (feed.kind === 'relay' || feed.generated == null)
    return feed.warning || 'Generation time and coverage unknown.'
  if (now < Math.max(feed.received, feed.generated) - 60000 || now - feed.generated >= maxAge)
    return 'Stale provider data or clock mismatch.'
  if (!feed.complete || feed.warning || feed.features.length !== feed.total)
    return feed.warning || 'Coverage incomplete.'
  return ''
}
