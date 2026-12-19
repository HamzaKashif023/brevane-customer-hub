import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ArrowRightIcon, BotIcon, PhoneOffIcon, Loader2Icon, MailIcon, PhoneCallIcon, PhoneIcon, PhoneIncomingIcon, PhoneMissedIcon, SearchIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { BranchBadge } from '@/components/BranchBadge'
import { JobStatusBadge } from '@/components/StatusBadge'
import { api, type CallEvent, type CallsDemo, type CustomerDetail } from '@/lib/api'
import { fmtEur, fmtShortDate, contractStatusLabel } from '@/lib/format'
import { CustomerWarnings } from '@/components/CustomerWarnings'
import { cn } from '@/lib/utils'
import { useRepPhone, type RepLine } from '@/lib/repPhone'

const POLL_MS = 2000
const MAX_CARDS = 3

function callTime(at: string | null): string | null {
  if (!at) return null
  const d = new Date(at)
  return Number.isNaN(d.getTime()) ? null : d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function goto(hash: string) {
  window.location.hash = hash
}

/**
 * Global overlay: polls GET /api/calls/events and shows an "Incoming call" card for each new event.
 * At load it only learns the latest id, so past events never pop on refresh.
 */
export function IncomingCall() {
  const [cards, setCards] = useState<CallEvent[]>([])
  const lastId = useRef<number | null>(null)
  const rep = useRepPhone()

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

  // Follow each open card's call: ringing -> answered | missed (caller hung up first).
  const openIds = cards.map((c) => c.id).join(',')
  useEffect(() => {
    if (!openIds) return
    let alive = true
    const t = setInterval(async () => {
      try {
        const r = await api.callsState(openIds.split(',').map(Number))
        if (!alive) return
        setCards((prev) =>
          prev.map((c) => {
            const s = r.states.find((x) => x.id === c.id)
            return s && (s.state !== c.state || s.ai_status !== c.ai_status) ? { ...c, state: s.state, ring_seconds: s.ring_seconds, ai_status: s.ai_status } : c
          }),
        )
      } catch {
        /* keep polling */
      }
    }, POLL_MS)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [openIds])

  if (cards.length === 0) return null
  const close = (id: number) => setCards((prev) => prev.filter((c) => c.id !== id))

  return (
    <div className="pointer-events-none fixed top-16 right-4 z-50 flex w-[380px] max-w-[calc(100vw-2rem)] flex-col gap-3">
      {cards.map((ev) => (
        <CallCard key={ev.id} ev={ev} onClose={() => close(ev.id)} line={rep.line} onHangUp={rep.hangUp} />
      ))}
    </div>
  )
}

function CallCard({ ev, onClose, line, onHangUp }: { ev: CallEvent; onClose: () => void; line: RepLine; onHangUp: () => void }) {
  const unknown = ev.match === 'unknown' || !ev.customer_id
  const missed = ev.state === 'missed'
  const handover = ev.state === 'handover'
  const ai = ev.state === 'ai' || ev.state === 'ai_done'
  const answered = ev.state === 'answered' || ai || handover
  const [answering, setAnswering] = useState(false)
  return (
    <div
      className={cn(
        'pointer-events-auto animate-in fade-in slide-in-from-right-8 duration-300 overflow-hidden rounded-xl border bg-white shadow-xl ring-1 ring-black/5',
        missed ? 'border-red-300' : 'border-emerald-300',
      )}
    >
      <div className={cn('flex items-center gap-3 px-4 py-3 text-white', missed ? 'bg-red-600' : answered ? 'bg-emerald-700' : 'bg-emerald-600')}>
        <span className="relative flex size-9 shrink-0 items-center justify-center">
          {!missed && !answered && <span className="absolute inline-flex size-full animate-ping rounded-full bg-white/40" />}
          <span className={cn('relative flex size-9 items-center justify-center rounded-full bg-white', missed ? 'text-red-600' : 'text-emerald-700')}>
            {missed ? <PhoneMissedIcon className="size-4" /> : <PhoneCallIcon className="size-4" />}
          </span>
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold tracking-wide uppercase">
            {missed
              ? 'Missed call'
              : handover
                ? 'AI agent handed over'
                : ev.state === 'ai'
                  ? 'AI agent on the call'
                  : ev.state === 'ai_done'
                    ? 'Handled by AI agent'
                    : answered
                      ? 'In call'
                      : 'Incoming call'}
          </div>
          {!missed && !answered && <div className="text-[11px] text-white/80">AI agent picks up if nobody answers</div>}
          <div className="truncate font-mono text-base">{ev.phone_display || 'Hidden number'}</div>
        </div>
        <button type="button" onClick={onClose} className="rounded p-1 hover:bg-white/20" aria-label="Close">
          <XIcon className="size-4" />
        </button>
      </div>

      <div className="space-y-3 p-4">
        {missed && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
            The caller hung up after {ev.ring_seconds ?? 0} s, before anyone answered. Added to the callback list with an
            instant text.{' '}
            <button
              type="button"
              className="font-medium underline"
              onClick={() => {
                goto('/desk/callbacks')
                onClose()
              }}
            >
              Open callbacks
            </button>
          </div>
        )}
        {(ai || handover) && <AiStatus ev={ev} />}
        {ev.state === 'answered' && line === 'talking' && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-800">
            <span className="relative flex size-2.5">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex size-2.5 rounded-full bg-emerald-600" />
            </span>
            <span className="font-medium">You are talking to the caller.</span>
            <Button size="sm" variant="destructive" className="ml-auto h-7" onClick={onHangUp}>
              <PhoneOffIcon /> Hang up
            </Button>
          </div>
        )}
        {ev.state === 'answered' && line === 'ready' && answering && (
          <p className="text-xs text-slate-500">Connecting the caller to this computer…</p>
        )}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {ev.match && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2 py-0.5">
              <span className="text-slate-500">Matched by</span>
              <span className="font-medium text-slate-700">{ev.match === 'demo stand-in' ? 'linked number' : ev.match}</span>
            </span>
          )}
          {callTime(ev.at) && <span className="ml-auto text-slate-500 tabular-nums">at {callTime(ev.at)}</span>}
        </div>

        {unknown ? (
          <div className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm">
            <p className="font-semibold text-slate-900">Unknown number</p>
            <p className="text-slate-700">Create a customer file?</p>
            <p className="text-xs text-slate-500">
              No customer matches this number in Sellsy/Sage (Paris), EBP (Lyon) or the Aircall history.
            </p>
          </div>
        ) : (
          <CallerCard customerId={ev.customer_id!} fallbackName={ev.customer_name} fallbackBranch={ev.branch} onNavigate={onClose} />
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          {!missed && !answered && (
            <Button
              size="sm"
              className="bg-emerald-600 hover:bg-emerald-700"
              disabled={answering}
              onClick={async () => {
                setAnswering(true)
                await api.callAnswer(ev.id).catch(() => null)
              }}
            >
              <PhoneIcon /> Answer
            </Button>
          )}
          {unknown ? (
            <Button
              size="sm"
              onClick={() => {
                goto('/customers')
                onClose()
              }}
            >
              <SearchIcon /> Search customers
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={() => {
                goto(`/customers/${encodeURIComponent(ev.customer_id!)}`)
                onClose()
              }}
            >
              Open customer file <ArrowRightIcon />
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  )
}

function AiStatus({ ev }: { ev: CallEvent }) {
  const [turns, setTurns] = useState<{ who: string; text: string }[]>([])
  const live = ev.state === 'ai'
  useEffect(() => {
    let alive = true
    const load = () =>
      api
        .callTranscript(ev.id)
        .then((r) => alive && setTurns(r.turns))
        .catch(() => {})
    load()
    if (!live) return () => {
      alive = false
    }
    const t = setInterval(load, 2000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [ev.id, live, ev.ai_status])
  const handover = ev.state === 'handover'
  return (
    <div className={cn('space-y-2 rounded-lg border p-2.5 text-xs', handover ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-indigo-200 bg-indigo-50 text-indigo-800')}>
      <div className="flex items-center gap-1.5 font-medium">
        <BotIcon className="size-3.5" />
        {ev.ai_status || 'AI agent on the call'}
      </div>
      {handover && (
        <button type="button" className="underline" onClick={() => goto('/desk/callbacks')}>
          In the callback list
        </button>
      )}
      {turns.length > 0 && (
        <ul className="max-h-40 space-y-1.5 overflow-y-auto">
          {turns.slice(-6).map((t, i) => (
            <li key={i}>
              <div className="text-[10px] font-semibold tracking-wide uppercase opacity-70">{t.who === 'Agent' ? 'AI agent' : 'Caller'}</div>
              <div>{t.text}</div>
            </li>
          ))}
        </ul>
      )}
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
    <div className="flex items-center gap-2">
      <span className="truncate text-base font-semibold text-slate-900">{data?.customer.name || fallbackName || customerId}</span>
      <BranchBadge branch={data?.customer.branch ?? fallbackBranch} />
      <span className="ml-auto shrink-0 font-mono text-[11px] whitespace-nowrap text-slate-500">{customerId}</span>
    </div>
  )

  if (error)
    return (
      <div className="space-y-1">
        {header}
        <p className="text-xs font-medium text-red-700">Customer file unavailable</p>
        <p className="text-xs text-red-700">{error}</p>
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
    <div className="space-y-2.5 text-xs text-slate-700">
      {header}
      <CustomerWarnings customerId={customerId} compact />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-500">
        {contract ? (
          <>
            <span>
              Contract <span className="font-medium text-slate-900">{contract.tier || contract.id}</span>
            </span>
            {contract.status && (
              <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                {contractStatusLabel(contract.status)}
              </span>
            )}
            {contract.end && <span>until {fmtShortDate(contract.end)}</span>}
          </>
        ) : (
          'No maintenance contract'
        )}
      </div>

      <div
        className={cn(
          'flex flex-wrap items-center gap-x-3 gap-y-0.5 rounded-lg border px-2.5 py-1.5',
          overdue > 0 ? 'border-red-200 bg-red-50 text-red-700' : unpaid > 0 ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-emerald-200 bg-emerald-50 text-emerald-700',
        )}
      >
        {unpaid > 0 ? (
          <>
            <span className="font-medium">{unpaid} unpaid invoice{unpaid > 1 ? 's' : ''}</span>
            <span>{fmtEur(inv?.unpaid_total_ttc ?? 0)} incl. VAT</span>
            {overdue > 0 && <span className="ml-auto font-semibold">{overdue} overdue</span>}
          </>
        ) : (
          'No unpaid invoices'
        )}
      </div>

      <div>
        <div className="mb-1 text-[11px] font-medium tracking-wide text-slate-500 uppercase">Open jobs</div>
        {jobs.length === 0 ? (
          <p className="text-slate-500">None</p>
        ) : (
          <ul className="space-y-0.5">
            {jobs.map((j) => (
              <li key={j.id}>
                <button
                  type="button"
                  onClick={() => {
                    goto(`/schedule/${encodeURIComponent(j.id)}`)
                    onNavigate()
                  }}
                  className="flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-slate-50"
                >
                  <span className="font-mono">{j.id}</span>
                  <JobStatusBadge status={j.status} label={j.status_label} />
                  <span className="truncate text-slate-500">{fmtShortDate(j.date)}</span>
                  <ArrowRightIcon className="ml-auto size-3 shrink-0 text-indigo-600" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {emails.length > 0 && (
        <div>
          <div className="mb-1 text-[11px] font-medium tracking-wide text-slate-500 uppercase">Recent emails</div>
          <ul className="space-y-0.5">
            {emails.map((m) => (
              <li key={m.id} className="flex items-center gap-1.5">
                <MailIcon className="size-3 shrink-0 text-slate-500" />
                <span className="truncate">{m.subject || '(no subject)'}</span>
                <span className="ml-auto shrink-0 text-slate-500">{fmtShortDate(m.datetime)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {calls.length > 0 && (
        <div>
          <div className="mb-1 text-[11px] font-medium tracking-wide text-slate-500 uppercase">Recent calls</div>
          <ul className="space-y-0.5">
            {calls.map((c, i) => (
              <li key={`${c.datetime}-${i}`} className="flex items-center gap-1.5">
                {c.answered === false ? (
                  <PhoneMissedIcon className="size-3 shrink-0 text-red-600" />
                ) : (
                  <PhoneIncomingIcon className="size-3 shrink-0 text-emerald-600" />
                )}
                <span className="truncate">{c.reason || c.queue || 'Call'}</span>
                <span className="ml-auto shrink-0 text-slate-500">{fmtShortDate(c.datetime)}</span>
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
  label = 'Test incoming call',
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
      if (r.ok) toast.info('Call placed', { description: 'The caller card will appear in a moment.' })
      else toast.error('Call refused', { description: r.detail ?? 'Unexpected response from the server' })
    } catch (e) {
      toast.error('Call failed', { description: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
    }
  }

  const title = customerId
    ? `Rings the hub as ${customerId}`
    : demo?.demo_customer_name
      ? `Rings the hub as ${demo.demo_customer_name}${demo.demo_customer_id ? ` (${demo.demo_customer_id})` : ''}`
      : 'Rings the hub as a customer'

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
          : 'h-7 border border-slate-200 bg-white px-2.5 text-slate-700 shadow-xs hover:bg-slate-50',
      )}
    >
      {busy ? <Loader2Icon className="animate-spin" /> : <PhoneIcon />}
      {label}
    </button>
  )
}
