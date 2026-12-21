import { useMemo, useState } from 'react'
import { Upload } from 'lucide-react'
import { type Model } from './model'
import { quantity } from './units'
import { download } from './transfer'
import {
  type LogEntry,
  type Metric,
  logCSV,
  logReport,
  logMetrics,
  logId,
  draftFrom,
  logDraft,
  makeLog,
  importLogs,
  duplicatesOf,
} from './logEntries'

const labels: Record<Metric, string> = {
  minutes: 'Total',
  pic: 'PIC',
  night: 'Night',
  dual: 'Dual',
  instrument: 'Instrument',
  landings: 'Landings',
}
const duration = (v: number | null) =>
  v == null ? '—' : Math.floor(v / 60) + ':' + String(v % 60).padStart(2, '0')
function Entry({ m, initial, done }: { m: Model; initial: LogEntry; done: () => void }) {
  const [rev] = useState(() => m.library.version(logId(initial.key)))
  const [draft, set] = useState(() => logDraft(initial)),
    [error, report] = useState('')
  const existing = m.library.all<LogEntry>('log/')
  const changed = rev !== m.library.heads.get(logId(initial.key))?.[0].rev
  const [allowDuplicate, allow] = useState(false)
  const [reviewed, confirm] = useState(false)
  function save(confirmed: boolean) {
    try {
      const v = makeLog(draft, confirmed)
      if (!v.date && !v.aircraft.trim() && !v.from.trim() && !v.to.trim() && !v.remarks.trim())
        throw Error('Enter the flight details first.')
      if (confirmed && v.date > new Date().toISOString().slice(0, 10))
        throw Error('Keep future flights as drafts.')
      if (confirmed && !reviewed) throw Error('Confirm these are actual flight details.')
      if (!allowDuplicate && duplicatesOf(v, existing).length)
        throw Error('A flight with this date, start, aircraft, route and duration already exists.')
      if (m.library.put(logId(v.key), v)) {
        m.notice(confirmed ? 'Flight recorded locally' : 'Draft saved')
        done()
      } else report('Session only. Back up your log in Saved.')
    } catch (e) {
      report((e as Error).message)
    }
  }
  function field(
    key: Exclude<keyof typeof draft, 'key' | 'archived' | 'source' | 'state' | 'remarks'>,
    label: string,
    type = 'text',
    maxLength = 120,
  ) {
    return (
      <label>
        {label}
        <input
          className="field"
          type={type}
          inputMode={logMetrics.includes(key as Metric) ? 'numeric' : undefined}
          maxLength={maxLength}
          value={draft[key]}
          onChange={(e) => {
            set({ ...draft, [key]: e.target.value })
            report('')
            allow(false)
            confirm(false)
          }}
        />
      </label>
    )
  }
  return (
    <section className="form-sheet">
      <b>
        {initial.state === 'draft' ? 'Flight draft' : 'Edit recorded flight'} · {initial.source}
      </b>
      {initial.source === 'Plan' && (
        <p className="entry-status">
          Planned endpoints, aircraft and date only. Verify them and enter the actual flight time.
        </p>
      )}
      <div className="number-grid">
        {field('date', 'Flight date UTC', 'date')}
        {field('utc', 'Start UTC', 'time')}
        {field('from', 'From')}
        {field('to', 'To')}
      </div>
      {field('aircraft', 'Aircraft / registration')}
      {field('crew', 'Crew or instructor', 'text', 160)}
      <p className="muted">
        Whole minutes and landing counts. Leave unknown fields blank. Categories may overlap.
      </p>
      <div className="number-grid">
        {logMetrics.map((k) => (
          <div key={k}>{field(k, labels[k] + (k === 'landings' ? '' : ' min'), 'text', 4)}</div>
        ))}
      </div>
      <label>
        Training &amp; remarks
        <textarea
          className="field"
          rows={3}
          maxLength={2000}
          value={draft.remarks}
          onChange={(e) => {
            set({ ...draft, remarks: e.target.value })
            confirm(false)
          }}
        />
      </label>
      <label>
        <input type="checkbox" checked={reviewed} onChange={(e) => confirm(e.target.checked)} /> I reviewed
        these actual flight details.
      </label>
      {error && (
        <p className="warn-inline" role="alert">
          {error}
        </p>
      )}
      {(error.startsWith('A flight with') || allowDuplicate) && (
        <label>
          <input type="checkbox" checked={allowDuplicate} onChange={(e) => allow(e.target.checked)} /> Keep as a
          separate flight
        </label>
      )}
      {changed && (
        <p role="alert" className="warn-inline">
          This entry changed in another tab. Review the latest entry before editing again.
        </p>
      )}
      <div className="row-actions">
        {initial.state === 'draft' && (
          <button className="secondary" disabled={changed} onClick={() => save(false)}>
            Save draft
          </button>
        )}
        <button className="primary" disabled={changed || !reviewed} onClick={() => save(true)}>
          {initial.state === 'draft' ? 'Record flight' : 'Save changes'}
        </button>
        <button className="inline-link" onClick={done}>
          Cancel
        </button>
      </div>
    </section>
  )
}
function describe(v: LogEntry) {
  return [
    v.date || 'No date',
    v.utc && v.utc + 'Z',
    v.aircraft || 'Aircraft unknown',
    (v.from || '—') + ' → ' + (v.to || '—'),
    duration(v.minutes),
  ]
    .filter(Boolean)
    .join(' · ')
}
export default function Logbook({ m }: { m: Model }) {
  const entries = useMemo(() => m.library.all<LogEntry>('log/'), [m.library.heads])
  const [start, from] = useState(''),
    [end, to] = useState(''),
    [q, query] = useState(''),
    [archived, archive] = useState(false)
  const [current, edit] = useState<LogEntry>(),
    [raw, read] = useState(''),
    [error, warn] = useState(''),
    [limit, show] = useState(30)
  const result = useMemo(() => {
    if (!raw) return
    try {
      return { records: importLogs(raw, entries), error: '' }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [raw, entries])
  const filtered = useMemo(
    () =>
      entries
        .filter(
          (v) =>
            v.archived === archived &&
            (!start || v.date >= start) &&
            (!end || (!!v.date && v.date <= end)) &&
            [v.aircraft, v.from, v.to, v.remarks, v.crew, v.state]
              .join(' ')
              .toLowerCase()
              .includes(q.trim().toLowerCase()),
        )
        .sort((a, b) => (b.date + b.utc).localeCompare(a.date + a.utc)),
    [entries, archived, start, end, q],
  )
  const totals = logReport(filtered)
  const preview = result?.records
  function apply() {
    if (!preview) return
    if (m.library.putAll(preview.added.map((value) => ({ key: logId(value.key), value }))))
      m.notice('Imported ' + quantity(preview.added.length, 'draft'))
    else warn('Check browser storage and export any unsaved drafts.')
    read('')
    archive(false)
    from('')
    to('')
    query('')
  }
  async function load(f?: File) {
    warn('')
    read('')
    if (!f) return
    try {
      if (f.size > 2e6) throw Error('Choose a file up to 2 MB.')
      const text = await f.text()
      if (!text.trim()) throw Error('The selected file is empty.')
      read(text)
    } catch (e) {
      warn((e as Error).message)
    }
  }
  return (
    <div className="personal-tools">
      {current ? (
        <Entry key={current.key} m={m} initial={current} done={() => edit(undefined)} />
      ) : (
        <>
          <div className="row-actions">
            <button className="primary" onClick={() => edit(draftFrom())}>
              New entry
            </button>
            <button
              className="secondary"
              disabled={m.route.pts.length < 2}
              onClick={() => edit(draftFrom(m.route))}
            >
              Draft from FPL
            </button>
          </div>
          <p className="muted">
            Personal records only. Drafts are excluded from totals. No endorsements, currency or eligibility
            calculation.
          </p>
          <details className="transfer" open={raw || error ? true : undefined}>
            <summary>
              <Upload size={15} /> CSV or TSV import
            </summary>
            <p>
              Use the template headers and whole minutes, up to 500 rows. Imported flights always start as
              drafts. Matches by date, start, aircraft, endpoints and total are skipped, including archived
              entries.
            </p>
            <div className="row-actions">
              <button
                className="secondary"
                onClick={() => download('Skyfoil-log-template.csv', logCSV([]), 'text/csv')}
              >
                Template
              </button>
              <label className="secondary input-file">
                Choose file
                <input
                  aria-label="Import CSV or TSV log"
                  type="file"
                  accept=".csv,.tsv,text/csv,text/tab-separated-values"
                  onChange={(e) => {
                    void load(e.target.files?.[0])
                    e.target.value = ''
                  }}
                />
              </label>
            </div>
            {(error || result?.error) && (
              <p role="alert" className="warn-inline">
                {error || result?.error}
              </p>
            )}
            {preview && (
              <section className="import-preview">
                <b>
                  {quantity(preview.added.length, 'draft')} ·{' '}
                  {quantity(preview.skipped.length, 'match', 'matches')} skipped
                </b>
                <div className="log-preview">
                  {preview.added.map((v) => (
                    <p key={v.key}>{describe(v)}</p>
                  ))}
                  {preview.skipped.map((v) => (
                    <p key={v.key}>Skipped · {describe(v)}</p>
                  ))}
                </div>
                <div className="row-actions">
                  <button className="primary" disabled={!preview.added.length} onClick={apply}>
                    Import drafts
                  </button>
                  <button className="secondary" onClick={() => read('')}>
                    Cancel
                  </button>
                </div>
              </section>
            )}
          </details>
          <input
            className="field"
            type="search"
            aria-label="Filter logbook"
            placeholder="Aircraft, crew, route, state or notes"
            value={q}
            onChange={(e) => query(e.target.value)}
          />
          <div className="number-grid">
            <label>
              From UTC
              <input className="field" type="date" value={start} onChange={(e) => from(e.target.value)} />
            </label>
            <label>
              Through UTC
              <input className="field" type="date" value={end} onChange={(e) => to(e.target.value)} />
            </label>
          </div>
          {start && end && end < start && <p className="warn-inline">End date precedes the start date.</p>}
          {!archived && (
            <section className="summary-box">
              <b>{quantity(totals.count, 'recorded flight')} · h:mm</b>
              <div className="number-grid three">
                {logMetrics.map((k) => {
                  const { value, unknown } = totals.sums[k]
                  return (
                    <div key={k}>
                      {labels[k]}
                      <strong>{k === 'landings' ? (value ?? '—') : duration(value)}</strong>
                      {unknown > 0 && <small>{unknown} unknown</small>}
                    </div>
                  )
                })}
              </div>
            </section>
          )}
          <div className="row-actions">
            <button className="inline-link" onClick={() => archive(!archived)}>
              {archived ? 'Back to logbook' : 'Archived · ' + entries.filter((v) => v.archived).length}
            </button>
            <button
              className="inline-link"
              disabled={!filtered.length}
              onClick={() =>
                download('Skyfoil-log' + (archived ? '-archive' : '') + '.csv', logCSV(filtered), 'text/csv')
              }
            >
              Export CSV · {filtered.length}
            </button>
          </div>
          {filtered.slice(0, limit).map((v) => (
            <section className="revision" key={v.key}>
              <b>{describe(v)}</b>
              <small>
                {' '}
                · {v.state === 'draft' ? 'Draft' : 'Recorded'} · {v.source}
              </small>
              {v.crew && <p>{v.crew}</p>}
              {v.remarks && <p>{v.remarks}</p>}
              <div className="row-actions">
                {!archived && (
                  <button className="inline-link" onClick={() => edit(v)}>
                    {v.state === 'draft' ? 'Review draft' : 'Edit flight'}
                  </button>
                )}
                <button
                  className="inline-link"
                  onClick={() => m.library.put(logId(v.key), { ...v, archived: !v.archived })}
                >
                  {archived ? 'Restore' : 'Archive entry'}
                </button>
              </div>
            </section>
          ))}
          {filtered.length > limit && (
            <button className="more" onClick={() => show(limit + 30)}>
              Show more entries
            </button>
          )}
          {!filtered.length && (
            <div className="empty">
              {start || end || q
                ? 'No matches. Change the dates or search.'
                : archived
                  ? 'No archived entries.'
                  : 'Start with a manual entry or import your flight history.'}
            </div>
          )}
        </>
      )}
    </div>
  )
}
