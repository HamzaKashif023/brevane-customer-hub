import { cn } from '@/lib/utils'

const CHIP = 'inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium'

const JOB_STYLES: Record<string, string> = {
  planifiee: 'bg-sky-50 text-sky-700',
  en_cours: 'bg-emerald-50 text-emerald-700',
  en_attente_piece: 'bg-amber-50 text-amber-800',
  terminee: 'bg-slate-200 text-slate-800',
}
const JOB_LABELS: Record<string, string> = {
  planifiee: 'Scheduled',
  en_cours: 'In progress',
  en_attente_piece: 'Waiting for part',
  terminee: 'Job done',
}

export function JobStatusBadge({ status, label }: { status: string | null | undefined; label?: string | null }) {
  return (
    <span className={cn(CHIP, (status && JOB_STYLES[status]) || 'bg-slate-100 text-slate-700')}>
      {label || (status && JOB_LABELS[status]) || status || 'Unknown'}
    </span>
  )
}

const INVOICE_STYLES: Record<string, string> = {
  paid: 'bg-emerald-50 text-emerald-700',
  unpaid: 'bg-amber-50 text-amber-800',
  overdue: 'bg-red-50 text-red-700',
}

export function InvoiceStatusBadge({ status }: { status: string | null | undefined }) {
  return (
    <span className={cn(CHIP, 'capitalize', (status && INVOICE_STYLES[status]) || 'bg-slate-100 text-slate-700')}>
      {status || 'Unknown'}
    </span>
  )
}

export function PriorityBadge({ priority }: { priority: string | null | undefined }) {
  if (!priority) return <span className="text-xs text-slate-400">Not set</span>
  const p = priority.toLowerCase()
  const urgent = /urgent|haute|high|p1|critique/.test(p)
  return (
    <span className={cn(CHIP, urgent ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-700')}>
      {priority}
    </span>
  )
}
