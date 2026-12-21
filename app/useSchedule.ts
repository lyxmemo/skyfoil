import { pages } from './hosting'
import { useRef, useState } from 'react'
import { readSchedule, type Schedule } from './reservations'

export function useSchedule() {
  const [data, set] = useState<Schedule>()
  const [issue, tell] = useState('')
  const [busy, loading] = useState(false)
  const current = useRef(0)
  async function load(file?: File) {
    const token = ++current.current
    loading(true)
    tell('')
    try {
      let value: Schedule
      if (file) {
        if (file.size > 5e6) throw Error('Schedule exceeds 5 MB.')
        value = readSchedule(await file.text(), Date.now(), 'File')
      } else {
        if (pages) throw Error('Open an authorized SUA/GW file or check FAA SUA.')
        if (!navigator.onLine) throw Error('Offline. Schedule could not be refreshed.')
        const r = await fetch('/api/study/sua', {
          headers: { 'X-Skyfoil-Study': '1' },
          cache: 'no-store',
          signal: AbortSignal.timeout(16000),
        })
        const doc = await r.json()
        if (!r.ok) throw Error(doc.error || 'FAA schedule unavailable.')
        value = readSchedule(doc.raw, doc.received, 'Gateway')
      }
      if (token === current.current) set(value)
    } catch (e) {
      if (token === current.current) tell(e instanceof Error ? e.message : 'Schedule unavailable.')
    } finally {
      if (token === current.current) loading(false)
    }
  }
  return {
    data,
    busy,
    issue,
    load,
    clear: () => {
      current.current++
      loading(false)
      set(undefined)
      tell('')
    },
  }
}
