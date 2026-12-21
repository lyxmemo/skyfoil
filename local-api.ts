import type { IncomingMessage, ServerResponse } from 'node:http'
import { guideFile, guideRequest } from './guide-api.js'
import { mapRequest } from './map-api.js'
import { atlasRequest } from './atlas-api.js'
import { obstacleRequest } from './obstacle-api.js'
import { getTrialDatis, getBroadcast, notamRequest, getReservations, failure } from './study-api.js'
import { aloftApi } from './aloft-api.js'
import { getPlate } from './plate-api.js'
import { GET } from './app/api/briefing/route.js'

export async function api(req: IncomingMessage, res: ServerResponse, index?: (cycle: string) => Buffer) {
  const u = new URL(req.url || '/', 'http://localhost')
  if(u.pathname==='/api/atlas/'+guideFile){
    guideRequest(req,res)
    return true
  }
  if(u.pathname.startsWith('/api/map/')){
    mapRequest(req,res,u)
    return true
  }
  if (u.pathname.startsWith('/api/atlas/')) {
    await atlasRequest(req, res, u.pathname)
    return true
  }
  if (u.pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end('skyfoil-local')
    return true
  }
  const studyPaths = ['/api/study/obstacles', '/api/study/broadcast', '/api/study/notams', '/api/study/sua']
  const study = studyPaths.includes(u.pathname)
  if (!study && !['/api/briefing', '/api/plate', '/api/aloft'].includes(u.pathname)) return false

  // These optional services can consume an operator's allowance. Only the
  // explicit study controls use this header. Decline foreign browser origins
  // before invoking any connector, even if fetch metadata is absent.
  const { origin, host } = req.headers
  const site = req.headers['sec-fetch-site']
  const blocked =
    req.headers['x-skyfoil-study'] !== '1' ||
    (site != null && site !== 'same-origin') ||
    (origin != null && origin !== 'http://' + host)
  const method = u.pathname === '/api/study/notams' || u.pathname === '/api/study/obstacles' ? 'POST' : 'GET'
  let data: Response
  if (study && blocked) data = failure('Use the local study panel.', 403)
  else if (req.method !== method && (study || req.method !== 'HEAD')) {
    res.writeHead(405, { Allow: study ? method : 'GET, HEAD' }).end()
    return true
  } else
    switch (u.pathname) {
      case '/api/study/obstacles':
        data = await obstacleRequest(req)
        break
      case '/api/study/notams':
        data = await notamRequest(req)
        break
      case '/api/study/broadcast':
        data =
          u.searchParams.get('source') === 'trial'
            ? await getTrialDatis(u.searchParams.get('station') || '')
            : await getBroadcast(u.searchParams.get('station') || '')
        break
      case '/api/study/sua':
        data = await getReservations()
        break
      case '/api/aloft':
        data = await aloftApi(u.searchParams)
        break
      case '/api/plate':
        data = await getPlate(u.searchParams, index)
        break
      default:
        data = await GET(new Request(u))
    }
  const bytes = Buffer.from(await data.arrayBuffer())
  if (bytes[0] === 31 && bytes[1] === 139 && /(^|,\s*)gzip(,|$)/.test(req.headers['accept-encoding'] || '')) {
    res.setHeader('Content-Encoding', 'gzip')
  }
  res.setHeader('Vary', 'Accept-Encoding')
  res.writeHead(data.status, { ...Object.fromEntries(data.headers), 'Content-Length': bytes.byteLength })
  res.end(req.method === 'HEAD' ? undefined : bytes)
  return true
}
