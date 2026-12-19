import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ArrowRightIcon, Loader2Icon, MailIcon, PhoneCallIcon, PhoneIcon, PhoneIncomingIcon, PhoneMissedIcon, SearchIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { BranchBadge } from '@/components/BranchBadge'
import { JobStatusBadge } from '@/components/StatusBadge'
import { api, type CallEvent, type CallsDemo, type CustomerDetail } from '@/lib/api'
import { fmtEur, fmtShortDate } from '@/lib/format'
import { cn } from '@/lib/utils'

const POLL_MS = 2000
const MAX_CARDS = 3

function callTime(at: string | null): string | null {
  if (!at) return null
  const d = new Date(at)
  return Number.isNaN(d.getTime()) ? null : d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function goto(hash: string) {
  window.location.hash = hash
}

/**
 * Global overlay: polls GET /api/calls/events and shows an "Appel entrant" card for each new event.
 * At load it only learns the latest id, so past events never pop on refresh.
 */
export function IncomingCall() {
  const [cards, setCards] = useState<CallEvent[]>([])
  const lastId = useRef<number | null>(null)

  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      try {
        if (lastId.current === null) {
          // First successful call: remember the max id, show nothing.
          const r = await api.callsEvents()
          lastId.current = Math.max(0, ...(r.events ?? []).map((e) => e.id))
        } else {
          const r = await api.callsEvents(lastId.current)
          const fresh = (r.events ?? []).filter((e) => e.id > (lastId.current ?? 0))
          if (fresh.length && alive) {
            lastId.current = Math.max(lastId.current, ...fresh.map((e) => e.id))
            setCards((prev) => [...fresh.reverse(), ...prev].slice(0, MAX_CARDS))
          }
        }
      } catch {
        // API not reachable yet: keep polling silently (health indicator already shows the state).
      }
      if (alive) timer = setTimeout(tick, POLL_MS)
    }
    tick()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [])

  if (cards.length === 0) return null
  const close = (id: number) => setCards((prev) => prev.filter((c) => c.id !== id))

  return (
    <div className="pointer-events-none fixed top-14 right-4 z-50 flex w-[380px] max-w-[calc(100vw-2rem)] flex-col gap-3">
      {cards.map((ev) => (
        <CallCard key={ev.id} ev={ev} onClose={() => close(ev.id)} />
      ))}
    </div>
  )
}

