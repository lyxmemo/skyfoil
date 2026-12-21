import { loadTerrain, type TerrainJob, type TerrainResult } from './terrainRead'
// A fresh worker owns one raster set. Termination also cancels any pending tile
// fetch and discards pixel buffers. Never deliver a result after cancellation.
export async function terrainJob(job: TerrainJob, signal: AbortSignal) {
  signal.throwIfAborted()
  if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
    try {
      const worker = new Worker(new URL('./terrainWorker.ts', import.meta.url), { type: 'module' })
      let abort = () => {}
      try {
        return await new Promise<TerrainResult>((resolve, reject) => {
          abort = () => reject(signal.reason)
          signal.addEventListener('abort', abort, { once: true })
          worker.onmessage = ({ data }) => (data.data ? resolve(data.data) : reject(new Error(data.error)))
          worker.onerror = () => reject(new Error('Worker unavailable'))
          worker.postMessage(job)
        })
      } finally {
        signal.removeEventListener('abort', abort)
        worker.terminate()
      }
    } catch {
      signal.throwIfAborted()
    }
  }
  return loadTerrain(job, signal)
}
