import { readFile, writeFile, readdir } from 'node:fs/promises'
import { brotliCompressSync, gzipSync, constants } from 'node:zlib'
import { join } from 'node:path'

for (const name of await readdir('dist', { recursive: true })) {
  if (!/\.(js|mjs|css|html|svg)$/i.test(name)) continue
  const path = join('dist', name)
  const raw = await readFile(path)
  if (raw.length < 750) continue
  await writeFile(path + '.br', brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }))
  await writeFile(path + '.gz', gzipSync(raw, { level: 9 }))
}
