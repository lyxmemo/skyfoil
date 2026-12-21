// Download only current, registered plan views and verify them against the
// reviewed file and the FAA terminal procedures index for this same cycle.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import table from '../../app/registrations.json' with { type: 'json' }
import cycles from '../../app/cycles.json' with { type: 'json' }

const sha = (data) => createHash('sha256').update(data).digest('hex')
const jobs = []
for (const { plateCycle: cycle } of cycles) {
  const index = JSON.parse(gunzipSync(await readFile('public/aero/' + cycle + '/plates.bin')))
  const folder = '.cache/pages/plates/' + cycle
  await mkdir(folder, { recursive: true })
  for (const [file, { airport, checked }] of Object.entries(table)) {
    if (!checked[cycle]) continue
    if (
      !/^[A-Za-z0-9_-]{1,64}\.PDF$/.test(file) ||
      !index[airport]?.some((p) => p[0] === 'IAP' && p[2] === file)
    )
      throw Error(file + ' not in FAA index')
    jobs.push(async () => {
      const path = folder + '/' + file
      const existing = await readFile(path).catch(() => null)
      if (existing && sha(existing) === checked[cycle]) return existing.length
      const url = 'https://aeronav.faa.gov/d-tpp/' + cycle + '/' + file
      for (let n = 0; n < 3; n++) {
        try {
          const reply = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20000) })
          if (!reply.ok || !reply.headers.get('content-type')?.startsWith('application/pdf'))
            throw Error('HTTP ' + reply.status + ' ' + url)
          const data = Buffer.from(await reply.arrayBuffer())
          if (sha(data) !== checked[cycle]) throw Error('Review required for ' + url)
          await writeFile(path, data)
          return data.length
        } catch (error) {
          if (n === 2) throw error
          await new Promise((done) => setTimeout(done, 1000 * (n + 1)))
        }
      }
    })
  }
}
let next = 0
const files = []
const run = async () => {
  while (next < jobs.length) files.push(await jobs[next++]())
}
await Promise.all([run(), run()])
console.log(
  'Checked',
  files.length,
  'registered approach PDFs ·',
  files.reduce((a, b) => a + b, 0),
  'bytes',
)