function CallCard({ ev, onClose }: { ev: CallEvent; onClose: () => void }) {
  const unknown = ev.match === 'inconnu' || !ev.customer_id
  return (
    <div className="pointer-events-auto animate-in fade-in slide-in-from-right-8 duration-300 overflow-hidden rounded-xl border-2 border-emerald-500 bg-white shadow-2xl">
      <div className="flex items-center gap-3 bg-emerald-600 px-3 py-2 text-white">
        <span className="relative flex size-9 shrink-0 items-center justify-center">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-white/40" />
          <span className="relative flex size-9 items-center justify-center rounded-full bg-white text-emerald-700">
            <PhoneCallIcon className="size-4" />
          </span>
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold tracking-wide uppercase">Appel entrant</div>
          <div className="truncate font-mono text-base">{ev.phone_display || 'Numéro masqué'}</div>
        </div>
        <button type="button" onClick={onClose} className="rounded p-1 hover:bg-white/20" aria-label="Fermer">
          <XIcon className="size-4" />
        </button>
      </div>

      <div className="space-y-2 p-3">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {ev.match && (
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">Identifié par : {ev.match}</span>
          )}
          {ev.match === 'numéro démo (remplaçant)' && (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-900">
              Démo : votre numéro est associé à un client fictif
            </span>
          )}
          {ev.simulated && <span className="rounded bg-slate-200 px-1.5 py-0.5 font-medium text-slate-700">Appel simulé</span>}
          {callTime(ev.at) && <span className="ml-auto text-muted-foreground">à {callTime(ev.at)}</span>}
        </div>

        {unknown ? (
          <div className="space-y-2 rounded-md bg-slate-50 p-2 text-sm">
            <p>Numéro inconnu — créer une fiche ?</p>
            <p className="text-xs text-muted-foreground">
              Aucun client ne correspond à ce numéro dans Sellsy/Sage (Paris), EBP (Lyon) ni dans l’historique Aircall.
            </p>
          </div>
        ) : (
          <CallerCard customerId={ev.customer_id!} fallbackName={ev.customer_name} fallbackBranch={ev.branch} onNavigate={onClose} />
        )}

        <div className="flex gap-2 pt-1">
          {unknown ? (
            <Button
              size="sm"
              onClick={() => {
                goto('/clients')
                onClose()
              }}
            >
              <SearchIcon /> Rechercher un client
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={() => {
                goto(`/clients/${encodeURIComponent(ev.customer_id!)}`)
                onClose()
              }}
            >
              Ouvrir la fiche <ArrowRightIcon />
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={onClose}>
            Fermer
          </Button>
        </div>
      </div>
    </div>
  )
}

function CallerCard({
  customerId,
  fallbackName,
  fallbackBranch,
  onNavigate,
}: {
  customerId: string
  fallbackName: string | null
  fallbackBranch: string | null
  onNavigate: () => void
}) {
  const [data, setData] = useState<CustomerDetail | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    api
      .customer(customerId)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      alive = false
    }
  }, [customerId])

  const header = (
    <div className="flex items-center gap-1.5">
      <span className="truncate text-base font-semibold">{data?.customer.name || fallbackName || customerId}</span>
      <BranchBadge branch={data?.customer.branch ?? fallbackBranch} />
      <span className="ml-auto font-mono text-[11px] text-muted-foreground">{customerId}</span>
    </div>
  )

  if (error)
    return (
      <div className="space-y-1">
        {header}
        <p className="text-xs text-red-700">Fiche indisponible : {error}</p>
      </div>
    )
  if (!data)
    return (
      <div className="space-y-2">
        {header}
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-8 w-full" />
      </div>
    )

  const contracts = data.contracts ?? []
  const contract = contracts.find((k) => /actif|active|en cours|valide/i.test(k.status ?? '')) ?? contracts[0] ?? null
  const jobs = (data.open_jobs ?? []).slice(0, 3)
  const inv = data.invoices
  const unpaid = inv?.unpaid_count ?? 0
  const overdue = inv?.overdue_count ?? 0
  const emails = (data.emails ?? []).slice(0, 2)
  const calls = (data.calls ?? []).slice(0, 2)

  return (
    <div className="space-y-2 text-xs">
      {header}
      <div className="text-muted-foreground">
        {contract ? (
          <>
            Contrat <span className="font-medium text-foreground">{contract.tier || contract.id}</span>
            {contract.status && ` · ${contract.status}`}
            {contract.end && ` · jusqu’au ${fmtShortDate(contract.end)}`}
          </>
        ) : (
          'Aucun contrat de maintenance'
        )}
      </div>

      <div
        className={cn(
          'rounded-md border px-2 py-1',
          overdue > 0 ? 'border-red-300 bg-red-50 text-red-900' : unpaid > 0 ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-emerald-200 bg-emerald-50 text-emerald-900',
        )}
      >
        {unpaid > 0 ? (
          <>
            <span className="font-medium">{unpaid} facture{unpaid > 1 ? 's' : ''} impayée{unpaid > 1 ? 's' : ''}</span> ·{' '}
            {fmtEur(inv?.unpaid_total_ttc ?? 0)} TTC
            {overdue > 0 && <span className="font-semibold"> · {overdue} en retard</span>}
          </>
        ) : (
          'Aucune facture impayée'
        )}
      </div>

      <div>
        <div className="mb-0.5 font-medium text-muted-foreground">Interventions en cours</div>
        {jobs.length === 0 ? (
          <p className="text-muted-foreground">Aucune</p>
        ) : (
          <ul className="space-y-0.5">
            {jobs.map((j) => (
              <li key={j.id}>
                <button
                  type="button"
                  onClick={() => {
                    goto(`/planning/${encodeURIComponent(j.id)}`)
                    onNavigate()
                  }}
                  className="flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-muted"
                >
                  <span className="font-mono">{j.id}</span>
                  <JobStatusBadge status={j.status} label={j.status_label_fr} />
                  <span className="truncate text-muted-foreground">{fmtShortDate(j.date)}</span>
                  <ArrowRightIcon className="ml-auto size-3 shrink-0 text-indigo-600" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {emails.length > 0 && (
        <div>
          <div className="mb-0.5 font-medium text-muted-foreground">Derniers e-mails</div>
          <ul className="space-y-0.5">
            {emails.map((m) => (
              <li key={m.id} className="flex items-center gap-1.5">
                <MailIcon className="size-3 shrink-0 text-muted-foreground" />
                <span className="truncate">{m.subject || '(sans objet)'}</span>
                <span className="ml-auto shrink-0 text-muted-foreground">{fmtShortDate(m.datetime)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {calls.length > 0 && (
        <div>
          <div className="mb-0.5 font-medium text-muted-foreground">Derniers appels</div>
          <ul className="space-y-0.5">
            {calls.map((c, i) => (
              <li key={`${c.datetime}-${i}`} className="flex items-center gap-1.5">
                {c.answered === false ? (
                  <PhoneMissedIcon className="size-3 shrink-0 text-red-600" />
                ) : (
                  <PhoneIncomingIcon className="size-3 shrink-0 text-emerald-600" />
                )}
                <span className="truncate">{c.reason || c.queue || 'Appel'}</span>
                <span className="ml-auto shrink-0 text-muted-foreground">{fmtShortDate(c.datetime)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/** Button that asks the backend to create a simulated call event; the card then arrives through polling. */
export function SimulateCallButton({
  customerId,
  label = 'Simuler un appel entrant',
  variant = 'header',
}: {
  customerId?: string
  label?: string
  variant?: 'header' | 'inline'
}) {
  const [busy, setBusy] = useState(false)
  const [demo, setDemo] = useState<CallsDemo | null>(null)

  useEffect(() => {
    if (customerId) return
    let alive = true
    api
      .callsDemo()
      .then((d) => alive && setDemo(d))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [customerId])

  async function run() {
    setBusy(true)
    try {
      const r = await api.callsSimulate(customerId)
      if (r.ok) toast.info('Appel simulé créé — la fiche appelant s’affiche dans un instant.')
      else toast.error(`Simulation refusée : ${r.detail ?? 'réponse inattendue du serveur'}`)
    } catch (e) {
      toast.error(`Simulation impossible : ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(false)
    }
  }

  const title = customerId
    ? `Crée un appel simulé (non réel) de ${customerId}`
    : demo?.demo_customer_name
      ? `Crée un appel simulé du client démo : ${demo.demo_customer_name}${demo.demo_customer_id ? ` (${demo.demo_customer_id})` : ''}`
      : 'Crée un appel simulé (non réel) du client démo'

  return (
    <button
      type="button"
      onClick={run}
      disabled={busy}
      title={title}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md text-xs font-medium transition-colors disabled:opacity-60 [&_svg]:size-3.5',
        variant === 'header'
          ? 'h-7 border border-white/20 px-2.5 text-slate-200 hover:bg-white/10 hover:text-white'
          : 'h-6 border px-2 text-slate-700 hover:bg-muted',
      )}
    >
      {busy ? <Loader2Icon className="animate-spin" /> : <PhoneIcon />}
      {label}
    </button>
  )
}
