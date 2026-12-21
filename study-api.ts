import type { IncomingMessage } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { normalizeFeed, readScope, type NoticeScope, type FeedPage } from './app/noticeFeed.js'
import { parseRelay, parseTrialDatis, relayWarnings, type Bulletin } from './app/broadcast.js'
import { readSchedule } from './app/reservations.js'
export const jsonResponse = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
export const failure = (message: string, status = 502) => jsonResponse({ error: message }, status)
export async function limitedText(response: Response, limit: number) {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit)
    throw Error('Source unavailable')
  const reader = response.body.getReader()
  const bytes: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) throw Error('Size limit exceeded')
      bytes.push(value)
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(bytes))
}
export async function getReservations(env: NodeJS.ProcessEnv = process.env, send: typeof fetch = fetch) {
  const user = env.SKYFOIL_SUA_USER,
    pwd = env.SKYFOIL_SUA_PASSWORD
  if (!user || !pwd)
    return failure(
      'FAA SUA/GW access is not configured. Use an authorized schedule file or check FAA SUA.',
      503,
    )
  const url = new URL('https://sua.faa.gov/datafeed/suagw/n24sua')
  url.searchParams.set('user', user)
  url.searchParams.set('pwd', pwd)
  try {
    const source = await send(url, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(13000) })
    const raw = await limitedText(source, 5000000)
    const received = Date.now()
    readSchedule(raw, received, 'Gateway')
    return jsonResponse({ raw, received })
  } catch {
    // The mandated upstream query contains access credentials. Never propagate its URL.
    return failure('FAA SUA/GW request failed or returned an incomplete schedule. Activity unknown.')
  }
}

export async function loadNotices(
  scope: NoticeScope,
  env: NodeJS.ProcessEnv = process.env,
  send: typeof fetch = fetch,
) {
  const file = env.SKYFOIL_NOTAM_FILE,
    endpoint = env.SKYFOIL_NOTAM_URL,
    token = env.SKYFOIL_NOTAM_TOKEN
  if (!file && !endpoint && env.SKYFOIL_ATIS_NOTAMS === '1' && env.SKYFOIL_ATISRELAY_KEY)
    return airportNotices(scope, env.SKYFOIL_ATISRELAY_KEY, send)
  if (!file && !endpoint) return failure('No licensed NOTAM source configured. Coverage unknown.', 503)
  try {
    let raw: unknown
    if (file) {
      const s = await stat(file)
      if (!s.isFile() || s.size > 2 * 1024 * 1024)
        return failure('Notice file unavailable or exceeds 2 MB. Coverage unknown.', 502)
      raw = JSON.parse(await readFile(file, 'utf8'))
    } else {
      // POST to the single operator-configured HTTPS adapter. No request
      // can override the host, inject headers, or follow a redirect.
      const url = new URL(endpoint!)
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw Error()
      const r = await send(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/geo+json, application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: JSON.stringify(scope),
        signal: AbortSignal.timeout(18000),
        redirect: 'error',
        cache: 'no-store',
      })
      if (r.status === 401 || r.status === 403)
        return failure('NOTAM provider access denied. Coverage unknown.', 502)
      raw = JSON.parse(await limitedText(r, 2 * 1024 * 1024))
    }
    return jsonResponse(normalizeFeed(raw, scope, Date.now(), !!file))
  } catch {
    return failure('NOTAM feed unavailable, malformed or outside the requested window. Coverage unknown.')
  }
}
export async function notamRequest(req: IncomingMessage) {
  let scope: NoticeScope
  try {
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json')
      return failure('JSON POST required.', 405)
    let size = 0
    const bytes: Buffer[] = []
    for await (const chunk of req) {
      if ((size += chunk.length) > 8192) return failure('Scope too large.', 413)
      bytes.push(chunk)
    }
    scope = readScope(JSON.parse(Buffer.concat(bytes).toString('utf8')))
  } catch {
    return failure('Invalid notice scope.', 400)
  }
  return loadNotices(scope)
}

export async function getBroadcast(
  id: string,
  env: NodeJS.ProcessEnv = process.env,
  send: typeof fetch = fetch,
) {
  const key = env.SKYFOIL_ATISRELAY_KEY
  const voice = env.SKYFOIL_ATIS_TRANSCRIPTS === '1'
  if (!['KSEA', 'KPAE'].includes(id)) return failure('Outside local broadcast coverage.', 404)
  if (!key) return failure('ATIS Relay access not configured. Confirm on frequency.', 503)
  if (id === 'KPAE' && !voice)
    return failure('Transcript display not enabled. Confirm voice ATIS on frequency.', 403)
  try {
    const url = new URL('https://atisrelay.com/api/atis_relay_airport')
    url.searchParams.set('icao', id)
    const r = await send(url, {
      headers: { 'X-Api-Key': key },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    })
    if (r.status === 404) return failure('Station not covered by provider.', 404)
    if (r.status === 429) return failure('Provider request limit reached.', 429)
    if (r.status === 401 || r.status === 403) return failure('Provider access denied.', 403)
    const bulletin = parseRelay(JSON.parse(await limitedText(r, 2 * 1024 * 1024)), id, Date.now(), voice)
    return jsonResponse(bulletin)
  } catch {
    return failure('ATIS provider unavailable or invalid response. Verify on frequency.')
  }
}

