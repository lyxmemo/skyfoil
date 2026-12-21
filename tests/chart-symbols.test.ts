import suite from 'node:test'
import assert from 'node:assert/strict'
import { existsSync,readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { gunzipSync } from 'node:zlib'
import { queryMap } from '../map-api'
import { atlasById, sheetAt } from '../app/atlas'
import { chartPoint, exactSites } from '../app/checkpoints'
import { Catalog, unpack } from '../app/core'
import { distance } from '../app/earth'
import { inkDistance, located, paperAnchor, recordKey, type PrintRecord } from '../app/chartObjects'
import { adjacentSegment, highlightBoxes } from '../app/chartRoutes'
import { markSummary, referencePage } from '../app/marks'
import { labelAt, mapUrl, printedTarget,resolveLabel } from '../app/chartLookup'

// SQLite integration uses the optional offline pack. A public source checkout
// has the registrations and chart catalogs, but no multi-gigabyte private install.
const test=existsSync('local-charts/printed.sqlite')&&existsSync('local-charts/geography.sqlite')?suite:suite.skip
const center={lat:46.898359,lon:-119.618989}
const position={...center,sheet:'Seattle_SEC'}
const local=(...args:Parameters<typeof mapUrl>)=>queryMap(new URL(mapUrl(...args),'http://localhost'))
function pixel(x:number,y:number,ed='2612',sheet=position.sheet) {
  const data=local('pixel',{ed,sheet,x,y,pad:4})
  assert.deepEqual(data.errors,[])
  const record=data.print.items.find(p=>p.glyph)
  assert.ok(record&&record.glyph,ed+' '+sheet+' '+x+','+y)
  return record
}

for (const ed of ['2612','2613'] as const) {
  test(ed+' • every chart symbol is registered to the correct original, edition and pixel envelope',()=>{
    const db=new DatabaseSync('local-charts/printed.sqlite',{readOnly:true})
    try {
      const reviewed=JSON.parse(gunzipSync(readFileSync('tools/charts/reviewed/vfr-'+ed+'.json.gz')).toString())
      assert.equal(reviewed.edition,ed)
      assert.equal(Object.keys(reviewed.sheets).length,atlasById.size)
      let expected=0
      for (const [key,page] of atlasById) {
        const source=reviewed.sheets[key]
        const stored=db.prepare('SELECT sha FROM sheets WHERE ed=? AND sheet=?').get(ed,key)
        assert.equal(stored?.sha,page.sheet.sources[ed].sha)
        assert.equal(source.sha,stored?.sha)
        expected+=source.marks.length
      }
      const count=new Map<string,number>()
      let records=0
      const hits=db.prepare('SELECT id,sheet,x,y,w,h,glyph,lat,lon FROM labels WHERE ed=? AND glyph IS NOT NULL')
      for (const row of hits.iterate(ed)){
        const mark=JSON.parse(String(row.glyph))
        const p={...row,glyph:mark} as PrintRecord
        const {x,y}=paperAnchor(p)
        assert.equal(inkDistance(p,{x,y}),0,'Missed anchor on '+p.sheet+' · '+p.id)
        assert.ok(Math.abs(p.x-x)<=p.w/2+1&&Math.abs(p.y-y)<=p.h/2+1,p.sheet+' · '+p.id)
        if(mark.boxes)for(const [a,b] of mark.boxes){
          assert.ok(Math.abs(p.x-a)<=p.w/2+1&&Math.abs(p.y-b)<=p.h/2+1)
        }
        assert.ok(referencePage(p)>=10&&referencePage(p)<=41)
        assert.ok(markSummary(mark))
        assert.equal(row.lat===null,row.lon===null)
        count.set(mark.code,(count.get(mark.code)||0)+1)
        records++
      }
      assert.equal(records,expected)
      assert.equal(count.get('mef'),6222)
      assert.equal(count.get('classD'),923)
      assert.ok(count.get('aid')!>=2340)
      assert.ok(count.get('field')!>27000)
      assert.ok(count.get('placard')!>=2850)
      assert.ok(count.get('route')!>=16500)
      assert.ok(count.get('limits')!>=2055)
      assert.ok(count.get('obstruction')!>=83000)
      assert.ok(count.get('farms')!>=1024)
      assert.ok(count.get('spot')!>=19000)
      assert.ok(count.get('pass')!>=190)
      assert.equal(db.prepare("SELECT COUNT(DISTINCT sheet) AS n FROM labels WHERE ed=? AND kind='Highest on chart'").get(ed)?.n,68)
    } finally {db.close()}
  })

  test(ed+' • offset chart text and symbol open the same object, while geographic and DOF locations stay independent',()=>{
    const tower=pixel(11908,5616,ed)
    assert.equal(tower.id,pixel(11961,5610,ed).id)
    assert.equal(tower.id,pixel(11961,5638,ed).id)
    assert.equal(tower.glyph?.code,'obstruction')
    assert.equal(referencePage(tower),33)
    assert.match(tower.name,/871 \(242\)/)
    assert.ok(inkDistance(tower,{x:11915,y:5644})>0)
    assert.equal(paperAnchor(tower).x,11908)
    const ground=pixel(12190,5567,ed)
    assert.equal(ground.id,pixel(12152,5585,ed).id)
    assert.equal(ground.glyph?.code,'spot')
    assert.equal(ground.name,'Spot elevation · 1760')
    assert.equal(referencePage(ground),41)
    const pass=pixel(9402,3502,ed)
    assert.equal(pass.name,'Stevens Pass · 4056')
    assert.equal(pass.id,pixel(9524,3520,ed).id)
    assert.equal(referencePage(pass),41)
    const way=pixel(11518,4606,ed,'Denver_SEC')
    assert.ok(way.glyph?.code==='pass'&&way.glyph.vp==='VPMRL')
    const mef=pixel(12002,5957,ed)
    assert.equal(mef.name,'MEF 3⁸')
    assert.equal(markSummary(mef.glyph!),'3,800 ft MSL')
    assert.equal(referencePage(mef),12)
    const q=(q:string)=>local('search',{...position,q,ed})
    for(const [term,ref] of [['AGL 242',tower],['871 (242)',tower],['Towers',tower],['Spot',ground],['1760',ground],['MEF 38',mef],['MEF 3⁸',mef],['VPMRL',way]] as const) {
      const row=q(term)
      assert.deepEqual(row.errors,[])
      assert.equal(recordKey(row.print.items[0]),recordKey(ref),term)
    }
    assert.equal(q('871 (242)').names.count,0)
    const obs=q('53-115943').dof.items[0]
    assert.equal(obs.city,'Royal City')
    assert.equal(obs.verified,0)
    assert.equal(obs.msl,1140)
    assert.ok(located(tower)&&distance(obs,tower)>4)
    const g=q('Royal City WA').names.items[0]
    assert.equal(g.id,1512626)
    assert.ok(distance(g,center)>.25)
    assert.equal(q('GNIS 1512626').names.items[0].id,g.id)
    const near=local('near',{...position,nm:4,ed,limit:20})
    assert.ok(near.print.items.some(p=>p.id===ground.id))
    assert.ok(near.dof.items.some(p=>p.oas===obs.oas))
    assert.ok(near.names.items.some(p=>p.id===g.id))
    const cover=local('view',{...position,ed,south:46.8,north:47,west:-119.8,east:-119.5,limit:500})
    assert.deepEqual(cover.errors,[])
    for(const p of [tower,ground,mef])assert.ok(cover.print.items.some(r=>r.id===p.id))
    for(const p of cover.print.items)assert.ok(p.ed===ed&&p.glyph&&located(p))
  })
}
test('printed elevations and ceilings remain edition specific where the FAA sheets disagree',()=>{
  const old=pixel(17839,10391,'2612','Detroit_SEC')
  const next=pixel(17839,10391,'2613','Detroit_SEC')
  assert.equal(old.name,'Class D ceiling · 28')
  assert.equal(next.name,'Class D ceiling · 26')
  assert.equal(referencePage(old),27)
  const fig=pixel(4311,5985,'2613','Dallas-Ft_Worth_SEC')
  assert.ok(fig.glyph?.code==='mef')
  assert.deepEqual(fig.glyph.conflict,['38','39'])
  const now=pixel(4311,5985,'2612','Dallas-Ft_Worth_SEC')
  assert.ok(now.glyph?.code==='mef'&&!now.glyph.conflict)
})
test('moving map resolves printed objects from native blocks without a route or a visible overlay',async()=>{
  const cat=new Catalog(async k=>JSON.parse(unpack(readFileSync('public/aero/2612/'+k+'.bin'))))
  await cat.base()
  await Promise.all([cat.add('fixes'),cat.add('navaids')])
  const panel=sheetAt(center,false)!
  const block=local('block',{sheet:panel.sheet.id,x:11776,y:5632}).print
  assert.equal(block.count,block.items.length)
  for(const [x,y,term]of [[11961,5610,'871'],[11961,5638,'242'],[11908,5616,'871'],[12190,5567,'1760'],[12002,5957,'MEF']] as const){
    const p=panel.geo({x,y})
    const hit=printedTarget(cat,panel,p,false,3,block.items)
    assert.ok(hit&&hit.info.type==='reference',term)
    assert.match(hit.hint,new RegExp(term))
    assert.equal(recordKey(hit.info.p),recordKey(labelAt(block.items,{x,y})!))
  }
  assert.ok(chartPoint(cat,exactSites('Royal City WA')[0].key))
})
test('read-only map index bounds bad requests and honors table filters',()=>{
  assert.throws(()=>local('search',{q:'a'}))
  assert.throws(()=>local('pixel',{ed:'2011',sheet:'Seattle_SEC',x:10,y:50}))
  assert.throws(()=>local('view',{...position,west:-123,east:-84}))
  assert.throws(()=>local('near',{...position,show:'unknown'}))
  const only=local('search',{q:'1760',show:'print',...center})
  assert.deepEqual(only.dof,{items:[],count:0})
  assert.equal(only.names.count,0)
  assert.ok(only.print.count>0)
})

test('rotated airway labels, training routes, boxed distances and radials use the printed marks',async()=>{
  const cat=new Catalog(async k=>JSON.parse(unpack(readFileSync('public/aero/2612/'+k+'.bin'))))
  await cat.base()
  await Promise.all([cat.add('fixes'),cat.add('navaids')])
  await cat.add('airways')
  for(const ed of ['2612','2613']){
    const v=pixel(11836,5646,ed)
    assert.equal(v.name,'V448')
    const box=pixel(11858,5670,ed)
    assert.ok(box.glyph?.code==='route')
    assert.equal(box.glyph.text,'60')
    assert.equal(box.glyph.portion,60.27)
    assert.deepEqual(box.glyph.ids,['V448'])
    assert.equal(referencePage(box),28)
    assert.ok(located(box))
    const leg=adjacentSegment(box,cat.airways.get('V448'))
    assert.deepEqual([leg?.from.id,leg?.to.id],['FEBUS','RUBEL'])
    assert.equal(adjacentSegment({lat:38,lon:-82},cat.airways.get('V448')),undefined)
    for(const [x,y,X,Y,label]of [[11869,5783,11892,5721,'IR329'],[11762,5898,11792,5971,'VR1350'],[11194,5152,11250,5126,'042° · V336']] as const){
      const at=pixel(x,y,ed)
      assert.equal(at.name,label)
      assert.equal(pixel(X,Y,ed).id,at.id)
      assert.equal(referencePage(at),label.includes('°')?28:31)
      assert.ok(highlightBoxes(at.glyph,[at.x,at.y,at.w,at.h]).length===1)
    }
    assert.equal(pixel(11883,5971,ed).name,'T317')
    const split=pixel(6929,4006,ed,'Washington_SEC')
    assert.ok(split.glyph?.code==='route')
    assert.deepEqual(split.glyph.ids,['VR1711','VR1712','VR1713'])
    const same=local('search',{ed,lat:split.lat!,lon:split.lon!,q:'VR-1713',show:'print'})
    assert.ok(same.print.items.some(r=>r.id===split.id))
    assert.equal(pixel(4218,899,ed,'Chicago_SEC').name,'V2-97')
    assert.equal(pixel(9554,8641,ed,'New_York_SEC').name,'T303-461')
    const changed=pixel(1759,1660,ed,'Charlotte_SEC')
    const current=ed==='2612'?'V605':'T215'
    assert.equal(changed.name,current)
    const nearby=local('search',{ed,q:current,lat:changed.lat!,lon:changed.lon!,show:'print'})
    assert.equal(nearby.print.items[0]?.id,changed.id)
  }
})


for (const ed of ['2612','2613'] as const){
  test(ed+' • grouped station boxes, remote communications, weather and cautions stay on their own sheet',()=>{
    const vor=pixel(10595,5103,ed)
    assert.ok(vor.glyph?.code==='placard')
    assert.equal(vor.glyph.station,'n:ELN:VOR/DME:WA')
    assert.equal(vor.glyph.service?.id,'ELN')
    assert.deepEqual(vor.glyph.service?.freq,['122.2'])
    assert.equal(vor.glyph.service?.center,'SEA')
    assert.equal(pixel(10595,5044,ed).id,vor.id)
    assert.equal(pixel(10595,5160,ed).id,vor.id)
    assert.equal(referencePage(vor),25)
    for (const q of ['ELLENSBURG','117.9','Ch 126','122.2','ELN']){
      const search=local('search',{ed,q,lat:vor.lat!,lon:vor.lon!,show:'print'})
      assert.ok(search.print.items.some(p=>p.id===vor.id),q)
    }
    const c=pixel(10944,5223,ed)
    assert.ok(c.glyph?.code==='placard')
    assert.equal(c.glyph.shape,'caution')
    assert.match(c.glyph.reading!,/ELM/)
    assert.equal(c.glyph.station,undefined)
    const query=local('search',{ed,q:'Extensive flight training',lat:c.lat!,lon:c.lon!,show:'print'})
    assert.equal(query.print.items[0]?.id,c.id)
    for(const [sheet,x,y,id] of [
      ['Seattle_SEC',7155,3145,'PAE'],['Seattle_TAC',4676,1580,'PAE'],['Seattle_SEC',12819,7702,'PSC'],
      ['Washington_SEC',6746,2931,'BAL'],['Chicago_SEC',13352,10395,'BVT'],
    ] as const){
      const p=pixel(x,y,ed,sheet)
      assert.ok(p.glyph?.code==='placard',p.name)
      assert.equal(p.glyph.station?.split(':')[1],id)
    }
    const rco=pixel(5066,3093,ed,'Phoenix_SEC')
    assert.ok(rco.glyph?.code==='placard')
    assert.equal(rco.glyph.shape,'rco')
    assert.equal(rco.glyph.service?.center,'RAL')
    assert.equal(pixel(5066,3058,ed,'Phoenix_SEC').id,rco.id)
    const weather=pixel(8764,4816,ed)
    assert.ok(weather.glyph?.code==='placard')
    assert.equal(weather.glyph.shape,'weather')
    assert.equal(weather.glyph.service?.id,'SMP')
    assert.deepEqual(weather.glyph.service?.freq,['135.275'])
    assert.equal(referencePage(weather),26)
    const crossed=pixel(6961,9706,ed,'New_York_SEC')
    assert.ok(crossed.glyph?.code==='placard')
    assert.equal(crossed.name,'EWR · Newark DME')
    assert.equal(crossed.glyph.station,undefined)
    assert.equal(crossed.link,null)
  })
}
const printedFields:[string,string,number[][]][]=[
  ['Twin_Cities_SEC','09Y',[[17165,11081],[17274,11049]]],
  ['Minneapolis-St_Paul_TAC','09Y',[[5420,3496],[5262,3526]]],
  ['Dallas-Ft_Worth_TAC','KDFW',[[6700,4060],[6640,4151],[6941,4187],[7105,4061]]],
  ['Houston_TAC','KIAH',[[5130,3146],[5382,3296],[5469,3328]]],
  ['Seattle_SEC','KPAE',[[7398,3102],[7424,3087],[7121,2889],[7109,2918],[7127,2949],[7115,2984],[7112,3015],[7119,3042]]],
  ['Seattle_SEC','KSEA',[4177,4205,4234,4263,4293,4321,4351,4375].map(y=>[7212,y])],
  ['Seattle_SEC','KBFI',[3967,3996,4025,4058,4084,4112].map(y=>[7500,y])],
  ['Seattle_SEC','0S9',[[6476,2704],...[2778,2807,2835,2862,2889,2913].map(y=>[6602,y])]],
  ['Seattle_SEC','S18',[[3842,2941]]],
  ['Seattle_TAC','0S9',[[3124,447]]],
  ['Seattle_TAC','KPAE',[[4714,1325]]],
  ['Seattle_SEC','8WA6',[[12204,5694],[12309,5635],[12308,5608],[12309,5665]]],
  ['Seattle_SEC','04WN',[[12117,5599]]],
  ['Seattle_SEC','4WA0',[[11936,5680]]],
  ['Seattle_SEC','2WA2',[[12209,5806]]],
]
for(const ed of ['2612','2613'] as const)test(ed+' • runway shapes, seaplanes, beacon stars and offset frequency lines select the printed field',async()=>{
  const cat=new Catalog(async k=>JSON.parse(unpack(readFileSync('public/aero/2612/'+k+'.bin'))))
  await cat.base()
  for(const [sheet,q,pts] of printedFields){
    const records=local('facility',{q,ed}).print.items
    assert.ok(records.length>0&&records.every(p=>p.ed===ed&&p.link==='a:'+q))
    for(const [x,y]of pts) {
      const id=[ed,sheet,q,x,y].join(' ')
      if(ed==='2613'&&q==='0S9'&&y===2913){
        // The old AOE line is absent from the second edition.
        assert.ok(!records.some(r=>r.sheet===sheet&&inkDistance(r,{x,y})<=3))
        continue
      }
      const item=pixel(x,y,ed,sheet)
      assert.ok(item.glyph?.code==='field',id)
      assert.equal(item.glyph.facility,'a:'+q,id)
      assert.equal(item.link,item.glyph.facility,id)
      assert.ok(records.some(r=>r.id===item.id),id)
      assert.ok(referencePage(item)===23||referencePage(item)===24)
      if(ed==='2612'){
        if(!located(item)){
          assert.equal(resolveLabel(cat,item)?.id,q,id)
          continue
        }
        const panel=atlasById.get(sheet)!
        const data=local('block',{ed,sheet,x,y}).print
        const hit=printedTarget(cat,panel,panel.geo({x,y}),panel.terminal,3,data.items)
        assert.ok(hit?.info.type==='nav',id+' '+hit?.hint)
        assert.equal(hit.info.p.id,q,id)
        assert.equal(hit.info.print?.id,item.id,id)
      }else assert.equal(resolveLabel(cat,item),undefined,id)
    }
  }
  const water=pixel(17165,11081,ed,'Twin_Cities_SEC')
  assert.ok(water.glyph?.code==='field'&&water.glyph.shape==='S')
  const dfw=pixel(6700,4060,ed,'Dallas-Ft_Worth_TAC')
  assert.ok(dfw.glyph?.code==='field'&&dfw.glyph.shape==='runways'&&dfw.glyph.beacon)
  assert.ok(inkDistance(dfw,{x:6788,y:4187})>0)
  assert.equal(highlightBoxes(dfw.glyph,[dfw.x,dfw.y,dfw.w,dfw.h]).length,1)
  assert.throws(()=>local('facility',{ed,q:'A:/'}))
  for (const [term,shape]of [['ABANDONED','X'],['UNVERIFIED','U'],['OBJECTIONABLE','objection']]) {
    const item=local('search',{q:term,show:'print',ed}).print.items[0]
    assert.ok(item.glyph?.code==='field'&&item.glyph.shape===shape)
    if(shape!=='objection')assert.equal(item.link,null)
    assert.equal(resolveLabel(cat,item),undefined)
  }
})

test('printed navaid symbol, compass rim, shared airport and dual station box preserve separate identities',async()=>{
  const cat=new Catalog(async k=>JSON.parse(unpack(readFileSync('public/aero/2612/'+k+'.bin'))))
  await cat.base()
  await cat.add('navaids')
  const panel=sheetAt(center,false)!
  for(const ed of ['2612','2613']as const){
    const q='n:ELN:VOR/DME:WA'
    const body=pixel(10638,5441,ed)
    const rim=pixel(11064,5441,ed)
    assert.ok(body.glyph?.code==='aid'&&body.glyph.shape==='symbol')
    assert.ok(rim.glyph?.code==='aid'&&rim.glyph.shape==='rose')
    assert.equal(referencePage(rim),25)
    assert.equal(rim.link,q)
    assert.equal(body.link,q)
    assert.ok(inkDistance(rim,{x:10638,y:5441})>45)
    const all=local('facility',{q,ed})
    assert.equal(all.print.items.length,3)
    assert.ok(all.print.items.some(r=>r.glyph?.code==='placard'))
    const nav=pixel(7412,3073,ed)
    assert.ok(nav.glyph?.code==='aid'&&nav.glyph.airport==='a:KPAE')
    assert.equal(nav.link,'n:PAE:VOR/DME:WA')
    assert.equal(pixel(7398,3102,ed).link,'a:KPAE')
    if(ed==='2612'){
      for (const [x,y,id] of [[10638,5441,'ELN'],[11064,5441,'ELN'],[7412,3073,'PAE'],[7398,3102,'KPAE']]as const) {
        const rows=local('block',{ed,sheet:'Seattle_SEC',x,y}).print.items
        const target=printedTarget(cat,panel,panel.geo({x,y}),false,3,rows)
        assert.ok(target?.info.type==='nav',id)
        assert.equal(target.info.p.id,id)
      }
    }else assert.equal(resolveLabel(cat,rim),undefined)
    const ak=pixel(9163,8399,ed,'Detroit_SEC')
    assert.ok(ak.glyph?.code==='placard'&&ak.glyph.shared==='n:AK:NDB:OH')
    assert.equal(ak.glyph.station,'n:ACO:VOR/DME:OH')
    for(const q of [ak.glyph.station,ak.glyph.shared]){
      assert.ok(local('facility',{q,ed}).print.items.some(r=>r.id===ak.id))
    }
    for(const [sheet,x,y]of [['New_York_SEC',6961,9706],['Las_Vegas_SEC',8945,7070],['Twin_Cities_SEC',14760,7924]]as const) {
      const row=pixel(x,y,ed,sheet)
      assert.ok(row.glyph?.code==='placard'&&row.glyph.shutdown&&!row.link)
      assert.equal(resolveLabel(cat,row),undefined)
    }
    const type=ed==='2612'?'VOR/DME':'DME'
    assert.equal(pixel(17646,3607,ed,'Atlanta_SEC').link,'n:CLT:'+type+':NC')
    assert.ok(pixel(17585,3357,ed,'Atlanta_SEC').name.endsWith(' '+type))
    const [px,py]=ed==='2612'?[3484,226]:[3888,57]
    assert.match(pixel(px,py,ed,'Houston_SEC').name,/Cedar Creek/)
  }
})
test('adjacent private labels and black city names stay separate from airports',()=>{
  for(const ed of ['2612','2613']){
    for(const [sheet,x,y,id] of [
      ['Houston_SEC',11881,5152,'48LA'],['Houston_SEC',11680,5152,'3R7'],
      ['Green_Bay_SEC',4779,6473,'5WI1'],['Green_Bay_SEC',4943,6473,'23WN'],
      ['Seattle_SEC',7141,4717,'56WA'],['Seattle_SEC',7141,4746,'56WA'],
    ]as const)assert.equal(pixel(x,y,ed,sheet).link,'a:'+id)
    for(const [sheet,x,y] of [['Seattle_SEC',6999,4779],['Billings_SEC',14881,8249],['Boston_TAC',5501,7888],['Great_Falls_SEC',10642,10163]]as const) {
      const rows=local('pixel',{sheet,x,y,ed,pad:2}).print.items
      assert.ok(rows.length&&!rows.some(p=>p.link?.startsWith('a:')))
    }
  }
})
