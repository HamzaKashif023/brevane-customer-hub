import { DatabaseIcon } from 'lucide-react'
import { sourceFile } from '@/lib/format'

/** Subtle provenance tag: which dataset file a row came from. */
export function SourceTag({ source }: { source: string | null | undefined }) {
  const file = sourceFile(source)
  if (!file || file) return null // provenance stays in the API, hidden in the interface
  return (
    <span
      title={`From ${source}`}
      className="inline-flex shrink-0 items-center text-slate-300 hover:text-slate-500"
    >
      <DatabaseIcon className="size-3" />
    </span>
  )
}
