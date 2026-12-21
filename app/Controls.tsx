'use client'
import { localFeed,pages } from './hosting'
import {mapSource} from './chartObjects'
import { keyLabel } from './keyboard'
import { ImageryLegend, StormSummary } from './ImageryControls'
import { timedLayers, optionalFeeds } from './imagery'
import { ViewLink } from './ShareView'
import { fuelGrades, type FuelGrade } from './fields'
import { AirwayCoverage } from './AirwayCoverage'
import { accuracyText, altitudeChoice, filterMax, type PositionSample } from './mapChecks'
import { clockAt } from './performance'
import { StatusTools } from './StatusTools'
import { LayerDetails } from './LayerDetails'
import { densityOptions, keepAdvisories, type Density } from './displayLayers'
import { layerDefaults, chartState } from './chartState'
import { useState, lazy, Suspense } from 'react'
import { Check, CircleHelp, RotateCcw, RefreshCw, BookOpenText } from 'lucide-react'
import { type Model, type Overlay, type Prefs } from './model'
import {
  type Chart,
  type Filters,
  type OverlayKey,
  charts,
  number,
  cycle,
  cycleEnd,
  chartGuide,
  zTime,
  notams,
  tfrLink,
} from './core'
import { sectional, sectionalInDate } from './SectionalOverview'
import { type Product } from './weather'
import { Switch, Item, PanelHead, External, Tabs } from './ui'
import { classKeys, Swatch } from './MapChrome'
export function MapThumb({ chart }: { chart: Chart }) {
  if (chart === 'aerial')
    return (
      <svg className="map-thumb" viewBox="0 0 60 40" aria-hidden="true">
        <rect width="60" height="40" fill="#556843" />
        <path d="M0 0h19v17H0zm25 21h12v19H25zM39 0h21v12H39z" fill="#829056" />
        <path d="M0 26h21v14H0zM29 0h9v18h-9zM43 13h17v16H43z" fill="#4a5b3d" />
        <path d="M-3 19h66M22 -2v44M39 5v35" stroke="#c7c496" strokeWidth="1.3" />
        <path d="M1 42L45 4M42 40 23 7" stroke="#b3b7af" strokeWidth="7" />
        <path d="M1 42L45 4M42 40 23 7" stroke="#4b5559" strokeWidth="4" />
        <path d="M1 42L45 4M42 40 23 7" stroke="#fff" strokeDasharray="3 3" />
      </svg>
    )
  const aero = chart === 'aero',
    street = chart === 'street',
    vfr = chart === 'sectional' || chart === 'terminal',
    high = chart === 'high'
  return (
    <svg className="map-thumb" viewBox="0 0 60 40" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="60" height="40" fill={vfr ? '#f3d8aa' : aero ? '#deebcc' : high ? '#edeaf4' : '#f2f1ec'} />
      <path d="M16 -2 31 13 23 18 27 25 19 42H0V-2Z" fill={vfr ? '#8ec0e6' : '#92cfe9'} />
      <path
        d="M32 -2 57 16 42 36 17 46 39 16Z"
        fill={aero || street ? '#abc394' : vfr ? '#ccad73' : '#ecede1'}
      />
      <path
        d="M11 2 67 33M25 41 60 -3M17 12 22 24 60 24"
        fill="none"
        stroke={street || aero ? 'white' : vfr ? '#817159' : '#555d67'}
        strokeWidth={street ? 2.5 : 1.4}
      />
      {!street && (
        <g
          stroke={aero ? '#2760a2' : high ? '#4a4971' : vfr ? '#a33272' : '#439681'}
          fill="none"
          strokeWidth="1.8"
        >
          <circle cx="30" cy="20" r="14" />
          <circle cx="30" cy="20" r="8" strokeDasharray="4 2" />
          <path d="M30 5V19L45 20M44 0 31 20 52 37" />
          <circle cx="30" cy="20" fill="white" r="3.3" />
        </g>
      )}
    </svg>
  )
}
function LineOption({
  m,
  k,
  title,
  swatch,
  note,
}: {
  m: Model
  k: OverlayKey
  title: string
  swatch?: string
  note?: string
}) {
  return (
    <button
      className="option-row"
      role="switch"
      aria-label={title}
      aria-checked={m.layers[k]}
      onClick={() => m.layer(k)}
    >
      {swatch && (
        <span className="symbol">
          <Swatch k={swatch} />
        </span>
      )}
      <span className="grow">
        {title}
        {note && <small>{note}</small>}
      </span>
      <span className={'switch' + (m.layers[k] ? ' checked' : '')}>
        <i />
      </span>
    </button>
  )
}
type OverlayProps = {
  kind: NonNullable<Overlay>
  m: Model
  changeLayers: (l: Filters, density?: Density) => void
  chooseChart: (c: Chart) => void
  changePrefs: (v: Prefs) => void
  level: number | null
  changeLevel: (n: number | null) => void
  clearLocation: () => void
  gps: PositionSample | null
  sample: () => void
  locating: boolean
  locationError: string
}
function LayersBody({ m, changeLayers, level, changeLevel, changePrefs }: OverlayProps) {
  const [section, tab] = useState('Airspace')
  const { prefs } = m
  const [preset, title] = useState('')
  const [confirm, ask] = useState(false)
  function usePlanAltitude() {
    const next = altitudeChoice(m.route.alt)
    ask(next.confirm)
    if (!next.confirm) changeLevel(next.level)
  }
  const reset = () => {
    ask(false)
    changeLayers(keepAdvisories(m.layers, layerDefaults(m.chart)), 'Standard')
    changeLevel(null)
  }
  return (
    <>
      <Tabs options={['Airspace', 'Aviation', 'Weather', 'Base']} value={section} set={tab} />
      <div className="scroll-pane aside-body">
        <LayerDetails m={m} />
        {section === 'Airspace' && (
          <>
            <div className="options-intro">
              <b>Airspace boundaries</b>
              <button
                className="inline-link"
                onClick={() => {
                  const enable = !classKeys.every(([k]) => m.layers[k])
                  const copy = { ...m.layers }
                  classKeys.forEach(([k]) => (copy[k] = enable))
                  changeLayers(copy)
                }}
              >
                {classKeys.every(([k]) => m.layers[k]) ? 'Hide all' : 'Show all'}
              </button>
            </div>
            {classKeys.map(([k, n, sw]) => (
              <LineOption
                m={m}
                key={k}
                k={k}
                title={
                  k === 'e'
                    ? 'Class E surface & extensions'
                    : k === 'tfr'
                      ? 'TFRs · published areas'
                      : k === 'transition'
                        ? 'Class E transition & en route'
                        : k === 'sua'
                          ? 'Special use airspace'
                          : n
                }
                swatch={sw}
              />
            ))}
            {pages && <div className="option-row"><span>TFRs · Unchecked</span><External href={tfrLink}>FAA TFR map</External></div>}
            <LineOption
              m={m}
              k="altitude"
              title="Airspace labels"
              note={
                m.chart === 'sectional' || m.chart === 'terminal'
                  ? 'Adds Class B, C and D limits at wide scales, even with boundaries off'
                  : 'Shelf limits in hundreds of feet'
              }
            />
            <div className="range-row">
              <div>
                Airspace opacity <b>{Math.round(prefs.opac * 100)}%</b>
              </div>
              <input
                type="range"
                min="25"
                max="100"
                step="5"
                value={Math.round(prefs.opac * 100)}
                aria-label="Airspace opacity"
                onChange={(e) => changePrefs({ ...prefs, opac: +e.target.value / 100 })}
              />
            </div>
            <div className="option-row">
              <span className="grow">Filter by altitude</span>
              <Switch
                label="Filter by altitude"
                checked={level != null}
                toggle={() => {
                  if (level == null) usePlanAltitude()
                  else {
                    ask(false)
                    changeLevel(null)
                  }
                }}
              />
            </div>
            {confirm && (
              <div className="study-item" role="alert">
                <p className="warn-inline">
                  Plan note {number(m.route.alt)} ft exceeds the 18,000 ft display limit. The plan stays
                  unchanged.
                </p>
                <div className="row-actions">
                  <button
                    className="secondary"
                    onClick={() => {
                      changeLevel(filterMax)
                      ask(false)
                    }}
                  >
                    Filter at 18,000 ft
                  </button>
                  <button className="secondary" onClick={() => ask(false)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
            {level != null && (
              <div className="range-row">
                <div>
                  MSL <b>{number(level)} ft</b> · Plan note {number(m.route.alt)} ft
                </div>
                <input
                  type="range"
                  aria-label="Filter altitude in feet"
                  min={0}
                  max={filterMax}
                  step={1}
                  value={level}
                  onChange={(e) => changeLevel(+e.currentTarget.value)}
                />
                <p className="subtle">
                  Unknown and AGL limits are not compared to MSL. Flight levels are approximated. Tap the map
                  for the full stack. The filter is independent of the plan altitude.
                </p>
                <button className="inline-link" onClick={usePlanAltitude}>
                  Copy plan altitude
                </button>
              </div>
            )}
            <p className="subtle">
              Boundaries thin out at smaller scales. Restrictions and active hours must be verified separately.
            </p>
          </>
        )}
        {section === 'Aviation' && (
          <>
            <label className="pair-label">
              Symbol density
              <select
                aria-label="Symbol density"
                value={prefs.density || 'Standard'}
                onChange={(e) => changePrefs({ ...prefs, density: e.target.value as Density })}
              >
                {densityOptions.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </label>
            <p className="subtle">
              Changes spacing for airports, navaids and fixes. Printed chart symbols stay as published.
            </p>
            <LineOption m={m} k="points" title="User waypoints" note="Amber diamonds · personal markers" />
            <LineOption m={m} k="airports" title="Airports" swatch="tower" />
            <LineOption
              m={m}
              k="private"
              title="Private facilities"
              note="At closer zoom levels"
              swatch="private"
            />
            <LineOption m={m} k="heli" title="Heliports" />
            <LineOption m={m} k="water" title="Seaplane bases" />
            <LineOption m={m} k="labels" title="Airport & navaid IDs" />
            <LineOption m={m} k="nav" title="Navaids" note="VOR, TACAN, NDB and DME" swatch="nav" />
            <LineOption
              m={m}
              k="fixes"
              title="Fixes & waypoints"
              note="Zoom in for approach fixes"
              swatch="fix"
            />
            <LineOption m={m} k="flags" title="VFR checkpoints & waypoints" swatch="flags" note="Charted flags and standalone FAA VP fixes" />
            <LineOption m={m} k="activities" title="Flight activity" swatch="activities" note="Chart symbols · zoom 8 and closer" />
            <LineOption m={m} k="obstacles" title="Obstacles · ft MSL" swatch="obstacles" note={'FAA DOF · '+mapSource.dof.date+' · zoom 9.5+'} />
            <LineOption m={m} k="places" title="Geographic names" swatch="places" note="USGS GNIS · zoom 9.5 and closer" />
            {(m.layers.places||m.layers.obstacles)&&<p className="subtle">Separate reference datasets. Symbols are spaced to fit the map and may differ from the chart. Zoom in or inspect a point to see nearby records.</p>}
            <LineOption m={m} k="lowways" title="Low airways" note="V and T routes" swatch="low" />
            <LineOption m={m} k="highways" title="High airways" note="J and Q routes" swatch="high" />
            <AirwayCoverage m={m} />
            <LineOption
              m={m}
              k="fuel"
              title="Local fuel prices"
              note="Latest unexpired retail quote per field"
            />
            {m.layers.fuel && (
              <>
                <label className="pair-label">
                  Fuel grade
                  <select
                    value={prefs.grade || '100LL'}
                    onChange={(e) => changePrefs({ ...prefs, grade: e.target.value as FuelGrade })}
                  >
                    {fuelGrades.map((g) => (
                      <option key={g}>{g}</option>
                    ))}
                  </select>
                </label>
                <p className="subtle">
                  {m.prices.size} local retail {m.prices.size === 1 ? 'quote' : 'quotes'}. Add entries from an
                  airport’s Field tab. Check time, units and taxes there.
                </p>
              </>
            )}
            <p className="subtle">
              Selected and planned points remain visible. Flight categories use reporting stations only. Zoom in
              to reveal smaller sites and routes.
            </p>
          </>
        )}
        {section === 'Weather' && <WeatherOptions m={m} />}
        {section === 'Base' && (
          <>
            <h3>Layer presets</h3>
            <p className="muted">
              Save these layers and symbol density. Applying a preset or resetting keeps enabled TFRs, SIGMETs,
              G-AIRMETs and PIREPs.
            </p>
            <div className="row-actions">
              <input
                className="field"
                aria-label="Layer preset name"
                placeholder="Preset name"
                maxLength={40}
                value={preset}
                onChange={(e) => title(e.target.value)}
              />
              <button
                className="secondary"
                disabled={
                  !preset.trim() ||
                  ((prefs.presets?.length || 0) >= 20 && !prefs.presets?.some((p) => p.name === preset.trim()))
                }
                onClick={() => {
                  changePrefs({
                    ...prefs,
                    presets: [
                      { name: preset.trim(), layers: m.layers, density: prefs.density || 'Standard' },
                      ...(prefs.presets || []).filter((x) => x.name !== preset.trim()),
                    ],
                  })
                  title('')
                }}
              >
                {prefs.presets?.some((p) => p.name === preset.trim()) ? 'Update preset' : 'Save preset'}
              </button>
            </div>
            {prefs.presets?.map((p) => (
              <div key={p.name} className="row-actions">
                <button
                  className="secondary"
                  onClick={() =>
                    changeLayers(
                      keepAdvisories(m.layers, { ...layerDefaults(m.chart), ...p.layers }),
                      p.density || 'Standard',
                    )
                  }
                >
                  {p.name}
                </button>
                <button
                  className="inline-link"
                  onClick={() => changePrefs({ ...prefs, presets: prefs.presets?.filter((v) => v !== p) })}
                >
                  Remove
                </button>
              </div>
            ))}
            <LineOption m={m} k="terrain" title="Shaded relief" />
            <LineOption m={m} k="roads" title="Roads & railways" />
            <LineOption m={m} k="city" title="Cities & place names" />
            <LineOption m={m} k="grid" title="Latitude / longitude grid" />
            <p className="muted">
              Base settings control the digital map. Printed chart details remain part of the FAA imagery.
            </p>
          </>
        )}
      </div>
      <div className="overlay-bottom">
        <button className="inline-link" onClick={reset}>
          <RotateCcw size={15} />
          Reset layers
        </button>
        <button className="secondary" onClick={() => m.open('legend')}>
          <BookOpenText size={16} />
          Legend
        </button>
      </div>
    </>
  )
}
export function WeatherOptions({ m }: { m: Model }) {
  return (
    <>
      <LineOption m={m} k="wx" title="Flight categories" note="METAR station colors" />
      <LineOption m={m} k="wind" title="Surface wind" note="Reported direction and speed" />
      <LineOption
        m={m}
        k="temperature"
        title="Temperature"
        note={'Station T · °' + (m.prefs.fahrenheit ? 'F' : 'C') + ' · METAR'}
      />
      <LineOption
        m={m}
        k="spread"
        title="Dew point spread"
        note={'T minus dew point · Δ' + (m.prefs.fahrenheit ? '°F' : '°C')}
      />
      <LineOption m={m} k="radar" title="NEXRAD base radar" note="NOAA MRMS · 1 h loop" />
      <LineOption m={m} k="composite" title="Composite radar" note="NOAA MRMS · 1 h loop" />
      {m.layers.radar && m.layers.composite && (
        <p className="warn-inline">Both radars use the same palette. Hide one for an unambiguous view.</p>
      )}
      <LineOption m={m} k="satellite" title="GOES infrared" note="Band 14 · NOAA nowCOAST" />
      <LineOption m={m} k="lightning" title="Lightning density" note="15-minute grid · NOAA OPC" />
      <LineOption m={m} k="tracks" title="Storm history" note="ProbSevere objects · past positions" />
      {m.layers.tracks && <StormSummary m={m} />}
      {timedLayers.some((k) => m.layers[k]) && (
        <p className="subtle">Each layer has its own UTC time. Frame times may differ.</p>
      )}
      <LineOption m={m} k="pirep" title="PIREPs" note="Pilot reports · past 2 hours" />
      <LineOption m={m} k="airmet" title="G-AIRMETs" note="CONUS forecast · filter in Weather" />
      <LineOption m={m} k="sigmet" title="SIGMETs" note="Available advisory polygons" />
      <p className="subtle">
        Reports may be delayed or missing. Gray or uncovered areas do not indicate clear conditions.
      </p>
    </>
  )
}
function Legend({ m }: { m: Model }) {
  const [tab, set] = useState(
    m.layers.wx ||
      m.layers.wind ||
      m.layers.spread ||
      m.layers.temperature ||
      timedLayers.some((k) => m.layers[k])
      ? 'Weather'
      : 'Airspace',
  )
  function line(k: string, title: string, note: string) {
    return (
      <div className="legend-line" key={k}>
        <span>
          <Swatch k={k} />
        </span>
        <div className="grow">
          <b>{title}</b>
          <p>{note}</p>
        </div>
      </div>
    )
  }
  return (
    <>
      <Tabs options={['Airspace', 'Symbols', 'Weather']} value={tab} set={set} />
      <div className="scroll-pane aside-body legend">
        <button className="open-user-guide" onClick={()=>m.original({guide:tab==='Weather'?26:tab==='Airspace'?27:23})}>
          <b>FAA VFR chart legend</b><span>Search original symbols & terms</span>
          <span aria-hidden="true">›</span>
        </button>
        {tab === 'Airspace' && (
          <>
            <div className="shelf-sample">
              <div>
                100
                <hr />
                40
              </div>
              <p>
                <b>Reading a shelf</b>
                <br />
                Top 10,000 ft MSL
                <br />
                Base 4,000 ft MSL
              </p>
            </div>
            {line('b', 'Class B · Bravo', 'Solid blue. Tap each shelf for vertical limits.')}
            {line(
              'c',
              'Class C · Charlie',
              'Solid magenta. The inner and outer areas can have different floors.',
            )}
            {line(
              'd',
              'Class D · Delta',
              'Dashed blue. A boxed number gives the ceiling in hundreds of feet MSL. A minus sign excludes that altitude.',
            )}
            {line('e', 'Class E · Echo', 'Dashed magenta for surface areas and extensions.')}
            {line(
              'transition',
              'Class E transition & en route',
              'Wide magenta or blue edges. Check individual floors, including 700 and 1,200 ft AGL.',
            )}
            {line(
              'sua',
              'Special use airspace',
              'Blue patterned lines for restricted, prohibited and warning areas. Magenta for military operations and alert areas.',
            )}
            {line(
              'tfr',
              'Temporary flight restriction',
              pages?'Unchecked on this web map. Review the FAA TFR list and map separately.':'Published areas can include future events. The FAA list may include notices without polygons.',
            )}
            <p className="muted">
              SFC is the surface. MSL is mean sea level. AGL is height above ground. Class A and G are not
              drawn. Unshaded areas do not establish airspace class.
            </p>
          </>
        )}
        {tab === 'Symbols' && (
          <>
            {line('tower', 'Towered airport', 'Blue airport icon. Tower hours may vary.')}
            {line('public', 'Non-towered airport', 'Magenta icon. Runway strokes indicate approximate axes.')}
            {line('private', 'Other facilities', 'R for private, H for heliport, S for seaplane base.')}
            {line(
              'nav',
              'Navigation aid',
              'Hexagon for radio navigation facilities. Select for type and frequency.',
            )}
            {line('fix', 'Fix or waypoint', 'Triangle for an indexed navigation point.')}
            {line('flags','Visual checkpoint','Select the printed name, flag or pole. A flag can be offset from a published waypoint.')}
            {line('waypoint','VFR waypoint','Four-point star for an FAA VP identifier. A checkpoint and a published fix may share one flag.')}
            {line('activities','Flight activity overlay','A aerobatics · G glider · H hang glider · U ultralight · UA unmanned aircraft · J parachuting · L launch site · S sporting event site. Check actual activity separately.')}
            {line('obstacles','Obstacle overlay · FAA DOF','Height above mean sea level in feet. Select for AGL, verification status and the record date. Snapshot only.')}
            {line('places','Geographic names · USGS GNIS','Green squares mark named locations. Blue squares identify water features. The layer includes places absent from the FAA print.')}
            {line('low', 'Low airway', 'V or T route segments. Tap an airway ID for details.')}
            {line('high', 'High airway', 'J or Q route segments. Coverage is partial.')}
            {line('route', 'Flight plan', 'Solid magenta line joins planned waypoints along a great circle.')}
            {line('ruler', 'Measurement', 'Dashed line with nautical miles and initial true bearing.')}
          </>
        )}
        {tab === 'Weather' && (
          <>
            <p className="muted">
              The more restrictive ceiling or visibility determines the flight category. Ceilings are ft AGL and
              visibility is in statute miles.
            </p>
            {line('VFR', 'VFR', 'Above 3,000 ft and over 5 SM.')}
            {line('MVFR', 'Marginal VFR', '1,000–3,000 ft or 3–5 SM.')}
            {line('IFR', 'IFR', '500 to below 1,000 ft or 1 to below 3 SM.')}
            {line('LIFR', 'Low IFR', 'Below 500 ft or less than 1 SM.')}
            <h4>Surface wind</h4>
            <p className="muted">
              The shaft points toward the source. Half barb 5 kt, full barb 10 kt, pennant 50 kt. Calm and
              variable winds have no shaft.
            </p>
            <ImageryLegend layers={m.layers} />
            {line(
              'airmet',
              'G-AIRMET',
              'Purple dash-dot lines. The selected forecast hour applies to this product.',
            )}
            {line('sigmet', 'SIGMET', 'Orange dashed boundary. Select inside for the original advisory.')}
            <h4>PIREP</h4>
            <p className="muted">
              Purple P for a pilot report, red U for an urgent report. Tap for the original text.
            </p>
            <External href="https://aviationweather.gov/gfa/help/">AWC weather guide</External>
          </>
        )}
        <div className="callout">
          Symbols here apply to Skyfoil overlays. For the printed charts, see the{' '}
          <External href={chartGuide}>FAA chart guide</External>.
        </div>
      </div>
    </>
  )
}

const Practice = lazy(() => import('./Practice'))
function Help({ m }: { m: Model }) {
  const [tab, set] = useState('Using the map')
  const labels: Record<Product, string> = {
    metar: 'METAR',
    taf: 'TAF',
    pirep: 'Pilot reports',
    sigmet: 'SIGMETs',
    airmet: 'G-AIRMETs',
    radar: 'Base radar',
    composite: 'Composite radar',
    lightning: 'Lightning density',
    satellite: 'GOES IR',
    tracks: 'MRMS tracks',
    tfr: 'TFR boundaries',
    notices: 'TFR notices',
  }
  return (
    <>
      <Tabs options={['Using the map', 'Practice', 'Data sources']} value={tab} set={set} />
      <div className="scroll-pane aside-body help">
        <div className="advisory">
          <b>For study only</b>
          <p>
            Do not use for navigation, dispatch or a preflight briefing. Verify current charts, weather, NOTAMs
            and restrictions with official sources.
          </p>
        </div>
        {tab === 'Practice' ? (
          <Suspense fallback={<p>Opening practice…</p>}>
            <Practice m={m} finish={() => m.open(null)} />
          </Suspense>
        ) : tab === 'Using the map' ? (
          <>
            <button className="secondary" onClick={() => set('Practice')}>
              Try the five-step practice route
            </button>
            <h3>Explore</h3>
            <p>
              Drag to pan. Pinch, scroll or use the zoom buttons. US 48 fits the contiguous United States.
              Search by city, airport ID, navaid, fix, special use airspace or visual checkpoint. Add a state
              to narrow common names. Tap a flag or its printed name to see the source chart and position.
            </p>
            <h3>Inspect the airspace</h3>
            <p>
              Tap a map location to see the vertical limits of indexed airspace, even when layers are hidden.
              Select a boundary in the list to highlight it. Review the published limits, schedule and changes.
              A reservation alone cannot establish current activity.
            </p>
            <h3>Build a flight plan</h3>
            <p>
              In FPL, enter KPAO KHAF KMRY. If an ID matches several places, compare the names, states and
              distances first. Use Insert at, select a leg or drag it on the map to add a point. Add to route
              adds one point. Turn on Add points on map for repeated taps.
            </p>
            <p>
              Select a result, then check its name and preview before confirming. Drag a free point to move it
              or use the pencil beside its row. On a touch screen, hold the point before dragging. Escape
              cancels a preview. Fit route exposes the map. Use Edit to return to the list.
            </p>
            <p>
              Enter coordinates together, for example 37.5, -122.25 or 3730N12215W. Separate airport IDs that
              resemble a coordinate pair with DCT. Try MZB V25 JARRD to review a published airway segment.
            </p>
            <h3>Review a trip</h3>
            <p>
              Choose Aircraft for estimates or Navlog for leg times, fuel and UTC arrival. Use Flights to create
              a study draft with an alternate. Review source times and coverage before saving a summary. No
              flight is filed.
            </p>
            <p>
              Open Profile to compare an altitude with the terrain grid. Use the graph or arrow keys to move
              along the route. Check missing spans, airspace limits and the separate obstacle search. These
              comparisons cannot establish clearance.
            </p>
            <p>
              On Navlog, review climb and descent events and export Phase CSV. Compare a draft with the active
              plan to copy selected changes. Review the new times and refresh weather and notices.
            </p>
            <h3>Keep your work</h3>
            <p>
              Saved → Library → Backup &amp; import exports this browser’s records to JSON. GPX only carries
              ordered positions. Keep original PDF files separately. Check Status for storage problems, data
              dates and offline copies.
            </p>
            <h3>Read a VFR chart</h3>
            <p>
              Select VFR Sectional in Map type. Choose US 48 to see the printed charts across the country. Turn
              Labels on for airport IDs and airspace limits or off for the original print. Choose Lens, then tap
              the map to read fine detail without changing zoom. Press Esc to close. VFR Terminal shows the
              sectional when zoomed out and switches back at city scale.
            </p>
            <h3>Find a chart</h3>
            <p>
              Open Plates to search by airport, procedure or runway. Use Route to view terminal charts for the
              airports on your plan. Read in Skyfoil or use the external link for the FAA original. Pin plates
              to the binder for quick access. Only individually checked plan views offer a map overlay.
            </p>
            <h3>Keyboard controls</h3>
            <p>
              Open Map settings and choose Focus map crosshair. Use arrows to pan, + and − to zoom, Enter to
              inspect or measure, and Esc to return. Use arrows and Enter to choose search results.
            </p>
            <p>
              {m.prefs.shortcuts === 'off'
                ? 'Global shortcuts are off. You can enable them in Map settings.'
                : m.prefs.shortcuts === 'alt'
                  ? 'Hold Alt (Option on Mac) with the listed key. Esc works on its own.'
                  : 'Map shortcuts use single keys. Change or disable them in Map settings.'}
            </p>
            <dl className="values">
              {Object.entries({
                '/': 'Search',
                U: 'US 48',
                M: 'Measure',
                L: 'Map layers',
                F: 'Flight plan',
                P: 'Plates',
                Z: 'Chart lens',
                '+ / −': 'Zoom',
                Esc: 'Close or exit mode',
                '?': 'Help',
              })
                .filter(([k]) => keyLabel(m.prefs.shortcuts, k))
                .map(([k, v]) => (
                  <Item label={v} key={k}>
                    <kbd>{keyLabel(m.prefs.shortcuts, k)}</kbd>
                  </Item>
                ))}
            </dl>
            <button className="inline-link" onClick={() => set('Data sources')}>
              Check data dates and sources
            </button>
          </>
        ) : (
          <>
            <h3>FAA aeronautical data</h3>
            <p>
              NASR and d-TPP cycle {cycle.plateCycle}, effective {cycle.effective} until {cycle.next} at 09:01
              UTC. {m.now >= cycleEnd ? 'This snapshot has expired.' : ''}
            </p>
            <p>
              {number(cycle.airports)} airports and {number(cycle.facilities - cycle.airports)} other
              facilities. The special use export was last modified {cycle.suaUpdated}. Records are snapshots.
              Boundaries are simplified.
            </p>
            <div className="links">
              <External href="https://www.faa.gov/air_traffic/flight_info/aeronav/aero_data/NASR_Subscription/">
                FAA NASR subscription
              </External>
              <External href="https://adds-faa.opendata.arcgis.com/datasets/dd0d1b726e504137ab3c41b21835d05b_0">
                Special use airspace
              </External>
              <External href="https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/dtpp/">
                Terminal procedures
              </External>
              <External href={chartGuide}>FAA chart user’s guide</External>
              <External href={notams}>FAA NOTAM search</External>
              <External href={tfrLink}>FAA TFR list</External>
            </div>
            <h3>Weather & notices</h3>
            <p>
              Last successful retrievals in UTC. Observation and forecast times differ. Refreshes run about
              every five minutes for core feeds while the map is open. {pages?'NOAA service coverage varies. Opening a US airport checks its station code with NWS. Live TFRs, NOTAMs, SUA reservations and D-ATIS require separate checks.':'Requests for NOTAMs, SUA reservations, D-ATIS and obstacles are separate.'} Check each source and time window.
            </p>
            <dl className="values">
              {(Object.keys(labels) as Product[]).map((k) => {
                const item = m.status[k]
                return (
                  <Item label={labels[k]} key={k}>
                    {localFeed(k)?'Check FAA':!item && optionalFeeds.some((f) => f === k)
                      ? 'On request'
                      : item?.error
                        ? 'Update failed'
                        : item?.time
                          ? zTime(item.time, true)
                          : 'Loading…'}
                  </Item>
                )
              })}
            </dl>
            <div className="links">
              <button className="inline-link" onClick={() => m.refresh()}>
                <RefreshCw size={15} />
                Refresh feeds
              </button>
              <External href="https://aviationweather.gov/">NOAA Aviation Weather Center</External>
              <External href="https://radar.weather.gov/">NWS radar</External>
              <External href="https://sua.faa.gov/">FAA special use airspace</External>
              <External href="https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/dailydof/">
                FAA Daily Digital Obstacle File
              </External>
              <External href="https://atisrelay.com/">Data: ATIS Relay</External>
            </div>
            <h3>Map sources</h3>
            <p>
              Wide views use a mosaic of 37 FAA VFR sectionals, effective {sectional.effective} until{' '}
              {sectional.next} at 09:01 UTC.
              {m.now && !sectionalInDate(m.now) ? ' This mosaic is out of date.' : ''} The outer crop follows US
              Census boundaries with a coastal margin. Online FAA detail and Lens imagery have independent,
              unverified dates.
            </p>
            <p>Digital terrain is shaded for context. Colors do not indicate obstacle clearance.</p>
            <div className="links">
              <External href="https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/vfr/">
                FAA VFR raster charts
              </External>
              <External href="https://www.census.gov/geographies/mapping-files/2025/geo/carto-boundary-file.html">
                US Census cartographic boundaries
              </External>
              <External href="https://openfreemap.org/">OpenFreeMap</External>
              <External href="https://openmaptiles.org/">© OpenMapTiles</External>
              <External href="https://www.openstreetmap.org/copyright">
                © OpenStreetMap contributors · ODbL
              </External>
              <External href="https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer">
                USGS The National Map · aerial imagery
              </External>
              <External href="https://mapterhorn.com/attribution">Mapterhorn elevation sources</External>
              <External href="https://leafletjs.com/">Leaflet</External>
            </div>
          </>
        )}
      </div>
    </>
  )
}
export function PanelOverlay(props: OverlayProps) {
  const { kind, m, chooseChart, changePrefs, clearLocation, gps } = props
  const title = {
    layers: 'Layers',
    chart: 'Map type',
    legend: 'Map legend',
    settings: 'Settings',
    status: 'Data status',
    help: 'Skyfoil guide',
  }[kind]
  const notes: Record<Chart, string> = {
    aero: 'Airspace over shaded terrain',
    sectional: 'FAA printed charts · US 48 to local',
    terminal: 'FAA terminal areas · local coverage',
    low: 'FAA low-altitude en route chart',
    high: 'FAA high-altitude en route chart',
    aerial: 'USGS / USDA · Jun 2024 refresh',
    street: 'Roads, towns and airports',
  }
  return (
    <aside className={'surface overlay ' + kind} aria-label={title}>
      <PanelHead title={title} close={() => m.open(null)} />
      {kind === 'status' ? (
        <StatusTools m={m} />
      ) : kind === 'layers' ? (
        <LayersBody {...props} />
      ) : kind === 'legend' ? (
        <Legend m={m} />
      ) : kind === 'help' ? (
        <Help m={m} />
      ) : kind === 'chart' ? (
        <div className="scroll-pane chart-choices">
          {m.view && (
            <p className="muted">
              Showing {charts[chartState(m.chart, m.view.zoom, m.health, m.now).shown].name} ·{' '}
              {chartState(m.chart, m.view.zoom, m.health, m.now).edition}
            </p>
          )}
          {(Object.keys(charts) as Chart[]).map((k) => (
            <button
              key={k}
              className={m.chart === k ? 'current' : ''}
              aria-pressed={m.chart === k}
              onClick={() => chooseChart(k)}
            >
              <MapThumb chart={k} />
              <span className="grow">
                <b>{charts[k].name}</b>
                <small>{notes[k]}</small>
              </span>
              {m.chart === k && <Check size={19} />}
            </button>
          ))}
          <p className="subtle">
            VFR Sectional stays visible at US 48. Choose Labels for airport IDs and shelf limits. Use Lens to
            read a point in detail. Online chart dates are unverified.
          </p>
          <External href="https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/vfr/">
            FAA VFR chart editions
          </External>
          <External href="https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/ifr/">
            FAA IFR chart editions
          </External>
          <External href={chartGuide}>FAA chart user’s guide</External>
        </div>
      ) : (
        <div className="scroll-pane aside-body">
          <button className="secondary" onClick={m.focusMap}>
            Focus map crosshair
          </button>
          <p className="muted">
            Use arrow keys to pan and Enter to inspect, add or measure at the center. Escape cancels the current
            tool.
          </p>
          <ViewLink m={m} level={props.level} />
          <label className="pair-label">
            Shortcuts
            <select
              aria-label="Map shortcuts"
              value={m.prefs.shortcuts || 'letters'}
              onChange={(e) => changePrefs({ ...m.prefs, shortcuts: e.target.value as Prefs['shortcuts'] })}
            >
              <option value="letters">Single keys</option>
              <option value="alt">Alt / Option + key</option>
              <option value="off">Off</option>
            </select>
          </label>
          <div className="option-row">
            <span className="grow">Low-light controls</span>
            <Switch
              label="Low-light controls"
              checked={!!m.prefs.lowLight}
              toggle={() => changePrefs({ ...m.prefs, lowLight: !m.prefs.lowLight })}
            />
          </div>
          <div className="option-row">
            <span className="grow">Temperature in °F</span>
            <Switch
              label="Fahrenheit"
              checked={m.prefs.fahrenheit}
              toggle={() => changePrefs({ ...m.prefs, fahrenheit: !m.prefs.fahrenheit })}
            />
          </div>
          <div className="option-row">
            <span className="grow">Coordinates in degrees, minutes & seconds</span>
            <Switch
              label="DMS coordinates"
              checked={m.prefs.dms}
              toggle={() => changePrefs({ ...m.prefs, dms: !m.prefs.dms })}
            />
          </div>
          <div className="option-row">
            <span className="grow">Metric display</span>
            <Switch
              label="Metric display"
              checked={!!m.prefs.metric}
              toggle={() => changePrefs({ ...m.prefs, metric: !m.prefs.metric })}
            />
          </div>
          <div className="option-row">
            <span className="grow">Also show device time</span>
            <Switch
              label="Device time"
              checked={!!m.prefs.deviceTime}
              toggle={() => changePrefs({ ...m.prefs, deviceTime: !m.prefs.deviceTime })}
            />
          </div>
          <p className="muted">
            Applies to the navlog, airport details and selected readouts. Plan inputs, chart markings, raw
            reports and GPX keep their original units. Device time is the time zone of this browser.
          </p>
          <div className="range-row">
            <div>
              Airspace opacity<b>{Math.round(m.prefs.opac * 100)}%</b>
            </div>
            <input
              type="range"
              aria-label="Airspace opacity"
              min={25}
              max={100}
              step={5}
              value={Math.round(m.prefs.opac * 100)}
              onChange={(e) => changePrefs({ ...m.prefs, opac: +e.target.value / 100 })}
            />
          </div>
          <dl className="values">
            <Item label="Distance">{m.prefs.metric ? 'Kilometers in lists & scale' : 'Nautical miles'}</Item>
            <Item label="Altitude">{m.prefs.metric ? 'Feet + meters in details' : 'Feet'}</Item>
            <Item label="Bearings">True north</Item>
            <Item label="Time">
              UTC{m.prefs.deviceTime ? ' + ' + Intl.DateTimeFormat().resolvedOptions().timeZone : ''}
            </Item>
          </dl>
          <p className="muted">
            Your saved airports, routes and preferences stay in this browser. Device location is only requested
            when you use the location button. It is never tracked.
          </p>
          <div className="study-item">
            {gps && (
              <p>
                Last sample · {clockAt(gps.time)}
                <br />
                {accuracyText(gps)} · {gps.lat.toFixed(5)}, {gps.lon.toFixed(5)}
              </p>
            )}
            {props.locationError && (
              <p role="alert" className="warn-inline">
                {props.locationError}
                {gps ? ' Showing the previous sample.' : ''}
              </p>
            )}
            <div className="row-actions">
              <button className="secondary" onClick={props.sample} disabled={props.locating}>
                {props.locating ? 'Locating…' : gps ? 'Sample again' : 'Find my location'}
              </button>
              {(gps || props.locationError || props.locating) && (
                <button className="secondary" onClick={clearLocation}>
                  Clear location
                </button>
              )}
            </div>
          </div>
          <div className="links">
            <button className="inline-link" onClick={() => m.open('help')}>
              <CircleHelp size={16} />
              Help and data sources
            </button>
          </div>
        </div>
      )}
    </aside>
  )
}
