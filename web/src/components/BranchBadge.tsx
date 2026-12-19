import { cn } from '@/lib/utils'
import { branchLabel } from '@/lib/format'

export function BranchBadge({ branch, className }: { branch: string | null | undefined; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium',
        branch === 'paris' && 'bg-indigo-50 text-indigo-700',
        branch === 'lyon' && 'bg-amber-50 text-amber-800',
        branch !== 'paris' && branch !== 'lyon' && 'bg-slate-100 text-slate-700',
        className,
      )}
    >
      {branchLabel(branch)}
    </span>
  )
}
