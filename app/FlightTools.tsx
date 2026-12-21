import { shortRev, departureLine } from './planCompare'
import { nameOfPoint } from './waypointEdit'
import { clockText } from './units'
import { useMemo, useState, type FormEvent } from 'react'
import { cycle, toWay, type Route } from './core'
import { navlog, phaseNote, clockAt, profileName, utcValue } from './performance'
import { changed, changes, sections, study, type Flight, type StudySummary, type ManualNotice } from './flights'
import { DraftSources } from './SourceReview'
import { TripNotices } from './NoticeEvidence'
import { NoticeTools } from './NoticeTools'
import { download } from './transfer'
import type { Model } from './model'

const full = (r: Route) => r.pts.length > 1 && r.pts[0].kind === 'airport' && r.pts.at(-1)!.kind === 'airport'
const pair = (r: Route) => r.pts[0]?.id + ' → ' + r.pts.at(-1)?.id
const fid = (f: Flight) => 'flight/' + f.key
const noFlight = 'Start and end your route at airports to create a draft.'
export function useFlightChanges(m: Model) {
  return useMemo(() => {
    const drafts = m.library.all<Flight>('flight/'),
      saved = m.library.all<StudySummary>('brief/'),
      manual = m.library.all<ManualNotice>('notice/')
    return drafts
      .filter((f) => f.watch && !f.withdrawn)
      .flatMap((f) => {
        const old = saved.find((s) => s.flight === f.key)
        const diff = old ? changes(old, study(f, m, manual)) : ['Save a study summary to start watching.']
        // A different active route is common when watching several drafts.
        // Show that difference on each draft, separate from new source or revision alerts.
        return diff.length ? [{ f, diff }] : []
      })
  }, [
    m.currentWx,
    m.now,
    m.noticeFeed.data,
    m.noticeFeed.busy,
    m.noticeFeed.error,
    m.schedule.data,
    m.rev,
    m.clockWarning,
    m.tfrDetails,
    m.library.heads,
  ])
}
type Updates = ReturnType<typeof useFlightChanges>
function Editor({ m, f, done }: { m: Model; f?: Flight; done: (id?: string) => void }) {
  const [original] = useState(f || null),
    [base] = useState(f ? m.library.version(fid(f)) : ''),
    [snapshot] = useState(f?.route || m.route)
  const [activeRev] = useState(m.library.version('active'))
  const [error, warn] = useState('')
  const selected = snapshot
  const [when, time] = useState(snapshot.departure || '')
  const [alt, enter] = useState(f?.alternate?.id || '')
  const apt = m.cat.indexed.get(alt.trim().toUpperCase())
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    if (!full(selected)) {
      warn(noFlight)
      return
    }
    if (!String(data.get('title')).trim() || utcValue(when) == null) {
      warn('Enter a title and valid departure time in UTC.')
      return
    }
    if (alt.trim() && (!apt || apt.id === selected.pts.at(-1)?.id)) {
      warn('Choose a known alternate different from the destination.')
      return
    }
    if (original && m.library.version(fid(original)) !== base) {
      warn('This draft changed in another tab. Check its current version.')
      return
    }
    const { savedKey: _key, savedRev: _head, ...route } = selected
    const timeSource =
      when === snapshot.departure
        ? original
          ? snapshot.timeSource
          : activeRev
            ? { from: 'active' as const, revision: activeRev }
            : undefined
        : undefined
    const draft: Flight = {
      key: original?.key || crypto.randomUUID(),
      forkOf: original?.forkOf,
      version: crypto.randomUUID(),
      title: String(data.get('title')).trim(),
      rules: data.get('rules') === 'IFR' ? 'IFR' : 'VFR',
      buffer: Number(data.get('buffer')),
      route: { ...route, departure: when, timeSource },
      alternate: apt ? toWay(apt) : undefined,
      cycle: original?.cycle || cycle.plateCycle,
      withdrawn: false,
      watch: original?.watch || false,
      updated: Date.now(),
    }
    if (m.library.put(fid(draft), draft)) m.notice('Study draft saved locally')
    else if (m.library.version(fid(draft)) === (base || undefined)) {
      warn('Review the draft fields. Changes could not be saved.')
      return
    }
    done(draft.key)
  }
  return (
    <form className="aircraft-form notebook" onSubmit={submit}>
      <h3>{original ? 'Edit study draft' : 'New study draft'}</h3>
      <label>
        Title
        <input
          className="field"
          name="title"
          defaultValue={original?.title || pair(selected)}
          required
          maxLength={120}
        />
      </label>
      <p>
        {original
          ? 'Editing draft · ' + shortRev(original.version) + '. Use Compare to copy active plan values.'
          : 'Snapshot of active plan · ' + shortRev(activeRev)}{' '}
        · {departureLine(selected, !!original)}
      </p>
      <p className={navlog(selected).warning ? 'warn-inline' : 'muted'}>{phaseNote(navlog(selected))}</p>
      <p className="chain">{selected.pts.map(nameOfPoint).join(' → ')}</p>
      <small>
        {profileName(selected)} · {navlog(selected).nm.toFixed(1)} NM · {selected.alt.toLocaleString('en-US')}{' '}
        ft · directory {selected.sourceCycle || cycle.plateCycle}
      </small>
      <label>
        Departure · UTC
        <input
          className="field"
          type="datetime-local"
          value={when}
          required
          onChange={(e) => time(e.target.value)}
        />
      </label>
      <div className="number-grid">
        <label>
          Flight rules
          <select className="field" name="rules" defaultValue={original?.rules}>
            <option>VFR</option>
            <option>IFR</option>
          </select>
        </label>
        <label>
          Buffer · NM
          <input
            className="field"
            name="buffer"
            type="number"
            min={1}
            max={100}
            required
            defaultValue={original?.buffer || 20}
          />
        </label>
      </div>
      <label>
        Alternate airport · optional
        <input
          className="field"
          placeholder="Exact ID"
          value={alt}
          onChange={(e) => enter(e.target.value.toUpperCase())}
        />
      </label>
      {alt && (
        <small role="status">
          {apt ? apt.id + ' · ' + apt.name : 'Enter an exact airport ID in the directory.'}
        </small>
      )}
      {error && (
        <p className="warn-inline" role="alert">
          {error}
        </p>
      )}
      <div className="row-actions">
        <button className="primary">{original ? 'Update draft' : 'Save draft'}</button>
        <button type="button" className="secondary" onClick={() => done()}>
          Cancel
        </button>
      </div>
    </form>
  )
}
function SummaryRows({ s, m, live }: { s: StudySummary; m: Model; live: boolean }) {
  return (
    <div className="flight-review">
      {sections.map((area) => {
        const entries = s.rows.filter((r) => r.area === area)
        return (
          <details className="study-item" key={area}>
            <summary>
              {area} · {entries.length}
              {entries.some((r) => r.missing) ? ' · Review' : ''}
            </summary>
            {entries.map((r, i) => (
              <div key={r.key + i} className={r.missing ? 'study-row needs-check' : 'study-row'}>
                <b>{r.label}</b>
                <small>
                  {r.source}
                  {r.time && ' · ' + r.time}
                </small>
                {r.raw && (
                  <details>
                    <summary>Source text</summary>
                    <pre className="study-legs">{r.raw}</pre>
                  </details>
                )}
                {live && r.key.startsWith('tfr/') && r.missing && (
                  <button
                    className="inline-link"
                    onClick={() => m.loadTfr(r.key.split('/').slice(1, 3).join('/'))}
                  >
                    Check FAA schedule
                  </button>
                )}
              </div>
            ))}
            {area === 'Coverage' && s.sources.map((x) => <small key={x}>{x}</small>)}
          </details>
        )
      })}
    </div>
  )
}
function Briefing({ m, f }: { m: Model; f: Flight }) {
  const [key, view] = useState('')
  const versions = m.library.all<StudySummary>('brief/').filter((s) => s.flight === f.key)
  const active = useMemo(
    () => study(f, m, m.library.all<ManualNotice>('notice/')),
    [
      m.now,
      m.noticeFeed.data,
      m.noticeFeed.busy,
      m.noticeFeed.error,
      m.schedule.data,
      m.rev,
      m.clockWarning,
      m.currentWx,
      m.tfrDetails,
      m.library.heads,
      f,
    ],
  )
  const old = versions.find((x) => x.key === key)
  const s = old || active,
    baseline = old || versions[0],
    diff = changes(baseline, active)
  const previous = m.library.groups
    .get(fid(f))
    ?.map((r) => r.value as Flight | undefined)
    .find((x) => x?.version === s.version)
  function capture() {
    if (m.library.put('brief/' + active.key, active)) {
      m.notice('Study summary saved')
      view('')
    }
  }
  const same = !!baseline && diff.length === 0
  return (
    <div className="transfer">
      <strong>Study summary · {clockAt(s.at)}</strong>
      <p>
        {old ? 'Snapshot' : 'Draft'} · {shortRev(s.version)}
        {previous && ' · ' + departureLine(previous.route, true)}
      </p>
      <label className="pair-label">
        Review
        <select value={key} onChange={(e) => view(e.target.value)}>
          <option value="">Latest available</option>
          {versions.map((v, i) => (
            <option key={v.key} value={v.key}>
              #{versions.length - i} · {clockAt(v.at)}{' '}
              {v.version !== f.version || v.cycle !== cycle.plateCycle ? '· outdated' : ''}
            </option>
          ))}
        </select>
      </label>
      {old && (
        <p className="warn-inline">
          Archived summary · {s.cycle} ·{' '}
          {old.version !== f.version || old.cycle !== cycle.plateCycle
            ? 'Outdated draft or cycle.'
            : 'Snapshot only.'}{' '}
          {previous
            ? pair(previous.route) + ' · ' + previous.route.departure + 'Z'
            : 'Prior route unavailable.'}
        </p>
      )}
      <small>
        Observations describe collection time. Check future validity in each report. Point reports use a{' '}
        {f.buffer} NM corridor. Advisory boundaries use horizontal track intersections only.
      </small>
      {diff.length > 0 && (
        <details className="study-item">
          <summary>
            {diff.length} {diff.length === 1 ? 'change' : 'changes'} since {clockAt(baseline.at)}
          </summary>
          {diff.map((d, i) => (
            <p key={i}>{d}</p>
          ))}
        </details>
      )}
      <SummaryRows m={m} s={s} live={!old} />
      <div className="row-actions">
        {!old && (
          <button className="secondary" disabled={same || f.withdrawn} onClick={capture}>
            {same ? 'Up to date' : 'Save summary'}
          </button>
        )}
        {old && (
          <button className="secondary" onClick={() => view('')}>
            Back to latest
          </button>
        )}
        <button
          className="secondary"
          onClick={() =>
            download(
              'Study-' + s.at + '.json',
              JSON.stringify(
                {
                  purpose: 'Local study only. Not filed. Incomplete NOTAM coverage.',
                  flight: previous,
                  summary: s,
                },
                null,
                2,
              ),
            )
          }
        >
          Export
        </button>
      </div>
      {!f.withdrawn && (
        <label>
          <input
            type="checkbox"
            checked={f.watch}
            onChange={() => {
              if (!f.watch && !versions.length && !m.library.put('brief/' + active.key, active)) return
              m.library.put(fid(f), { ...f, watch: !f.watch })
            }}
          />{' '}
          Watch draft changes in the app
        </label>
      )}
      <small>
        Watch this draft and its sources locally. Save an updated summary to acknowledge changes. No external
        notifications.
      </small>
    </div>
  )
}
export default function Flights({
  m,
  updates,
  compare,
}: {
  m: Model
  updates: Updates
  compare: (f: Flight) => void
}) {
  const [id, pick] = useState(''),
    [editor, edit] = useState<Flight | null>(),
    [confirm, ask] = useState('')
  const list = m.library.all<Flight>('flight/')
  const draft = list.find((f) => f.key === id)
  const current = draft && changed(draft, m.route)
  const v = draft && navlog(draft.route)
  const action = (d: Flight) => {
    if (!m.library.put(fid(d), d)) return
    pick(d.key)
    ask('')
  }
  return (
    <div className="flight-content">
      <div className="micro-banner">Study drafts · Not filed · Local only</div>
      {editor !== undefined ? (
        <Editor
          m={m}
          f={editor || undefined}
          done={(next) => {
            edit(undefined)
            if (next) pick(next)
          }}
        />
      ) : (
        <>
          <div className="row-actions">
            <button className="primary" disabled={!full(m.route)} onClick={() => edit(null)}>
              New from plan
            </button>
            {draft && (
              <button
                className="secondary"
                onClick={() => {
                  pick('')
                  ask('')
                }}
              >
                All drafts
              </button>
            )}
          </div>
          {!full(m.route) && <p className="muted">{noFlight}</p>}
          {updates.length > 0 && (
            <div className="feed-status needs-review" role="status">
              <div>
                {updates.map((u) => (
                  <button className="inline-link" key={u.f.key} onClick={() => pick(u.f.key)}>
                    {u.f.title} · {u.diff.length} {u.diff.length === 1 ? 'change' : 'changes'}
                  </button>
                ))}
              </div>
            </div>
          )}
          {draft && v ? (
            <div className="flight-detail">
              <h3>{draft.title}</h3>
              <div className="version-strip">
                <div>
                  <b>Draft · {shortRev(draft.version)}</b>
                  <button className="inline-link" onClick={() => compare(draft)}>
                    Compare with plan
                  </button>
                </div>
                <span>{departureLine(draft.route, true)}</span>
              </div>
              {draft.forkOf && <small>Preserved copy · independent local draft</small>}
              <strong>
                {draft.withdrawn ? 'Withdrawn' : 'Draft'} · {draft.rules} · {pair(draft.route)}
              </strong>
              <p>
                {clockText(v.departure, m.prefs.deviceTime)} – {clockText(v.eta, m.prefs.deviceTime, true)}
              </p>
              <small>
                {profileName(draft.route)} · {v.nm.toFixed(1)} NM · Alternate{' '}
                {draft.alternate?.id || 'unspecified'}
              </small>
              <p className={v.warning ? 'warn-inline' : 'muted'}>{phaseNote(v)}</p>
              <p className="chain">{draft.route.pts.map(nameOfPoint).join(' → ')}</p>
              <small>
                Cycle {draft.cycle} · Route {draft.route.sourceCycle || 'unversioned'} · Updated{' '}
                {clockAt(draft.updated)}
              </small>
              {current && (
                <p className="warn-inline">
                  Snapshot differs from active {current}. Summary follows this draft.
                </p>
              )}
              <div className="row-actions">
                {!draft.withdrawn && (
                  <button className="secondary" onClick={() => edit(draft)}>
                    Edit
                  </button>
                )}
                <button
                  className="secondary"
                  onClick={() =>
                    action({
                      ...draft,
                      key: crypto.randomUUID(),
                      forkOf: undefined,
                      version: crypto.randomUUID(),
                      title: draft.title.slice(0, 112) + ' · Copy',
                      updated: Date.now(),
                      withdrawn: false,
                      watch: false,
                    })
                  }
                >
                  Duplicate
                </button>
                {!draft.withdrawn && (
                  <button className="secondary" onClick={() => ask(draft.key)}>
                    Withdraw
                  </button>
                )}
              </div>
              {confirm === draft.key && !draft.withdrawn && (
                <div className="confirm">
                  <span>Withdraw local draft?</span>
                  <button
                    onClick={() => action({ ...draft, withdrawn: true, watch: false, updated: Date.now() })}
                  >
                    Withdraw
                  </button>
                  <button onClick={() => ask('')}>Cancel</button>
                </div>
              )}
              <button className="inline-link" onClick={() => m.fit(draft.route.pts)}>
                Fit draft area
              </button>
              <TripNotices key={'notices/' + draft.key} m={m} f={draft} />
              <DraftSources key={'sources/' + draft.key} m={m} draft={draft} />
              <Briefing key={draft.key} m={m} f={draft} />
            </div>
          ) : (
            <>
              <h3>My flights</h3>
              {!list.length && (
                <p>
                  Save your route, aircraft and timing as a separate study draft. Nothing is submitted to ATC.
                </p>
              )}
              {list.map((f) => (
                <button className="study-link" key={f.key} onClick={() => pick(f.key)}>
                  <b>
                    {f.title}
                    {f.forkOf ? ' · Preserved copy' : ''}
                  </b>
                  <small>
                    {f.withdrawn ? 'Withdrawn' : 'Draft'} · {pair(f.route)} ·{' '}
                    {f.route.departure?.replace('T', ' ')}Z
                  </small>
                </button>
              ))}
            </>
          )}
          <NoticeTools key={draft?.key || 'list'} m={m} flight={draft} />
        </>
      )}
    </div>
  )
}
