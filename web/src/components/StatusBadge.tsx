import { cn } from '@/lib/utils'

const JOB_STYLES: Record<string, string> = {
  planifiee: 'bg-sky-100 text-sky-800',
  en_cours: 'bg-emerald-100 text-emerald-800',
  en_attente_piece: 'bg-orange-100 text-orange-800',
  terminee: 'bg-slate-800 text-white',
}
const JOB_LABELS: Record<string, string> = {
  planifiee: 'Scheduled',
  en_cours: 'In progress',
  en_attente_piece: 'Waiting for part',
  terminee: 'Job done',
}

export function JobStatusBadge({ status, label }: { status: string | null | undefined; label?: string | null }) {
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded px-1.5 text-[11px] font-medium',
        (status && JOB_STYLES[status]) || 'bg-slate-100 text-slate-700',
      )}
    >
      {label || (status && JOB_LABELS[status]) || status || '—'}
    </span>
  )
}

const INVOICE_STYLES: Record<string, string> = {
  paid: 'bg-emerald-100 text-emerald-800',
  unpaid: 'bg-amber-100 text-amber-800',
  overdue: 'bg-red-100 text-red-800',
}

export function InvoiceStatusBadge({ status }: { status: string | null | undefined }) {
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded px-1.5 text-[11px] font-medium',
        (status && INVOICE_STYLES[status]) || 'bg-slate-100 text-slate-700',
      )}
    >
      {status || '—'}
    </span>
  )
}

export function PriorityBadge({ priority }: { priority: string | null | undefined }) {
  if (!priority) return <span className="text-muted-foreground">—</span>
  const p = priority.toLowerCase()
  const urgent = /urgent|haute|high|p1|critique/.test(p)
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded px-1.5 text-[11px] font-medium',
        urgent ? 'bg-red-100 text-red-800' : 'bg-slate-100 text-slate-700',
      )}
    >
      {priority}
    </span>
  )
}
