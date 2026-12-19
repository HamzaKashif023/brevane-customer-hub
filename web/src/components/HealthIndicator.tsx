import { useEffect, useState } from 'react'
import { api, type Health } from '@/lib/api'
import { cn } from '@/lib/utils'

const COUNT_LABELS: Record<string, string> = {
  customers: 'clients',
  jobs: 'interventions',
  invoices: 'factures',
  calls: 'appels',
  emails: 'e-mails',
  contracts: 'contrats',
  equipment: 'équipements',
  visits: 'visites',
  parts: 'pièces',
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
  const summary = counts
    .slice(0, 3)
    .map(([k, v]) => `${v.toLocaleString('fr-FR')} ${COUNT_LABELS[k] ?? k}`)
    .join(' · ')
  const tooltip = error
    ? `API indisponible : ${error}`
    : counts.map(([k, v]) => `${COUNT_LABELS[k] ?? k} : ${v.toLocaleString('fr-FR')}`).join('\n') +
      (health ? `\nn8n configuré : ${health.n8n_configured ? 'oui' : 'non'}` : '')

  return (
    <div title={tooltip} className="flex items-center gap-2 text-xs text-slate-300">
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
        <span>API hors ligne</span>
      ) : !health ? (
        <span>Connexion à l’API…</span>
      ) : (
        <span>
          {ok ? 'Données chargées' : 'Données non chargées'}
          {summary && <span className="hidden text-slate-400 md:inline"> — {summary}</span>}
          {health.n8n_configured === false && <span className="ml-1 text-amber-300">(envoi e-mail non configuré)</span>}
        </span>
      )}
    </div>
  )
}
