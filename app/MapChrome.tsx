'use client'
import { localFeed } from './hosting'
import { ChevronRight, BookOpenText } from 'lucide-react'
import { type Model } from './model'
import { type OverlayKey } from './core'
import { catColors, type Category } from './weather'
export function HeaderLogo() {
  return (
    <svg className="wings" viewBox="0 0 46 40" aria-hidden="true">
      <path d="M1 17 44 1 24 39l-3.6-15.4L35 9 15.5 20.8 1 17Z" fill="#5cb7ff" />
      <path d="M1 17 44 1 15.5 20.8 1 17Z" fill="#fff" />
      <path d="m7 23.5 9 1.4-5 8-4-9.4Z" fill="#a7dbff" />
    </svg>
  )
}
export function CompassRose() {
  return (
    <svg viewBox="0 0 52 52" aria-hidden="true" width="100%" height="100%">
      <circle cx="26" cy="26" r="24" stroke="#cfd7df" fill="#fff" strokeWidth=".6" />
      {Array.from({ length: 24 }, (_, i) =>
        i === 0 || i === 1 || i === 23 ? null : (
          <path
            key={i}
            d={i % 6 ? 'M26 4.6v2' : 'M26 4v4'}
            stroke={i % 6 ? '#a9b5c4' : '#4d6279'}
            strokeWidth={i % 6 ? 1 : 1.5}
            transform={'rotate(' + i * 15 + ' 26 26)'}
          />
        ),
      )}
      <text
        x="26"
        y="13"
        textAnchor="middle"
        fontSize="11"
        fontFamily="Inter Variable, sans-serif"
        fontWeight="820"
        fill="#192f47"
      >
        N
      </text>
      <path d="m26 15-6.5 14 6.5-2 6.5 2Z" fill="#e04141" />
      <path d="m26 15v12l6.5 2Z" fill="#ac2437" />
      <path d="m26 42-6.5-13 6.5-2 6.5 2Z" fill="#a8b5c5" />
      <path d="M26 42V27l6.5 2Z" fill="#445672" />
    </svg>
  )
}
export function USShape() {
  return (
    <svg width="26" height="18" viewBox="0 0 100 57" aria-hidden="true" fill="currentColor">
      <path d="M15 36 9 32 4 24 2 4 6 7 6 3 51 2 60 5 56 8 63 6 70 9 64 9 62 11 63 18 67 10 70 11 71 19 83 11 90 11 93 6 96 12 91 14 90 17 92 18 82 22 83 25 82 27 81 25 80 24 81 26 82 30 73 38 74 52 69 42 62 40 59 43 61 43 60 44 51 42 47 46 47 50 40 42 37 44 32 38Z" />
    </svg>
  )
}
const allClasses: [OverlayKey, string, string][] = [
  ['b', 'Class B', 'b'],
  ['c', 'Class C', 'c'],
  ['d', 'Class D', 'd'],
  ['e', 'Class E', 'e'],
  ['transition', 'Class E transition', 'transition'],
  ['sua', 'Special use', 'sua'],
  ['tfr', 'TFR', 'tfr'],
]
export const classKeys = allClasses.filter(([k]) => !localFeed(k))
export const catKeys: Category[] = ['VFR', 'MVFR', 'IFR', 'LIFR']
export function Swatch({ k }: { k: string }) {
  if (catKeys.includes(k as Category))
    return <span className="category-dot" style={{ background: catColors[k as Category] }} />
  if (k === 'tower' || k === 'public' || k === 'private')
    return (
      <svg className="glyph" width="21" height="21" viewBox="0 0 24 24" aria-hidden="true">
        <circle
          cx="12"
          cy="12"
          r="10"
          fill={k === 'tower' ? '#1c579d' : k === 'public' ? '#a42b80' : '#fff'}
          stroke={k === 'tower' ? '#1c579d' : '#a42b80'}
          strokeWidth="1.5"
        />
        {k === 'private' ? (
          <text x="12" y="17" textAnchor="middle" fontWeight="750" fill="#a42b80">
            R
          </text>
        ) : (
          <path d={k === 'tower' ? 'M9 4 15 20M5 16 19 8' : 'M6 18 18 6'} stroke="#fff" strokeWidth="2.6" />
        )}
      </svg>
    )
  if (k === 'nav')
    return (
      <svg width="21" height="21" aria-hidden="true" viewBox="0 0 24 24">
        <path d="M2 12 7 3H17L22 12 17 21H7Z" fill="none" stroke="#225584" strokeWidth="2" />
        <circle cx="12" cy="12" r="2" fill="#225584" />
      </svg>
    )
  if (k === 'flags')
    return (
      <svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 22V2L20 7 4 12Z" stroke="#a1224b" strokeWidth="2" fill="#a1224b" />
      </svg>
    )
  if (k === 'waypoint')
    return (
      <svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 1 15 9 23 12 15 15 12 23 9 15 1 12 9 9Z" fill="#242d45" />
      </svg>
    )
  if (k === 'activities')
    return (
      <svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="1.5" y="3" width="21" height="18" stroke="#8a275c" strokeWidth="1.6" fill="#fff" />
        <text x="12" y="17" textAnchor="middle" fontSize="13" fontWeight="800" fill="#8a275c">
          G
        </text>
      </svg>
    )
  if (k === 'obstacles')
    return (
      <svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 19 12 3 20 19Z M2 20H22" stroke="#64380f" strokeWidth="1.7" fill="#64380f" />
      </svg>
    )
  if (k === 'places')
    return (
      <svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="8" y="8" width="8" height="8" fill="#15534a" />
      </svg>
    )
  if (k === 'fix')
    return (
      <svg width="21" height="21" aria-hidden="true" viewBox="0 0 24 24">
        <path d="m12 4 9 16H3Z" fill="none" stroke="#4f5869" strokeWidth="2" />
      </svg>
    )
  return <i className={'swatch sw-' + k} />
}
export function MapKey({ m, expanded }: { m: Model; expanded: boolean }) {
  const wx = m.layers.wx || m.layers.wind || m.layers.spread || m.layers.temperature
  const vfrLimits =
    (m.chart === 'sectional' || m.chart === 'terminal') && m.layers.altitude && (m.view?.zoom ?? 0) < 10.5
  const shown = wx
    ? catKeys.map((k) => [k, k])
    : classKeys
        .filter(([k]) => m.layers[k] || (vfrLimits && ['b', 'c', 'd'].includes(k)))
        .map(([k, n]) => [k, k === 'sua' ? 'SUA' : n])
        .slice(0, 5)
  return (
    <button
      className={'map-key surface' + (expanded ? ' on' : '')}
      aria-label="Open map legend"
      aria-expanded={expanded}
      onClick={() => m.open(expanded ? null : 'legend')}
    >
      <span className="key-title">
        <BookOpenText size={17} />
        Legend
      </span>
      {shown.length > 0 && (
        <span className="key-items">
          {shown.map(([k, n]) => (
            <span key={k}>
              <Swatch k={k} />
              {n}
            </span>
          ))}
        </span>
      )}
      <ChevronRight size={15} />
    </button>
  )
}
