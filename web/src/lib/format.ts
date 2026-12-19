// French formatting helpers. All tolerate null/undefined/invalid input.

const dateFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })
const shortDateFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
const timeFmt = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })
const eurFmt = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2 })

function parse(iso: string | null | undefined): { d: Date; hasTime: boolean } | null {
  if (!iso) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(iso)
  if (!m) return null
  const d = new Date(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0)
  return Number.isNaN(d.getTime()) ? null : { d, hasTime: !!m[4] }
}

/** "mardi 1 déc. 2026" */
export function fmtDate(iso: string | null | undefined): string {
  const p = parse(iso)
  return p ? dateFmt.format(p.d) : iso || '—'
}

/** "1 déc. 2026" */
export function fmtShortDate(iso: string | null | undefined): string {
  const p = parse(iso)
  return p ? shortDateFmt.format(p.d) : iso || '—'
}

/** "mardi 1 déc. 2026 à 09:30" (time only if present) */
export function fmtDateTime(iso: string | null | undefined): string {
  const p = parse(iso)
  if (!p) return iso || '—'
  return p.hasTime ? `${dateFmt.format(p.d)} à ${timeFmt.format(p.d)}` : dateFmt.format(p.d)
}

/** "1 140,00 €" */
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
