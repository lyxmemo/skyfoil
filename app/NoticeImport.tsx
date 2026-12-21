import { useMemo, useState } from 'react'
import { type ManualNotice } from './flights'
import { type FilePreview, noticeFile, compareNotices } from './notamFile'
import { clockAt, quantity } from './units'
import { type Model } from './model'

export function NoticeSource({ n }: { n: ManualNotice }) {
  const file = n.file
  return (
    <>
      <small>
        {n.source} · {file?.provider ? 'Fetched' : file ? 'Imported' : 'Manual'} · {clockAt(n.updated)}
      </small>
      {file && (
        <>
          <p>
            {file.action} · {file.position} · Issued {clockAt(file.issued)} · Updated {clockAt(file.modified)}
          </p>
          {(file.disposition || file.stationKnown === false) && (
            <p>
              {file.disposition} {file.stationKnown === false && n.station && ' · Unresolved ID ' + n.station}
            </p>
          )}
          {file.replaces && <p>Source reference · {file.replaces}</p>}
          {file.fetchScope && (
            <p>
              {file.fetchScope} · {clockAt(file.fetched)}
            </p>
          )}
          {(file.action !== 'New' || file.schedule) && (
            <p className="warn-inline">
              Verify the schedule and linked notices in the original source. Ambiguous references require
              review.
            </p>
          )}
        </>
      )}
      <pre className="study-legs">{n.raw}</pre>
      {file && (
        <details>
          <summary>Source fields · {file.record}</summary>
          <pre className="study-legs">{file.fields}</pre>
          {file.geometry && (
            <>
              <strong>Original geometry</strong>
              <pre className="study-legs">{file.geometry}</pre>
            </>
          )}
        </details>
      )}
    </>
  )
}

export default function NoticeImport({ m, close }: { m: Model; close: () => void }) {
  const [source, edit] = useState(''),
    [file, choose] = useState<File>(),
    [reading, busy] = useState(false)
  const [report, show] = useState<FilePreview[]>([]),
    [checked, pick] = useState(new Set<string>()),
    [error, warn] = useState('')
  const rows = useMemo(() => compareNotices(report, m.library), [report, m.library.heads])
  const identity = (r: FilePreview) =>
    r.row + '/' + (r.previous ? m.library.heads.get('notice/' + r.previous.key)?.[0]?.rev : 'new')
  const selected = rows.flatMap((r) => (!r.issue && r.note && checked.has(identity(r)) ? [r.note] : []))
  const blocked = rows.filter((r) => r.issue).length
  function reset() {
    show([])
    pick(new Set())
    warn('')
  }
  async function review() {
    if (!file) return
    busy(true)
    reset()
    try {
      if (file.size > 2 * 1024 * 1024) throw Error('File exceeds 2 MB.')
      const list = noticeFile(await file.text(), source, m.cat.indexed, Date.now())
      show(list)
    } catch (e) {
      warn(e instanceof Error ? e.message : 'The file could not be opened. No entries added.')
    } finally {
      busy(false)
    }
  }
  function save() {
    if (!selected.length) return
    if (m.library.putAll(selected.map((value) => ({ key: 'notice/' + value.key, value }))))
      m.notice('Saved ' + quantity(selected.length, 'local notice'))
    close()
  }
  return (
    <div className="aircraft-form notice-import">
      <h3>Import a notice file</h3>
      <p>
        Open an authorized GeoJSON export with <code>coreNOTAMData.notam</code> fields. Files stay in this
        browser. Up to 300 records or 2 MB.
      </p>
      <p className="subtle">
        This is a snapshot. Verify its origin, completeness, schedules and cancellation history. WGS84 points,
        lines, polygons and collections are checked horizontally. Unknown positions remain in Coverage.
      </p>
      <label>
        Source and edition
        <input
          className="field"
          required
          disabled={reading}
          value={source}
          maxLength={160}
          onChange={(e) => {
            edit(e.target.value)
            reset()
          }}
        />
      </label>
      <label>
        File
        <input
          type="file"
          aria-label="Open notice file"
          className="field"
          accept=".geojson,.json,application/geo+json,application/json"
          disabled={reading}
          onChange={(e) => {
            choose(e.target.files?.[0])
            reset()
          }}
        />
      </label>
      <div className="row-actions">
        <button className="secondary" onClick={review} disabled={reading || !source.trim() || !file || !m.rev}>
          {reading ? 'Reading…' : 'Review file'}
        </button>
        <button className="secondary" onClick={close}>
          Cancel
        </button>
      </div>
      {error && (
        <p role="alert" className="warn-inline">
          {error}
        </p>
      )}
      {rows.length > 0 && (
        <>
          <p role="status">
            {quantity(rows.length, 'record')} · {blocked} skipped · {selected.length} selected
          </p>
          <p>
            Review the suggested facility and source fields. Updates require individual selection and retain
            local pins and revision history.
          </p>
          <div className="row-actions">
            <button
              className="inline-link"
              onClick={() => pick(new Set(rows.filter((r) => !r.issue && !r.previous).map(identity)))}
            >
              Select new only
            </button>
            <button className="inline-link" onClick={() => pick(new Set())}>
              Clear selection
            </button>
          </div>
          <div className="import-list">
            {rows.map((r) => {
              const n = r.note,
                id = identity(r)
              const title =
                '#' + r.row + (n ? ' · ' + [n.id, n.station, n.facility].filter(Boolean).join(' · ') : '')
              return (
                <div className="revision" key={r.row}>
                  {r.issue ? (
                    <strong>
                      {title} · {r.issue}
                    </strong>
                  ) : (
                    <label className="source-confirm">
                      <input
                        type="checkbox"
                        checked={checked.has(id)}
                        onChange={(e) => {
                          const next = new Set(checked)
                          if (e.target.checked) next.add(id)
                          else next.delete(id)
                          pick(next)
                        }}
                      />
                      {r.previous ? 'Update' : 'Add'} {title}
                    </label>
                  )}
                  {n && (
                    <>
                      <small>
                        {n.file?.action} · {clockAt(n.from)} – {clockAt(n.to)} · {n.file?.position}
                      </small>
                      {r.warnings.map((s) => (
                        <p className="warn-inline" key={s}>
                          {s}
                        </p>
                      ))}
                      <details>
                        <summary>{r.previous ? 'Compare original text' : 'Original text'}</summary>
                        {r.previous && (
                          <>
                            <h4>Saved</h4>
                            <NoticeSource n={r.previous} />
                            <h4>File</h4>
                          </>
                        )}
                        <NoticeSource n={n} />
                      </details>
                    </>
                  )}
                </div>
              )
            })}
          </div>
          <div className="row-actions">
            <button className="primary" disabled={!selected.length} onClick={save}>
              Import {quantity(selected.length, 'notice')}
            </button>
            <button className="secondary" onClick={close}>
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  )
}
