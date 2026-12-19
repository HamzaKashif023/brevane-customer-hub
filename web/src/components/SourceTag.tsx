import { DatabaseIcon } from 'lucide-react'
import { sourceFile } from '@/lib/format'

/** Subtle provenance tag: which dataset file a row came from. */
export function SourceTag({ source }: { source: string | null | undefined }) {
  const file = sourceFile(source)
  if (!file) return null
  return (
    <span
      title={`Source : ${source}`}
      className="inline-flex max-w-full items-center gap-1 truncate rounded border border-dashed border-slate-300 px-1 py-px font-mono text-[10px] leading-tight text-slate-500"
    >
      <DatabaseIcon className="size-2.5 shrink-0" />
      <span className="truncate">{file}</span>
    </span>
  )
}
