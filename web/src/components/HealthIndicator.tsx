import { useEffect, useState } from 'react'
import { api, type Health } from '@/lib/api'
import { cn } from '@/lib/utils'

const COUNT_LABELS: Record<string, string> = {
  customers: 'customers',
  jobs: 'jobs',
  invoices: 'invoices',
  calls: 'calls',
  emails: 'emails',
  contracts: 'contracts',
  equipment: 'equipment',
  visits: 'visits',
  parts: 'parts',
}

export function HealthIndicator() {
  const [health, setHealth] = useState<Health | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    const load = () =>
      api
        .health()
        .then((h) => alive && (setHealth(h), setError(null)))
        .catch((e) => alive && (setHealth(null), setError(e instanceof Error ? e.message : String(e))))
    load()
    const t = setInterval(load, 30000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [])

  const ok = !!health && health.status === 'ok' && health.data_loaded !== false
  const counts = health?.counts ? Object.entries(health.counts) : []
  const summary = counts.slice(0, 3).map(([k, v]) => `${v.toLocaleString('en-GB')} ${COUNT_LABELS[k] ?? k}`)
  const tooltip = error
    ? `API unavailable\n${error}`
    : counts.map(([k, v]) => `${v.toLocaleString('en-GB')} ${COUNT_LABELS[k] ?? k}`).join('\n') +
      (health ? `\n${health.n8n_configured ? 'n8n is configured' : 'n8n is not configured'}` : '')

  return (
    <div title={tooltip} className="flex items-start gap-2 text-xs text-slate-300 [&>span:first-child]:mt-1 [&>span:first-child]:shrink-0">
      <span
        className={cn(
          'size-2 rounded-full',
          health === null && !error && 'animate-pulse bg-slate-400',
          ok && 'bg-emerald-400',
          health && !ok && 'bg-amber-400',
          error && 'bg-red-500',
        )}
      />
      {error ? (
        <span>API offline</span>
      ) : !health ? (
        <span>Connecting to API…</span>
      ) : (
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium">{ok ? 'Data loaded' : 'Data not loaded'}</span>
          {summary.map((s) => (
            <span key={s} className="text-slate-400 tabular-nums">
              {s}
            </span>
          ))}
          {health.n8n_configured === false && (
            <span className="inline-flex items-center rounded-full bg-amber-400/15 px-2 py-0.5 font-medium text-amber-300">
              Email sending not configured
            </span>
          )}
        </span>
      )}
    </div>
  )
}