// ATIS Relay's licensed airport endpoint is a supplementary feed. It makes
// no corridor, historical completeness or provider generation-time claim.
async function airportNotices(scope: NoticeScope, key: string, send: typeof fetch) {
  const stations = Array.from(
    new Set([scope.departure, scope.destination, scope.alternate].filter((s): s is string => !!s)),
  )
  const ids = stations.filter((s) => /^K[A-Z0-9]{3}$/.test(s))
  if (!ids.length) return failure('No supported ICAO airport in this query. Coverage unknown.', 404)
  const features: unknown[] = [],
    warnings: string[] = []
  const failed = stations.filter((s) => !ids.includes(s))
  let calls = 0
  const results = await Promise.allSettled(
    ids.map(async (station) => {
      const url = new URL('https://atisrelay.com/api/notams')
      url.searchParams.set('icao', station)
      url.searchParams.set('active', 'false')
      const r = await send(url, {
        headers: { 'X-Api-Key': key },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(14000),
      })
      const body = JSON.parse(await limitedText(r, 1600000))
      if (body.icao !== station || !Array.isArray(body.notams)) throw Error()
      return { notices: body.notams as unknown[], warning: relayWarnings(body) }
    }),
  )
  results.forEach((v, i) => {
    if (v.status === 'rejected') failed.push(ids[i])
    else {
      calls++
      if (v.value.warning) warnings.push(ids[i] + ' · ' + v.value.warning)
      for (const raw of v.value.notices) features.push({ station: ids[i], raw })
    }
  })
  if (!calls)
    return failure('Airport NOTAM service unavailable or access denied. Verify source and subscription.')
  if (features.length > 300 || JSON.stringify(features).length > 2000000)
    return failure('Too many airport records. Narrow the query.')
  const received = Date.now()
  const data: FeedPage = {
    kind: 'relay',
    source: 'ATIS Relay',
    scope,
    features,
    received,
    complete: false,
    total: features.length,
    warning:
      'Station records only. Corridor, changes and source completeness unverified.' +
      (failed.length ? ' Unchecked · ' + failed.join(', ') : '') +
      (warnings.length ? ' · ' + warnings.join(' · ') : ''),
  }
  return jsonResponse(data)
}

// ATIS Relay's public, read-only get_datis trial. Exactly one station and
// one tool, by explicit user action. Never forward user input, an API key,
// the route, provider instructions, or details from a tool error.
// https://atisrelay.com/developers/mcp
export async function readTrialDatis(send: typeof fetch = fetch): Promise<Bulletin> {
  const signal = AbortSignal.timeout(13500)
  const protocolVersion = '2025-06-18'
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  }
  async function invoke(id: number | undefined, method: string, params?: unknown) {
    const res = await send('https://atisrelay.com/mcp', {
      method: 'POST',
      headers: { ...headers },
      signal,
      redirect: 'error',
      cache: 'no-store',
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    })
    if ([401, 403, 404, 429].includes(res.status)) throw new Error(String(res.status))
    if (!res.ok) throw new Error('Provider unavailable')
    if (id === undefined) {
      await res.body?.cancel()
      return
    }
    if (!res.headers.get('content-type')?.toLowerCase().includes('application/json'))
      throw Error('Unexpected format')
    const response = JSON.parse(await limitedText(res, 96000))
    if (response?.jsonrpc !== '2.0' || response.id !== id || response.error || response.result?.isError)
      throw Error('Bad response')
    const session = res.headers.get('mcp-session-id')
    if (id === 1 && session && /^[!-~]{1,128}$/.test(session)) headers['Mcp-Session-Id'] = session
    return response.result
  }
  const init = await invoke(1, 'initialize', {
    protocolVersion,
    capabilities: {},
    clientInfo: { name: 'skyfoil-local-study', version: '1.2.0' },
  })
  if (init?.protocolVersion !== protocolVersion || init.serverInfo?.name !== 'atis-relay')
    throw Error('Service changed')
  headers['MCP-Protocol-Version'] = protocolVersion
  await invoke(undefined, 'notifications/initialized')
  const data = await invoke(2, 'tools/call', { name: 'get_datis', arguments: { icao: 'KSEA' } })
  const result = parseTrialDatis(data?.structuredContent, Date.now())
  result.note = [result.note, relayWarnings(data)].filter(Boolean).join(' · ')
  return result
}

let pendingTrial: Promise<Bulletin> | undefined
let trial: Bulletin | undefined
export async function getTrialDatis(station: string) {
  if (station !== 'KSEA') return failure('The public D-ATIS trial covers KSEA here.', 404)
  if (trial && Date.now() >= trial.received && Date.now() - trial.received < 120000)
    return jsonResponse({ ...trial, cached: true })
  try {
    pendingTrial ??= readTrialDatis().finally(() => {
      pendingTrial = undefined
    })
    const item = await pendingTrial
    if (item !== trial) {
      trial = item
      setTimeout(() => {
        if (trial === item) trial = undefined
      }, 120000).unref()
    }
    return jsonResponse(item)
  } catch (e) {
    const status = e instanceof Error ? Number(e.message) : 0
    if (status === 401 || status === 403) return failure('Public trial unavailable. Confirm on frequency.', 403)
    if (status === 429) return failure('ATIS Relay trial request limit reached. Confirm on frequency.', 429)
    if (status === 404) return failure('No digital broadcast found at this source. Verify on frequency.', 404)
    return failure('D-ATIS trial unavailable or response unverified. Confirm on frequency.')
  }
}
