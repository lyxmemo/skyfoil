import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Catalog, unpack } from '../app/core'
import { distance } from '../app/earth'
import { activityAt, activityCodes, readActivity } from '../app/activities'
import { atlasById, atlasEdition } from '../app/atlas'
import { chartPoint, checkpointChart, exactSites, locations, namedPoints, pointRestriction, reviewedSites } from '../app/checkpoints'
import { flagsAtPixel, flagPosition, visibleMark } from '../app/flagGeometry'
import { resolveFacility } from '../app/chartLookup'
import { review } from '../app/planning'

async function directory(ed:string){
  const cat=new Catalog(async (k)=>JSON.parse(unpack(readFileSync('public/aero/'+ed+'/'+k+'.bin'))))
  await cat.base()
  await Promise.all([cat.add('fixes'),cat.add('navaids')])
  return cat
}

for(const edition of ['2612','2613'] as const){
  const sites=reviewedSites(edition)
  const original=edition==='2612'
  test(edition+' • every reviewed flag, pole, base and printed label works in native sheet coordinates',()=>{
    assert.equal(sites.length,original?2345:2350)
    assert.equal(new Set(sites.map(p=>p.key)).size,sites.length)
    let insets=0,marks=0
    for(const site of sites){
      assert.ok(visibleMark(site,true)||visibleMark(site,false),site.key)
      for(const m of site.marks){
        const {panel,coord}=flagPosition(m)
        const [width,height]=atlasById.get(m.sheet)!.sheet.size
        assert.ok(distance(coord,site)<(site.code||site.facility?1.51:3.1),site.key)
        assert.ok(m.boxes.length,site.key)
        if(panel.inset)insets++
        marks++
        const [x,y]=m.head,[u,v]=m.base
        const points=[[x,y],[u,v],[(u+x)/2,(v+y)/2],...m.boxes.map(([l,t,w,h])=>[l+w/2,t+h/2])]
        for(const [x,y] of points){
          assert.ok(x>=0&&x<width&&y>=0&&y<height,site.key)
          assert.ok(flagsAtPixel(m.sheet,{x,y},0,edition).some(v=>v.site.key===site.key),site.key)
        }
      }
    }
    assert.equal(insets,100)
    assert.equal(marks,original?2817:2822)
  })
  test(edition+' • checkpoint positions use the matching published record, with no synthetic VP codes',async()=>{
    const cat=await directory(edition)
    assert.equal(cat.fixes.filter(f=>f.type==='VFR').length,original?655:656)
    assert.equal(sites.filter(c=>c.code).length,330)
    assert.equal(sites.filter(c=>c.facility).length,341)
    const codes=new Set<string>()
    for(const c of sites){
      if(c.facility){
        const source=resolveFacility(cat,c,c.facility)
        assert.ok(source,c.key)
        assert.equal(source.lat,c.lat,c.key)
        assert.equal(source.lon,c.lon,c.key)
      }
      if(!c.code)continue
      assert.ok(!codes.has(c.code))
      codes.add(c.code)
      const f=cat.fixIndex.get(c.code)!
      assert.equal(f.type,'VFR',c.key)
      assert.deepEqual([f.lat,f.lon,f.st],[c.lat,c.lon,c.state],c.key)
    }
  })
  test(edition+' • activity symbols identify the printed operation on each sheet and have no navigation IDs',()=>{
    const a=readActivity(edition)
    assert.equal(a.length,original?1673:1653)
    assert.deepEqual(new Set(a.map(p=>p.activity)),new Set(activityCodes))
    for(const p of a){
      assert.equal(activityAt(p.sheet,p,0,edition)?.id,p.id,p.sheet)
      assert.equal(p.link,null)
    }
  })
}
test('All names and aliases lead to the correct record, including ambiguous city and facility names',async()=>{
  for(const record of locations) for(const name of [record.name,...record.aliases||[]]){
    assert.ok(exactSites(name).includes(record),name)
  }
  const cat=await directory(atlasEdition)
  assert.equal(exactSites('Priest Pt')[0].key,'priest-point')
  assert.equal(exactSites('Cashion')[0].state,'OK')
  assert.equal(exactSites('Royal City Washington')[0].key,'royal-city-wa')
  assert.equal(exactSites('Royal City')[0].code,undefined)
  assert.equal(exactSites('Deer Park WA')[0].facility,undefined)
  assert.equal(exactSites('Deer Park NY')[0].facility?.split(':')[1],'DPK')
  assert.equal(exactSites('Danielson')[0].facility,'a:KLZD')
  assert.equal(exactSites('Black Diamond WA')[0].facility,undefined)
  assert.equal(exactSites('Welsh LA')[0].facility,undefined)
  assert.equal(namedPoints(cat,'Royal Ctiy')[0].visual,'royal-city-wa')
  assert.equal(review(cat,'PIR').ambiguous,true)
  assert.equal(review(cat,'Deer Park').ambiguous,true)
  for(const input of ['KSEA Royal City KGEG','Royal Ctiy','PIR','Cashion']){
    const r=review(cat,input)
    assert.equal(r.points,undefined)
    assert.ok(r.options?.length)
  }
  const p=chartPoint(cat,'royal-city-wa')!
  const now=Date.parse(checkpointChart!.effective+'T09:01Z')
  assert.equal(pointRestriction(p,now),'')
  assert.match(pointRestriction(p,now-1),/View only/)
  assert.match(pointRestriction({...p,lat:p.lat+.05},now),/View only/)
  assert.match(pointRestriction(p,Date.parse(checkpointChart!.next+'T09:01Z')),/View only/)
})

