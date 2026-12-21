import { useEffect, useState, type FormEvent } from 'react'
import { bundle, coords, cycle, deg, fuelNames, type Airport, type Details, type RunEnd } from './core'
import { EndCharts, equipment } from './RunwayStudy'
import { procedureIndex, endName } from './endUse'
import { windParts, wind, stale, type Metar } from './weather'
import { clockAt, utcValue } from './performance'
import {
  surfaceKind,
  fuelGrades,
  services,
  priceText,
  priceState,
  validProvider,
  type FieldInfo,
  type AirportNote,
  type Provider,
  type GroundService,
  type Price,
} from './fields'
import type { Model } from './model'
import { Item, Result } from './ui'

export function useFields(visible: boolean) {
  const [info, store] = useState<Record<string, FieldInfo>>(),
    [error, fail] = useState(false),
    [attempt, retry] = useState(0)
  useEffect(() => {
    if (!visible || info) return
    let active = true
    fail(false)
    bundle<Record<string, FieldInfo>>('services')
      .then((v) => {
        if (active) store(v)
      })
      .catch(() => {
        if (active) fail(true)
      })
    return () => {
      active = false
    }
  }, [visible, attempt, info])
  return { info, error, retry: () => retry((n) => n + 1) }
}
export function AirfieldPosition({ m, a }: { m: Model; a: Airport }) {
  const [message, say] = useState('')
  async function copy(dms: boolean) {
    const text = dms ? coords(a, 6, true) : a.lat.toFixed(6) + ', ' + a.lon.toFixed(6)
    try {
      await navigator.clipboard.writeText(text)
      say('Copied · ' + text)
    } catch {
      say('Copy manually · ' + text)
    }
  }
  return (
    <details className="transfer">
      <summary>Coordinates · {coords(a, 4, m.prefs.dms)}</summary>
      <p>WGS84 · {coords(a, 6, !m.prefs.dms)}</p>
      <div className="row-actions">
        <button className="secondary" onClick={() => copy(false)}>
          Copy decimal
        </button>
        <button className="secondary" onClick={() => copy(true)}>
          Copy DMS
        </button>
      </div>
      {message && <small role="status">{message}</small>}
    </details>
  )
}
export function RecentFields({ m }: { m: Model }) {
  const [q, filter] = useState('')
  const notes = m.library
    .all<AirportNote>('fieldnote/')
    .filter((n) => (n.airport + ' ' + n.text).toUpperCase().includes(q.toUpperCase()))
  return (
    <>
      <details className="transfer">
        <summary>Recently viewed · {m.recent.length}</summary>
        <p className="muted">This session only · up to 25 airports</p>
        {m.recent.length > 0 && (
          <button className="inline-link" onClick={m.clearRecent}>
            Clear recent airports
          </button>
        )}
        {m.recent.map((id) => {
          const a = m.cat.indexed.get(id)
          return a && <Result m={m} key={id} p={a} onClick={() => m.show(a, undefined, true)} />
        })}
      </details>
      <details className="transfer">
        <summary>Private airport notes · {m.library.all('fieldnote/').length}</summary>
        <input
          className="field"
          type="search"
          placeholder="Airport ID or note text"
          value={q}
          aria-label="Search private airport notes"
          onChange={(e) => filter(e.target.value)}
        />
        {notes.map((n) => (
          <button
            className="study-link"
            key={n.airport}
            onClick={() => {
              const a = m.cat.indexed.get(n.airport)
              if (a) m.show(a, 'Field', true)
              else m.notice('Airport missing in this edition')
            }}
          >
            <strong>
              {n.airport} · {n.cycle}
            </strong>
            <small>{n.text}</small>
          </button>
        ))}
        {!notes.length && <p>{q ? 'No matching notes.' : 'Add a note from an airport’s Field tab.'}</p>}
      </details>
    </>
  )
}
function Note({ m, airport }: { m: Model; airport: string }) {
  const key = 'fieldnote/' + airport
  const rev = m.library.heads.get(key)?.[0],
    prior = rev?.value as AirportNote | undefined
  const [value, edit] = useState(prior?.text || ''),
    [base, version] = useState(rev?.rev)
  const last = m.library.groups.get(key)?.find((x) => x.value)?.value as AirportNote | undefined
  const conflict = base !== rev?.rev
  function save(n: AirportNote | null) {
    if (m.library.put(key, n)) m.notice(n ? 'Private note saved' : 'Note archived')
    version(m.library.version(key))
    edit(n?.text || '')
  }
  return (
    <div className="study-item notebook">
      <label className="note-editor">
        Private note · local only
        <textarea
          maxLength={6000}
          className="field"
          placeholder="Personal reference"
          value={value}
          onChange={(e) => edit(e.target.value)}
        />
      </label>
      {prior && (
        <small>
          {clockAt(prior.updated)} · directory {prior.cycle}
        </small>
      )}
      {conflict && (
        <p role="alert">
          Edited elsewhere. Keep a copy of your text before loading the latest edit.{' '}
          <button
            className="inline-link"
            onClick={() => {
              edit(prior?.text || '')
              version(rev?.rev)
            }}
          >
            Load latest
          </button>
        </p>
      )}
      <div className="row-actions">
        <button
          className="secondary"
          disabled={!value.trim() || prior?.text === value || conflict}
          onClick={() => save({ airport, cycle: cycle.plateCycle, text: value, updated: Date.now() })}
        >
          Save note
        </button>
        {prior ? (
          <button className="inline-link" disabled={conflict} onClick={() => save(null)}>
            Archive
          </button>
        ) : (
          last && (
            <button className="inline-link" onClick={() => save(last)}>
              Restore note
            </button>
          )
        )}
      </div>
    </div>
  )
}
const yesNo = (s: string) => (s === 'Y' ? 'Yes' : s === 'N' ? 'No' : 'Unknown')
export function FieldTab({ m, a }: { m: Model; a: Airport }) {
  const { info, error, retry } = useFields(true)
  const [q, set] = useState('')
  const detail = info?.[a.id]
  const rows = detail?.remarks.filter((x) => x.join(' ').toLowerCase().includes(q.trim().toLowerCase())) || []
  return (
    <div className="scroll-pane detail-body field-study">
      <NoticePrices m={m} airport={a.id} />
      <Note m={m} airport={a.id} />
      <h3>FAA field record</h3>
      <small>
        NASR · {cycle.plateCycle} · {cycle.effective} · published data
      </small>
      {!detail ? (
        error ? (
          <button className="inline-link" onClick={retry}>
            Record unavailable · Retry
          </button>
        ) : (
          <p>{info ? 'No entry in this directory.' : 'Opening local records…'}</p>
        )
      ) : (
        <>
          <dl className="values">
            <Item label="Manager">{detail.manager || 'Unknown'}</Item>
            <Item label="Fuel types">{fuelNames(detail.fuel) || 'Unlisted'}</Item>
            <Item label="Transient hangars">{yesNo(detail.hangar)}</Item>
            <Item label="Transient tie-downs">{yesNo(detail.tie)}</Item>
            <Item label="Landing fee">{yesNo(detail.landing)}</Item>
            <Item label="Airframe repair">{detail.airframe || 'Unknown'}</Item>
            <Item label="Powerplant repair">{detail.engine || 'Unknown'}</Item>
            <Item label="Service codes">{detail.other || 'Unlisted'}</Item>
            <Item label="NOTAM ID">{detail.notam || 'Unlisted'}</Item>
          </dl>
          <p>Attendance · source schedule · time zone unverified</p>
          {detail.attention.length ? (
            detail.attention.map((s, i) => <small key={i}>{s}</small>)
          ) : (
            <small>Unknown</small>
          )}
          <h3>Public facility remarks · {rows.length}</h3>
          <input
            className="field"
            type="search"
            value={q}
            aria-label="Search official airport remarks"
            placeholder="Filter remarks, e.g. TWY"
            onChange={(e) => set(e.target.value)}
          />
          {rows.map(([id, text], i) => (
            <p className="study-item" key={i}>
              <b>{id}</b> {text}
            </p>
          ))}
          {!rows.length && (
            <p>
              {q
                ? 'No matching remarks.'
                : a.pub
                  ? 'No remarks in this edition.'
                  : 'Private facility remarks are outside this index.'}
            </p>
          )}
        </>
      )}
    </div>
  )
}
import { heightText, speedText, clockText } from './units'
function EndValue({ e, w, m, a, d }: { e: RunEnd; w?: Metar; m: Model; a: Airport; d: Details }) {
  const metric = m.prefs.metric
  const parts = w && !m.clockWarning ? windParts(w, e.hdg, m.now) : null
  const index = procedureIndex(d.plates, cycle.plateCycle, a.id)
  return (
    <td>
      <b>RWY {e.id}</b>
      <small>{e.hdg == null ? 'Heading unknown' : deg(e.hdg) + 'T'}</small>
      <small>LDA {e.lda == null ? 'unknown' : heightText(e.lda, metric)}</small>
      <small>Displaced {e.displaced == null ? 'unknown' : heightText(e.displaced, metric)}</small>
      <small>Equipment · {equipment(e)}</small>
      <EndCharts m={m} a={a} list={index.byEnd.get(endName(e.id)) || []} id={e.id} />
      {parts ? (
        <>
          <small>
            {parts.head < 0 ? 'Tail' : 'Head'} {speedText(Math.abs(parts.head), metric)}
          </small>
          <small>
            Cross {speedText(Math.abs(parts.cross), metric)}{' '}
            {parts.cross ? (parts.cross < 0 ? 'left' : 'right') : ''}
          </small>
        </>
      ) : (
        <small>Components unknown</small>
      )}
    </td>
  )
}
export function EndCompare({ m, a, d, w }: { m: Model; a: Airport; d: Details; w?: Metar }) {
  const rows = d.r.filter((r) => surfaceKind(r) === 'Runway')
  if (!rows.length) return null
  const active = w && !stale(w, m.now) ? w : undefined
  return (
    <details className="transfer">
      <summary>Compare runway ends</summary>
      <p>
        FAA NASR {cycle.plateCycle} ·{' '}
        {active
          ? 'METAR ' + active.id + ' · ' + clockText(active.ms, m.prefs.deviceTime) + ' · ' + wind(active)
          : 'Current field wind unavailable'}
      </p>
      <table className="end-compare">
        <thead>
          <tr>
            <th scope="col">First end</th>
            <th scope="col">Opposite end</th>
          </tr>
        </thead>
        {rows.map((r) => (
          <tbody key={r.id}>
            <tr>
              <th colSpan={2} scope="rowgroup">
                {r.id} · {r.length ? heightText(r.length, m.prefs.metric) : 'Length unknown'} ·{' '}
                {r.surface || 'Surface unknown'}
              </th>
            </tr>
            <tr>
              {r.ends.map((e) => (
                <EndValue a={a} m={m} d={d} key={e.id} e={e} w={active} />
              ))}
              {r.ends.length < 2 && <td>End unlisted</td>}
            </tr>
          </tbody>
        ))}
      </table>
      <p>
        Reported steady wind and true bearings only. Gust effects, surface condition and obstacle clearance are
        unknown. No aircraft takeoff or landing performance model is installed.
      </p>
    </details>
  )
}
const asTime = (n?: number) => (!n ? '' : new Date(n).toISOString().slice(0, 16))
const gradeList = [...fuelGrades]
function SupplierForm({
  m,
  airport,
  item,
  close,
}: {
  m: Model
  airport: string
  item?: Provider
  close: () => void
}) {
  const [price, enable] = useState(!!item?.quote),
    [error, warn] = useState('')
  const [base] = useState(item && m.library.version('provider/' + item.key))
  const q = item?.quote
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget),
      get = (s: string) => String(data.get(s) || '').trim()
    const provider: Provider = {
      key: item?.key || crypto.randomUUID(),
      airport,
      name: get('name'),
      contact: get('contact'),
      hours: get('hours'),
      source: get('source'),
      checked: utcValue(get('checked')) ?? NaN,
      offer: services.filter((s) => get(s) === 'Yes'),
      absent: services.filter((s) => get(s) === 'No'),
    }
    if (price)
      provider.quote = {
        grade: get('grade'),
        price: Number(get('price')),
        currency: get('currency').toUpperCase(),
        unit: get('unit'),
        kind: get('kind'),
        tax: get('tax'),
        observed: utcValue(get('observed')),
        expires: utcValue(get('expires')),
      } as Price
    if (!validProvider(provider)) {
      warn('Verify the source, values and UTC dates. Expiry must follow quote time.')
      return
    }
    if (item && m.library.version('provider/' + item.key) !== base) {
      warn('Provider changed in another tab. Check the new version.')
      return
    }
    if (m.library.put('provider/' + provider.key, provider)) m.notice('Local service record saved')
    close()
  }
  return (
    <form className="aircraft-form notebook" onSubmit={submit}>
      <label>
        Provider name
        <input className="field" name="name" maxLength={160} required defaultValue={item?.name} />
      </label>
      <label>
        Contact
        <input className="field" name="contact" maxLength={260} defaultValue={item?.contact} />
      </label>
      <label>
        Hours and time zone
        <input className="field" name="hours" maxLength={240} defaultValue={item?.hours} />
      </label>
      <label>
        Source
        <input className="field" name="source" maxLength={240} required defaultValue={item?.source} />
      </label>
      <label>
        Checked · UTC
        <input
          type="datetime-local"
          className="field"
          name="checked"
          required
          defaultValue={asTime(item?.checked || m.now)}
        />
      </label>
      <div className="number-grid">
        {services.map((k) => (
          <label key={k}>
            {k}
            <select
              className="field"
              name={k}
              defaultValue={item?.offer.includes(k) ? 'Yes' : item?.absent.includes(k) ? 'No' : 'Unknown'}
            >
              <option>Unknown</option>
              <option>Yes</option>
              <option>No</option>
            </select>
          </label>
        ))}
      </div>
      <label>
        <input type="checkbox" checked={price} onChange={() => enable(!price)} /> Record a dated fuel quote
      </label>
      {price && (
        <>
          <div className="number-grid">
            <label>
              Grade
              <select className="field" name="grade" defaultValue={q?.grade}>
                {gradeList.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <label>
              Price
              <input
                type="number"
                step="0.001"
                min="0"
                max="100000"
                required
                name="price"
                className="field"
                defaultValue={q?.price}
              />
            </label>
            <label>
              Currency
              <input
                className="field"
                defaultValue={q?.currency || 'USD'}
                maxLength={3}
                minLength={3}
                name="currency"
                required
              />
            </label>
            <label>
              Unit
              <select className="field" name="unit" defaultValue={q?.unit}>
                <option>US gal</option>
                <option>L</option>
              </select>
            </label>
            <label>
              Taxes
              <select className="field" name="tax" defaultValue={q?.tax}>
                <option>Unknown</option>
                <option>Included</option>
                <option>Excluded</option>
              </select>
            </label>
            <label>
              Price class
              <select name="kind" className="field" defaultValue={q?.kind}>
                <option>Retail</option>
                <option>Contract</option>
              </select>
            </label>
          </div>
          <label>
            Quoted · UTC
            <input
              type="datetime-local"
              className="field"
              name="observed"
              required
              defaultValue={asTime(q?.observed)}
            />
          </label>
          <label>
            Valid until · UTC
            <input
              type="datetime-local"
              className="field"
              name="expires"
              required
              defaultValue={asTime(q?.expires)}
            />
          </label>
        </>
      )}
      {error && (
        <p className="warn-inline" role="alert">
          {error}
        </p>
      )}
      <div className="row-actions">
        <button className="primary">Save entry</button>
        <button className="secondary" type="button" onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  )
}
function NoticePrices({ m, airport }: { m: Model; airport: string }) {
  const [k, pick] = useState(''),
    [item, edit] = useState<Provider | null>()
  const all = m.library.all<Provider>('provider/').filter((p) => p.airport === airport)
  const list = all.filter((p) => !k || p.offer.includes(k as GroundService))
  return (
    <details className="transfer">
      <summary>Local FBOs &amp; fuel quotes · {all.length}</summary>
      <p>Private records. No live supplier or fuel feed. Confirm hours, service and price directly.</p>
      {item !== undefined ? (
        <SupplierForm m={m} airport={airport} item={item || undefined} close={() => edit(undefined)} />
      ) : (
        <button className="secondary" onClick={() => edit(null)}>
          Add provider
        </button>
      )}
      {all.length > 0 && (
        <label className="pair-label">
          Provides
          <select value={k} onChange={(e) => pick(e.target.value)}>
            <option value="">Any service</option>
            {services.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
      )}
      {list.map((v) => (
        <section className="study-item" key={v.key}>
          <b>{v.name}</b>
          <p>
            {v.contact || 'Contact unknown'} · {v.hours || 'Hours unknown'}
          </p>
          <small>
            {v.source} · checked {clockAt(v.checked)}
          </small>
          <p>Available · {v.offer.join(', ') || 'Unknown'}</p>
          {v.absent.length > 0 && <p>Unavailable · {v.absent.join(', ')}</p>}
          <small>Other services unverified.</small>
          <p>
            <b>{priceState(v.quote, m.now)}</b> {v.quote && priceText(v.quote)}
          </p>
          {v.quote && (
            <small>
              {v.quote.kind} · taxes {v.quote.tax.toLowerCase()} · {clockAt(v.quote.observed)} –{' '}
              {clockAt(v.quote.expires)}
            </small>
          )}
          <div className="row-actions">
            <button className="secondary" onClick={() => edit(v)}>
              Edit
            </button>
            <button className="inline-link" onClick={() => m.library.put('provider/' + v.key, null)}>
              Archive
            </button>
          </div>
        </section>
      ))}
      {!list.length && <p>{k ? 'No matches for this service.' : 'No local records yet.'}</p>}
      {m.library.latest
        .filter((x) => !x.value && x.key.startsWith('provider/'))
        .map((x) => {
          const p = m.library.groups.get(x.key)?.find((y) => y.value)?.value as Provider | undefined
          return p?.airport === airport ? (
            <button className="inline-link" key={x.key} onClick={() => m.library.put(x.key, p)}>
              Restore {p.name}
            </button>
          ) : null
        })}
    </details>
  )
}
