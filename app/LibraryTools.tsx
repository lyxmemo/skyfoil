import { useMemo, useState } from 'react'
import { quantity, clockAt } from './units'
import type { Flight, StudySummary } from './flights'
import { Archive, Download, Upload, TriangleAlert } from 'lucide-react'
import { type Model } from './model'
import { type Route, type SavedRoute, zTime, routeLength } from './core'
import { profileName } from './performance'
import { type Revision, isRoute } from './library'
import {
  preview,
  preserveAlternatives,
  gpxPlans,
  readSnapshot,
  snapshot,
  download,
  type Snapshot,
} from './transfer'
function backup(m: Model) {
  download(
    'Skyfoil-' + new Date().toISOString().slice(0, 10) + '.json',
    JSON.stringify(snapshot(m.library, m.library.quarantine), null, 2),
  )
}
export function LibraryWarning({ m }: { m: Model }) {
  const l = m.library
  const transient = l.unavailable || !!l.pending
  const conflict = l.conflicts.size
  if (!transient && !l.broken && !conflict && !l.problem) return null
  const text =
    l.problem ||
    (transient
      ? 'Session only · storage unavailable'
      : l.broken
        ? quantity(l.broken, 'invalid record') + ' isolated'
        : quantity(conflict, 'local version conflict'))
  return (
    <div className="library-warning" role="alert">
      <TriangleAlert size={16} />
      <span>{text}</span>
      {l.problem && <button onClick={l.dismiss}>Dismiss</button>}
      {transient && (
        <button
          onClick={() => {
            if (l.retry()) m.notice('Storage available again')
          }}
        >
          Retry
        </button>
      )}
      <button onClick={() => backup(m)}>Export</button>
      {m.screen !== 'saved' && <button onClick={() => m.activate('saved')}>Review</button>}
    </div>
  )
}
function DraftSummary({ f }: { f: Flight }) {
  return (
    <div className="draft-review">
      <b>
        {f.title} · {f.withdrawn ? 'Withdrawn' : 'Draft'}
      </b>
      <span>
        {f.rules} · {f.route.departure?.replace('T', ' ')}Z · {f.buffer} NM corridor
      </span>
      <span>{f.route.pts.map((p) => p.id).join(' → ')}</span>
      <span>
        Alternate {f.alternate?.id || 'unspecified'} · {profileName(f.route)} · {f.route.speed} kt
      </span>
      <small>
        {f.cycle} · {clockAt(f.updated)} · {f.watch ? 'Watching' : 'Muted'}
      </small>
    </div>
  )
}
function itemInfo(key: string, value: unknown) {
  if (key.startsWith('flight/')) return <DraftSummary f={value as Flight} />
  if (key.startsWith('brief/')) {
    const s = value as StudySummary
    return (
      <p>
        Study summary · {clockAt(s.at)} · {quantity(s.rows.length, 'entry', 'entries')}
      </p>
    )
  }
  return (
    <p>
      {key.split('/')[0]} · {JSON.stringify(value).slice(0, 90)}
    </p>
  )
}
function summary(r: Revision) {
  if (r.value === null) return 'Deleted'
  if (isRoute(r.value))
    return (
      ((r.value as SavedRoute).name || 'Active plan') +
      ' · ' +
      (r.value.pts.map((p) => p.id).join(' → ') || 'Empty') +
      ' · ' +
      r.value.speed +
      ' kt · ' +
      r.value.burn +
      ' gph · ' +
      r.value.alt +
      ' ft'
    )
  return itemInfo(r.key, r.value)
}
function Conflict({ m, name, options }: { m: Model; name: string; options: Revision[] }) {
  function resolve(chosen: Revision, copies = false) {
    if (!copies) {
      if (m.library.put(name, chosen.value, true)) m.notice('Selected version kept')
      return
    }
    const ops = preserveAlternatives(m.library, name, chosen)
    if (ops.length && m.library.putAll(ops, true)) m.notice('Alternative versions saved separately')
  }
  return (
    <section className="conflict">
      <b>Concurrent edits · {name.split('/')[0]}</b>
      <p>Choose a version to keep. Until then, alternatives are included in the backup.</p>
      {options.map((o, i) => (
        <div className="revision" key={o.rev}>
          <small>
            {i ? 'Alternative' : 'Current'} · {zTime(o.at, true)}
          </small>
          <div>{summary(o)}</div>
          <div className="row-actions">
            <button className="secondary" onClick={() => resolve(o)}>
              Keep this
            </button>
            {options.some((a) => a !== o && a.value && (isRoute(a.value, 1) || name.startsWith('flight/'))) && (
              <button className="secondary" onClick={() => resolve(o, true)}>
                Keep + save copies
              </button>
            )}
          </div>
        </div>
      ))}
    </section>
  )
}
export function LibraryTools({ m }: { m: Model }) {
  const l = m.library
  const [source, stage] = useState<Snapshot | SavedRoute[]>(),
    [error, warn] = useState(''),
    [prefs, settings] = useState(false)
  const [copies, keep] = useState<ReadonlySet<string>>(new Set())
  const draft = useMemo(() => source && preview(source, l, copies), [source, l.heads, copies])
  async function load(f?: File) {
    stage(undefined)
    warn('')
    settings(false)
    keep(new Set())
    if (!f) return
    try {
      if (f.size > 12 * 1024 * 1024) throw Error('File exceeds 12 MB.')
      const raw = await f.text()
      stage(/^\s*</.test(raw) ? gpxPlans(raw) : readSnapshot(raw))
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Could not read this file.')
    }
  }
  function apply() {
    if (!draft) return
    const ops = [
      ...draft.items,
      ...draft.plans.map((value) => ({ key: 'plan/' + value.key, value })),
      ...draft.favorites.map((value) => ({ key: 'fav/' + value, value })),
    ]
    if (prefs && draft.prefs) ops.push({ key: 'prefs', value: draft.prefs })
    if (l.putAll(ops)) m.notice('Imported ' + quantity(ops.length, 'entry', 'entries'))
    stage(undefined)
  }
  const count = draft
    ? draft.items.length + draft.favorites.length + draft.plans.length + Number(!!draft.prefs && prefs)
    : 0
  return (
    <>
      {[...l.conflicts].map(([key, values]) => (
        <Conflict m={m} key={key} name={key} options={values} />
      ))}
      {(l.unavailable || !!l.pending) && (
        <p className="warn-inline">
          Changes are in memory for this tab. Export before closing or reloading.{' '}
          {quantity(l.pending, 'pending write')}.
        </p>
      )}
      {!!l.broken && (
        <p className="warn-inline">
          Unverified records have been kept out of your plans. Export to recover their original text.
        </p>
      )}
      <details className="transfer" open={draft || error ? true : undefined}>
        <summary>
          <Archive size={16} />
          Backup &amp; import
        </summary>
        <p className="muted">
          Stored only in this browser at {location.origin}. Other ports and 127.0.0.1 have separate libraries.
          Backup includes document details and notes. Keep the PDF files separately.
        </p>
        <div className="row-actions">
          <button className="secondary" onClick={() => backup(m)}>
            <Download size={15} />
            Backup JSON
          </button>
          <label className="secondary input-file">
            <Upload size={15} />
            Import file
            <input
              aria-label="Import GPX or Skyfoil JSON"
              type="file"
              accept=".json,.gpx,application/json,application/gpx+xml"
              onChange={(e) => {
                void load(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </label>
        </div>
        {error && (
          <p role="alert" className="warn-inline">
            {error}
          </p>
        )}
        {draft && (
          <section className="import-preview">
            <b>Preview · {draft.label}</b>
            {draft.warnings.map((s, i) => (
              <p key={i} className="warn-inline">
                {s}
              </p>
            ))}
            <p>
              {quantity(draft.plans.length, 'plan')} · {quantity(draft.favorites.length, 'airport')} ·{' '}
              {quantity(draft.items.length, 'other item')} · {draft.skipped} skipped
            </p>
            <p>Your active plan stays in place. Matching items are skipped. New plan versions become copies.</p>
            {draft.draftChoices.map((c) => (
              <section key={c.id} className="draft-choice">
                <b>Different versions of one flight</b>
                {c.local ? (
                  <>
                    <h4>Here</h4>
                    <DraftSummary f={c.local} />
                  </>
                ) : (
                  <p>This draft was removed locally.</p>
                )}
                <h4>Backup</h4>
                <DraftSummary f={c.incoming} />
                <label className="source-confirm">
                  <input
                    type="checkbox"
                    checked={c.keep}
                    onChange={(e) => {
                      const next = new Set(copies)
                      if (e.target.checked) next.add(c.id)
                      else next.delete(c.id)
                      keep(next)
                    }}
                  />
                  Keep the backup version as a separate draft
                </label>
                <p>
                  {quantity(c.reports, 'linked summary', 'linked summaries')} ·{' '}
                  {c.keep ? 'The local original stays unchanged.' : 'This version will be skipped.'}
                </p>
              </section>
            ))}
            <div className="import-list">
              {draft.plans.map((p) => (
                <PlanSummary key={p.key} p={p} />
              ))}
              {draft.favorites.join(' · ')}
              {draft.items.map((i) => (
                <div key={i.key}>{itemInfo(i.key, i.value)}</div>
              ))}
            </div>
            {draft.prefs && (
              <label>
                <input type="checkbox" checked={prefs} onChange={(e) => settings(e.target.checked)} /> Restore
                display preferences
              </label>
            )}
            <div className="row-actions">
              <button className="primary" disabled={!count} onClick={apply}>
                {count ? 'Import ' + count : 'No new entries'}
              </button>
              <button className="secondary" onClick={() => stage(undefined)}>
                Cancel
              </button>
            </div>
          </section>
        )}
      </details>
    </>
  )
}
export function PlanSummary({ p }: { p: Route & { name?: string } }) {
  return (
    <div className="plan-brief">
      {p.name && <b>{p.name}</b>}
      <span>{p.pts.map((a) => a.id).join(' → ')}</span>
      <small>
        {profileName(p)} ·{' '}
        {p.pts.length < 2 ? 'Unfinished · 1 waypoint' : routeLength(p.pts).toFixed(1) + ' NM'} · {p.speed} kt ·{' '}
        {p.burn} gph · {p.alt} ft · {p.sourceCycle || 'Unknown cycle'}
      </small>
    </div>
  )
}
