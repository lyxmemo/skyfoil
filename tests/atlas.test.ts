import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { crc32, inflateSync } from 'node:zlib'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { atlasRequest, atlasStatus, chartRoot } from '../atlas-api'
import { atlas, atlasById, includesPoint, pageTiles, panelAtPixel, sheetAt, tileUrl } from '../app/atlas'

test('the native FAA grid covers all mainland sheets and round trips both map scales', () => {
  assert.equal(atlasById.size, 68)
  assert.equal(atlas.filter((c) => c.terminal && !c.inset).length, 31)
  for (const a of atlas) {
    const { west, south, east, north } = a.bounds
    assert.ok(east > west && north > south, a.name)
    for (const frac of [0.08, 0.4, 0.9]) {
      const c = { lon: west + frac * (east - west), lat: north - frac * (north - south) }
      const pixel = a.xy(c), out = a.geo(pixel)
      assert.ok(Math.abs(c.lon - out.lon) < 1e-7 && Math.abs(c.lat - out.lat) < 1e-7, a.name)
    }
    if (a.inset) {
      const [l, u, r, b] = a.inset.frame
      assert.equal(panelAtPixel(a.sheet, { x: (l+r)/2, y: (u+b)/2 }), a)
    }
  }
  for (const [lat, lon, terminal, id, x, y] of [
    [46.898359, -119.618989, false, 'Seattle_SEC', 12155.54, 5754.84],
    [48.037789, -122.252464, true, 'Seattle_TAC', 5025, 682],
    [44.718967, -93.436064, true, 'Minneapolis-St_Paul_TAC', 0, 0],
  ] as const) {
    const p = sheetAt({lat,lon},terminal)!
    assert.equal(p.sheet.id,id)
    assert.ok(includesPoint(p,{lat,lon}))
    const q = p.xy({lat,lon})
    if (x) assert.ok(Math.hypot(q.x-x,q.y-y)<.02)
  }
  assert.equal(sheetAt({lat:46.9,lon:-119.62},true)?.sheet.id, 'Seattle_SEC')
  const main = atlasById.get('Miami_TAC')!
  const keys = panelAtPixel(main.sheet,{x:8093.75,y:8268.65})
  assert.equal(keys.inset?.name,'Florida Keys')
  const key=keys.geo({x:8093.75,y:8268.65})
  assert.ok(Math.abs(key.lat-24.64)<.01 && Math.abs(key.lon+81.33)<.01)
  assert.ok(!includesPoint(main, main.geo({x:8093.75,y:8268.65})))
  assert.equal(panelAtPixel(main.sheet,{x:6839,y:7124}),main)
  assert.equal(sheetAt({lat:48,lon:-149},true), undefined)
  assert.equal(sheetAt({lat:49.32,lon:-95.15},false)?.inset?.name, 'Lake of the Woods')
})

function unpack(bytes: Buffer) {
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
  let width = 0, height = 0, output = Buffer.alloc(0)
  for (let pos=8;pos<bytes.length;) {
    const n=bytes.readUInt32BE(pos)
    const name=bytes.subarray(pos+4,pos+8).toString()
    const data=bytes.subarray(pos+8,pos+8+n)
    assert.equal(bytes.readUInt32BE(pos+8+n),crc32(bytes.subarray(pos+4,pos+8+n)))
    if(name==='IHDR'){
      width=data.readUInt32BE(0)
      height=data.readUInt32BE(4)
      assert.equal(data[9],3)
    }
    if(name==='PLTE') assert.equal(n,768)
    if(name==='IDAT'){
      const pixels=inflateSync(data)
      assert.equal(pixels.length,height*(width+1))
      output=Buffer.alloc(width*height)
      for(let y=0;y<height;y++){
        const i=y*(width+1)
        assert.equal(pixels[i],0)
        pixels.copy(output,y*width,i+1,i+1+width)
      }
    }
    pos+=n+12
  }
  return createHash('sha256').update(output).digest('hex').slice(0,24)
}

test('only verified atlas tiles are served, including deltas and non-square edge tiles', async () => {
  const http=createServer(async(req,res)=>atlasRequest(req,res,req.url!))
  http.listen(0,'127.0.0.1')
  try{
    await once(http,'listening')
    const address=http.address()
    assert.ok(address && typeof address==='object')
    const root='http://127.0.0.1:'+address.port
    const status=atlasStatus()
    // The public source checkout omits the offline pack. Exercise its
    // unavailable response and keep the full checks for installed packs.
    if (!existsSync(chartRoot)) {
      assert.deepEqual(status, { count: 0, bytes: 0, failed: ['manifest'] })
      const tile = await fetch(root + tileUrl(atlasById.get('Seattle_SEC')!.sheet, 1, 408, '2612'))
      assert.equal(tile.status, 503)
      assert.equal(tile.headers.get('cache-control'), 'no-store')
      assert.equal(await tile.text(), 'Verified chart tile unavailable')
      assert.equal((await fetch(root + '/api/atlas/invalid')).status, 404)
      return
    }
    assert.equal(status.count,136)
    assert.deepEqual(status.failed,[])
    for(const [id,i,a,b] of [
      ['Seattle_SEC',408,'1b65a495a0cca4c8d63b0498','a4f367e16cfcc5178ee7e458'],
      ['Seattle_TAC',28,'21f1430a65fdc2b3020bdc83','f07409999c3c93d38e62b0ac'],
      ['Miami_SEC',849,'09af6e1d34f60b6aea15626f','09af6e1d34f60b6aea15626f'],
      ['Minneapolis-St_Paul_TAC',154,'083108b7308e51613f244e15','3b3f6ea121e213c5faf70140'],
    ] as const){
      const page=atlasById.get(id)!.sheet
      for (const ed of ['2612','2613'] as const){
        const route=root+tileUrl(page,1,i,ed)
        const res=await fetch(route)
        assert.equal(res.status,200)
        assert.equal(res.headers.get('content-type'),'image/png')
        assert.equal(unpack(Buffer.from(await res.arrayBuffer())),ed==='2612'?a:b)
        assert.equal((await fetch(route,{headers:{'if-none-match':res.headers.get('etag')!}})).status,304)
        for(const k of [4,16] as const){
          const last=pageTiles(page,k,[0,0,...page.size]).at(-1)!
          const thumb=await fetch(root+tileUrl(page,k,last.i,ed))
          assert.equal(thumb.status,200)
          assert.equal(Buffer.from(await thumb.arrayBuffer()).subarray(8,12).toString(),'WEBP')
        }
      }
    }
    for (const path of ['2612/bogus_SEC/000000000000/1/0.png','0000/Seattle_SEC/000000000000/1/0.png',
      '2612/Seattle_SEC/000000000000/1/0.png','2612/Seattle_SEC/1f5d354c281a/1/99999.png','2612/Seattle_SEC/1f5d354c281a/4/0.png',
      '2612/Seattle_SEC.json','2612/%2fabc_SEC/000000000000/1/0.png']){
      assert.equal((await fetch(root+'/api/atlas/'+path)).status,404,path)
    }
  }finally{
    http.closeAllConnections()
    http.close()
  }
})
