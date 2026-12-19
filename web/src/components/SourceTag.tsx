import { DatabaseIcon } from 'lucide-react'
import { sourceFile } from '@/lib/format'

/** Subtle provenance tag: which dataset file a row came from. */
export function SourceTag({ source }: { source: string | null | undefined }) {
  const file = sourceFile(source)
  if (!file) return null
  return (
    <span
      title={`From ${source}`}
      className="inline-flex max-w-full items-center gap-1 truncate rounded-full bg-slate-50 px-2 py-0.5 text-[11px] leading-tight text-slate-500 ring-1 ring-slate-200 ring-inset"
    >
      <DatabaseIcon className="size-2.5 shrink-0" />
      <span className="truncate">{file}</span>
    </span>
  )
}
