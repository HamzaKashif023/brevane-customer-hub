import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { CheckIcon, ClockIcon, PauseIcon, PhoneMissedIcon, PlayIcon, ReceiptIcon, ScanLineIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { BranchBadge } from '@/components/BranchBadge'
import { ErrorBox } from '@/components/Section'
import { SourceTag } from '@/components/SourceTag'
import {
  api,
  type Branch,
  type Callback,
  type CallbacksResult,
  type InvoiceCheckResult,
  type PromiseJob,
  type PromisesResult,
} from '@/lib/api'
import { fmtEur } from '@/lib/format'
import { cn } from '@/lib/utils'
import { JobSheets } from '@/pages/DeskSheets'

export type DeskTab = 'promises' | 'callbacks' | 'invoices' | 'sheets'

export function DeskPage({
  tab,
  onTab,
  onOpenCustomer,
}: {
  tab: DeskTab
  onTab: (t: DeskTab) => void
  onOpenCustomer: (id: string) => void
}) {
  const tabs: [DeskTab, string, typeof ClockIcon][] = [
    ['promises', 'Service promise clock', ClockIcon],
    ['callbacks', 'Missed-call callbacks', PhoneMissedIcon],
    ['invoices', 'Invoice vs contract check', ReceiptIcon],
    ['sheets', 'Job sheets → invoices', ScanLineIcon],
  ]
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1 rounded-lg border bg-card p-1">
        {tabs.map(([t, label, Icon]) => (
          <button
            key={t}
            type="button"
            onClick={() => onTab(t)}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm',
              tab === t ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-muted',
            )}
          >
            <Icon className="size-4" />
            {label}
          </button>
        ))}
      </div>
      {tab === 'promises' && <Promises onOpenCustomer={onOpenCustomer} />}
      {tab === 'callbacks' && <Callbacks onOpenCustomer={onOpenCustomer} />}
      {tab === 'invoices' && <InvoiceCheck onOpenCustomer={onOpenCustomer} />}
      {tab === 'sheets' && <JobSheets onOpenCustomer={onOpenCustomer} />}
    </div>
  )
}

function useLoad<T>(fn: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    fn()
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return { data, error }
}

function Loading() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  )
}

function CustomerLink({ id, name, onOpen }: { id: string | null; name: string | null; onOpen: (id: string) => void }) {
  if (!id) return <span className="text-muted-foreground">Unknown caller</span>
  return (
    <button type="button" onClick={() => onOpen(id)} className="text-left font-medium text-indigo-700 hover:underline">
      {name || id}
    </button>
  )
}

// ------------------------------------------------------------------ 1. service promise clock
const ms = (s: string) => new Date(s).getTime()
const hhmm = (t: number) => new Date(t).toTimeString().slice(0, 5)

function clockState(j: PromiseJob, now: number) {
  const req = ms(j.requested)
  const dl = ms(j.deadline)
  const started = j.started ? ms(j.started) : null
  if (now < req) return null
  if (started !== null && started <= now)
    return { kind: started <= dl ? 'met' : 'missed', pct: 100, label: `Technician started ${hhmm(started)}` }
  const pct = ((now - req) / Math.max(1, dl - req)) * 100
  const left = dl - now
  const h = Math.floor(Math.abs(left) / 3600000)
  const m = Math.round((Math.abs(left) % 3600000) / 60000)
  return {
    kind: pct >= 100 ? 'late' : pct >= 75 ? 'orange' : pct >= 50 ? 'yellow' : 'green',
    pct,
    label: left >= 0 ? `${h} h ${m} min left` : `Late by ${h} h ${m} min`,
  }
}

const CLOCK_STYLE: Record<string, string> = {
  green: 'bg-emerald-500',
  yellow: 'bg-yellow-400',
  orange: 'bg-orange-500',
  late: 'bg-red-600',
  met: 'bg-emerald-700',
  missed: 'bg-red-800',
}

