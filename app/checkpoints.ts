import type { Fix, Coord, Waypoint } from './core'
import records from './checkpoint-data.json'
import { atlasById, atlasEdition, sheetName } from './atlas'
import { sectional } from './SectionalOverview'
import { states } from './states'

// Keep the geometry of each printed occurrence. A SEC and its TAC may put
// the same flag on different sides of an airport, even miles apart.
export type PrintedFlag = {
  sheet: string
  base: number[]
  head: number[]
  boxes: number[][]
  label?: string
  vp?: boolean
}
export type Site = Coord & {
  key: string
  name: string
  state: string
  region: string
  aliases?: string[]
  code?: string
  // Qualified NASR reference. A named checkpoint remains a separate object,
  // even when its published landmark has a directory position.
  facility?: string
  marks: PrintedFlag[]
}
type Record = Site & { only?: string, revised?: Partial<Site> }
type Edition = '2612' | '2613'
export const checkpointChart = [
  {edition:'2612', effective:'2026-10-29',next:'2026-12-24'},
  {edition:'2613', effective:'2026-12-24',next:'2027-02-18'},
].find(c=>c.edition===atlasEdition&&c.effective===sectional.effective && c.next===sectional.next)
export const checkpointDay = checkpointChart?.effective || 'Unreviewed'
export type Visual = Fix & { name: string; visual: string; edition: string }
export function reviewedSites(edition:Edition):Site[] {
  return (records as Record[]).filter(p=>!p.only||p.only===edition)
    .map(({revised,only,...site})=>edition==='2613'&&revised?{...site,...revised}:site)
}
export const locations = reviewedSites(atlasEdition)
const byKey=new Map(locations.map(c=>[c.key,c]))
const byCode=new Map(locations.filter(c=>c.code).map(c=>[c.code!,c]))
export const referenceOf = (p: Coord) =>
  'visual' in p && typeof p.visual === 'string' ? byKey.get(p.visual) : undefined
export const checkpointUrl = (flag:PrintedFlag) =>
  checkpointChart && atlasById.get(flag.sheet)?.sheet.sources[atlasEdition].url
