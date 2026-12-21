'use client'
import { AirportPrint,Around,PaperLinks } from './References'
import { AloftTools } from './AloftTools'
import { temperature as temp, spread } from './units'
import { ForecastTimeline } from './ForecastTimeline'
import { navlog } from './performance'
import { useEffect, useMemo, useState } from 'react'
import {
  ChevronRight,
  ChevronDown,
  Wind,
  Eye,
  Cloud,
  Thermometer,
  Radio,
  RefreshCw,
  MapPin,
  Navigation,
  Expand,
  Map,
  LocateFixed,
} from 'lucide-react'
import { type Model } from './model'
import { AirfieldPosition, FieldTab, EndCompare } from './FieldTools'
import { towerHours, surfaceKind, surfaceSummary } from './fields'
import { BroadcastPanel } from './BroadcastPanel'
import { RunwayStudy, EndCharts, equipment } from './RunwayStudy'
import { procedureIndex, endName } from './endUse'
import { FieldNotices } from './NoticeEvidence'
import { PlateRow, OverlaySummary } from './PlateControls'
import { plateGroups, plateTerms, plateMatch } from './plateIndex'
import {
  type Airport,
  type Details,
  type Plate,
  type Zone,
  contains,
  detail,
  number,
  toWay,
  surfaceNames,
  age,
  zTime,
  facilityKind,
  freqUse,
  fuelNames,
  deg,
  near,
  cycle,
  plateLink,
  cycleStart,
  cycleEnd,
  notams,
  fmtFreq,
  zoneName,
  altFmt,
  distance,
} from './core'
import {
  type Metar,
  stale,
  type Taf,
  obs,
  forecastAt,
  nearestObs,
  ceil,
  wind,
  windParts,
  awcLink,
} from './weather'
import { IconButton, Item, WxBadge, Conditions, Close, External, Loading, Mark, Tabs, AddButton } from './ui'
import { pages } from './hosting'
import { Feed } from './WeatherTools'
import { feedState, period } from './freshness'
import RunwayDiagram from './RunwayDiagram'
const TAB = ['Overview', 'Weather', 'Runways', 'Freqs', 'Charts', 'Field']
import { rangeText, heightText, clockText, speedText } from './units'
function MiniWx({ w, m }: { w: Metar; m: Model }) {
  const items = [
    { I: Wind, key: 'Wind', v: wind(w) },
    { I: Eye, key: 'Visibility', v: w.vis ? w.vis + ' SM' : '—' },
    { I: Cloud, key: 'Ceiling', v: ceil(w) },
    { I: Thermometer, key: 'Temp', v: temp(w.temp, m.prefs.fahrenheit) },
  ]
  return (
    <div className="wx-grid">
      {items.map(({ I, key, v }) => (
        <div className={'wx-stat ' + (v.length > 9 ? 'wide' : '')} key={key}>
          <span>
            <I size={14} />
            {key}
          </span>
          <b>{v}</b>
        </div>
      ))}
    </div>
  )
}
export function FullWeather({ m, a, w, t, d }: { d: Details; m: Model; a: Airport; w?: Metar; t?: Taf }) {
  const nearWx = useMemo(
    () =>
      near(Object.values(m.wx.metar), a, 5, (r) => !stale(r, m.now) && r.id !== w?.id).filter((r) => r.d <= 60),
    [m.wx.metar, a, w, m.now],
  )
  const far = m.prefs.fahrenheit
  const active = w && !stale(w, m.now)
  const report = m.status.metar
  const last = obs(a, m.rawWx)
  const other = forecastAt(a, m.rawWx)
  const linkId = w?.id || t?.id || last?.id || other?.id || a.id
  return (
    <div className="scroll-pane detail-body">
      <AirportPrint key={m.selection?.type==='airport'?m.selection.print?.id:undefined} m={m} a={a}/>
      <BroadcastPanel m={m} a={a} d={d} />
      <div className="section-heading">
        <h3>METAR</h3>
        {w && <span className="subtle">{zTime(w.ms, true)}</span>}
        <IconButton
          icon={RefreshCw}
          title="Refresh airport weather"
          click={() => {
            m.refresh('metar')
            m.refresh('taf')
          }}
          size={16}
          extra={report?.busy ? 'spin' : ''}
        />
      </div>
      <Feed k="metar" m={m} always />
      {w?.stationReceived && (
        <p className="subtle">NOAA AWC · Station query · {w.id} · {zTime(w.stationReceived, true)}</p>
      )}
      {w && m.prefs.deviceTime && <p className="subtle">Observed {clockText(w.ms, true)}</p>}
      {w && (
        <p className="subtle">
          Station {w.id} · {rangeText(distance(w, a), m.prefs.metric)} from the airport
        </p>
      )}
      {w?.ceilingState === 'check' && (
        <p className="warn-inline">Ceiling fields disagree. Check the original METAR.</p>
      )}
      {w ? (
        <>
          {!active && (
            <div className="advisory">Older or out-of-time observation. Verify current conditions.</div>
          )}
          <MiniWx m={m} w={w} />
          <div className="code-block">{w.raw}</div>
          <dl className="values">
            <Item label="Observed">{age(w.ms, m.now)}</Item>
            <Item label="Wind (true)">{wind(w)}</Item>
            <Item label="Altimeter">{w.alt == null ? '—' : w.alt.toFixed(2) + ' inHg'}</Item>
            <Item label="Dew point">{temp(w.dew, far)}</Item>
            <Item label="T − dew point">{temp(spread(w.temp, w.dew), far, true)} · Δ</Item>
            <Item label="Sky (ft AGL)">
              {w.clouds.length
                ? w.clouds.map(([c, n]) => c + ' ' + (n == null ? '' : number(n))).join(', ')
                : ceil(w) === 'Clear'
                  ? 'Clear'
                  : 'See report'}
            </Item>
            {w.wx && <Item label="Present weather">{w.wx}</Item>}
          </dl>
        </>
      ) : feedState(report, m.now) === 'Ready' ? (
        <p className="muted">
          No current observation for {a.id}. {nearWx.length ? 'Nearby reports are listed below.' : ''}
        </p>
      ) : null}
      {!w && last && (
        <details>
          <summary>Other observation · {zTime(last.ms, true)}</summary>
          <div className="code-block">{last.raw}</div>
        </details>
      )}
      <div className="section-heading divider">
        <h3>TAF</h3>
        {t && <span className="subtle">Issued {zTime(t.ms, true)}</span>}
      </div>
      {pages && m.stationCheck?.id===a.id ? (
        <div className="feed-status" role="status">
          <span>{other?.provider==='NWS'?'NWS · '+other.id+' · '+zTime(other.received!,true):other?'NOAA AWC · '+other.id:'NWS · '+a.id}
            {m.stationCheck.status==='loading'?' · Checking…':m.stationCheck.status==='error'?' · Station check failed':!other?' · No current bulletin returned':''}
          </span>
          <button className="inline-link" disabled={m.stationCheck.status==='loading'} onClick={()=>m.refresh('taf')}>Refresh</button>
        </div>
      ) : <Feed k="taf" m={m} always />}
      {t ? (
        <>
          {t.to < m.now && <div className="advisory">Forecast period has ended.</div>}
          <p className="subtle">
            Station {t.id} · Valid {clockText(t.from, m.prefs.deviceTime)} to{' '}
            {clockText(t.to, m.prefs.deviceTime)}
          </p>
          <ForecastTimeline
            report={t}
            now={m.now}
            key={t.id + t.ms}
            arrival={
              navlog(m.route)
                .rows.filter((r) => r.to.id === a.id)
                .at(-1)?.eta
            }
          />
        </>
      ) : pages && !other ? (
        <p className="muted">Forecast coverage is partial. Check Aviation Weather Center for {a.id}.</p>
      ) : feedState(m.status.taf, m.now) === 'Ready' && !other ? (
        <p className="muted">No TAF in the latest feed for {a.id}.</p>
      ) : null}
      {!t && other && (
        <details open={period(other, m.now) === 'Future'}>
          <summary>
            {period({ ...other, issued: other.ms }, m.now)} forecast · {zTime(other.from, true)} to{' '}
            {zTime(other.to, true)}
          </summary>
          <ForecastTimeline
            report={other}
            key={other.id + other.ms}
            now={m.now}
            arrival={
              navlog(m.route)
                .rows.filter((r) => r.to.id === a.id)
                .at(-1)?.eta
            }
          />
        </details>
      )}
      <AloftTools m={m} p={a} />
      <External href={awcLink(linkId)}>Aviation Weather Center</External>
      {nearWx.length > 0 && (
        <div className="near-wx">
          <h3>Nearby observations</h3>
          {nearWx.map(({ a: q, d }) => {
            const field = m.cat.indexed.get(q.id) || m.cat.indexed.get(q.id.substring(1))
            return (
              <button
                key={q.id}
                onClick={() =>
                  field && distance(field, q) < 5
                    ? m.show(field, 'Weather', true)
                    : window.open(awcLink(q.id), '_blank', 'noopener')
                }
              >
                <b>{q.id}</b>
                <WxBadge metar={q} small now={m.now} />
                <span>{zTime(q.ms)}</span>
                <strong>{rangeText(d, m.prefs.metric)}</strong>
                <ChevronRight size={14} />
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
function Runways({ m, a, d, w }: { m: Model; a: Airport; d: Details; w?: Metar }) {
  const [id, select] = useState('')
  const surfaces = surfaceSummary(d.r)
  const procedures = procedureIndex(d.plates, cycle.plateCycle, a.id)
  return (
    <div className="scroll-pane detail-body">
      {d.r.length > 0 ? (
        <>
          <FieldNotices m={m} a={a} />
          <RunwayStudy m={m} a={a} d={d} w={w} />
          <div className="surface-summary">{surfaces.totals}</div>
          <RunwayDiagram airport={a} runways={d.r} large focus={id} />
          <div className="schematic-caption">
            <span>North up · Schematic only</span>
            <button className="inline-link" onClick={() => m.go(a, 14)}>
              Zoom to field
            </button>
          </div>
          {d.r.some(
            (r) => ['Helipad', 'Balloonport'].includes(surfaceKind(r)) && !surfaces.missing.includes(r.id),
          ) && (
            <p className="subtle">
              <span className="pad-key" />{' '}
              {d.r.some((r) => surfaceKind(r) === 'Helipad') ? 'Helipad' : 'Balloonport'} · select a row to
              locate it
            </p>
          )}
          {!!surfaces.missing.length && (
            <p className="subtle">
              No complete position data for {surfaces.missing.join(', ')}. These records are omitted from the
              schematic.
            </p>
          )}
          <EndCompare m={m} a={a} d={d} w={w} />
          {d.r.map((r) => (
            <div className={'runway-row' + (id === r.id ? ' active' : '')} key={r.id}>
              <button onClick={() => select(id === r.id ? '' : r.id)} aria-expanded={id === r.id}>
                <span className="grow">
                  <b>
                    {surfaceKind(r) === 'Runway' ? '' : surfaceKind(r) + ' '}
                    {r.id}
                  </b>
                  <small>{surfaceNames[r.surface] || r.surface || 'Unknown surface'}</small>
                </span>
                <strong>
                  {!r.length && !r.width
                    ? 'Size unlisted'
                    : (r.length ? number(r.length) : '—') + ' × ' + (r.width ? number(r.width) : '—') + ' ft'}
                </strong>
                <ChevronDown size={17} />
              </button>
              <FieldNotices brief m={m} a={a} ends={r.ends.map((e) => e.id)} />
              {id === r.id && (
                <div className="run-end">
                  {r.light && <div className="subtle">Lighting · {r.light}</div>}
                  {r.ends.map((e) => {
                    const windInfo =
                      w && surfaceKind(r) === 'Runway' && !m.clockWarning ? windParts(w, e.hdg, m.now) : null
                    return (
                      <div key={e.id}>
                        <h4>
                          {surfaceKind(r)} {e.id}
                          {e.hdg != null ? ' · ' + deg(e.hdg) + 'T' : ''}
                        </h4>
                        <dl className="values">
                          {e.pattern && (
                            <Item label="Traffic pattern">
                              {e.pattern === 'Y' ? 'Right' : e.pattern === 'N' ? 'Left' : 'See chart'}
                            </Item>
                          )}
                          {e.lda != null && <Item label="LDA">{heightText(e.lda, m.prefs.metric)}</Item>}
                          {!!e.displaced && (
                            <Item label="Displaced threshold">{heightText(e.displaced, m.prefs.metric)}</Item>
                          )}
                          <Item label="ILS / LOC">{equipment(e)}</Item>
                          <Item label="Procedures">
                            <EndCharts m={m} a={a} id={e.id} list={procedures.byEnd.get(endName(e.id)) || []} />
                          </Item>
                          {e.loc && <Item label={'LOC · I-' + e.loc[0]}>{e.loc[1]} MHz</Item>}
                          {e.loc && e.loc[2] !== 'OPERATIONAL IFR' && <Item label="LOC note">{e.loc[2]}</Item>}
                          {e.vgsi && <Item label="Visual guidance">{e.vgsi}</Item>}
                          {e.light && <Item label="Approach lights">{e.light}</Item>}
                          {windInfo && (
                            <>
                              <Item label={windInfo.head < 0 ? 'Tailwind' : 'Headwind'}>
                                {speedText(Math.abs(windInfo.head), m.prefs.metric)}
                              </Item>
                              <Item label="Crosswind">
                                {speedText(Math.abs(windInfo.cross), m.prefs.metric)}
                                {windInfo.cross ? ' from ' + (windInfo.cross < 0 ? 'left' : 'right') : ''}
                              </Item>
                            </>
                          )}
                        </dl>
                      </div>
                    )
                  })}
                  {w && surfaceKind(r) === 'Runway' && (
                    <p className="subtle">
                      These rounded components use steady wind and true heading. See the wind table for reported
                      gusts and variation.
                    </p>
                  )}
                </div>
              )}
            </div>
          ))}
        </>
      ) : (
        <p className="muted">No runway records in the FAA data for {a.id}.</p>
      )}
    </div>
  )
}
function Frequencies({ d, a, m }: { d: Details; a: Airport; m: Model }) {
  const [filter, update] = useState('')
  const list = d.f.filter((f) =>
    [freqUse(f[0]), ...f].join(' ').toLowerCase().includes(filter.trim().toLowerCase()),
  )
  return (
    <div className="scroll-pane detail-body">
      <BroadcastPanel m={m} a={a} d={d} />
      <div className="section-heading">
        <h3>Radio frequencies</h3>
        <span className="subtle">MHz</span>
      </div>
      {a.tw && <p className="muted">Tower hours · {towerHours(d.hours)}</p>}
      {d.f.length > 8 && (
        <input
          value={filter}
          onChange={(e) => update(e.target.value)}
          className="field"
          aria-label="Filter frequencies"
          placeholder="Filter by service or frequency"
        />
      )}
      <div className="freq-list">
        {list.map(([k, n, sector, call, note], i) => (
          <div key={i}>
            <div className="freq-line">
              <b>{freqUse(k)}</b>
              <strong>{fmtFreq(n)}</strong>
            </div>
            <div className="subtle">
              {[k !== freqUse(k) ? k : '', call, sector].filter(Boolean).join(' · ')}
            </div>
            {note && <p className="small-note">{note}</p>}
          </div>
        ))}
      </div>
      {!list.length && (
        <p className="muted">
          {filter ? 'No matching frequencies.' : 'No frequencies listed for this facility.'}
        </p>
      )}
      {d.awos && (
        <div className="callout">
          <b>Weather station</b>
          <p>{d.awos}</p>
        </div>
      )}
      <p className="subtle">
        FAA NASR · {cycle.effective}. Verify service hours, sectors and temporary changes with the FAA.
      </p>
    </div>
  )
}
function ChartList({ m, d, a }: { m: Model; d: Details; a: Airport }) {
  const [q, setQ] = useState('')
  const groups: Record<string, Plate[]> = {}
  const terms = plateTerms(q)
  for (const [k, n, file] of d.plates) {
    const group = plateGroups[k] || k
    if (!plateMatch([k, n, file], terms)) continue
    ;(groups[group] ||= []).push([k, n, file])
  }
  const expired = m.now >= cycleEnd || m.now < cycleStart
  return (
    <div className="scroll-pane detail-body">
      <AirportPrint m={m} a={a} expanded/>
      <PaperLinks p={a} m={m}/>
      <div className="section-heading">
        <h3>FAA terminal charts</h3>
        <button className="inline-link" onClick={() => m.open('status')}>
          d-TPP {cycle.plateCycle} · Dates
        </button>
      </div>
      <OverlaySummary m={m} airport={a.id} plates={d.plates} />
      {expired ? (
        <div className="advisory">This chart index has expired. Use the current FAA publication.</div>
      ) : (
        <p className="subtle">
          {cycle.effective} to {cycle.next} · 09:01Z
        </p>
      )}
      <External href="https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/dtpp/">
        Current FAA d-TPP
      </External>
      <FieldNotices m={m} a={a} />
      {d.plates.length > 6 && (
        <input
          className="field"
          placeholder="Find an approach or runway"
          aria-label="Filter charts"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      )}
      {!d.plates.length && <p className="muted">No terminal charts indexed for {a.id}.</p>}
      {!Object.keys(groups).length && q && <div className="empty">No matching charts</div>}
      {Object.entries(groups)
        .sort(([a], [b]) => (a === plateGroups.APD ? -1 : b === plateGroups.APD ? 1 : a.localeCompare(b)))
        .map(([name, list]) => (
          <div className="plates" key={name}>
            <h4>
              {name} ({list.length})
            </h4>
            {list.map(([k, n, file], i) =>
              expired ? (
                <p className="muted" key={i}>
                  {n}
                </p>
              ) : (
                <PlateRow key={file + i} m={m} airport={a.id} plate={[k, n, file]} />
              ),
            )}
          </div>
        ))}
    </div>
  )
}
export function Overview({
  m,
  a,
  w,
  d,
  tab,
  zones,
}: {
  m: Model
  a: Airport
  w?: Metar
  d: Details
  tab: (s: string) => void
  zones: Zone[]
}) {
  const nearest = useMemo(() => (w ? null : nearestObs(a, m.wx, m.now)), [m.wx.metar, a, w, m.now])
  const state = feedState(m.status.metar, m.now)
  const noReport = !w && state === 'Loading'
  const shown = w || nearest?.a
  const quick = d.f.filter(
    (f) =>
      +f[1] >= 118 &&
      +f[1] < 137 &&
      ['Tower', 'CTAF', 'Ground', 'ATIS', 'D-ATIS', 'ASOS', 'AWOS', 'UNICOM', 'Clearance'].some((k) =>
        freqUse(f[0]).startsWith(k),
      ),
  )
  const short = quick
    .filter((q, i) => quick.findIndex((f) => f[1] === q[1] || freqUse(f[0]) === freqUse(q[0])) === i)
    .slice(0, 3)
  const diagram = d.plates.find((p) => p[0] === 'APD')
  const surfaces = surfaceSummary(d.r)
  return (
    <div className="scroll-pane overview">
      <BroadcastPanel m={m} a={a} d={d} />
      <FieldNotices m={m} a={a} />
      <RunwayStudy m={m} a={a} d={d} w={w} />
      <section>
        <button className="section-action" onClick={() => tab('Weather')}>
          <Conditions obs={shown} sz={19} />
          <h3>Weather</h3>
          <span className="heading-hint">
            {shown
              ? zTime(shown.ms) + ' · ' + age(shown.ms, m.now)
              : noReport
                ? 'Loading…'
                : state === 'Ready'
                  ? 'No METAR'
                  : 'Unconfirmed'}
          </span>
          <ChevronRight size={16} />
        </button>
        <Feed m={m} k="metar" />
        {shown?.ceilingState === 'check' && (
          <p className="warn-inline">Ceiling fields disagree. Check the METAR.</p>
        )}
        {w && stale(w, m.now) && <p className="warn-inline">Outdated observation</p>}
        {!w && nearest && (
          <div className="nearby-note">
            Nearby · {nearest.a.id} at {rangeText(nearest.d, m.prefs.metric)}{' '}
            <WxBadge metar={nearest.a} small now={m.now} />
          </div>
        )}
        {shown ? (
          <MiniWx w={shown} m={m} />
        ) : noReport ? (
          <div className="row-skeleton" />
        ) : state === 'Ready' ? (
          <p className="muted">No recent observation within 40 NM.</p>
        ) : null}
      </section>
      {!!d.r.length && (
        <section className="quick-rwy">
          <button className="section-action" onClick={() => tab('Runways')}>
            <RunwayIcon />
            <h3>{surfaces.label}</h3>
            <span className="count">{surfaces.count}</span>
            <span className="heading-hint">
              {surfaces.extra || (surfaces.longest ? 'Longest ' + number(surfaces.longest) + ' ft' : '')}
            </span>
            <ChevronRight size={16} />
          </button>
          <button className="diagram-open" onClick={() => tab('Runways')} title="Explore runway details">
            <RunwayDiagram airport={a} runways={d.r} />
            {!!surfaces.missing.length && surfaces.missing.length < d.r.length && (
              <span className="surface-caption">Incomplete position data</span>
            )}
            <span className="expand-plot">
              <Expand size={15} />
            </span>
          </button>
        </section>
      )}
      {!!short.length && (
        <section className="quick-radio">
          <button className="section-action" onClick={() => tab('Freqs')}>
            <Radio size={18} />
            <h3>Frequencies</h3>
            <span className="heading-hint">MHz</span>
            <ChevronRight size={16} />
          </button>
          <div className="quick-freq">
            {short.map((f) => (
              <div key={f[0]}>
                <span>{freqUse(f[0])}</span>
                <b>{fmtFreq(f[1])}</b>
              </div>
            ))}
          </div>
        </section>
      )}
      <section className="details-extra">
        <h3>Field information</h3>
        <dl className="values">
          <Item label="Facility">
            {a.pub ? 'Public' : 'Private'} · {facilityKind[a.kind]}
          </Item>
          <Item label="Control tower">{a.tw ? towerHours(d.hours) : 'Non-towered'}</Item>
          <Item label="Elevation">{heightText(a.elev, m.prefs.metric, 'MSL', 1)}</Item>
          {d.tpa != null && <Item label="Published TPA">{heightText(d.tpa, m.prefs.metric, 'AGL')}</Item>}
          {d.fuel && <Item label="Fuel">{fuelNames(d.fuel)}</Item>}
          {d.sectional && <Item label="Sectional">{d.sectional}</Item>}
          {d.artcc && <Item label="ARTCC">{d.artcc}</Item>}
          {d.fss && <Item label="FSS">{d.fss}</Item>}
        </dl>
        <AirfieldPosition m={m} a={a} />
        <PaperLinks p={a} m={m}/>
        <Around m={m} center={a} nav={a} />
        <button className="section-action" onClick={() => tab('Field')}>
          Field records, services &amp; private notes <ChevronRight size={15} />
        </button>
        <button className="inline-link" onClick={() => m.go(a, 14)}>
          <LocateFixed size={16} />
          Zoom to field
        </button>
      </section>
      <section className="details-extra">
        <button className="section-action" onClick={() => m.choose({ type: 'point', p: a })}>
          <Map size={18} />
          <h3>Airspace at field</h3>
          <span className="heading-hint">Inspect</span>
          <ChevronRight size={15} />
        </button>
        {zones.length ? (
          zones.slice(0, 6).map((z, i) => (
            <div className="zone-mini" key={i}>
              <strong>{zoneName(z)}</strong>
              <span>
                {altFmt(z.lo)} – {altFmt(z.hi)}
              </span>
            </div>
          ))
        ) : (
          <p className="muted">No mapped boundary at the reference point.</p>
        )}
      </section>
      <section className="details-extra links">
        {diagram && m.now >= cycleStart && m.now < cycleEnd && (
          <External href={plateLink(diagram[2])}>Airport diagram (PDF)</External>
        )}
        <External href={notams}>FAA NOTAM search</External>
        <External
          href={
            'https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/dafd/search/' +
            (m.now < cycleEnd && ['2612', '2613'].includes(cycle.plateCycle)
              ? 'results/?cycle=' +
                (cycle.plateCycle === '2612' ? '2611' : '2613') +
                '&ident=' +
                encodeURIComponent(a.lid) +
                '&navaid='
              : '')
          }
        >
          FAA Chart Supplement
        </External>
      </section>
    </div>
  )
}
function RunwayIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 18 18"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeWidth="1.55"
    >
      <rect x="3.6" y="1.7" width="10.8" height="14.6" rx="1.4" />
      <path d="M9 3v2.2m0 2.5v2.5m0 2.5V15M6 3.8v1.7M12 3.8v1.7M6 12.4v1.7m6-1.7v1.7" />
    </svg>
  )
}
export default function AirportCard({
  m,
  a,
  initial = 'Overview',
  onTab,
}: {
  m: Model
  a: Airport
  initial?: string
  onTab: (tab: string) => void
}) {
  const tab = TAB.includes(initial) ? initial : 'Overview'
  const setTab = (next: string) => {
    if (next !== tab) onTab(next)
  }
  const [d, info] = useState<Details | null>(null)
  const [error, setError] = useState(false)
  const [retry, again] = useState(0)
  const w = obs(a, m.wx, m.now) || obs(a, m.wx),
    t = forecastAt(a, m.wx)
  const zones = useMemo(
    () => m.cat.zones.concat(m.wx.tfr).filter((z) => contains(z, a)),
    [m.cat, m.rev, m.wx.tfr, a],
  )
  useEffect(() => {
    let on = true
    setError(false)
    detail(a)
      .then((v) => {
        if (on) info(v)
      })
      .catch(() => {
        if (on) setError(true)
      })
    return () => {
      on = false
    }
  }, [a, retry])
  return (
    <>
      <div className="airport-head">
        <div className="code-heading">
          <h1>{a.id}</h1>
          <WxBadge metar={w} now={m.now} />
          <span className="grow" />
          <button
            className="air-source"
            title="Review chart, station and notice dates"
            onClick={() => m.open('status')}
          >
            Sources
          </button>
          <Mark id={a.id} m={m} />
          <Close click={() => m.choose(null)} title="Close airport" />
        </div>
        <h2>{a.name}</h2>
        <div className="location-line">
          <MapPin size={14} />
          <span>
            {a.city}, {a.st}
          </span>
          <i /> <span>{heightText(a.elev, false, 'MSL')}</span>
          {!a.pub && (
            <>
              <i />
              Private
            </>
          )}
        </div>
      </div>
      <Tabs options={TAB} value={tab} set={setTab} />
      {d ? (
        <div className="tab-stack" key={tab}>
          {tab === 'Overview' && <Overview m={m} a={a} w={w} d={d} tab={setTab} zones={zones} />}
          {tab === 'Weather' && <FullWeather m={m} a={a} d={d} w={w} t={t} />}
          {tab === 'Runways' && <Runways m={m} a={a} d={d} w={w} />}
          {tab === 'Freqs' && <Frequencies m={m} d={d} a={a} />}
          {tab === 'Field' && <FieldTab m={m} a={a} />}
          {tab === 'Charts' && <ChartList m={m} a={a} d={d} />}
        </div>
      ) : error ? (
        <div className="empty">
          Airport data unavailable.
          <button className="inline-link" onClick={() => again((n) => n + 1)}>
            Retry
          </button>
        </div>
      ) : (
        <Loading>Loading airport…</Loading>
      )}
      <div className="card-footer">
        <AddButton m={m} p={toWay(a)} />
        <button className="secondary" title="Plan a direct leg" onClick={() => m.direct(toWay(a))}>
          <Navigation size={16} strokeWidth={2.1} />
          Direct to
        </button>
      </div>
    </>
  )
}
