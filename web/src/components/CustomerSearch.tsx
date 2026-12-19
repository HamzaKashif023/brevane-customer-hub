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
    <div className="flex min-h-0 flex-col gap-2">
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Nom, n° client, ville, code postal, SIRET, téléphone…"
          className="h-9 bg-white pl-8"
          aria-label="Rechercher un client"
        />
      </div>
      <p className="text-[11px] text-muted-foreground">Recherche dans Paris (Sellsy/Sage) et Lyon (EBP) en même temps.</p>

      <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border bg-card">
        {error && (
          <div className="p-2">
            <ErrorBox>Recherche impossible : {error}</ErrorBox>
          </div>
        )}
        {!error && debounced.length < 2 && <Empty>Tapez au moins 2 caractères pour rechercher un client.</Empty>}
        {!error && loading && results.length === 0 && (
          <div className="space-y-2 p-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-11 w-full" />
            ))}
          </div>
        )}
        {!error && !loading && data && results.length === 0 && <Empty>Aucun client trouvé pour « {debounced} ».</Empty>}
        {results.length > 0 && (
          <>
            <div className="border-b px-3 py-1.5 text-[11px] text-muted-foreground">
              {data && data.total > results.length
                ? `${results.length} premiers résultats sur ${data.total}`
                : `${results.length} résultat${results.length > 1 ? 's' : ''}`}
              {loading && ' · mise à jour…'}
            </div>
            <ul className="divide-y">
              {results.map((c) => (
                <li key={`${c.branch}-${c.id}`}>
                  <button
                    type="button"
                    onClick={() => onSelect(c.id)}
                    className={cn(
                      'flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-muted/60',
                      selectedId === c.id && 'bg-indigo-50 hover:bg-indigo-50',
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium">{c.name || 'Sans nom'}</span>
                        {c.active === false && <span className="text-[10px] text-muted-foreground">(inactif)</span>}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        <span className="font-mono">{c.id}</span>
                        {(c.postal_code || c.city) && ` · ${[c.postal_code, c.city].filter(Boolean).join(' ')}`}
                        {c.segment && ` · ${c.segment}`}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <BranchBadge branch={c.branch} />
                      {!!c.open_jobs && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] text-orange-700">
                          <WrenchIcon className="size-2.5" />
                          {c.open_jobs} en cours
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