type Search = { fixIndex: Map<string, Fix> }
const abbreviation = new Map([
  ['MT','MOUNT'], ['PT','POINT'], ['ST','SAINT'], ['FT','FORT'], ['CTR','CENTER'],
  ['MUNI','MUNICIPAL'], ['RGNL','REGIONAL'], ['INTL','INTERNATIONAL'], ['MEML','MEMORIAL'],
  ['FLD','FIELD'], ['RES','RESERVOIR'], ['BLDG','BUILDING'], ['JCT','JUNCTION'],
  ['HWY','HIGHWAY'], ['LK','LAKE'], ['INTERSTATE','I'],['BR','BRIDGE'],['MTN','MOUNTAIN'],
])
const fold=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase()
  .replace(/[’'."]/g,'').replace(/&/g,' AND ').replace(/[^A-Z0-9]+/g,' ').trim()
export const checkpointWords=(s:string)=>fold(s).split(' ').map(w=>abbreviation.get(w) || w).join(' ')
const compact=(s:string)=>checkpointWords(s).replaceAll(' ','')
const entries=locations.map(c=>{
  const aliases=Array.from(new Set([c.name,...c.aliases||[]].map(checkpointWords)))
  const st=states[c.state] || (c.state==='ON'?'Ontario':'')
  const inState=[...aliases.flatMap(n=>[n+' '+c.state,n+' '+checkpointWords(st)]),checkpointWords(c.key)]
  return {site:c,aliases, keys:[...aliases,...inState].map(w=>w.replaceAll(' ','')),text:aliases.join(' ')+' '+checkpointWords(c.region+' '+c.state+' '+st)}
})
const exact=new Map<string, Site[]>()
for(const entry of entries) for(const needle of new Set(entry.keys)) {
  const list = exact.get(needle) || []
  list.push(entry.site)
  exact.set(needle,list)
}
export const exactSites=(s:string) => exact.get(compact(s)) || []
// Adjacent letter swaps are suggested only for a unique complete name.
// A suggestion can never resolve a route token without pilot confirmation.
function correction(s:string){
  if(s.length<6 || s.length>60 || exact.has(s)) return
  let site:Site|undefined
  for(let i=1;i<s.length;i++) {
    if(s[i]===s[i-1])continue
    const k=s.slice(0,i-1)+s[i]+s[i-1]+s.slice(i+1)
    const hits=exact.get(k)
    if(!hits)continue
    if(hits.length>1 || (site&&hits[0]!==site))return
    site=hits[0]
  }
  return site
}
export const correctedPlace = (input:string)=>correction(compact(input))?.name
export const exactPlacename = (input:string)=>{
  const key=compact(input)
  return exact.get(key)?.[0] || correction(key)
}
export function checkpointFix(p: Fix): Fix | Visual {
  const site = byCode.get(p.id)
  if (!site || p.st !== site.state || p.type !== 'VFR' || p.lat !== site.lat || p.lon !== site.lon) return p
  return { ...p, name: site.name, visual: site.key, edition: checkpointDay }
}
function point(cat: Search,c:Site): Visual {
  const fix = c.code ? cat.fixIndex.get(c.code) : undefined
  const match = fix && checkpointFix(fix)
  if (match && 'visual' in match) return match
  return {
    name: c.name, id: c.name, visual: c.key, edition:checkpointDay, lat:c.lat,lon:c.lon,
    st: c.state,charts:0,type:'Visual checkpoint',
  }
}
const indexed=new WeakMap<Search,{count:number,points:Visual[],map:Map<string,Visual>}>()
function index(cat:Search){
  let current=indexed.get(cat)
  if(!current || current.count!==cat.fixIndex.size){
    const points=locations.map(c=>point(cat,c))
    current={count:cat.fixIndex.size,points,map:new Map(points.map(p=>[p.visual,p]))}
    indexed.set(cat,current)
  }
  return current
}
export const chartPoints = (cat: Search) => index(cat).points
export const chartPoint = (cat:Search,key:string)=>index(cat).map.get(key)
export function namedPoints(cat: Search, query: string,limit=28) {
  const words=checkpointWords(query)
  const q = words.replaceAll(' ','')
  if (q.length < 2) return []
  const hits = exact.get(q)
  if (hits) return hits.map(c=>point(cat,c))
  const corrected=correction(q)
  if(corrected)return [point(cat,corrected)]
  const terms=words.split(' ')
  const starts:Visual[]=[],contains:Visual[]=[]
  for(const {site,keys,text} of entries) {
    if(keys.some(k=>k.startsWith(q))) starts.push(point(cat,site))
    else if (q.length>=4 && contains.length<limit && terms.every(w=>text.includes(w))) contains.push(point(cat,site))
    if(starts.length>=limit)break
  }
  return [...starts,...contains].slice(0,limit)
}
export function pointRestriction(p: Coord, now: number) {
  const site = referenceOf(p)
  if (!site) return 'visual' in p && p.visual ? 'Unknown checkpoint record. Review the original chart.' : ''
  if (
    !checkpointChart ||
    !('edition' in p) ||
    p.edition !== checkpointDay ||
    now < Date.parse(checkpointChart.effective + 'T09:01Z') ||
    now >= Date.parse(checkpointChart.next + 'T09:01Z')
  )
    return 'Chart edition outside the reviewed dates. View only.'
  if (site.lat !== p.lat || site.lon !== p.lon) return 'Position unverified. View only.'
  if (site.code && (!('id' in p) || p.id !== site.code)) return 'Waiting for a matching NASR fix. View only.'
  if ('st' in p && p.st!==site.state || !site.code && 'id' in p && p.id!==site.name) return 'Checkpoint identity changed. View only.'
  return ''
}
export function chartHint(p: Coord) {
  const c = referenceOf(p)
  return c ? sheetName(c.marks[0].sheet)+(c.marks.length>1?' +'+(c.marks.length-1):'')+
      ' · ' + ('edition' in p ? p.edition : 'Unknown') + ' · ' +
      (c.code ? 'NASR position' : c.facility ? 'NASR · '+c.facility.split(':')[1] : 'Approx. flag') : ''
}
export const isFlag = (p: Waypoint) => !!p.visual && !referenceOf(p)?.code
