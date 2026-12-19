import { useEffect, useState } from 'react'
import { SearchIcon, WrenchIcon } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { BranchBadge } from '@/components/BranchBadge'
import { Empty, ErrorBox } from '@/components/Section'
import { api, type CustomerSearchResult } from '@/lib/api'
import { cn } from '@/lib/utils'

export function CustomerSearch({
  selectedId,
  onSelect,
}: {
  selectedId: string | null
  onSelect: (id: string) => void
}) {
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  const [data, setData] = useState<CustomerSearchResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 300)
    return () => clearTimeout(t)
  }, [q])

  useEffect(() => {
    if (debounced.length < 2) {
      setData(null)
      setError(null)
      setLoading(false)
      return
    }
    const ctrl = new AbortController()
    setLoading(true)
    setError(null)
    api
      .searchCustomers(debounced, 20, ctrl.signal)
      .then((r) => setData(r))
      .catch((e) => {
        if (ctrl.signal.aborted) return
        setData(null)
        setError(e instanceof Error ? e.message : String(e))
      })
      .finally(() => !ctrl.signal.aborted && setLoading(false))
    return () => ctrl.abort()
  }, [debounced])

  const results = data?.results ?? []

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
        <Input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Name, customer no., city, postcode, SIRET, phone…"
          className="h-10 rounded-lg border-slate-200 bg-white pl-9 shadow-xs"
          aria-label="Search customers"
        />
      </div>
      <p className="text-xs text-slate-500">Searches Paris (Sellsy/Sage) and Lyon (EBP) at the same time.</p>

      <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xs">
        {error && (
          <div className="p-2">
            <ErrorBox>
              <div className="font-medium">Search failed</div>
              <div className="text-xs">{error}</div>
            </ErrorBox>
          </div>
        )}
        {!error && debounced.length < 2 && <Empty>Type at least 2 characters to search for a customer.</Empty>}
        {!error && loading && results.length === 0 && (
          <div className="space-y-2 p-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-11 w-full" />
            ))}
          </div>
        )}
        {!error && !loading && data && results.length === 0 && <Empty>No customer found for “{debounced}”.</Empty>}
        {results.length > 0 && (
          <>
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2 text-xs font-medium text-slate-500">
              <span>
              {data && data.total > results.length
                ? `First ${results.length} of ${data.total} results`
                : `${results.length} result${results.length > 1 ? 's' : ''}`}
              </span>
              {loading && <span className="font-normal text-slate-400">Updating…</span>}
            </div>
            <ul className="divide-y divide-slate-100">
              {results.map((c) => (
                <li key={`${c.branch}-${c.id}`}>
                  <button
                    type="button"
                    onClick={() => onSelect(c.id)}
                    className={cn(
                      'flex w-full items-start gap-3 border-l-2 border-transparent px-4 py-2.5 text-left transition-colors hover:bg-slate-50',
                      selectedId === c.id && 'border-indigo-600 bg-indigo-50/60 hover:bg-indigo-50/60',
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-slate-900">{c.name || 'Unnamed'}</span>
                        {c.active === false && (
                          <span className="inline-flex shrink-0 items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                            Inactive
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                        <span className="font-mono">{c.id}</span>
                        {(c.postal_code || c.city) && <span>{[c.postal_code, c.city].filter(Boolean).join(' ')}</span>}
                        {c.segment && <span>{c.segment}</span>}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <BranchBadge branch={c.branch} />
                      {!!c.open_jobs && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
                          <WrenchIcon className="size-3" />
                          {c.open_jobs} open
                        </span>
                      )}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  )
}
