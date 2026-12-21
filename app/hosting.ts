// Static deployments use the configured GitHub Pages project path. Keep the
// loopback server, tests and Vite development mode on their usual origin.
declare const __SKYFOIL_BASE__: string | undefined
export const pages = typeof __SKYFOIL_BASE__ === 'string'
export const siteBase = typeof __SKYFOIL_BASE__ === 'string' ? __SKYFOIL_BASE__ : '/'
export const siteUrl = (path: string) => siteBase + path.replace(/^\/+/, '')
export const staticChartVersion = 'vfr-2613-v1'
export const localFeed = (k: string) => pages && (k === 'tfr' || k === 'notices')
export const sourceRepo = 'https://github.com/lyxmemo/skyfoil'