function Promises({ onOpenCustomer }: { onOpenCustomer: (id: string) => void }) {
  const { data, error } = useLoad<PromisesResult>(api.promises)
  const [now, setNow] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const range = useMemo(() => {
    if (!data) return null
    const start = ms(`${data.day}T07:30`)
    return { start, end: ms(`${data.day}T19:00`) }
  }, [data])

  useEffect(() => {
    if (range && now === null) setNow(ms(`${data!.day}T10:00`))
  }, [range, now, data])
  useEffect(() => {
    if (!playing || !range) return
    const t = setInterval(() => setNow((n) => (n! + 10 * 60000 > range.end ? range.start : n! + 10 * 60000)), 400)
    return () => clearInterval(t)
  }, [playing, range])

  if (error) return <ErrorBox>{error}</ErrorBox>
  if (!data || !range || now === null) return <Loading />
  const visible = data.jobs.map((j) => ({ j, s: clockState(j, now) })).filter((x) => x.s)

  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {data.stats.map((s) => (
          <div key={s.promise} className="rounded-lg border bg-card p-3">
            <div className="text-xs text-muted-foreground">{s.promise}</div>
            <div className={cn('text-2xl font-semibold', s.late_pct >= 50 ? 'text-red-700' : s.late_pct >= 25 ? 'text-orange-600' : 'text-slate-900')}>
              {s.late_pct}% late
            </div>
            <div className="text-[11px] text-muted-foreground">
              {s.late.toLocaleString('en-GB')} of {s.jobs.toLocaleString('en-GB')} Paris breakdowns, 24 months
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-lg border bg-card p-3">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-sm font-semibold">
            Every open breakdown with a countdown to its contract promise:{' '}
            {new Date(data.day).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </h3>
          <SourceTag source={data.source} />
        </div>
        <div className="mt-2 flex items-center gap-3">
          <Button size="sm" variant="outline" onClick={() => setPlaying((p) => !p)}>
            {playing ? <PauseIcon /> : <PlayIcon />}
            {playing ? 'Pause' : 'Play the day'}
          </Button>
          <input
            type="range"
            min={range.start}
            max={range.end}
            step={5 * 60000}
            value={now}
            onChange={(e) => setNow(Number(e.target.value))}
            className="flex-1"
            aria-label="Time of day"
          />
          <span className="w-14 font-mono text-lg font-semibold">{hhmm(now)}</span>
        </div>
        <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-muted-foreground">
          {[
            ['green', 'under 50% of the time used'],
            ['yellow', '50–75%'],
            ['orange', '75–100%: alert the scheduler'],
            ['late', 'promise broken'],
          ].map(([k, l]) => (
            <span key={k} className="inline-flex items-center gap-1">
              <span className={cn('size-2.5 rounded-full', CLOCK_STYLE[k])} />
              {l}
            </span>
          ))}
        </div>

        {visible.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">No breakdown requested yet at {hhmm(now)}.</p>
        ) : (
          <ul className="mt-3 divide-y">
            {visible.map(({ j, s }) => (
              <li key={j.visit_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                <span className={cn('size-3 shrink-0 rounded-full', CLOCK_STYLE[s!.kind])} />
                <span className="w-44 min-w-0 truncate">
                  <CustomerLink id={j.customer_id} name={j.customer_name} onOpen={onOpenCustomer} />
                </span>
                <span className="font-mono text-xs text-muted-foreground">{j.visit_id}</span>
                <span className="rounded bg-slate-100 px-1.5 text-xs">{j.promise}</span>
                <span className="text-xs text-muted-foreground">
                  requested {hhmm(ms(j.requested))} · due {new Date(j.deadline).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}
                </span>
                <div className="ml-auto flex w-64 items-center gap-2">
                  <div className="h-2 flex-1 overflow-hidden rounded bg-slate-100">
                    <div className={cn('h-full', CLOCK_STYLE[s!.kind])} style={{ width: `${Math.min(100, s!.pct)}%` }} />
                  </div>
                  <span className={cn('w-36 text-right text-xs', s!.kind === 'late' || s!.kind === 'missed' ? 'font-semibold text-red-700' : '')}>
                    {s!.label}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-[11px] text-muted-foreground">
          Promises: {Object.entries(data.rules).map(([k, v]) => `${k}: ${v}`).join(' · ')}.
        </p>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ 2. missed-call callbacks
function Callbacks({ onOpenCustomer }: { onOpenCustomer: (id: string) => void }) {
  const { data, error } = useLoad<CallbacksResult>(api.callbacks)
  const [done, setDone] = useState<Set<string>>(new Set())
  if (error) return <ErrorBox>{error}</ErrorBox>
  if (!data) return <Loading />
  const st = data.stats
  const day = new Date(data.day).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  return (
    <div className="space-y-3">
      <LiveMissed onOpenCustomer={onOpenCustomer} />
      <div className="grid gap-2 sm:grid-cols-4">
        {[
          [`${st.calls_in_window}`, `support calls, ${day} ${data.window}`],
          [`${st.missed_calls}`, 'missed'],
          [`${st.missed_callers}`, 'customers to call back'],
          [`${st.never_got_through}`, 'never got through that day'],
        ].map(([n, l]) => (
          <div key={l} className="rounded-lg border bg-card p-3">
            <div className="text-2xl font-semibold">{n}</div>
            <div className="text-xs text-muted-foreground">{l}</div>
          </div>
        ))}
      </div>
      <div className="rounded-lg border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold">Callback queue, most urgent first</h3>
          <span className="text-[11px] text-muted-foreground">{data.ranking}. Every missed caller gets an instant text.</span>
          <span className="ml-auto">
            <SourceTag source="telephonie/appels_aircall.csv" />
          </span>
        </div>
        <ol className="mt-2 divide-y">
          {data.queue.map((q, i) => {
            const isDone = done.has(q.phone)
            return (
              <li key={q.phone} className={cn('grid gap-2 py-2 text-sm md:grid-cols-[2rem_1fr_1fr_auto]', isDone && 'opacity-50')}>
                <span className="font-mono text-muted-foreground">{i + 1}</span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <CustomerLink id={q.customer_id} name={q.customer_name} onOpen={onOpenCustomer} />
                    <BranchBadge branch={(q.queue === 'SAV Lyon' ? 'lyon' : 'paris') as Branch} />
                    {q.tier ? (
                      <span className={cn('rounded px-1.5 text-[11px] font-medium', q.tier === 'Premium' ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-800')}>
                        {q.tier}
                      </span>
                    ) : (
                      <span className="rounded bg-slate-100 px-1.5 text-[11px] text-slate-600">no contract</span>
                    )}
                    {q.open_job && <span className="rounded bg-orange-100 px-1.5 text-[11px] text-orange-800">open job {q.open_job}</span>}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {q.phone} · missed {q.missed_count}× at {q.missed_at.join(', ')} · what happened: {q.what_happened}
                  </div>
                </div>
                <div className="rounded-md bg-slate-50 p-1.5 text-xs text-slate-700">
                  <span className="font-medium text-muted-foreground">Instant text: </span>
                  {q.sms_mock}
                </div>
                <div>
                  <Button
                    size="sm"
                    variant={isDone ? 'ghost' : 'default'}
                    onClick={() =>
                      setDone((d) => {
                        const n = new Set(d)
                        if (n.has(q.phone)) n.delete(q.phone)
                        else n.add(q.phone)
                        return n
                      })
                    }
                  >
                    {isDone ? <CheckIcon /> : null}
                    {isDone ? 'Called back' : 'Mark called back'}
                  </Button>
                </div>
              </li>
            )
          })}
        </ol>
      </div>
    </div>
  )
}

/** Calls missed on the live line right now: polls every 3 s, newest first. */
function LiveMissed({ onOpenCustomer }: { onOpenCustomer: (id: string) => void }) {
  const [items, setItems] = useState<Callback[]>([])
  const [fresh, setFresh] = useState<Set<number>>(new Set())
  const known = useRef<Set<number> | null>(null)
  useEffect(() => {
    let alive = true
    let t: ReturnType<typeof setTimeout>
    const tick = async () => {
      try {
        const r = await api.callbacks()
        if (!alive) return
        const live = r.live ?? []
        if (known.current) {
          const added = live.filter((q) => q.id != null && !known.current!.has(q.id)).map((q) => q.id!)
          if (added.length) {
            setFresh(new Set(added))
            toast.warning('Missed call: added to the callback list.')
          }
        }
        known.current = new Set(live.map((q) => q.id!))
        setItems(live)
      } catch {
        /* keep polling */
      }
      if (alive) t = setTimeout(tick, 3000)
    }
    tick()
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [])

  return (
    <div className="rounded-lg border-2 border-red-200 bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="relative flex size-2.5">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-red-400 opacity-75" />
          <span className="relative inline-flex size-2.5 rounded-full bg-red-500" />
        </span>
        <h3 className="text-sm font-semibold">Missed on the live line today</h3>
        <span className="text-[11px] text-muted-foreground">Updates by itself: a caller who hangs up before anyone answers lands here, ranked.</span>
      </div>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">No missed calls on the live line yet.</p>
      ) : (
        <ol className="mt-2 divide-y">
          {[...items]
            .sort((a, b) => Number(!!a.called_back) - Number(!!b.called_back) || b.score - a.score)
            .map((q) => (
              <li
                key={q.id}
                className={cn(
                  'grid gap-2 py-2 text-sm md:grid-cols-[1fr_1fr_auto]',
                  q.called_back && 'opacity-50',
                  q.id != null && fresh.has(q.id) && 'animate-in fade-in slide-in-from-top-2 bg-red-50/60',
                )}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <PhoneMissedIcon className="size-4 text-red-600" />
                    <CustomerLink id={q.customer_id} name={q.customer_name} onOpen={onOpenCustomer} />
                    {q.tier ? (
                      <span className={cn('rounded px-1.5 text-[11px] font-medium', q.tier === 'Premium' ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-800')}>
                        {q.tier}
                      </span>
                    ) : (
                      <span className="rounded bg-slate-100 px-1.5 text-[11px] text-slate-600">no contract</span>
                    )}
                    {q.open_job && <span className="rounded bg-orange-100 px-1.5 text-[11px] text-orange-800">open job {q.open_job}</span>}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {q.phone} · missed at {q.missed_at.join(', ')} · {q.what_happened}
                  </div>
                </div>
                <div className="rounded-md bg-slate-50 p-1.5 text-xs text-slate-700">
                  <span className="font-medium text-muted-foreground">Instant text: </span>
                  {q.sms_mock}
                </div>
                <div>
                  <Button
                    size="sm"
                    variant={q.called_back ? 'ghost' : 'default'}
                    disabled={q.called_back}
                    onClick={async () => {
                      if (q.id == null) return
                      await api.callbackDone(q.id).catch(() => null)
                      setItems((list) => list.map((x) => (x.id === q.id ? { ...x, called_back: true } : x)))
                    }}
                  >
                    {q.called_back ? <CheckIcon /> : null}
                    {q.called_back ? 'Called back' : 'Mark called back'}
                  </Button>
                </div>
              </li>
            ))}
        </ol>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ 3. invoice vs contract check
function InvoiceCheck({ onOpenCustomer }: { onOpenCustomer: (id: string) => void }) {
  const { data, error } = useLoad<InvoiceCheckResult>(() => api.invoiceCheck())
  const [branch, setBranch] = useState<Branch | ''>('')
  const [show, setShow] = useState<'refund' | 'review'>('refund')
  if (error) return <ErrorBox>{error}</ErrorBox>
  if (!data) return <Loading />
  const total = Object.values(data.summary).reduce((a, s) => a + s.refund_ht, 0)
  const items = data.items.filter((f) => (!branch || f.branch === branch) && (show === 'refund' ? f.certain : !f.certain))
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <div className="rounded-lg border border-red-200 bg-red-50 p-3">
          <div className="text-xs text-red-900">Refunds owed to contract customers</div>
          <div className="text-2xl font-semibold text-red-800">{fmtEur(total)} excl. VAT</div>
          <div className="text-[11px] text-red-900">visits the contract says cost €0, 24 months</div>
        </div>
        {(['paris', 'lyon'] as const).map((b) =>
          data.summary[b] ? (
            <div key={b} className="rounded-lg border bg-card p-3">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <BranchBadge branch={b} />
              </div>
              <div className="text-lg font-semibold">
                {fmtEur(data.summary[b].refund_ht)} on {data.summary[b].refund_invoices} invoices
              </div>
              <div className="text-[11px] text-muted-foreground">
                + {data.summary[b].review_invoices} invoices to review ({fmtEur(data.summary[b].review_billed_ht)} billed)
              </div>
            </div>
          ) : null,
        )}
      </div>

      <div className="rounded-lg border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(
            [
              ['refund', 'Refund list'],
              ['review', 'To review'],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              type="button"
              onClick={() => setShow(k)}
              className={cn('h-7 rounded-md px-2', show === k ? 'bg-slate-900 text-white' : 'hover:bg-muted')}
            >
              {l}
            </button>
          ))}
          <span className="mx-1 text-muted-foreground">|</span>
          {(['', 'paris', 'lyon'] as const).map((b) => (
            <button
              key={b || 'all'}
              type="button"
              onClick={() => setBranch(b)}
              className={cn('h-7 rounded-md px-2 capitalize', branch === b ? 'bg-slate-900 text-white' : 'hover:bg-muted')}
            >
              {b || 'All'}
            </button>
          ))}
          <span className="ml-auto text-muted-foreground">{items.length} shown</span>
        </div>
        <div className="mt-2 max-h-[560px] overflow-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-card text-left text-muted-foreground">
              <tr>
                <th className="py-1 font-medium">Invoice</th>
                <th className="py-1 font-medium">Customer</th>
                <th className="py-1 font-medium">Visit</th>
                <th className="py-1 font-medium">Contract</th>
                <th className="py-1 text-right font-medium">Billed excl. VAT</th>
                <th className="py-1 text-right font-medium">{show === 'refund' ? 'Refund' : ''}</th>
                <th className="py-1 pl-3 font-medium">Why</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((f) => (
                <tr key={f.invoice_id} className="align-top">
                  <td className="py-1 pr-2 font-mono">
                    {f.invoice_id}
                    <div className="font-sans text-muted-foreground">{f.date}</div>
                  </td>
                  <td className="py-1 pr-2">
                    <CustomerLink id={f.customer_id} name={f.customer_name} onOpen={onOpenCustomer} />
                  </td>
                  <td className="py-1 pr-2">
                    <span className="font-mono">{f.visit_id}</span>
                    <div className="text-muted-foreground">{f.visit_type.replace(/_/g, ' ')}</div>
                  </td>
                  <td className="py-1 pr-2">
                    {f.tier} <span className="font-mono text-muted-foreground">{f.contract_id}</span>
                  </td>
                  <td className="py-1 pr-2 text-right">{fmtEur(f.billed_ht)}</td>
                  <td className="py-1 pr-2 text-right font-semibold text-red-700">{f.certain ? fmtEur(f.refund_ht) : ''}</td>
                  <td className="py-1 pl-3 text-slate-700">{f.rule}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">{data.method}</p>
      </div>
    </div>
  )
}
