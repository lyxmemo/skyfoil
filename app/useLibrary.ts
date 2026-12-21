import { useEffect, useRef, useState } from 'react'
import { Journal, currentPrefix, legacyPrefix, validItem, type ItemData } from './library'

export function useLibrary() {
  const [journal] = useState(() => new Journal(() => window.localStorage))
  const [view, renderView] = useState(() => journal.view())
  // A save can be followed by a version check in the same event. Use the
  // last projection synchronously, without sorting every revision again.
  const current = useRef(view)
  function set(next: typeof view) {
    current.current = next
    renderView(next)
  }
  const [problem, warn] = useState('')
  const [remote, remoteEdit] = useState(0)
  useEffect(() => {
    function sync(e?: StorageEvent) {
      if (e?.key && !e.key.startsWith(currentPrefix) && !e.key.startsWith(legacyPrefix)) return
      const prior = current.current,
        next = journal.reload()
      if (prior.heads.get('active')?.[0]?.rev !== next.heads.get('active')?.[0]?.rev) remoteEdit((i) => i + 1)
      set(next)
    }
    sync()
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [journal])
  function put(key: string, value: ItemData | null, resolve = false) {
    if (!validItem(key, value)) {
      warn('Invalid entry. Review the values before saving.')
      return false
    }
    const ok = journal.write(view, key, value, resolve)
    set(journal.view())
    warn('')
    return ok
  }
  function putAll(items: { key: string; value: ItemData | null }[], resolve = false) {
    if (
      items.some((i) => !validItem(i.key, i.value)) ||
      new Set(items.map((i) => i.key)).size !== items.length
    ) {
      warn('Invalid or duplicated entries. Nothing imported.')
      return false
    }
    const ok = journal.writeAll(view, items, resolve)
    set(journal.view())
    warn('')
    return ok
  }
  // A comparison can stay open while another tab edits either snapshot.
  // Re-read the heads just before adoption instead of relying on the timing
  // of storage events. A subsequent race still creates two journal branches.
  function matches(expected: Record<string, string | undefined>) {
    const next = journal.reload()
    const ok = Object.entries(expected).every(
      ([key, rev]) => !next.conflicts.has(key) && next.heads.get(key)?.[0]?.rev === rev,
    )
    if (!ok) {
      if (view.heads.get('active')?.[0]?.rev !== next.heads.get('active')?.[0]?.rev) remoteEdit((i) => i + 1)
      set(next)
    }
    return ok
  }
  function retry() {
    journal.reload()
    const ok = journal.flush()
    set(journal.reload())
    return ok
  }
  return {
    ...view,
    put,
    putAll,
    retry,
    matches,
    remote,
    version: (key: string) => current.current.heads.get(key)?.[0]?.rev,
    problem,
    dismiss: () => warn(''),
    quarantine: Object.fromEntries(journal.broken),
  }
}
export type Library = ReturnType<typeof useLibrary>
