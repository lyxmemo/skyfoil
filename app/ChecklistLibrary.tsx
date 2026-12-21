import { useState } from 'react'
import { ChevronUp, ChevronDown, X } from 'lucide-react'
import { type Model } from './model'
import {
  type StudyList,
  type Chapter,
  allSteps,
  template,
  editCopy,
  moveItem,
  blankChapter,
  blankStep,
  validStudyList,
  incomplete,
  checkId,
  publishLocal,
  withdraw,
} from './studyChecks'
import { IconButton } from './ui'
import { quantity } from './units'
import { clockAt } from './performance'

function Order<T>({
  items,
  i,
  label,
  save,
}: {
  items: T[]
  i: number
  label: string
  save: (items: T[]) => void
}) {
  return (
    <div className="order-buttons">
      <IconButton
        size={15}
        title={'Move ' + label + ' up'}
        disabled={!i}
        click={() => save(moveItem(items, i, -1))}
        icon={ChevronUp}
      />
      <IconButton
        size={15}
        title={'Move ' + label + ' down'}
        disabled={i + 1 === items.length}
        click={() => save(moveItem(items, i, 1))}
        icon={ChevronDown}
      />
      <IconButton
        size={15}
        title={'Remove ' + label}
        disabled={items.length <= 1}
        click={() => save(items.filter((_, n) => i !== n))}
        icon={X}
      />
    </div>
  )
}
function Rehearse({
  list,
  review,
  finish,
  back,
}: {
  list: StudyList
  review?: boolean
  finish?: (marked: Set<string>) => void
  back: () => void
}) {
  const [marked, set] = useState(new Set<string>()),
    [checked, confirm] = useState(false)
  const count = allSteps(list).length
  return (
    <>
      <p>
        <b>
          {list.title} · v{list.version}
        </b>
        <br />
        {list.aircraft} · {list.source}
      </p>
      <p className="entry-status">
        {review
          ? 'Review each item and the source before creating a read-only local version.'
          : 'Study session only. Progress clears on exit.'}
      </p>
      {list.chapters.map((c) => (
        <section key={c.id} className="check-section">
          <b>{c.name}</b>
          {c.steps.map((s) => (
            <label className="check-step" key={s.id}>
              <input
                type="checkbox"
                checked={marked.has(s.id)}
                onChange={(e) => {
                  const next = new Set(marked)
                  if (e.target.checked) next.add(s.id)
                  else next.delete(s.id)
                  set(next)
                }}
              />
              <span>{s.prompt}</span>
              <strong>{s.answer}</strong>
            </label>
          ))}
        </section>
      ))}
      <p>
        {marked.size} of {count} {review ? 'reviewed' : 'checked'}
      </p>
      {review && (
        <label className="source-confirm">
          <input type="checkbox" checked={checked} onChange={(e) => confirm(e.target.checked)} /> I verified the
          source and order for study.
        </label>
      )}
      <div className="row-actions">
        <button className="secondary" onClick={back}>
          {review ? 'Back to edit' : 'End session'}
        </button>
        {review ? (
          <button
            className="primary"
            disabled={!checked || marked.size !== count}
            onClick={() => finish?.(marked)}
          >
            Publish locally
          </button>
        ) : (
          <button className="inline-link" onClick={() => set(new Set())}>
            Start over
          </button>
        )}
      </div>
    </>
  )
}
function Editor({ m, initial, done }: { m: Model; initial: StudyList; done: () => void }) {
  const [d, set] = useState(initial),
    [review, begin] = useState(false),
    [history, remember] = useState<StudyList[]>([])
  const [revision] = useState(() => m.library.version(checkId(initial.key)))
  const key = checkId(d.key),
    current = m.library.all<StudyList>('check/')
  const collision = current.some((v) => v.key !== d.key && v.family === d.family && v.version >= d.version)
  const changed = m.library.heads.get(key)?.[0].rev !== revision || m.library.conflicts.has(key)
  const warn = changed
    ? 'This draft changed in another tab. Return to the library and review the current version.'
    : collision
      ? 'Another copy of this version exists. Copy the latest version to continue.'
      : ''
  const limit = allSteps(d).length >= 160
  function apply(patch: Partial<StudyList>) {
    if (patch.chapters) remember((h) => [...h.slice(-15), d])
    set({ ...d, ...patch })
  }
  function update(i: number, patch: Partial<Chapter>) {
    apply({ chapters: d.chapters.map((c, j) => (i === j ? { ...c, ...patch } : c)) })
  }
  function save(list: StudyList) {
    if (!warn && m.library.put(key, list)) {
      m.notice(list.status === 'draft' ? 'Checklist draft saved' : 'Published for local study')
      done()
    }
  }
  function field(k: 'title' | 'aircraft' | 'source', name: string, n: number) {
    return (
      <label>
        {name}
        <input className="field" maxLength={n} value={d[k]} onChange={(e) => apply({ [k]: e.target.value })} />
      </label>
    )
  }
  const issue = incomplete(d)
  return (
    <section className="form-sheet">
      {warn && (
        <p role="alert" className="warn-inline">
          {warn}
        </p>
      )}
      {review ? (
        <Rehearse list={d} review back={() => begin(false)} finish={(marks) => save(publishLocal(d, marks))} />
      ) : (
        <>
          <b>Editing copy · v{d.version}</b>
          {field('title', 'Checklist title', 100)}
          {field('aircraft', 'Aircraft or subject', 80)}
          {field('source', 'Source & edition', 180)}
          {d.chapters.map((c, i) => (
            <section key={c.id} className="check-editor">
              <div className="check-row">
                <input
                  aria-label={'Section ' + (i + 1)}
                  className="field"
                  value={c.name}
                  maxLength={80}
                  onChange={(e) => update(i, { name: e.target.value })}
                />
                <Order
                  items={d.chapters}
                  i={i}
                  label={'section ' + (i + 1)}
                  save={(chapters) => apply({ chapters })}
                />
              </div>
              {c.steps.map((s, j) => {
                const label = 'item ' + (i + 1) + '.' + (j + 1)
                return (
                  <div className="check-row" key={s.id}>
                    <div className="grow">
                      {(['prompt', 'answer'] as const).map((k) => (
                        <input
                          key={k}
                          className="field"
                          placeholder={k === 'prompt' ? 'Item' : 'Response'}
                          aria-label={label + ' ' + k}
                          value={s[k]}
                          maxLength={160}
                          onChange={(e) =>
                            update(i, {
                              steps: c.steps.map((v, n) => (n === j ? { ...s, [k]: e.target.value } : v)),
                            })
                          }
                        />
                      ))}
                    </div>
                    <Order items={c.steps} i={j} label={label} save={(steps) => update(i, { steps })} />
                  </div>
                )
              })}
              <button
                className="inline-link"
                disabled={limit || c.steps.length >= 40}
                onClick={() => update(i, { steps: [...c.steps, blankStep()] })}
              >
                Add item
              </button>
            </section>
          ))}
          <div className="row-actions">
            <button
              className="inline-link"
              disabled={d.chapters.length >= 18 || limit}
              onClick={() => apply({ chapters: [...d.chapters, blankChapter()] })}
            >
              Add section
            </button>
            <button
              className="inline-link"
              disabled={!history.length}
              onClick={() => {
                set(history.at(-1)!)
                remember(history.slice(0, -1))
              }}
            >
              Undo section edit
            </button>
          </div>
          {issue && <p className="muted">{issue}</p>}
          <div className="row-actions">
            <button className="secondary" disabled={!!warn || !validStudyList(d)} onClick={() => save(d)}>
              Save draft
            </button>
            <button
              className="primary"
              disabled={!!warn || !!issue || !validStudyList(d)}
              onClick={() => begin(true)}
            >
              Review items
            </button>
            <button className="inline-link" onClick={done}>
              Cancel
            </button>
          </div>
        </>
      )}
    </section>
  )
}
export default function ChecklistLibrary({ m }: { m: Model }) {
  const [draft, edit] = useState<StudyList>(),
    [q, query] = useState(''),
    [practice, run] = useState(''),
    [removing, ask] = useState('')
  const lists = m.library.all<StudyList>('check/')
  const filtered = lists.filter((v) =>
    [v.aircraft, v.title, v.source, v.status].join(' ').toLowerCase().includes(q.trim().toLowerCase()),
  )
  const running = lists.find((v) => v.key === practice && v.status === 'published')
  return (
    <div className="personal-tools">
      <b>Study checklists</b>
      <p className="muted">
        Personal training material only. Never use for flight operations. Publishing saves a read-only copy in
        this browser.
      </p>
      {draft ? (
        <Editor key={draft.key} initial={draft} m={m} done={() => edit(undefined)} />
      ) : practice ? (
        running ? (
          <Rehearse list={running} back={() => run('')} />
        ) : (
          <p role="alert">
            This version is no longer available.{' '}
            <button className="inline-link" onClick={() => run('')}>
              Back to checks
            </button>
          </p>
        )
      ) : (
        <>
          <div className="row-actions">
            <button className="primary" onClick={() => edit(template(false))}>
              New checklist
            </button>
            <button className="secondary" onClick={() => edit(template(true))}>
              Copy template
            </button>
          </div>
          <details className="transfer">
            <summary>Preview route study template</summary>
            <p>General study · Skyfoil classroom example · v1</p>
            {template(true).chapters.map((c) => (
              <p key={c.name}>
                <b>{c.name}</b> · {c.steps.map((s) => s.prompt).join(' · ')}
              </p>
            ))}
          </details>
          <input
            type="search"
            className="field"
            value={q}
            aria-label="Filter checklists"
            placeholder="Aircraft, title, source or status"
            onChange={(e) => query(e.target.value)}
          />
          {filtered.map((v) => {
            const current = !lists.some((other) => other.family === v.family && other.version > v.version)
            return (
              <section key={v.key} className="revision">
                <b>
                  {v.title} · v{v.version} · {v.status}
                </b>
                <p>
                  {v.aircraft || 'No subject'} · {quantity(allSteps(v).length, 'item')}
                </p>
                <p>
                  {v.source || 'Source missing'}
                  {v.reviewed && ' · Reviewed ' + clockAt(v.reviewed)}
                  {v.withdrawn && ' · Withdrawn ' + clockAt(v.withdrawn)}
                </p>
                {v.status !== 'draft' && (
                  <details>
                    <summary>Read version</summary>
                    {v.chapters.map((c) => (
                      <section key={c.id}>
                        <b>{c.name}</b>
                        {c.steps.map((s) => (
                          <p key={s.id}>
                            {s.prompt} · {s.answer}
                          </p>
                        ))}
                      </section>
                    ))}
                  </details>
                )}
                <div className="row-actions">
                  {v.status === 'published' && (
                    <button className="secondary" onClick={() => run(v.key)}>
                      Practice
                    </button>
                  )}
                  {v.status === 'draft' ? (
                    <button className="inline-link" onClick={() => edit(v)}>
                      Continue editing
                    </button>
                  ) : (
                    current &&
                    v.version < 9999 && (
                      <button className="inline-link" onClick={() => edit(editCopy(v, lists))}>
                        Edit a copy
                      </button>
                    )
                  )}
                  {v.status === 'published' && (
                    <button className="inline-link" onClick={() => ask(v.key)}>
                      Withdraw
                    </button>
                  )}
                </div>
                {removing === v.key && v.status === 'published' && (
                  <div className="entry-status">
                    Keep this version in history and remove it from practice?
                    <div className="row-actions">
                      <button className="secondary" onClick={() => ask('')}>
                        Cancel
                      </button>
                      <button
                        className="secondary"
                        disabled={Date.now() < v.reviewed!}
                        onClick={() => {
                          if (m.library.put(checkId(v.key), withdraw(v))) ask('')
                        }}
                      >
                        Confirm withdrawal
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )
          })}
          {!filtered.length && (
            <div className="empty">
              {q
                ? 'No matching checklists. Change your search.'
                : 'Start with a blank list or a copy of the study template.'}
            </div>
          )}
        </>
      )}
    </div>
  )
}
