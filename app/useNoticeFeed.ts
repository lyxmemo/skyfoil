import { pages } from './hosting'
import { useEffect, useRef, useState } from 'react'
import type { Catalog } from './core'
import { queryRecords, type QueryState } from './noticeQuery'
import { readScope, scopeKey, type FeedPage, type NoticeScope } from './noticeFeed'
export function useNoticeFeed(cat: Catalog, online = true) {
  const [state, update] = useState<QueryState>({})
  useEffect(() => {
    if (state.data?.page.kind !== 'relay') return
    const timer = setTimeout(
      () =>
        update((s) => (s.data?.page.kind === 'relay' ? { error: 'Temporary airport records expired.' } : s)),
      60 * 60000,
    )
    return () => clearTimeout(timer)
  }, [state.data])
  const pending = useRef<AbortController | null>(null)
  async function load(input: NoticeScope) {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    update((s) => ({ ...s, busy: true, error: '' }))
    try {
      if (pages) throw Error('Check FAA NOTAM Search. Live provider queries require the local server.')
      if (!navigator.onLine) throw Error('Offline. Provider unavailable.')
      const scope = readScope(input)
      const response = await fetch('/api/study/notams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Skyfoil-Study': '1' },
        cache: 'no-store',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(22000)]),
        body: JSON.stringify(scope),
      })
      if (!response.ok) {
        const failure = await response.json().catch(() => ({}))
        throw Error(failure.error || 'Provider request failed.')
      }
      const page = (await response.json()) as FeedPage
      if (scopeKey(page.scope) !== scopeKey(scope)) throw Error('Wrong provider scope.')
      const data = queryRecords(page, cat.indexed, Date.now())
      if (pending.current === controller)
        update((s) => ({
          data,
          history:
            s.data && s.data.page.kind !== 'relay' && page.kind !== 'relay'
              ? [s.data, ...(s.history || [])].slice(0, 3)
              : [],
        }))
    } catch (e) {
      if (pending.current === controller)
        update((s) => ({
          ...s,
          busy: false,
          error: e instanceof Error ? e.message : 'Unable to load notices.',
        }))
    }
  }
  return {
    ...state,
    error: online ? state.error : 'Offline. Provider refresh unavailable.',
    load,
    clear: () => {
      pending.current?.abort()
      pending.current = null
      update({})
    },
  }
}
