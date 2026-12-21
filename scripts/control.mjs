import { spawn, execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, mkdirSync, unlinkSync, openSync, closeSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

const dir = fileURLToPath(new URL('../', import.meta.url))
const script = join(dir, 'runtime', 'server.js')
const port = Number(process.env.SKYFOIL_PORT || 5386)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Invalid local port')
const cache = join(dir, '.cache')
const pidFile = join(cache, 'server-' + port + '.pid')
const action = process.argv[2] || 'start'
const origin = 'http://127.0.0.1:' + port
async function status() {
  try {
    const r = await fetch(origin + '/api/health', { signal: AbortSignal.timeout(900), redirect: 'error' })
    return r.ok && (await r.text()) === 'skyfoil-local' ? 'ready' : 'occupied'
  } catch {
    return 'offline'
  }
}
async function start() {
  const result = await status()
  if (result === 'ready') {
    console.log('Skyfoil is already running at http://localhost:' + port)
    return
  }
  if (result === 'occupied')
    throw Error('Port ' + port + ' is occupied. The existing application was left untouched.')
  if (!existsSync(script) || !existsSync(join(dir, 'dist', 'index.html')))
    throw Error('The prebuilt app is missing. Run npm ci and npm run build first.')
  mkdirSync(cache, { recursive: true })
  const log = join(cache, 'local.log')
  const fd = openSync(log, 'a')
  const child = spawn(process.execPath, [script, '--port', String(port)], {
    detached: true,
    cwd: dir,
    stdio: ['ignore', fd, fd],
  })
  closeSync(fd)
  child.unref()
  for (let tryNumber = 0; tryNumber < 60; tryNumber++) {
    await delay(70)
    if (child.exitCode !== null) break
    if ((await status()) === 'ready') {
      writeFileSync(pidFile, String(child.pid))
      console.log('Skyfoil is ready at http://localhost:' + port)
      return
    }
  }
  console.error('Could not start Skyfoil. See ' + log)
  if (child.exitCode === null) child.kill('SIGTERM')
  process.exitCode = 1
}
async function stop() {
  if (!existsSync(pidFile)) {
    console.log('This folder has no background server to stop.')
    return
  }
  const id = Number(readFileSync(pidFile, 'utf8'))
  let cmd = ''
  if (Number.isSafeInteger(id) && id > 1) {
    try {
      cmd = execFileSync('/bin/ps', ['-p', String(id), '-o', 'command='], { encoding: 'utf8' }).trim()
    } catch {}
  }
  if (!cmd) {
    unlinkSync(pidFile)
    console.log('Skyfoil is already stopped.')
    return
  }
  if (!cmd.endsWith(' ' + script + ' --port ' + port))
    throw Error('The recorded process does not belong to this folder. No process was stopped.')
  process.kill(id, 'SIGTERM')
  for (let attempt = 0; attempt < 30; attempt++) {
    await delay(65)
    if ((await status()) !== 'ready') {
      unlinkSync(pidFile)
      console.log('Skyfoil stopped.')
      return
    }
  }
  throw Error('The local server has not stopped yet.')
}
try {
  if (action === 'start') await start()
  else if (action === 'stop') await stop()
  else if (action === 'status') console.log(await status())
  else throw Error('Use start, stop or status.')
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
