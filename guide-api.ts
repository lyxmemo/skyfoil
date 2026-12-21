import { createReadStream, statSync } from 'node:fs'
import { join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { chartRoot } from './atlas-api.js'

export const guideFile='cug-complete_20260709.pdf'
export const guideSha='6d1bde94d5aee0d2a61e1c65e3061b262965d9b576d91d1f74e6faf681609e56'
// Read the original PDF in ranges so viewing one symbol page does not
// require buffering the entire guide in either process.
export function guideRequest(req: IncomingMessage,res:ServerResponse){
  if(req.method!=='GET'&&req.method!=='HEAD'){
    res.writeHead(405,{Allow:'GET, HEAD'}).end()
    return
  }
  const path=join(chartRoot,guideFile)
  const size=statSync(path,{throwIfNoEntry:false})?.size
  if(!size){res.writeHead(404).end();return}
  const etag='"'+guideSha+'"'
  const range=req.headers.range
  res.setHeader('ETag',etag)
  res.setHeader('Accept-Ranges','bytes')
  res.setHeader('Content-Type','application/pdf')
  res.setHeader('Cache-Control','private, max-age=31536000, immutable')
  if(!range&&req.headers['if-none-match']===etag){res.writeHead(304).end();return}
  let start=0,end=size-1,status=200
  if(range&&(!req.headers['if-range']||req.headers['if-range']===etag)){
    const parts=/^bytes=(\d*)-(\d*)$/.exec(range)
    if(parts&&(parts[1]||parts[2])){
      start=parts[1]?+parts[1]:Math.max(0,size-Number(parts[2]))
      if(parts[1]&&parts[2])end=Math.min(end,+parts[2])
    }else start=size
    if(start>=size||start>end||start<0){
      res.writeHead(416,{'Content-Range':'bytes */'+size}).end()
      return
    }
    status=206
    res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+size)
  }
  res.writeHead(status,{'Content-Length':end-start+1})
  if(req.method==='HEAD'){res.end();return}
  const stream=createReadStream(path,{start,end})
  res.on('close',()=>stream.destroy())
  stream.on('error',()=>res.destroy())
  stream.pipe(res)
}
