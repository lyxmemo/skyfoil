// Verify both transport encodings against the actual build. This test sends
// requests only to the local app, without downloading live weather or tiles.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, sep, extname } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

const port = Number(process.env.SKYFOIL_PORT || 5386)
const base = 'http://localhost:' + port
const built = fileURLToPath(new URL('../dist/', import.meta.url))
const files = readdirSync(built, { recursive: true, encoding: 'utf8' }).filter(
  (name) => extname(name) && !/\.(gz|br)$/.test(name),
)
assert.ok(files.length >= 210)
const queue = files.slice()
async function check() {
  while (queue.length) {
    const name = queue.shift()
    const expect = readFileSync(join(built, name))
    const url = base + '/' + name.split(sep).join('/')
    for (const enc of ['identity', 'br, gzip']) {
      const res = await fetch(url, { headers: { 'Accept-Encoding': enc } })
      assert.equal(res.status, 200, url)
      if (name.endsWith('.webp')) assert.equal(res.headers.get('content-type'), 'image/webp', url)
      const expected = enc !== 'identity' && expect[0] === 31 && expect[1] === 139 ? gunzipSync(expect) : expect
      const received = Buffer.from(await res.arrayBuffer())
      assert.ok(received.equals(expected), name + ' must match local build with ' + enc)
    }
  }
}
await Promise.all([check(), check(), check(), check()])
for (const host of ['localhost', '127.0.0.1']) {
  const origin = 'http://' + host + ':' + port
  const start = await fetch(origin + '/?airport=KPAE&chart=sectional&zoom=9')
  const html = await start.text()
  assert.match(html, /<html lang="en"/)
  assert.match(html, /Skyfoil/)
  assert.ok(!/(?:chatgpt\.site|openai\.com|@vite|vinext|_next\/)/i.test(html))
  const wide = await fetch(origin + '/?us=1&chart=sectional')
  assert.equal(wide.status, 200)
  assert.equal(await wide.text(), html)
  const installed = await (await fetch(origin + '/api/installation')).json()
  assert.deepEqual(installed.failures, [])
  assert.ok(installed.count > 700 && installed.bytes > 50_000_000)
  const health = await fetch(origin + '/api/health')
  assert.equal(await health.text(), 'skyfoil-local')
  assert.equal((await fetch(origin + '/api/briefing?product=not-a-product')).status, 400)
  // Negative study checks stop before a configured upstream could be used.
  const headers = { 'X-Skyfoil-Study': '1', Origin: origin, 'Content-Type': 'application/json' }
  for (const name of ['sua', 'broadcast', 'notams', 'obstacles']) {
    const url = origin + '/api/study/' + name
    assert.equal((await fetch(url)).status, 403)
    assert.equal((await fetch(url, { headers: { ...headers, Origin: 'http://example.invalid' } })).status, 403)
    if (name === 'obstacles' || name === 'notams') {
      assert.equal((await fetch(url, { headers })).status, 405)
      assert.equal((await fetch(url, { headers, method: 'POST', body: '{}' })).status, 400)
    }
  }
  assert.equal((await fetch(origin + '/api/study/broadcast?station=0S9', { headers })).status, 404)
  assert.equal((await fetch(origin + '/package.json')).status, 404)
  assert.equal((await fetch(origin + '/', { method: 'POST' })).status, 405)
}
console.log('Verified ' + files.length + ' files in both transfer modes and confirmed both loopback URLs.')
