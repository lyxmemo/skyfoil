import { parseCifp } from './procedures'
self.onmessage = async (e: MessageEvent<{ file: File; cycle: string; airports: string[] }>) => {
  const { file, cycle, airports } = e.data
  try {
    if (file.size > 100 * 1024 * 1024) throw Error('Choose an uncompressed CIFP file up to 100 MB.')
    self.postMessage({ index: parseCifp(await file.text(), cycle, airports) })
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : 'Could not read this file.' })
  }
}
