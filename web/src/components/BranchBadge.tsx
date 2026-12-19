import { cn } from '@/lib/utils'
import { branchLabel } from '@/lib/format'

export function BranchBadge({ branch, className }: { branch: string | null | undefined; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center rounded px-1.5 text-[11px] font-semibold',
        branch === 'paris' && 'bg-indigo-100 text-indigo-800',
        branch === 'lyon' && 'bg-amber-100 text-amber-800',
        branch !== 'paris' && branch !== 'lyon' && 'bg-slate-100 text-slate-700',
        className,
      )}
    >
      {branchLabel(branch)}
    </span>
  )
}
