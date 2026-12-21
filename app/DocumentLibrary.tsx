import { useState, useEffect } from 'react'
import { Upload, FileText, ChevronRight } from 'lucide-react'
import { type Model } from './model'
import {
  fileId,
  type PrivateDocument,
  storedDocuments,
  storeDocument,
  detachDocument,
  matchesDocument,
  documentKey,
  downloadDocument,
  validDocument,
} from './privateDocuments'
import { asSize } from './offline'

export default function DocumentLibrary({ m }: { m: Model }) {
  const records = m.library.all<PrivateDocument>('doc/')
  const [query, search] = useState(''),
    [archived, filter] = useState(false),
    [busy, work] = useState(false)
  const [pending, edit] = useState<{ d: PrivateDocument; data?: Uint8Array; rev?: string }>()
  const [remove, ask] = useState(''),
    [status, note] = useState(''),
    [files, locate] = useState<Set<string>>()
  const [checked, refresh] = useState(0)
  useEffect(() => {
    let active = true
    const update = () =>
      storedDocuments()
        .then((list) => {
          if (active) locate(list)
        })
        .catch(() => {
          if (active) locate(undefined)
        })
    void update()
    window.addEventListener('focus', update)
    return () => {
      active = false
      window.removeEventListener('focus', update)
    }
  }, [checked])
  const list = records.filter((d) => d.archived === archived && matchesDocument(d, query))
  function form(d: PrivateDocument, data?: Uint8Array) {
    ask('')
    edit({ d, data, rev: m.library.version(documentKey(d.digest)) })
  }
  async function attach(f?: File) {
    if (!f || busy) return
    work(true)
    note('')
    try {
      if (f.size > 20971520) throw Error('Select a PDF up to 20 MB.')
      const data = new Uint8Array(await f.arrayBuffer())
      const digest = await fileId(data)
      const prior = records.find((d) => d.digest === digest)
      const viewer = await import('./PlateViewer')
      const pages = await viewer.inspectPdf(data).catch(() => {
        throw Error('Select an unlocked, readable PDF up to 1,000 pages.')
      })
      if (prior && pages !== prior.pages) throw Error('The saved page count is different. Check the file.')
      form(
        prior
          ? { ...prior, archived: false }
          : {
              digest,
              bytes: data.length,
              title: f.name.replace(/\.pdf$/i, '').slice(0, 160),
              pages,
              folder: '',
              note: '',
              edition: '',
              source: '',
              added: Date.now(),
              bookmarks: [],
              pageNotes: {},
              page: 1,
              archived: false,
            },
        data,
      )
    } catch (e) {
      note(e instanceof Error ? e.message : 'Unable to open file.')
    } finally {
      work(false)
    }
  }
  async function save() {
    if (!pending) return
    const { d, data, rev } = pending,
      key = documentKey(d.digest)
    work(true)
    note('')
    try {
      if (data) await storeDocument(d, data)
      if (m.library.version(key) !== rev || m.library.conflicts.has(key)) {
        note('This document changed in another tab. Review the latest version in Saved and reopen it.')
        return
      }
      if (!m.library.put(key, d)) {
        note('Document details are in memory only. Export a backup in Saved.')
        return
      }
      refresh((n) => n + 1)
      filter(d.archived)
      search('')
      note(data ? 'File verified and saved in this browser.' : 'Document details updated.')
      edit(undefined)
    } catch {
      note('Could not save the PDF. Check storage and retry.')
    } finally {
      work(false)
    }
  }
  const doc = pending?.d
  function field(label: string, id: 'title' | 'source' | 'folder' | 'edition', maxLength: number) {
    if (!pending) return null
    return (
      <label>
        {label}
        <input
          className="field"
          value={pending.d[id]}
          maxLength={maxLength}
          onChange={(e) => edit({ ...pending, d: { ...pending.d, [id]: e.target.value } })}
        />
      </label>
    )
  }
  return (
    <div className="plate-binder personal-tools">
      <div className="row-actions">
        <label className="secondary input-file">
          <Upload size={16} /> Add or reattach PDF
          <input
            type="file"
            aria-label="Add or reattach PDF"
            accept=".pdf,application/pdf"
            disabled={busy || !!pending}
            onChange={(e) => {
              void attach(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </label>
        <button
          className="inline-link"
          disabled={!!pending}
          onClick={() => {
            filter(!archived)
            ask('')
            note('')
          }}
        >
          {archived ? 'Back to documents' : 'Archived · ' + records.filter((d) => d.archived).length}
        </button>
      </div>
      <p className="muted">
        Private to this browser. Keep your originals. JSON backups include details, bookmarks and notes only.
      </p>
      {busy && <p role="status">Checking your document…</p>}
      {status && (
        <p className="entry-status" role="status">
          {status}
        </p>
      )}
      {doc && pending ? (
        <section className="form-sheet">
          <b>{pending.data ? (pending.rev ? 'Reattach matching file' : 'New document') : 'Edit details'}</b>
          <p>
            {asSize(doc.bytes)} · {doc.pages} {doc.pages === 1 ? 'page' : 'pages'} · {doc.digest.slice(0, 12)}
          </p>
          {pending.data && pending.rev && (
            <p>Your page, bookmarks and notes will be kept. The document will be active.</p>
          )}
          {field('Title', 'title', 160)}
          {field('Folder', 'folder', 64)}
          {field('Edition or date', 'edition', 80)}
          {field('Source', 'source', 180)}
          <div className="row-actions">
            <button className="primary" disabled={!validDocument(doc) || busy} onClick={save}>
              Save document
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                edit(undefined)
                note('')
              }}
            >
              Cancel
            </button>
          </div>
        </section>
      ) : (
        <>
          <div className="input-wrap">
            <input
              type="search"
              aria-label="Search personal documents"
              placeholder="Title, folder, edition, source or note"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </div>
          {list.map((d) => {
            const present = files?.has(d.digest),
              key = documentKey(d.digest)
            const annotations = Object.entries(d.pageNotes)
            return (
              <section key={key} className="revision">
                <button className="doc-name" onClick={() => m.openPlate(d)}>
                  <FileText size={17} />
                  <span className="grow">{d.title}</span>
                  <ChevronRight size={15} />
                </button>
                <p>
                  {d.folder || 'Documents'} · {d.edition || 'Edition unknown'} ·{' '}
                  {d.source || 'Personal reference'}
                </p>
                <small>
                  Page {d.page} of {d.pages} ·{' '}
                  {present
                    ? 'Offline · ' + asSize(d.bytes)
                    : files
                      ? 'File missing · reattach original PDF'
                      : 'Storage unknown'}{' '}
                  · {d.digest.slice(0, 10)}
                </small>
                {d.note && <p>{d.note}</p>}
                {!!annotations.length && (
                  <details>
                    <summary>Page notes · {annotations.length}</summary>
                    {annotations.map(([page, text]) => (
                      <button
                        key={page}
                        className="doc-name"
                        onClick={() => m.openPlate({ ...d, page: +page })}
                      >
                        p. {page} · {text}
                      </button>
                    ))}
                  </details>
                )}
                <div className="row-actions">
                  <button className="inline-link" onClick={() => form(d)}>
                    Edit details
                  </button>
                  <button
                    className="inline-link"
                    onClick={() => {
                      if (m.library.put(key, { ...d, archived: !archived })) {
                        ask('')
                        note(
                          archived
                            ? 'Restored to documents.'
                            : 'Archived with file and notes. Restore from Archived.',
                        )
                      }
                    }}
                  >
                    {archived ? 'Restore' : 'Archive'}
                  </button>
                  {present && (
                    <button
                      className="inline-link"
                      onClick={() =>
                        downloadDocument(d).catch(() => note('File unavailable. Reattach the original PDF.'))
                      }
                    >
                      Export PDF
                    </button>
                  )}
                  {archived && present && (
                    <button className="inline-link" onClick={() => ask(d.digest)}>
                      Free space
                    </button>
                  )}
                </div>
                {remove === d.digest && (
                  <div className="entry-status">
                    Keep your original file first. Removing the offline copy retains your notes. Reattach the
                    identical PDF to read it again.
                    <div className="row-actions">
                      <button className="secondary" onClick={() => ask('')}>
                        Cancel
                      </button>
                      <button
                        className="secondary"
                        onClick={() =>
                          detachDocument(d)
                            .then(() => {
                              refresh((n) => n + 1)
                              ask('')
                            })
                            .catch(() => note('Unable to remove PDF.'))
                        }
                      >
                        Remove offline copy
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )
          })}
          {!list.length && (
            <div className="empty">
              {query
                ? 'No matches. Try a different title or note.'
                : archived
                  ? 'No archived documents.'
                  : 'Add a PDF up to 20 MB and 1,000 pages. Search PDF text and add page notes in the reader.'}
            </div>
          )}
        </>
      )}
    </div>
  )
}
