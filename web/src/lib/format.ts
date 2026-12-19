// English formatting helpers (en-GB). All tolerate null/undefined/invalid input.

const dateFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const shortDateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
const eurFmt = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2 })

function parse(iso: string | null | undefined): { d: Date; hasTime: boolean } | null {
  if (!iso) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(iso)
  if (!m) return null
  const d = new Date(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0)
  return Number.isNaN(d.getTime()) ? null : { d, hasTime: !!m[4] }
}

/** "Tue 1 Dec 2026" (en-GB inserts a comma after the weekday; removed) */
export function fmtDate(iso: string | null | undefined): string {
  const p = parse(iso)
  return p ? dateFmt.format(p.d).replace(',', '') : iso || '—'
}

/** "1 Dec 2026" */
export function fmtShortDate(iso: string | null | undefined): string {
  const p = parse(iso)
  return p ? shortDateFmt.format(p.d) : iso || '—'
}

/** "Tue 1 Dec 2026, 09:30" (time only if present) */
export function fmtDateTime(iso: string | null | undefined): string {
  const p = parse(iso)
  if (!p) return iso || '—'
  return p.hasTime ? `${fmtDate(iso)}, ${timeFmt.format(p.d)}` : fmtDate(iso)
}

/** "€1,140.00" */
export function fmtEur(n: number | null | undefined): string {
  return typeof n === 'number' && Number.isFinite(n) ? eurFmt.format(n) : '—'
}

/** "3 min 05 s" */
export function fmtDuration(seconds: number | null | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return '—'
  const s = Math.round(seconds)
  if (s < 60) return `${s} s`
  return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`
}

export function branchLabel(b: string | null | undefined): string {
  if (b === 'paris') return 'Paris'
  if (b === 'lyon') return 'Lyon'
  return b || '—'
}

/** Show only the file name of a source path: "finance/factures_lyon_ebp.csv" -> "factures_lyon_ebp.csv" */
export function sourceFile(src: string | null | undefined): string | null {
  if (!src) return null
  const parts = src.split(/[\\/]/)
  return parts[parts.length - 1] || src
}

// Raw French codes from the data, shown with English labels (the raw value stays in the data).
const CONTRACT_STATUS: Record<string, string> = {
  actif: 'active',
  'échu non renouvelé': 'expired, not renewed',
  résilié: 'cancelled',
}
const RENEWAL: Record<string, string> = { tacite: 'automatic', expresse: 'explicit' }
const JOB_TYPE: Record<string, string> = {
  depannage: 'repair',
  revisite: 'return visit',
  preventive: 'preventive visit',
}
export const contractStatusLabel = (s: string | null | undefined) => (s ? (CONTRACT_STATUS[s] ?? s) : '')
export const renewalLabel = (s: string | null | undefined) => (s ? (RENEWAL[s] ?? s) : '')
export const jobTypeLabel = (s: string | null | undefined) => (s ? (JOB_TYPE[s] ?? s) : '')

/** Minutes on site: 95 -> "1 h 35 min" */
export function fmtMinutes(minutes: number | null | undefined): string | null {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes)) return null
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`
}
