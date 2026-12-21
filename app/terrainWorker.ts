import { loadTerrain, type TerrainJob } from './terrainRead'
self.onmessage = async (e: MessageEvent<TerrainJob>) => {
  try {
    self.postMessage({ data: await loadTerrain(e.data, new AbortController().signal, true) })
  } catch {
    self.postMessage({ error: 'Terrain scan unavailable.' })
  }
}
