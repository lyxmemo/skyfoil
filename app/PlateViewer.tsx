import { readDocument, type PrivateDocument, documentKey } from './privateDocuments'
import { renderPlanView, overlayReason, planRegion, verifiedPlate } from './planView'
import { chartNoticeLabel } from './noticeLinks'
import { FieldNotices, fieldAlerts } from './NoticeEvidence'
import { type ManualNotice } from './flights'
import { clockAt } from './performance'
import { notams } from './core'
import { archivedPlate, getCopy, keepCopy, removeCopy, asSize } from './offline'
import { useEffect, useRef, useState } from 'react'
import {
  Bookmark,
  BookmarkCheck,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Maximize,
  ChevronLeft,
  ChevronRight,
  Moon,
  NotebookPen,
  ExternalLink,
  Star,
} from 'lucide-react'
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { browserPlate, type PlateEntry, plateId, plateURL } from './plateIndex'
import { cycleStart, cycleEnd, cycle, plateLink } from './core'
import { type Model } from './model'
import { IconButton, Close, Loading } from './ui'
GlobalWorkerOptions.workerSrc = worker

const loadOptions = {
  useWasm: false,
  useSystemFonts: true,
  disableAutoFetch: true,
  disableRange: true,
  disableStream: true,
}
export async function inspectPdf(data: Uint8Array) {
  const task = getDocument({ data: new Uint8Array(data), ...loadOptions })
  try {
    const doc = await task.promise
    if (doc.numPages < 1 || doc.numPages > 1000) throw Error('Unsupported page count.')
    await doc.getPage(1)
    return doc.numPages
  } finally {
    await task.destroy()
  }
}
export default function PlateViewer({ m, item: entry }: { m: Model; item: PlateEntry | PrivateDocument }) {
  const dialog = useRef<HTMLDialogElement>(null),
    paper = useRef<HTMLDivElement>(null),
    frame = useRef<HTMLDivElement>(null)
  const item = 'plate' in entry ? entry : undefined
  const key = item ? plateId(item.airport, item.plate[2]) : documentKey((entry as PrivateDocument).digest)
  const valid = !item || (m.now >= cycleStart && m.now < cycleEnd && cycle.plateCycle === item.cycle)
  const liveAtOpen = useRef(valid).current
  const stored = m.library.heads.get(key)?.[0].value as PlateEntry | PrivateDocument | undefined
  const record = stored && ('digest' in stored ? !item : stored.cycle === item?.cycle) ? stored : entry
  const doc = 'digest' in record ? record : undefined
  const chart = 'plate' in record ? record : undefined
  const title = item ? item.airport + ' · ' + item.plate[1] : doc!.title
  const [pdf, loaded] = useState<PDFDocumentProxy>(),
    [failed, fail] = useState(false),
    [attempt, retry] = useState(0)
  const [page, turn] = useState(entry.page),
    [zoom, scale] = useState(1),
    [rotate, angle] = useState(0)
  const [night, invert] = useState(false),
    [editor, edit] = useState(false)
  const noteState = {
    note: record.note || '',
    folder: record.folder || '',
    annotation: doc?.pageNotes[page] || '',
  }
  const [draft, modify] = useState<typeof noteState & { base: string }>()
  const { note, folder, annotation } = draft || noteState
  const revise = (patch: Partial<typeof noteState>) =>
    modify({ ...(draft || { ...noteState, base: JSON.stringify(noteState) }), ...patch })
  const dirty =
    !!draft && (note !== noteState.note || folder !== noteState.folder || annotation !== noteState.annotation)
  const conflict = dirty && draft?.base !== JSON.stringify(noteState)

  const [query, search] = useState(''),
    [text, index] = useState<string[]>([]),
    [scanned, progress] = useState(0),
    [missed, partial] = useState(0),
    [area, resize] = useState({ w: 0, h: 0 })
  const [busy, paint] = useState(true)
  const [local, copy] = useState(0),
    [saving, store] = useState(false),
    [message, report] = useState('')
  async function cache() {
    if (!item || !pdf || saving) return
    store(true)
    report('')
    try {
      if (local) {
        await removeCopy(file)
        copy(0)
      } else {
        copy(await keepCopy(item, await pdf.getData()))
        update({ bound: true })
      }
    } catch {
      report('Offline storage unavailable. Check space or retry.')
    } finally {
      store(false)
    }
  }
  const [proof, stamp] = useState<'checking' | 'mismatch' | 'verified'>('checking')
  const reason = item
    ? overlayReason(item, m.now, page, m.clockWarning) ||
      (failed
        ? 'PDF unavailable'
        : proof === 'mismatch'
          ? 'File differs from reviewed copy'
          : proof === 'checking'
            ? 'Checking PDF…'
            : '')
    : ''
  const [placing, pending] = useState(false),
    [references, showRefs] = useState(false),
    [allNotes, more] = useState(false)
  const shown = useRef(false)
  const linked = chart?.notices || []
  const apt = item && m.cat.indexed.get(item.airport)
  const alerts = item && apt ? fieldAlerts(m, apt, item.plate) : []
  const saved = m.library.all<ManualNotice>('notice/')
  const localNotes = saved.filter((n) => allNotes || linked.includes(n.key) || n.station === item?.airport)
  async function place() {
    if (!item || !pdf || placing || !!reason) return
    if (dirty) {
      showRefs(false)
      edit(true)
      return
    }
    pending(true)
    report('')
    try {
      const data = await renderPlanView(pdf, item)
      if (shown.current) m.overlayPlan(data)
    } catch {
      if (shown.current) {
        report('Read only · unable to verify or align this plan view.')
        stamp('mismatch')
      }
    } finally {
      if (shown.current) pending(false)
    }
  }
  const bookmarks = record.bookmarks || []
  function update(patch: Partial<PlateEntry> & Partial<PrivateDocument>) {
    if (!liveAtOpen) return false
    if (m.library.conflicts.has(key)) {
      report('Resolve concurrent versions in Saved before editing.')
      return false
    }
    if (doc?.archived) {
      report('Document was archived in another tab. Restore it in Plates → Docs.')
      return false
    }
    return m.library.put(key, { ...record, page, ...patch })
  }
  function saveNotes() {
    if (conflict) return
    const pageNotes = { ...doc?.pageNotes }
    if (annotation.trim()) pageNotes[page] = annotation
    else delete pageNotes[page]
    if (JSON.stringify(pageNotes).length > 64000) {
      report('Page notes exceed the 64,000 character limit.')
      return
    }
    if (update({ folder, note, ...(doc ? { pageNotes } : { bound: true }) })) {
      modify(undefined)
      edit(false)
    }
  }
  const file = item ? plateURL(item.plate, item.cycle) : doc!.digest
  const external = !!item && browserPlate(item.plate[2], item.cycle)
  const words = query.trim().toUpperCase()
  const matches = words ? text.flatMap((line, i) => (line.includes(words) ? [i + 1] : [])) : []
  function open(i: number) {
    if (!pdf || i < 1 || i > pdf.numPages || i === page) return
    if (dirty) {
      edit(true)
      showRefs(false)
      return
    }
    modify(undefined)
    paint(true)
    turn(i)
    update({ page: i })
    frame.current?.scrollTo(0, 0)
  }
  useEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    shown.current = true
    return () => {
      shown.current = false
      modal.close()
    }
  }, [])
  useEffect(() => {
    if (external) return
    let active = true
    stamp('checking')
    fail(false)
    loaded(undefined)
    index([])
    paint(true)
    let task: ReturnType<typeof getDocument> | undefined
    ;(item ? (liveAtOpen ? getCopy(item) : archivedPlate(item)) : readDocument(doc!))
      .then(async (bytes) => {
        if (!active) return
        copy(bytes?.byteLength || 0)
        if (!bytes && (!item || !liveAtOpen)) throw Error('No local copy.')
        task = getDocument({ ...(bytes ? { data: bytes } : { url: file }), ...loadOptions })
        const viewer = await task.promise
        if (!active) return
        if (doc && viewer.numPages !== doc.pages) throw Error('Invalid page count.')
        loaded(viewer)
        turn((p) => Math.min(viewer.numPages, p))
        const calibration = item && planRegion(item.airport, item.plate[2], item.cycle)
        if (calibration && item) {
          let same = false
          try {
            same =
              viewer.numPages === 1 &&
              (await verifiedPlate(await viewer.getData(), calibration.checked[item.cycle]))
          } catch {
            /* Reading can continue if file identity is unavailable. */
          }
          if (active) stamp(same ? 'verified' : 'mismatch')
        }
      })
      .catch(() => {
        if (active) fail(true)
      })
    return () => {
      active = false
      void task?.destroy().catch(() => {})
    }
  }, [file, liveAtOpen, attempt, external])
  const find = !!words
  useEffect(() => {
    if (!pdf || !find || text.length) return
    let active = true
    progress(0)
    partial(0)
    // Keep plain text only. Search begins on demand and stops on close or clear.
    async function scan(reader: PDFDocumentProxy) {
      const pages: string[] = []
      let remaining = 12_000_000,
        unread = 0
      for (let n = 1; n <= reader.numPages && active; n++) {
        if (remaining <= 0) {
          unread += reader.numPages - n + 1
          break
        }
        try {
          const p = await reader.getPage(n)
          const data = await p.getTextContent()
          const body = data.items
            .flatMap((i) => ('str' in i ? [i.str] : []))
            .join(' ')
            .toUpperCase()
          pages.push(body.slice(0, remaining))
          remaining -= body.length
          if (remaining < 0) unread++
        } catch {
          pages.push('')
          unread++
        }
        if (active && n % 10 === 0) progress(n)
      }
      if (active) {
        index(pages)
        partial(unread)
      }
    }
    void scan(pdf)
    return () => {
      active = false
    }
  }, [pdf, find, text])
  useEffect(() => {
    if (!frame.current) return
    const ro = new ResizeObserver(([entry]) => {
      resize({ w: Math.floor(entry.contentRect.width), h: Math.floor(entry.contentRect.height) })
    })
    ro.observe(frame.current)
    return () => ro.disconnect()
  }, [valid, attempt, failed])
  useEffect(() => {
    if (!pdf || !paper.current || !area.w || !area.h) return
    let cancel = () => {},
      active = true
    paint(true)
    const container = paper.current
    pdf
      .getPage(page)
      .then(async (p) => {
        if (!active) return
        const rotation = (p.rotate + rotate) % 360
        const one = p.getViewport({ scale: 1, rotation })
        if (!Number.isFinite(one.width + one.height) || one.width <= 0 || one.height <= 0)
          throw Error('Invalid page size.')
        const size =
          Math.max(
            0.001,
            Math.min(Math.max(1, area.w - 18) / one.width, Math.max(1, area.h - 18) / one.height),
          ) * zoom
        const dpi = Math.min(
          window.devicePixelRatio || 1.5,
          2.5,
          Math.sqrt(14e6 / (one.width * one.height * size * size)),
          12000 / (Math.max(one.width, one.height) * size),
        )
        const view = p.getViewport({ scale: size * dpi, rotation })
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(view.width)
        canvas.height = Math.ceil(view.height)
        canvas.style.width = one.width * size + 'px'
        canvas.style.height = one.height * size + 'px'
        canvas.setAttribute('aria-label', title + ' · page ' + page)
        const task = p.render({ canvas, viewport: view })
        cancel = () => task.cancel()
        await task.promise
        if (!active) return
        if (words) {
          const g = canvas.getContext('2d')!
          g.fillStyle = 'rgba(255,177,10,.43)'
          const lines = await p.getTextContent().catch(() => null)
          if (!active) return
          for (const l of lines?.items || []) {
            if (!('str' in l) || !l.str.toUpperCase().includes(words)) continue
            const [a, b, , , x, y] = l.transform
            const [x1, y1] = view.convertToViewportPoint(x, y)
            const [x2, y2] = view.convertToViewportPoint(x + l.width, y + Math.max(5, Math.hypot(a, b)))
            g.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x1 - x2), Math.abs(y1 - y2))
          }
        }
        container.replaceChildren(canvas)
        paint(false)
      })
      .catch(() => {
        if (active) fail(true)
      })
    return () => {
      active = false
      cancel()
    }
  }, [area, pdf, page, rotate, zoom, words, valid, title])
  function close() {
    if (dirty) {
      showRefs(false)
      edit(true)
      return
    }
    m.openPlate(null)
  }
  return (
    <dialog
      className="plate-viewer"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if ((e.target as Element).matches('input,select,textarea')) return
        if (e.key === 'ArrowRight') open(page + 1)
        if (e.key === 'ArrowLeft') open(page - 1)
      }}
    >
      <header>
        <div className="grow">
          <b>{title}</b>
          {item ? (
            <small>
              FAA d-TPP · {item.cycle} ·{' '}
              {valid ? cycle.effective + ' to ' + cycle.next + ' 0901Z' : 'OUTSIDE CURRENT EDITION'} · study
              only
            </small>
          ) : (
            <small>
              Local PDF · {doc?.edition || 'Edition unknown'} · {doc?.source || 'Personal reference'}
            </small>
          )}
        </div>
        {valid && item && (
          <a href={plateLink(item.plate[2])} target="_blank" rel="noreferrer" title="Open FAA PDF">
            FAA <ExternalLink size={14} />
          </a>
        )}
        <Close click={close} title={item ? 'Close plate' : 'Close document'} />
      </header>
      {!valid && (
        <div className="plate-hold" role="alert">
          Historical reading only · edition inactive. Overlay disabled. Check the current FAA publication.
        </div>
      )}
      {valid && (
        <div className="pdf-tools">
          {external ? (
            <span>FAA PDF · Use the browser viewer, or open the FAA link to save a copy for Docs.</span>
          ) : (
            <>
              <IconButton
                icon={ChevronLeft}
                title="Previous page"
                disabled={page <= 1 || !pdf}
                click={() => open(page - 1)}
              />
              <select
                aria-label="PDF page"
                disabled={!pdf}
                value={page}
                onChange={(e) => open(+e.target.value)}
              >
                {pdf &&
                  Array.from({ length: pdf.numPages }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {bookmarks.includes(i + 1) ? '★ ' : ''}
                      {i + 1} / {pdf.numPages}
                    </option>
                  ))}
              </select>
              <IconButton
                icon={ChevronRight}
                title="Next page"
                disabled={!pdf || page >= pdf.numPages}
                click={() => open(page + 1)}
              />
              <IconButton
                icon={ZoomOut}
                disabled={zoom <= 0.5}
                title="Zoom out"
                click={() => scale(Math.max(0.5, zoom / 1.3))}
              />
              <span>{Math.round(zoom * 100)}%</span>
              <IconButton
                icon={ZoomIn}
                disabled={zoom >= 6}
                title="Zoom in"
                click={() => scale(Math.min(6, zoom * 1.3))}
              />
              <IconButton icon={Maximize} title={item ? 'Fit chart' : 'Fit page'} click={() => scale(1)} />
              <IconButton icon={RotateCw} title="Rotate 90 degrees" click={() => angle((rotate + 90) % 360)} />
              <IconButton
                icon={Moon}
                active={night}
                title={item ? 'Invert plate colors' : 'Invert document colors'}
                click={() => invert(!night)}
              />
            </>
          )}
          {chart && (
            <IconButton
              icon={chart.bound ? BookmarkCheck : Bookmark}
              title={chart.bound ? 'Unpin chart' : 'Pin chart'}
              active={chart.bound}
              click={() => update({ bound: !chart.bound })}
            />
          )}
          {!external && (
            <IconButton
              icon={Star}
              active={bookmarks.includes(page)}
              title="Bookmark this page"
              click={() =>
                update({
                  bookmarks: bookmarks.includes(page)
                    ? bookmarks.filter((n) => n !== page)
                    : [...bookmarks, page],
                })
              }
            />
          )}
          <IconButton
            icon={NotebookPen}
            active={editor}
            title="Local notes and folder"
            click={() => {
              edit(!editor)
              showRefs(false)
            }}
          />
          {item && (
            <>
              {!external && (
                <button
                  className="inline-link"
                  type="button"
                  disabled={!pdf || !!reason || placing}
                  title={reason || 'Cropped plan view only · hides position'}
                  onClick={place}
                >
                  {placing
                    ? 'Aligning…'
                    : reason
                      ? reason === 'Checking PDF…'
                        ? reason
                        : 'Read only · ' + reason
                      : 'Overlay on map'}
                </button>
              )}
              <button
                className="inline-link"
                aria-expanded={references}
                onClick={() => {
                  showRefs(!references)
                  if (!references) edit(false)
                }}
              >
                {chartNoticeLabel(alerts, linked)}
              </button>
            </>
          )}
          {!external && (
            <input
              type="search"
              placeholder="Find PDF text"
              aria-label="Find PDF text"
              value={query}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && matches.length) open(matches.find((n) => n > page) || matches[0])
              }}
            />
          )}
          {item && !external && (
            <button className="inline-link" disabled={!pdf || saving} onClick={cache}>
              {saving ? 'Working…' : local ? 'Remove local PDF · ' + asSize(local) : 'Save offline'}
            </button>
          )}
          {message && <span role="alert">{message}</span>}
          {words && (
            <span role="status">
              {!text.length
                ? 'Indexing… ' + (scanned || '')
                : !text.some(Boolean)
                  ? 'No searchable text'
                  : matches.length + (matches.length === 1 ? ' page' : ' pages')}
              {missed ? ' · Incomplete search · ' + missed + ' unread' : ''}
            </span>
          )}
          {!!words && matches.length > 0 && (
            <button className="inline-link" onClick={() => open(matches.find((n) => n > page) || matches[0])}>
              Next match
            </button>
          )}
        </div>
      )}
      {valid && references && (
        <section className="plate-notices">
          {apt && item && <FieldNotices m={m} a={apt} plate={item.plate} />}
          <b>Chart references · personal notebook</b>
          <p>
            User-linked excerpts only. Check current notices separately with{' '}
            <a href={notams} target="_blank" rel="noreferrer">
              FAA NOTAM Search
            </a>
            . Add records in FPL → Flights.
          </p>
          <label>
            <input type="checkbox" checked={allNotes} onChange={(e) => more(e.target.checked)} /> Include other
            stations
          </label>
          {localNotes.map((n) => (
            <details key={n.key}>
              <summary>
                {linked.includes(n.key) ? 'Linked · ' : ''}
                {n.id} · {n.station} · {n.facility}
              </summary>
              <p>
                {n.source} · {clockAt(n.from)} – {clockAt(n.to)}
              </p>
              {n.file && (
                <p>
                  {n.file.action} · Issued {clockAt(n.file.issued)} · Verify schedule and affected notices.
                </p>
              )}
              <pre className="study-legs">{n.raw}</pre>
              <button
                className="inline-link"
                onClick={() =>
                  update({
                    notices: linked.includes(n.key) ? linked.filter((k) => k !== n.key) : [...linked, n.key],
                  })
                }
              >
                {linked.includes(n.key) ? 'Unlink from chart' : 'Link to this chart'}
              </button>
            </details>
          ))}
          {linked
            .filter((key) => !saved.some((n) => n.key === key))
            .map((key) => (
              <p key={key}>
                Linked entry missing.{' '}
                <button
                  className="inline-link"
                  onClick={() => update({ notices: linked.filter((id) => id !== key) })}
                >
                  Remove reference
                </button>
              </p>
            ))}
          {!localNotes.length && <p>No notebook entries in this selection.</p>}
        </section>
      )}
      {editor && (
        <section className="plate-notes">
          <label>
            Folder
            <input
              className="field"
              value={folder}
              maxLength={64}
              onChange={(e) => revise({ folder: e.target.value })}
              placeholder={doc ? 'Documents' : 'My plates'}
            />
          </label>
          <label>
            Local notes
            <textarea
              className="field"
              maxLength={4000}
              rows={3}
              value={note}
              onChange={(e) => revise({ note: e.target.value })}
            />
          </label>
          {doc && (
            <label>
              Page {page} note
              <textarea
                className="field"
                maxLength={1600}
                rows={3}
                value={annotation}
                onChange={(e) => revise({ annotation: e.target.value })}
              />
            </label>
          )}
          <div className="row-actions">
            <button className="primary" disabled={conflict} onClick={saveNotes}>
              {doc ? 'Save notes' : 'Save to binder'}
            </button>
            <button
              className="secondary"
              onClick={() => {
                modify(undefined)
                edit(false)
              }}
            >
              Discard edits
            </button>
          </div>
          {conflict ? (
            <p role="alert">
              Notes changed in another tab. Copy your edits before discarding them to load the latest notes.
            </p>
          ) : (
            dirty && <p role="status">Save or discard changes before moving on.</p>
          )}
          {m.library.unavailable && <p className="warn-inline">Session only. Export a backup in Saved.</p>}
        </section>
      )}
      {external ? (
        valid ? (
          <iframe className="pdf-frame faa-frame" title={title} src={file} referrerPolicy="no-referrer" />
        ) : null
      ) : failed && !valid ? (
        <p className="pdf-warning">A verified archived copy is unavailable on this device.</p>
      ) : failed ? (
        <div className="pdf-warning" role="alert">
          <p>
            {item
              ? 'FAA PDF unavailable or unreadable. Check the original source.'
              : 'Document unavailable. Reattach the original PDF in Plates → Docs.'}
          </p>
          {item && local > 0 && (
            <button
              className="secondary"
              onClick={async () => {
                try {
                  await removeCopy(file)
                  copy(0)
                  retry(attempt + 1)
                } catch {
                  report('Unable to remove the stored PDF.')
                }
              }}
            >
              Discard local PDF and reload
            </button>
          )}
          <button className="secondary" onClick={() => retry(attempt + 1)}>
            Retry
          </button>
        </div>
      ) : (
        <div
          className={'pdf-frame' + (night ? ' inverted' : '')}
          ref={frame}
          tabIndex={0}
          aria-label={item ? 'Scroll plate' : 'Scroll document'}
        >
          <div ref={paper} className="pdf-paper" style={{ visibility: busy ? 'hidden' : 'visible' }} />
          {busy && <Loading>{item ? 'Rendering chart…' : 'Rendering page…'}</Loading>}
        </div>
      )}
    </dialog>
  )
}
