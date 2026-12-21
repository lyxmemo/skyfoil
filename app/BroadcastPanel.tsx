import { pages } from './hosting'
import { useSyncExternalStore } from 'react'
import { RelayCredit } from './RelayCredit'
import { type Airport, type Details, cycle } from './core'
import { clockAt } from './units'
import { type Model } from './model'
import { type Bulletin, broadcastStatus } from './broadcast'

type Cached = { bulletin?: Bulletin; error?: string; checked?: number; busy?: boolean }
const memory = new Map<string, Cached>()
const usable = (v: Cached | undefined, now: number) =>
  v?.checked && now - v.checked < 6 * 3600000 ? v : undefined
const expiry = new Map<string, ReturnType<typeof setTimeout>>()
const changes = new Set<() => void>()
const subscribe = (callback: () => void) => {
  changes.add(callback)
  return () => {
    changes.delete(callback)
  }
}
function retain(id: string, item: Cached) {
  clearTimeout(expiry.get(id))
  expiry.delete(id)
  memory.set(id, item)
  changes.forEach((update) => update())
  if (item.busy) return
  const oldest = item.bulletin?.received || item.checked || Date.now()
  expiry.set(
    id,
    setTimeout(
      () => {
        if (memory.get(id) === item) {
          memory.delete(id)
          expiry.delete(id)
          changes.forEach((update) => update())
        }
      },
      Math.max(0, oldest + 6 * 3600000 - Date.now()),
    ),
  )
}
export function BroadcastPanel({ m, a, d }: { m: Model; a: Airport; d: Details }) {
  const id = a.id
  const state = useSyncExternalStore(
    subscribe,
    () => memory.get(id),
    () => undefined,
  )
  const busy = !!state?.busy
  const offline = m.online === false
  const digital = d.f.find((r) => r[0] === 'D-ATIS')
  const voice = d.f.find((r) => r[0] === 'ATIS')
  const automated = d.f.find((r) => /\b(?:AWOS|ASOS)/.test(r[0]))
  const row = digital || voice || automated
  if (!row) return null
  const kind = digital ? 'D-ATIS' : voice ? 'Voice ATIS' : row[0].replace(/.*\b(AWOS|ASOS)/, '$1')
  const pilot = !pages && ((id === 'KSEA' && digital) || (id === 'KPAE' && voice))
  const cached = usable(state, m.now)
  const data = cached?.bulletin
  const error = offline ? 'Offline · provider unreachable' : cached?.error
  const freq = Number(row[1]) > 0 ? Number(row[1]).toFixed(3) + ' MHz' : 'Frequency unlisted'
  async function check(trial = false) {
    if (pages || memory.get(id)?.busy) return
    // A request survives switching tabs. Other cards for this station
    // reuse its pending state instead of spending a second request.
    retain(id, { ...cached, busy: true })
    try {
      const r = await fetch(
        '/api/study/broadcast?station=' + encodeURIComponent(id) + (trial ? '&source=trial' : ''),
        {
          headers: { 'X-Skyfoil-Study': '1' },
          cache: 'no-store',
          signal: AbortSignal.timeout(16000),
        },
      )
      const body = await r.json()
      if (!r.ok) throw Error(body.error || 'Provider unavailable.')
      if (body.station !== id || !Array.isArray(body.messages)) throw Error('Invalid broadcast response.')
      const item = { bulletin: body as Bulletin, checked: Date.now() }
      retain(id, item)
    } catch (e) {
      const item = {
        bulletin: data,
        error: e instanceof Error ? e.message : 'Provider request failed.',
        checked: Date.now(),
      }
      retain(id, item)
    }
  }
  const messages = data && m.now - data.received < 6 * 3600000 && data.station === id ? data.messages : []
  const prefix = (error || data?.cached) && messages.length ? 'Cached · ' : ''
  const review =
    !!error ||
    !!data?.note ||
    messages.some((b) => broadcastStatus(b, m.now, m.clockWarning) !== 'Verify on frequency')
  const checkTime = cached?.checked && pilot ? ' · checked ' + clockAt(cached.checked).slice(-6) : ''
  return (
    <details className="broadcast-panel">
      <summary>
        <b>{kind}</b>
        <span>{freq}</span>
        <small className={review ? 'warn-inline' : ''}>
          {messages.length
            ? prefix +
              messages
                .map(
                  (b) =>
                    b.use +
                    ' ' +
                    (b.code || '—') +
                    ' · ' +
                    clockAt(b.issued) +
                    ' · ' +
                    broadcastStatus(b, m.now, m.clockWarning),
                )
                .join(' / ')
            : pilot
              ? error
                ? 'Verify on frequency'
                : data
                  ? 'No broadcast'
                  : 'Check source'
              : voice || digital
                ? 'Frequency only'
                : 'Automated'}
          {!messages.length && checkTime}
          {error && (offline ? ' · Offline' : ' · Check failed')}
          {!!messages.length && data?.note && ' · Check provider note'}
        </small>
        {data && <RelayCredit />}
      </summary>
      <div className="broadcast-body">
        <div>
          FAA NASR {cycle.plateCycle} · {id} · {kind} · {freq}
        </div>
        {!digital && !voice ? (
          <p>Automated observation. Use the published frequency and review METAR separately.</p>
        ) : (
          <p>
            {voice ? 'Voice service. Transcription coverage unconfirmed. ' : 'Digital broadcast. '}Confirm
            current information on frequency or with ATC.
          </p>
        )}
        {pages && (digital || voice) && (
          <small>Frequency only. Live broadcast checks require a connected local server.</small>
        )}
        {pilot && (
          <>
            {digital && (
              <small>
                Public trial checks KSEA only. A configured API can return separate arrivals and departures.
                Keyed checks may use your allowance.
              </small>
            )}
            <div className="zone-actions">
              {digital && (
                <button
                  className="inline-link"
                  disabled={busy || offline || m.clockWarning}
                  onClick={() => check(true)}
                >
                  Check public D-ATIS
                </button>
              )}
              <button
                className="inline-link"
                disabled={busy || offline || m.clockWarning}
                onClick={() => check()}
              >
                {digital ? 'Check keyed feed' : 'Check transcript coverage'}
              </button>
              <a
                target="_blank"
                rel="noreferrer"
                className="inline-link"
                href={'https://atisrelay.com/' + (digital ? 'datis/' : 'airports/') + id}
              >
                ATIS Relay ↗
              </a>
            </div>
            {busy && <p role="status">Checking ATIS Relay…</p>}
            {m.clockWarning && <p className="warn-inline">Check device time before refreshing.</p>}
            {error && (
              <p className="warn-inline" role="status">
                {error}
              </p>
            )}
            {data?.note && (
              <p className="warn-inline">
                {data.note} Checked {clockAt(data.received)}
              </p>
            )}
            {!!messages.length && (
              <small>
                {data?.via} · {digital ? 'FAA D-ATIS' : 'Unofficial transcription'}
              </small>
            )}
            {messages.map((b) => (
              <article key={b.use}>
                <b>
                  {prefix}
                  {b.station} · {b.use} · {b.code ? 'Information ' + b.code : 'Code unknown'}
                </b>
                <small className={review ? 'warn-inline' : ''}>
                  {broadcastStatus(b, m.now, m.clockWarning)} · Issued {clockAt(b.issued)}
                </small>
                <small>
                  Source {clockAt(b.sourceTime)} · received {clockAt(b.received)}
                </small>
                {b.quality && (
                  <p className="warn-inline">
                    Machine transcription · {b.quality}. Check the original voice message.
                  </p>
                )}
                <pre className="code-block">{b.raw}</pre>
              </article>
            ))}
            <small>Reports may be wrong or outdated. Local age limit 60 min. Confirm on frequency.</small>
          </>
        )}
        <a
          href="https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/dafd/"
          target="_blank"
          rel="noreferrer"
          className="inline-link"
        >
          FAA Chart Supplement ↗
        </a>
      </div>
    </details>
  )
}
