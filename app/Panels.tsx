'use client'
import { heightText, rangeText, quantity } from './units'
import { useMemo, useRef, useState, useEffect } from 'react'
import {
  ChevronDown,
  ChevronUp,
  ChevronRight,
  RefreshCw,
  Navigation,
  Wind,
  Search,
  LocateFixed,
  List,
  ExternalLink,
} from 'lucide-react'
import { SavePoint } from './PointLibrary'
import { asUserPoint } from './myPoints'
import { facilityMatch, publicFields, fieldService, priceText, services, type GroundService } from './fields'
import { useFields } from './FieldTools'
import { clockAt } from './performance'
import { AirwayCoverage } from './AirwayCoverage'
import { AloftTools } from './AloftTools'
import { zoneKey } from './intersections'
import { ScheduleDetails } from './SUA'
import { pickedLayers, zoneLimits, boundaryName } from './airspace'
import { RouteSearch } from './RouteEntry'
import { Around,FacilityPrint,PaperLinks,openLegend,referenceTitle,referenceSub,ReferencePanel } from './References'
import { type Model, type Selection } from './model'
import {
  type Coord,
  type Airport,
  type Waypoint,
  type Zone,
  number,
  distance,
  bearing,
  coords,
  deg,
  zTime,
  states,
  near,
  zoneName,
  zoneStyle,
  zoneEnabled,
  toWay,
  pointWay,
  duration,
} from './core'
import { TfrList, Feed, AdvisoryList, TfrDetails } from './WeatherTools'
import { feedState, period } from './freshness'
import { altitudeText, encounterText } from './reportFields'
import { stale, wind, ceil, awcLink } from './weather'
import { WeatherOptions } from './Controls'
import { Swatch } from './MapChrome'
import {
  IconButton,
  AddButton,
  RowLink,
  Switch,
  Item,
  Result,
  PanelHead,
  Tabs,
  External,
  WxBadge,
  Close,
  Loading,
} from './ui'
const bay = { lat: 37.62, lon: -122.375 }
const center = (m: Model) => m.view?.center || bay
export function Airports({ m }: { m: Model }) {
  const [q, query] = useState('')
  const [st, setSt] = useState('')
  const [filter, setFilter] = useState(publicFields)
  const [service, chooseService] = useState('')
  const { info, error, retry } = useFields(!!service && service !== 'prices')
  const [length, setLength] = useState(0)
  const [take, showMore] = useState(25)
  const [filters, toggleFilters] = useState(() => !window.matchMedia('(max-height:560px)').matches)
  const rows = useMemo(() => {
    const pts = q.trim() ? (m.cat.find(q, m.cat.airports.length, true) as Airport[]) : m.cat.airports
    const condition = (p: Airport) => {
      if (st && p.st !== st) return false
      if (length && p.rwy < length) return false
      if (!facilityMatch(p, filter)) return false
      if (service === 'prices') return m.prices.has(p.id)
      return !service || (!!info?.[p.id] && fieldService(info[p.id], service as GroundService))
    }
    const filtered = pts.filter(condition),
      position = center(m)
    const list = q.trim()
      ? filtered.slice(0, take).map((a) => ({ a, d: distance(position, a) }))
      : near(filtered, position, take)
    return { list, count: filtered.length }
  }, [q, st, filter, length, take, m.view, m.rev, m.cat, service, info, m.prices])
  return (
    <>
      <PanelHead
        title="Airports"
        close={() => m.choose(null)}
        sub={
          service && service !== 'prices' && !info
            ? error
              ? 'Service data unavailable'
              : 'Reading service records…'
            : quantity(rows.count, 'match', 'matches') + ' · Distance from map center'
        }
        extra={
          <button className="inline-link" aria-expanded={filters} onClick={() => toggleFilters(!filters)}>
            {filters ? 'Hide filters' : 'Filters'}
          </button>
        }
      />
      <div className="filter-block airport-filters" hidden={!filters}>
        <div className="input-wrap">
          <Search size={16} />
          <input
            value={q}
            onChange={(e) => query(e.target.value)}
            placeholder="Airport, city or ID"
            aria-label="Filter airports"
          />
          {q && <Close click={() => query('')} title="Clear filter" />}
        </div>
        <div className="select-line">
          <select
            aria-label="Facility type"
            value={filter.kind}
            onChange={(e) => setFilter({ ...filter, kind: e.target.value })}
          >
            <option value="">All facilities</option>
            {Object.entries({
              A: 'Airports',
              H: 'Heliports',
              C: 'Seaplane bases',
              U: 'Ultralights',
              G: 'Gliderports',
              B: 'Balloonports',
            }).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select value={st} onChange={(e) => setSt(e.target.value)} aria-label="State">
            <option value="">All states</option>
            {Object.entries(states).map(([k, name]) => (
              <option key={k} value={k}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div className="select-line">
          <select
            aria-label="Facility use"
            value={filter.access}
            onChange={(e) => setFilter({ ...filter, access: e.target.value })}
          >
            <option value="">Any access</option>
            <option value="public">Public use</option>
            <option value="private">Private use</option>
          </select>
          <select
            aria-label="Tower status"
            value={filter.tower}
            onChange={(e) => setFilter({ ...filter, tower: e.target.value })}
          >
            <option value="">All towers</option>
            <option value="yes">Towered</option>
            <option value="no">Non-towered</option>
          </select>
        </div>
        <div className="select-line">
          <select
            value={length}
            onChange={(e) => setLength(+e.target.value)}
            aria-label="Minimum runway length"
          >
            <option value="0">Any runway length</option>
            {[2000, 3000, 4000, 5000, 7000, 10000].map((k) => (
              <option value={k} key={k}>
                At least {number(k)} ft
              </option>
            ))}
          </select>
          <select
            value={service}
            onChange={(e) => chooseService(e.target.value)}
            aria-label="Published service or local quote"
          >
            <option value="">Any service</option>
            {services.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
            <option value="prices">Local {m.prefs.grade || '100LL'} price</option>
          </select>
        </div>
      </div>
      <div className="scroll-pane results-pane">
        {rows.list.map(({ a, d }) => {
          const supplier = m.prices.get(a.id)
          return (
            <div key={a.id}>
              <Result m={m} p={a} distance={d} onClick={() => m.show(a, undefined, true)} />
              {supplier?.quote && (m.layers.fuel || service === 'prices') && (
                <button className="price-line" onClick={() => m.show(a, 'Field', true)}>
                  {priceText(supplier.quote)} · {supplier.name}
                  <br />
                  {clockAt(supplier.quote.observed)} · {supplier.source} · tax{' '}
                  {supplier.quote.tax.toLowerCase()}
                </button>
              )}
            </div>
          )
        })}
        {service && service !== 'prices' && !info ? (
          error ? (
            <button className="inline-link" onClick={retry}>
              Service records unavailable · Retry
            </button>
          ) : (
            <Loading>Reading service records…</Loading>
          )
        ) : (
          !rows.count && (
            <div className="empty">
              {service === 'prices'
                ? 'No matching local retail prices. Add a dated provider entry in Field.'
                : 'No matches with these filters.'}
              <button
                className="inline-link"
                onClick={() => {
                  query('')
                  setFilter({ kind: '', access: '', tower: '' })
                  chooseService('')
                  setSt('')
                  setLength(0)
                }}
              >
                Clear filters
              </button>
            </div>
          )
        )}
        {take < rows.count && (
          <button className="more" onClick={() => showMore(take + 40)}>
            Show more airports
          </button>
        )}
      </div>
    </>
  )
}
export function WeatherPanel({ m }: { m: Model }) {
  const [tab, set] = useState('Stations'),
    [filter, cat] = useState('All'),
    [term, query] = useState('')
  const st = m.status.metar
  const points = useMemo(
    () =>
      near(
        Object.values(m.wx.metar),
        center(m),
        40,
        (w) => !stale(w, m.now) && w.id.startsWith('K') && (filter === 'All' || filter === w.cat),
      ),
    [m.wx.metar, m.view, m.now, filter],
  )
  const pireps = m.wx.pirep.filter((p) => m.now - p.time < 7200000)
  return (
    <>
      <PanelHead
        title="Weather & notices"
        sub={
          st?.time
            ? 'METAR feed checked ' + zTime(st.time)
            : st?.error
              ? 'Weather feed unavailable'
              : 'Checking reports…'
        }
        close={() => m.choose(null)}
        extra={
          <IconButton
            title="Refresh all reports"
            icon={RefreshCw}
            extra={st?.busy ? 'spin' : ''}
            click={() => m.refresh()}
          />
        }
      />
      <Tabs options={['Stations', 'Overlays', 'Aloft', 'PIREPs', 'TFRs']} value={tab} set={set} />
      <div className="scroll-pane aside-body" key={tab}>
        {tab === 'Stations' ? (
          <>
            <div className="option-row">
              <span>Flight categories on map</span>
              <Switch label="Flight categories on map" checked={m.layers.wx} toggle={() => m.layer('wx')} />
            </div>
            <div className="chips">
              {['All', 'VFR', 'MVFR', 'IFR', 'LIFR'].map((a) => (
                <button key={a} className={a === filter ? 'active' : ''} onClick={() => cat(a)}>
                  {a !== 'All' && <Swatch k={a} />}
                  {a}
                </button>
              ))}
            </div>
            <p className="subtle">Nearest recent reports to map center</p>
            <Feed k="metar" m={m} />
            {!points.length && feedState(st, m.now) === 'Ready' && (
              <div className="empty">
                {filter === 'All' ? (
                  <>
                    No current US stations in the loaded feed.
                    <button className="inline-link" onClick={() => m.refresh('metar')}>
                      Refresh stations
                    </button>
                  </>
                ) : (
                  <>
                    No recent stations match this category.
                    <button className="inline-link" onClick={() => cat('All')}>
                      Show all categories
                    </button>
                  </>
                )}
              </div>
            )}
            {points.map(({ a: w, d }) => {
              const field = m.cat.indexed.get(w.id) || m.cat.indexed.get(w.id.slice(1))
              const available = field && distance(w, field) < 5
              return (
                <button
                  className="station-row"
                  key={w.id}
                  onClick={() =>
                    available
                      ? m.show(field!, 'Weather', true)
                      : window.open(awcLink(w.id), '_blank', 'noopener')
                  }
                >
                  <span>
                    <b>{w.id}</b>
                    <WxBadge metar={w} now={m.now} small />
                    <small>{rangeText(d, m.prefs.metric)}</small>
                    <small>{zTime(w.ms)}</small>
                    {available ? <ChevronRight size={14} /> : <ExternalLink size={13} />}
                  </span>
                  <span className="station-detail">
                    <Wind size={14} />
                    {wind(w)}
                    <i />
                    {w.vis ? w.vis + ' SM' : '—'}
                    <i />
                    {ceil(w)}
                  </span>
                </button>
              )
            })}
          </>
        ) : tab === 'Overlays' ? (
          <>
            <WeatherOptions m={m} />
            <div className="column-links">
              <RowLink click={() => m.open('legend')} icon={List}>
                View map legend
              </RowLink>
              <External href="https://aviationweather.gov/gfa/">Graphical Forecasts for Aviation</External>
              <External href="https://radar.weather.gov/">NWS weather radar</External>
            </div>
            <AdvisoryList m={m} />
          </>
        ) : tab === 'Aloft' ? (
          <>
            <p className="subtle">Move the map to choose a forecast point at its center.</p>
            <AloftTools m={m} p={center(m)} expanded />
          </>
        ) : tab === 'PIREPs' ? (
          <>
            <div className="option-row">
              <span>Reports on map</span>
              <Switch label="Show PIREPs" checked={m.layers.pirep} toggle={() => m.layer('pirep')} />
            </div>
            <p className="subtle">Nearest pilot reports from the past two hours</p>
            <Feed k="pirep" m={m} always />
            {near(pireps, center(m), 40).map(({ a, d }, i) => (
              <button
                className="notice-row"
                key={i}
                onClick={() => {
                  m.layer('pirep', true)
                  m.choose({ type: 'weather', p: a })
                  m.go(a, 9.25)
                }}
              >
                <b>
                  {a.urgent ? 'Urgent · ' : ''}
                  {a.kind}
                </b>
                <span>
                  {altitudeText(a)} · {zTime(a.time)} · {rangeText(d, m.prefs.metric)}
                </span>
                <span className="subtle">{a.raw.slice(0, 105)}</span>
              </button>
            ))}
            {!pireps.length && feedState(m.status.pirep, m.now) === 'Ready' && (
              <p className="muted">
                No recent reports in the current feed.{' '}
                <button className="inline-link" onClick={() => m.refresh('pirep')}>
                  Refresh reports
                </button>
              </p>
            )}
          </>
        ) : (
          <TfrList m={m} term={term} query={query} />
        )}
      </div>
    </>
  )
}
function ZoneBlock({ m, z, p, active }: { m: Model; z: Zone; p: Coord; active: boolean }) {
  const [expanded, toggle] = useState(active)
  const color = zoneStyle(z).color
  const isTfr = z.type === 'tfr',
    isSig = z.type === 'sigmet'
  return (
    <div className={'zone-row' + (active ? ' active' : '')} data-zone={zoneKey(z)}>
      <button
        className="zone-label"
        aria-expanded={expanded}
        onClick={() => {
          toggle(!expanded)
          if (!expanded) {
            if (!zoneEnabled(z, m.layers)) {
              const k =
                z.type !== 'class'
                  ? z.type
                  : z.k === 'B'
                    ? 'b'
                    : z.k === 'C'
                      ? 'c'
                      : z.k === 'D'
                        ? 'd'
                        : Number(z.k[1]) >= 5
                          ? 'transition'
                          : 'e'
              m.layer(k, true)
            }
            m.choose({ type: 'point', p, zone: z })
          }
        }}
      >
        <span className="zone-bullet" style={{ background: color }} />
        <span className="grow">
          <b className="zone-name">
            {z.type === 'sua' ? z.n + ' · ' : ''}
            {zoneName(z)}
            {isTfr ? ' ' + z.id : ''}
          </b>
          {!isTfr && <span className="zone-level">{zoneLimits(z)}</span>}
          {z.type === 'sua' && (
            <span className="zone-unknown">Activity unknown · {z.hours || 'Verify hours'}</span>
          )}
          {z.type !== 'sua' ? (
            <span className="zone-title">{boundaryName(z)}</span>
          ) : (
            z.s && <span className="zone-title">{z.s}</span>
          )}
        </span>
        {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>
      {expanded && (
        <div className="zone-body">
          <div className="zone-actions">
            <button className="inline-link" onClick={() => m.fitZone(z)}>
              Fit boundary
            </button>
            {active && m.previousZoneView && (
              <button className="inline-link" onClick={m.previousZoneView}>
                Return to previous view
              </button>
            )}
          </div>
          {z.type === 'sua' ? (
            <ScheduleDetails m={m} z={z} />
          ) : (
            <>
              {z.ex && <div className="warn-inline">Published exclusion. See the legal description.</div>}
              {z.agency && <p>{z.agency}</p>}
              {z.hours && <p>{z.hours === 'H24' ? 'H24 · Continuous published hours' : z.hours}</p>}
              {z.remarks && <p className={isSig ? 'code-block' : ''}>{z.remarks}</p>}
              {!z.remarks && !z.hours && <p>Check the current chart, hours and NOTAMs.</p>}
              {isTfr && <TfrDetails m={m} id={z.id} />}
              {(isSig || z.type === 'airmet') && period(z, m.now) !== 'Current' && (
                <p className="warn-inline">Archived report · {period(z, m.now)}</p>
              )}
              {z.raw && (
                <details>
                  <summary>Source report</summary>
                  <div className="code-block">{z.raw}</div>
                </details>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
import { sharedLabels } from './flagGeometry'
import { resolveFacility } from './chartLookup'
import { chartPoint } from './checkpoints'
import { sheetName } from './atlas'
import { referenceOf, checkpointChart, checkpointUrl, pointRestriction, chartHint } from './checkpoints'
export function Inspector({ m, item }: { m: Model; item: Exclude<Selection, { type: 'airport' }> }) {
  const close = () => m.choose(null)
  if (item.type === 'leg') {
    const l = item.p
    return (
      <>
        <PanelHead close={close} title={l.id} sub="Airway segment" />
        <div className="scroll-pane detail-body">
          <h3>
            {l.from.id} – {l.to.id}
          </h3>
          <dl className="values">
            <Item label="Length">{rangeText(distance(l.from, l.to), m.prefs.metric)}</Item>
            <Item label="Initial bearing">{deg(bearing(l.from, l.to))}T</Item>
            {l.mea != null && <Item label="MEA">{heightText(l.mea, m.prefs.metric)}</Item>}
            {l.moca != null && <Item label="MOCA">{heightText(l.moca, m.prefs.metric)}</Item>}
          </dl>
          <p className="muted">
            Partial airway data. Check directional restrictions, equipment and published minima on the FAA
            chart.
          </p>
          <AirwayCoverage m={m} code={l.id} />
          {[l.from, l.to].map((p) => (
            <Result key={p.id} p={p} m={m} onClick={() => m.show(p)} />
          ))}
        </div>
      </>
    )
  }
  const p = item.p
  if (item.type === 'weather') {
    const r = item.p
    return (
      <>
        <PanelHead title={(r.urgent ? 'Urgent · ' : '') + r.id} sub={r.kind} close={close} />
        <div className="scroll-pane detail-body">
          <dl className="values">
            {(m.now < r.time || m.now - r.time >= 7200000) && (
              <div className="warn-inline">Archived pilot report</div>
            )}
            <Item label="Observed">{zTime(r.time, true)}</Item>
            <Item label="Position">{coords(r, 4, m.prefs.dms)}</Item>
            <Item label="Altitude">{altitudeText(r)}</Item>
            <Item label="Turbulence">{encounterText('turbulence', r.turbulence)}</Item>
            <Item label="Icing">{encounterText('icing', r.icing)}</Item>
          </dl>
          <div className="code-block">{r.raw}</div>
          <External href="https://aviationweather.gov/data/pirep/">AWC pilot reports</External>
        </div>
      </>
    )
  }
  const nav = item.type === 'nav' ? item.p : null
  const z = item.type === 'point' ? item.zone : undefined
  const reference = item.type==='point' ? item.reference:undefined
  const printedAirspace=reference?.source==='print'&&(reference.glyph?.code==='limits'||reference.glyph?.code==='classD')
  const {
    lead,
    operational,
    general,
    weather,
    all: layers,
    archived,
  } = pickedLayers(m.cat.zones.concat(m.wx.tfr, m.wx.sigmet, m.wx.airmet), p, z)
  const block = (a: Zone) => <ZoneBlock key={zoneKey(a)} m={m} z={a} p={p} active={lead === a} />
  const airspace = (
    <section className="airspace-stack">
      {lead && block(lead)}
      {archived && (
        <p className="warn-inline">Selection outside this feed or filter. Check the current source.</p>
      )}
      <div className="section-heading">
        <h3>
          Airspace ·{' '}
          {layers.length - weather.length - Number(lead?.type === 'sigmet' || lead?.type === 'airmet')}
        </h3>
        <span className="subtle">
          Weather · {weather.length + Number(lead?.type === 'sigmet' || lead?.type === 'airmet')}
        </span>
      </div>
      {!!operational.length && (
        <div className="zone-priority" aria-label="Special use and restrictions">
          {operational.map(block)}
        </div>
      )}
      {general.map(block)}
      {!layers.length ? (
        <p className="muted">
          {m.cat.extensions.has('transitions')
            ? 'No indexed boundaries at this point. Class A and G are not drawn. Verify with the current chart.'
            : 'Loading airspace data…'}
        </p>
      ) : (
        <p className="subtle">Boundaries are simplified. Verify current charts and NOTAMs.</p>
      )}
      {!!weather.length && (
        <details className="area-weather">
          <summary>Weather advisories · {weather.length}</summary>
          {weather.map(block)}
        </details>
      )}
    </section>
  )
  const pts = near(m.cat.airports, p, 5, (a) => a.kind === 'A' && a.pub)
  const custom = asUserPoint(p)
  const wp = nav
    ? toWay(nav)
    : custom || ('visual' in p && p.visual && 'kind' in p ? (p as unknown as Waypoint) : pointWay(p))
  const place = referenceOf(wp)
  const landmark=place?.facility?resolveFacility(m.cat,place,place.facility):undefined
  const reason = pointRestriction(wp, m.now)
  return (
    <>
      <PanelHead
        title={reference?referenceTitle(reference):nav ? nav.id : custom?.id || (lead ? 'Selected · ' + coords(p, 4, m.prefs.dms) : 'Map location')}
        sub={reference?referenceSub(reference,m.prefs.dms):lead ? undefined : coords(p, custom || (!nav && !place) ? 6 : 4, m.prefs.dms)}
        close={close}
        extra={
          !lead && (
            <IconButton
              icon={LocateFixed}
              click={() => m.go(p, Math.max(m.view?.zoom || 10, 10))}
              title="Center map here"
            />
          )
        }
      />
      <div className={'scroll-pane detail-body' + (lead ? ' zone-picked' : '')}>
        {reference&&<ReferencePanel m={m} p={reference}/>}
        {((!nav && !reference)||printedAirspace) && airspace}
        {place && (
          <div className="reference-note">
            <b>
              {place.name} · {place.region}, {place.state}
            </b>
            <p>{place.code
            ? place.code + ' matches the FAA VFR fix. The printed flag can be offset from that position.'
            : place.facility
            ? 'The position comes from the charted '+(place.facility.startsWith('a:')?'airport':place.facility.startsWith('n:')?'navaid':'fix')+'. The printed flag may be offset.'
            : 'Approximate flag position from the printed chart. No published VP identifier linked. Check the feature on the original sheet.'}</p>
            {landmark&&<button className="facility-row checkpoint-link" onClick={()=>m.show(landmark,undefined,true)}>
              <b>Open {landmark.id}</b>
              <span>{'lid' in landmark?'Airport & weather':landmark.type+' details'} ›</span>
            </button>}
            <span>{chartHint(wp)}</span>
            {sharedLabels(place).map(other=><button className="text-button" key={other.key} onClick={()=>m.show(chartPoint(m.cat,other.key)!,undefined,true)}>Shared chart label · {other.name}</button>)}
            <button className="text-button" onClick={()=>m.original({guide:33})}>VFR checkpoint legend</button>
            <PaperLinks m={m} p={p} site={place}/>
            {place.marks.map((mark,i) => {
              const url=checkpointUrl(mark)
              return url && <External key={i} href={url}>
                FAA {sheetName(mark.sheet)} · {checkpointChart?.effective} – {checkpointChart?.next} (ZIP)
              </External>
            })}
          </div>
        )}
        {!!reason && <p className="warn-inline">{reason}</p>}
        {custom && (
          <>
            <b>◆ User waypoint · {custom.name}</b>
            <p>{custom.note}</p>
          </>
        )}
        {nav&&'freq' in nav&&<FacilityPrint key={item.type==='nav'?item.print?.id:undefined} m={m} a={nav}/>}
        {!place&&!reference&&<PaperLinks m={m} p={p}/>}
        {!nav && !reference && !place && <SavePoint m={m} p={p} key={[p.lat, p.lon, custom?.uid].join(':')} />}
        {nav && 'type' in nav && (
          <>
            <h3>{'name' in nav ? nav.name : nav.type === 'VFR' ? 'VFR waypoint' : 'Navigation fix'}</h3>
            <dl className="values">
              <Item label="Type">{nav.type}</Item>
              <Item label="State">{states[nav.st] || (nav.st==='ON'?'Ontario':nav.st)}</Item>
              {'freq' in nav && (
                <>
                  {nav.freq && (
                    <Item label="Frequency">
                      {nav.freq} {nav.type.includes('NDB') ? 'kHz' : 'MHz'}
                    </Item>
                  )}
                  {nav.channel && <Item label="Channel">{nav.channel}</Item>}
                  <Item label="NASR status">{nav.status}</Item>
                </>
              )}
            </dl>
          </>
        )}
        <Around key={[p.lat,p.lon,reference?.source].join('/')} m={m} center={p} nav={nav||undefined} selected={reference}/>
        {(nav||reference) && !printedAirspace && airspace}
        <AloftTools m={m} p={p} />
        <div className="section-heading divider">
          <h3>Nearby public airports</h3>
        </div>
        {pts.map(({ a, d }) => (
          <Result m={m} p={a} key={a.id} distance={d} onClick={() => m.show(a, undefined, true)} />
        ))}
      </div>
      <div className="card-footer">
        {reference?<><button className="secondary" onClick={()=>m.go(reference,Math.max(11.4,m.view?.zoom||0))}>Center map</button>
          <button className="secondary" onClick={()=>openLegend(m,reference)}>FAA legend</button>
        </>:<>
        <AddButton m={m} p={wp} />
        <button className="secondary" disabled={!!reason} onClick={() => m.direct(wp)}>
          <Navigation size={16} />
          Direct to
        </button>
        </>}
      </div>
    </>
  )
}

export function DirectDialog({
  m,
  gps,
  destination: d,
  close,
}: {
  m: Model
  gps: Coord | null
  destination: Waypoint
  close: () => void
}) {
  const valid = (wp: Waypoint) => distance(wp, d) > 0.01
  const [a, change] = useState<Waypoint | null>(m.route.pts.filter(valid).at(-1) || null)
  const dlg = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = dlg.current!
    if (!dialog.open) dialog.showModal()
    return () => dialog.close()
  }, [])
  const choices = near(m.cat.airports, d, 4, (p) => p.pub && p.kind === 'A' && p.id !== d.id).map(({ a }) => a)
  return (
    <dialog
      ref={dlg}
      className="direct-dialog"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div>
        <PanelHead title={'Direct to ' + d.id} close={close} sub="Choose your starting point" />
        <div className="detail-body">
          <RouteSearch
            m={m}
            origin
            onPick={(p) => change(p[0])}
            placeholder="Departure airport, navaid or fix"
          />
          {gps && (
            <button
              className="inline-link"
              onClick={() => change({ ...pointWay(gps), name: 'Device position' })}
            >
              <LocateFixed size={17} />
              Use last device position
            </button>
          )}
          <div className="mini-title">Nearby airports</div>
          <div className="chips">
            {choices.map((p) => (
              <button key={p.id} onClick={() => change(toWay(p))} className={a?.id === p.id ? 'active' : ''}>
                {p.id}
              </button>
            ))}
          </div>
          {a && (
            <div className="callout">
              <b>
                {a.id} – {d.id}
              </b>
              <p>
                {valid(a)
                  ? distance(a, d).toFixed(1) +
                    ' NM · ' +
                    deg(bearing(a, d)) +
                    'T · ' +
                    duration(distance(a, d) / m.route.speed)
                  : 'Choose a different departure.'}
              </p>
            </div>
          )}
          {m.route.pts.length > 0 && (
            <p className="muted">This replaces the active route. Saved plans are unaffected.</p>
          )}
          <button
            className="primary"
            disabled={!a || !valid(a)}
            onClick={() => {
              if (a) {
                if (!m.changeRoute({ ...m.route, pts: [a, d] }, 'direct route')) return
                m.activate('route')
                m.setMode('browse')
                m.fit([a, d])
                close()
              }
            }}
          >
            <Navigation size={16} />
            Create direct route
          </button>
        </div>
      </div>
    </dialog>
  )
}
