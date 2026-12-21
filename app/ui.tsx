'use client'
import { airspaceResults, zoneOption, zoneLimits, boundaryName, normalizeSUA } from './airspace'
import { detour, pairedAirportHint } from './planning'
import { matchIds, moveMatch, keyLabel } from './keyboard'
import { searchPlaces } from './places'
import { chartHint, namedPoints,chartPoints, correctedPlace, exactPlacename, pointRestriction, referenceOf } from './checkpoints'
import { routeProximity } from './geodesy'
import { signedNM } from './waypointEdit'
import { type ReactNode, useState, useRef, useEffect } from 'react'
import {
  Scan,
  Star,
  Flag,
  X,
  TowerControl,
  ChevronRight,
  Search,
  Plane,
  RadioTower,
  ExternalLink,
  LoaderCircle,
  Triangle,
  MapPinned,
  CloudSun,
  Cloud,
  CloudRain,
  CloudFog,
  CloudSnow,
  CloudLightning,
  Sun,
  Moon,
  CloudMoon,
  type LucideIcon,
} from 'lucide-react'
import { zoneName, type Zone, type NavPoint, type Waypoint, toWay, near, distance, coords } from './core'
import { coordinate } from './coordinates'
import { type Metar, obs, stale } from './weather'
import { type Model } from './model'
import {openReference,useChartSearch,referenceId,ReferenceResult,type SearchSource} from './ChartSearch'

import { rangeText } from './units'
export function IconButton({
  icon: Icon,
  title,
  click,
  active = false,
  extra = '',
  size = 19,
  disabled = false,
}: {
  icon: LucideIcon
  title: string
  click: () => void
  active?: boolean
  extra?: string
  size?: number
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={click}
      className={'icon-button ' + extra + (active ? ' on' : '')}
      title={title}
      aria-label={title}
      disabled={disabled}
    >
      <Icon size={size} strokeWidth={1.9} />
    </button>
  )
}
export function Close({ click, title = 'Close' }: { click: () => void; title?: string }) {
  return <IconButton title={title} icon={X} click={click} size={20} />
}
export function Mark({ id, m }: { id: string; m: Model }) {
  const on = m.favorites.includes(id)
  return (
    <button
      className={'icon-button favorite' + (on ? ' on' : '')}
      onClick={() => m.toggleFav(id)}
      aria-pressed={on}
      title={on ? 'Remove from saved airports' : 'Save airport'}
      aria-label={on ? 'Remove from saved airports' : 'Save airport'}
    >
      <Star size={20} strokeWidth={1.85} fill={on ? 'currentColor' : 'none'} />
    </button>
  )
}
export function WxBadge({ metar, now, small = false }: { metar?: Metar; now: number; small?: boolean }) {
  if (!metar) return null
  const old = stale(metar, now)
  return (
    <span className={'wx-badge ' + (old ? 'Unknown' : metar.cat) + (small ? ' mini' : '')}>
      <i />
      {old ? 'Stale' : metar.cat === 'Unknown' ? 'No category' : metar.cat}
    </span>
  )
}
export function Conditions({ obs: m, sz = 21 }: { obs?: Metar; sz?: number }) {
  const night =
    m &&
    ((new Date(m.ms).getUTCHours() + m.lon / 15 + 24) % 24 < 6 ||
      (new Date(m.ms).getUTCHours() + m.lon / 15 + 24) % 24 > 18)
  const cover = m?.clouds[0]?.[0]
  const f = m?.wx || ''
  const I = !m
    ? Cloud
    : f.includes('TS')
      ? CloudLightning
      : f.match(/SN|SG|PL/)
        ? CloudSnow
        : f.match(/RA|DZ/)
          ? CloudRain
          : f.match(/FG|BR|FU|HZ/)
            ? CloudFog
            : cover === 'OVC'
              ? Cloud
              : cover
                ? night
                  ? CloudMoon
                  : CloudSun
                : night
                  ? Moon
                  : Sun
  return <I size={sz} strokeWidth={1.8} />
}
export function Loading({ children }: { children: ReactNode }) {
  return (
    <div className="empty loading">
      <LoaderCircle className="spin" size={20} />
      {children}
    </div>
  )
}
export function External({ href, children, cls = '' }: { href: string; children: ReactNode; cls?: string }) {
  return (
    <a className={'external ' + cls} href={href} target="_blank" rel="noopener noreferrer">
      {children}
      <ExternalLink size={14} />
    </a>
  )
}
export function PanelHead({
  title,
  close,
  extra,
  sub,
}: {
  title: string
  close: () => void
  extra?: ReactNode
  sub?: string
}) {
  return (
    <div className="panel-head">
      <div className="grow">
        <h2>{title}</h2>
        {sub && <p className="muted">{sub}</p>}
      </div>
      {extra}
      <Close click={close} />
    </div>
  )
}
export function Tabs({ options, value, set }: { options: string[]; value: string; set: (s: string) => void }) {
  return (
    <div className="tabs">
      {options.map((t) => (
        <button
          type="button"
          className={value === t ? 'active' : ''}
          aria-pressed={value === t}
          key={t}
          onClick={() => set(t)}
        >
          {t}
        </button>
      ))}
    </div>
  )
}
export function Switch({ checked, toggle, label }: { checked: boolean; toggle: () => void; label: string }) {
  return (
    <button
      title={label}
      aria-label={label}
      type="button"
      className={'switch' + (checked ? ' checked' : '')}
      role="switch"
      aria-checked={checked}
      onClick={toggle}
    >
      <i />
    </button>
  )
}
export function RowLink({
  children,
  click,
  aside,
  icon: I,
}: {
  children: ReactNode
  click: () => void
  aside?: ReactNode
  icon?: LucideIcon
}) {
  return (
    <button className="row-link" onClick={click}>
      {I && <I size={18} />}
      <span className="grow">{children}</span>
      {aside}
      <ChevronRight size={16} />
    </button>
  )
}
export function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="item">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}
export function AirportGlyph({ p }: { p: NavPoint }) {
  const airport = 'lid' in p
  if (!airport)
    return (
      <span className="result-icon">
        {'visual' in p ? (
          <Flag size={17} color="#ae2641" fill="currentColor" />
        ) : 'freq' in p ? (
          <RadioTower size={20} />
        ) : (
          <Triangle size={17} />
        )}
      </span>
    )
  return (
    <span className={'result-icon' + (p.tw ? '' : ' no-tower')}>
      {p.tw ? <TowerControl size={20} /> : <Plane size={19} />}
    </span>
  )
}
export function Result({
  p,
  m,
  onClick,
  distance: d,
  highlight = false,
  raw = false,
  option,
  context,
}: {
  p: NavPoint
  m: Model
  onClick: () => void
  distance?: number
  highlight?: boolean
  raw?: boolean
  option?: string
  context?: string
}) {
  const a = 'lid' in p ? p : undefined
  const value = a ? obs(a, m.wx) : undefined
  const ref=referenceOf(p)
  return (
    <button
      type="button"
      id={option}
      role={option ? 'option' : undefined}
      aria-selected={option ? highlight : undefined}
      tabIndex={option ? -1 : undefined}
      className={'lookup-result' + (highlight ? ' pointed' : '')}
      onMouseDown={(e) => {
        if (option) e.preventDefault()
      }}
      onClick={onClick}
    >
      <AirportGlyph p={p} />
      <span className="grow">
        <span className="result-id">
          <strong>{p.id}</strong>
          {a && <WxBadge metar={value} now={m.now} small />}
          {!a && <span>{'type' in p ? p.type : ''}</span>}
          {a && !a.pub && <span>Private</span>}
        </span>
        <span className="result-name">
          {raw && value ? value.raw : ref ? (ref.code?ref.name+' · ':'')+ref.region+', '+ref.state : 'name' in p ? p.name + ', ' + p.st : 'Navigation fix, ' + p.st}
        </span>
        {chartHint(p) && <small className="result-track">{chartHint(p)}</small>}
        {context && <small className="result-track">{context}</small>}
        {pointRestriction(p, m.now) && <small className="warn-inline">{pointRestriction(p, m.now)}</small>}
      </span>
      {d != null ? <span className="dist">{rangeText(d, m.prefs.metric)}</span> : <ChevronRight size={15} />}
    </button>
  )
}
export function SearchBar({ m, searchRef }: { m: Model; searchRef: React.RefObject<HTMLInputElement | null> }) {
  const [q, query] = useState(''),
    [active, focus] = useState(false),
    [selection, highlight] = useState('')
  const el = useRef<HTMLDivElement>(null)
  const { cat } = m
  const center = m.view?.center || { lat: 37.62, lon: -122.37 }
  const [operation, op] = useState<'view' | 'add' | 'insert'>('view')
  const [subset,scope]=useState<SearchSource>('all')
  const source=operation==='view'?subset:'all'
  const all=source==='all'
  const loc = all&&!/^\s*1[0-3]\d\.\d{1,3}\s*$/.test(q)?coordinate(q):undefined
  const pairHint = pairedAirportHint(cat, loc)
  const { publicPoints, privatePoints: custom } =
    all && active && !loc && q.trim()
      ? searchPlaces(cat, m.library.custom, q, 28)
      : { publicPoints: [], privatePoints: [] }
  const correction = all||source==='print'?correctedPlace(q):undefined
  const results:NavPoint[] = !all?active&&source==='print'?
    q.trim()?namedPoints(cat,q,24):chartPoints(cat).map(p=>({p,nm:distance(center,p)})).filter(r=>r.nm<12).sort((a,b)=>a.nm-b.nm).map(r=>r.p):[]:
    active && !loc
      ? q.trim()
        ? publicPoints
        : near(cat.airports, center, 6, (p) => p.pub && p.kind === 'A').map((r) => r.a)
      : []
  const zones = all && active && !loc && q.trim() ? airspaceResults(cat.zones, q) : []
  const local=useChartSearch(m,q,center,source,active&&!loc)
  const startLocal=zones.length+results.length+custom.length
  const ids = [
    ...zones.map(zoneOption),
    ...matchIds('place', loc?.point ? [loc.point] : [...results.map(toWay), ...custom]),
    ...local.found.map(referenceId),
  ]
  const idx = ids.indexOf(selection),
    count = ids.length
  const optionId = (index: number) => ids[index]
  useEffect(() => {
    if (selection && idx < 0) highlight('')
  }, [selection, idx])
  const exact = all?cat.exact(q.trim().toUpperCase()):[]
  const [hint, tell] = useState('')
  const [at, before] = useState(0)
  const target = operation === 'insert' ? Math.min(at, m.route.pts.length) : m.route.pts.length
  const routeInfo = (p: NavPoint | Waypoint) => {
    if (!q.trim() || !m.route.pts.length) return ''
    const near = routeProximity(m.route.pts, p, target)
    return [near, (operation === 'insert' ? 'Insert ' : 'Append ') + signedNM(detour(m.route.pts, target, p))]
      .filter(Boolean)
      .join(' · ')
  }
  const previous = useRef<HTMLElement | null>(null)
  const restore = () => {
    focus(false)
    highlight('')
    tell('')
    searchRef.current?.blur()
    previous.current?.focus({ preventScroll: true })
  }
  useEffect(() => {
    if (!active) return
    const close = (e: MouseEvent | PointerEvent) => {
      if (el.current?.contains(e.target as Node)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.type === 'click') restore()
    }
    document.addEventListener('pointerdown', close, true)
    document.addEventListener('click', close, true)
    return () => {
      document.removeEventListener('pointerdown', close, true)
      document.removeEventListener('click', close, true)
    }
  }, [active])
  function pickReference(i:number) {
    const ref=local.found[i]
    if(!ref)return
    if(operation!=='view'){tell('Reference results are view only. Choose View to inspect the source.');return}
    focus(false)
    query('')
    tell('')
    highlight('')
    searchRef.current?.blur()
    openReference(m,ref)
  }
  function pickZone(z: Zone) {
    if (operation !== 'view') {
      tell('Airspace boundaries are view only. Select View.')
      return
    }
    m.locateZone(z)
    focus(false)
    query('')
    tell('')
    highlight('')
    searchRef.current?.blur()
  }
  function choose(p?: NavPoint, personal?: Waypoint) {
    const point = personal || loc?.point
    if (!p && !point) return
    if (operation !== 'view') {
      const restriction = pointRestriction(p || point!, m.now)
      if (restriction) {
        tell(restriction)
        return
      }
      if (
        !m.add(p ? toWay(p) : point!, operation === 'insert' ? Math.min(at, m.route.pts.length) : undefined)
      ) {
        tell('Cannot add this point. Check adjacent points and the 75-point limit.')
        return
      }
    } else if (p) m.show(p, undefined, true)
    else if (point) {
      m.choose({ type: 'point', p: point })
      m.go(point, 10)
    }
    focus(false)
    query('')
    tell('')
    highlight('')
    searchRef.current?.blur()
  }
  return (
    <div
      className="search-area"
      ref={el}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          focus(false)
          highlight('')
          tell('')
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && active) {
          e.preventDefault()
          e.stopPropagation()
          restore()
        }
      }}
    >
      <div className={'search-box surface' + (active ? ' typing' : '')}>
        <Search size={20} className="search-icon" strokeWidth={2} />
        <input
          aria-label="Search airports, airspace, navaids, checkpoints or fixes"
          ref={searchRef}
          spellCheck={false}
          role="combobox"
          aria-expanded={active}
          aria-controls={active ? 'searchHits' : undefined}
          aria-autocomplete="list"
          aria-activedescendant={active && idx >= 0 ? optionId(idx) : undefined}
          aria-describedby={active ? 'searchCount' : undefined}
          autoComplete="off"
          autoCapitalize="characters"
          placeholder={m.mode === 'add' ? 'Find a waypoint to add' : source==='print'?'Label, altitude or symbol':source==='dof'?'FAA obstacle number':source==='names'?'Place or GNIS ID':'Airport, fix, chart or place'}
          value={q}
          onFocus={(e) => {
            if (!el.current?.contains(e.relatedTarget)) {
              previous.current = e.relatedTarget as HTMLElement | null
              scope('all')
              op(m.mode === 'add' ? 'add' : 'view')
            }
            focus(true)
            m.open(null)
          }}
          onClick={() => focus(true)}
          onChange={(e) => {
            query(e.target.value)
            highlight('')
            tell('')
            focus(true)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter') {
              e.preventDefault()
              if (!active) {
                focus(true)
                return
              }
              if (idx >= 0 && idx < zones.length) pickZone(zones[idx])
              else if(idx>=startLocal && local.found.length)pickReference(idx-startLocal)
              else if (idx >= 0 && idx < count)
                choose(results[idx - zones.length], custom[idx - zones.length - results.length])
              else if (
                zones.length === 1 &&
                normalizeSUA(zones[0].n) === normalizeSUA(q) &&
                !exact.length &&
                !custom.length
              )
                pickZone(zones[0])
              else if (loc?.point) choose()
              else if (cat.extensions.has('fixes') && cat.extensions.has('navaids')) {
                const own = custom.filter((p) => p.id === q.trim().toUpperCase())
                if (correction) tell('Did you mean ' + correction + '? Select to confirm.')
                else if (!zones.length && !exactPlacename(q) && exact.length + own.length === 1)
                  choose(exact[0], own[0])
                else if (count) tell('Select a match with ↑ or ↓ and press Enter.')
              } else if (count) tell('Select a match with ↑ or ↓ and press Enter.')
            }
            if (['ArrowDown', 'ArrowUp'].includes(e.key) && count) {
              e.preventDefault()
              const next = moveMatch(ids, selection, e.key)
              highlight(next)
              tell('')
              document.getElementById(next)?.scrollIntoView({ block: 'nearest' })
            }
          }}
        />
        {active || q ? (
          <Close
            click={() => {
              focus(false)
              query('')
              highlight('')
              tell('')
              searchRef.current?.blur()
            }}
            title="Clear search"
          />
        ) : (
          m.prefs.shortcuts !== 'off' && <kbd>{keyLabel(m.prefs.shortcuts, '/')}</kbd>
        )}
      </div>
      {active && (
        <div className="search-pop surface">
          <div className="search-actions">
            <div className="chips" aria-label="Result action">
              {(['view', 'add', 'insert'] as const).map((v, i) => (
                <button
                  key={v}
                  disabled={v === 'insert' && !m.route.pts.length}
                  aria-pressed={operation === v}
                  className={operation === v ? 'active' : ''}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    op(v)
                    scope('all')
                    highlight('')
                    tell('')
                    searchRef.current?.focus()
                  }}
                >
                  {['View', 'Append', 'Insert'][i]}
                </button>
              ))}
            </div>
            {operation==='view'&&<label className="search-source">
              Search in
              <select aria-label="Search source" value={source} onChange={e=>{
                scope(e.target.value as SearchSource)
                highlight('')
                tell('')
                searchRef.current?.focus()
                el.current?.querySelector('.search-pop')?.scrollTo(0,0)
              }}>
                <option value="all">All sources</option>
                <option value="print">VFR chart</option>
                <option value="names">Places · USGS</option>
                <option value="dof">Obstacles · FAA DOF</option>
              </select>
            </label>}
            {operation === 'insert' && (
              <label className="pair-label">
                Before
                <select
                  aria-label="Insert before waypoint"
                  value={at}
                  onChange={(e) => before(+e.target.value)}
                >
                  {m.route.pts.map((p, i) => (
                    <option value={i} key={i}>
                      #{i + 1} · {p.id} {p.st}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <div className="mini-title" id="searchCount" role="status" aria-live="polite">
            {hint ||
              (correction ? 'Did you mean ' + correction + '? Select to confirm.' : '') ||
              (loc?.point
                ? 'Confirm map position'
                : (q.trim() ? 'Results' : 'Near map center') +
                  ' · ' +
                  count +
                  (zones.length === 20 || results.length === 28 || custom.length === 8 ? ' shown' : ''))}
          </div>
          {pairHint && <p className="coordinate-alternative">{pairHint}</p>}
          <div id="searchHits" role="listbox" aria-label="Search results">
            {loc?.point && (
              <button
                id={optionId(0)}
                tabIndex={-1}
                role="option"
                onMouseDown={(e) => e.preventDefault()}
                aria-selected={idx === 0}
                className={'lookup-result' + (idx === 0 ? ' pointed' : '')}
                onClick={() => choose()}
              >
                <MapPinned size={19} />
                <span className="grow">
                  <strong>{coords(loc.point, 6, m.prefs.dms)}</strong>
                  <span className="result-name">
                    {operation !== 'view' ? 'Add coordinate to route' : 'Inspect this coordinate'}
                  </span>
                </span>
              </button>
            )}
            {zones.map((z, i) => (
              <button
                key={ids[i]}
                id={ids[i]}
                type="button"
                role="option"
                aria-selected={i === idx}
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pickZone(z)}
                className={'lookup-result' + (idx === i ? ' pointed' : '')}
              >
                <Scan size={19} />
                <span className="grow">
                  <span className="result-id">
                    <strong>{z.n}</strong>
                    {zoneName(z)}
                  </span>
                  <span className="result-track">
                    {z.s && boundaryName(z) + ' · '}
                    {zoneLimits(z)} · View boundary
                  </span>
                </span>
                <ChevronRight size={15} />
              </button>
            ))}
            {results.map((p, i) => (
              <Result
                key={optionId(i + zones.length)}
                p={p}
                m={m}
                option={optionId(i + zones.length)}
                highlight={idx === i + zones.length}
                context={routeInfo(p)}
                distance={q.trim() ? undefined : distance(center, p)}
                onClick={() => choose(p)}
              />
            ))}
            {custom.map((p, j) => {
              const i = zones.length + results.length + j
              return (
                <button
                  key={p.uid}
                  type="button"
                  id={optionId(i)}
                  tabIndex={-1}
                  role="option"
                  aria-selected={idx === i}
                  onMouseDown={(e) => e.preventDefault()}
                  className={'lookup-result' + (idx === i ? ' pointed' : '')}
                  onClick={() => choose(undefined, p)}
                >
                  <span className="own-diamond">◆</span>
                  <span className="grow">
                    <strong>{p.id} · User waypoint</strong>
                    <span className="result-name">
                      {p.name} · {coords(p, 6, m.prefs.dms)}
                    </span>
                    {routeInfo(p) && <small className="result-track">{routeInfo(p)}</small>}
                  </span>
                </button>
              )
            })}
            {!!local.found.length&&<div className="reference-heading" role="presentation">Chart & map references · View</div>}
            {local.found.map((r,i)=><ReferenceResult key={referenceId(r)} item={r} option={referenceId(r)} highlight={idx===i+startLocal} onPick={()=>pickReference(i)} center={center}/>)}
          </div>
          {local.error&&<div className="reference-heading">Some local references are unavailable.</div>}
          {!count && local.busy && <Loading>Checking local charts…</Loading>}
          {!count && !local.busy &&
            (m.rev ? (
              <div className="empty">{loc?.error || (source==='print'?'No indexed chart matches. Try a name, MEF or a printed height.':source==='dof'?'Try an FAA obstacle number such as 53-115943.':source==='names'?'Try a place name and state or a GNIS ID.':'No matches. Try a city, KSEA or 37.62, -122.38.')}</div>
            ) : (
              <Loading>Loading airports…</Loading>
            ))}
        </div>
      )}
    </div>
  )
}
export function AddButton({ p, m, compact = false }: { p: Waypoint; m: Model; compact?: boolean }) {
  const last = m.route.pts.at(-1)
  const duplicate = last && last.lat === p.lat && last.lon === p.lon
  return (
    <button
      className="primary"
      disabled={!duplicate && !!pointRestriction(p, m.now)}
      onClick={() => (duplicate ? m.activate('route') : m.add(p))}
    >
      {duplicate ? <MapPinned size={17} /> : <span className="plus">+</span>}
      {duplicate ? 'View flight plan' : compact ? 'Add waypoint' : 'Add to route'}
    </button>
  )
}
