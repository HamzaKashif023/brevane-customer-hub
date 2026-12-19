import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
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
    ['sheets', 'Job sheets to invoices', ScanLineIcon],
  ]
  return (
    <div className="space-y-4">
      <div className="inline-flex max-w-full flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
        {tabs.map(([t, label, Icon]) => (
          <button
            key={t}
            type="button"
            onClick={() => onTab(t)}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors',
              tab === t ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900',
            )}
          >
            <Icon className={cn('size-4', tab === t ? 'text-indigo-600' : 'text-slate-400')} />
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
  if (!id) return <span className="text-slate-500">Unknown caller</span>
  return (
    <button type="button" onClick={() => onOpen(id)} className="text-left font-medium text-indigo-600 hover:underline">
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
    return { kind: started <= dl ? 'met' : 'missed', pct: 100, left: Infinity, label: `Technician started ${hhmm(started)}` }
  const pct = ((now - req) / Math.max(1, dl - req)) * 100
  const left = dl - now
  const h = Math.floor(Math.abs(left) / 3600000)
  const m = Math.round((Math.abs(left) % 3600000) / 60000)
  return {
    kind: pct >= 100 ? 'late' : pct >= 75 ? 'orange' : pct >= 50 ? 'yellow' : 'green',
    pct,
    left,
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

  // rows glide to their new place when the order changes
  const listRef = useRef<HTMLUListElement>(null)
  const tops = useRef(new Map<string, number>())
  useLayoutEffect(() => {
    const next = new Map<string, number>()
    listRef.current?.querySelectorAll<HTMLElement>('[data-flip]').forEach((el) => {
      const id = el.dataset.flip!
      const top = el.offsetTop
      const prev = tops.current.get(id)
      next.set(id, top)
      if (prev !== undefined && prev !== top)
        el.animate([{ transform: `translateY(${prev - top}px)` }, { transform: 'translateY(0)' }], { duration: 350, easing: 'ease-out' })
    })
    tops.current = next
  })

  if (error) return <ErrorBox>{error}</ErrorBox>
  if (!data || !range || now === null) return <Loading />
  // most urgent first: broken and still open at the very top, then the least time left; finished jobs sink to the bottom
  const rank = (k: string) => (k === 'met' ? 2 : k === 'missed' ? 1 : 0)
  const visible = data.jobs
    .map((j) => ({ j, s: clockState(j, now) }))
    .filter((x) => x.s)
    .sort((a, b) => rank(a.s!.kind) - rank(b.s!.kind) || a.s!.left - b.s!.left || ms(a.j.requested) - ms(b.j.requested))

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {data.stats.map((s) => (
          <div key={s.promise} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="text-xs font-medium text-slate-500">{s.promise}</div>
            <div className={cn('mt-1 text-2xl font-semibold tabular-nums', s.late_pct >= 50 ? 'text-red-600' : s.late_pct >= 25 ? 'text-amber-600' : 'text-slate-900')}>
              {s.late_pct}% <span className="text-sm font-medium text-slate-500">late</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {s.late.toLocaleString('en-GB')} of {s.jobs.toLocaleString('en-GB')} Paris breakdowns, 24 months
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Every open breakdown with a countdown to its contract promise</h3>
            <div className="mt-0.5 text-xs font-medium text-slate-500">
              {new Date(data.day).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            </div>
          </div>
          <span className="ml-auto">
            <SourceTag source={data.source} />
          </span>
        </div>
        <div className="mt-3 flex items-center gap-3 rounded-lg bg-slate-50 px-3 py-2">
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
            className="flex-1 accent-indigo-600"
            aria-label="Time of day"
          />
          <span className="w-14 text-right text-lg font-semibold text-slate-900 tabular-nums">{hhmm(now)}</span>
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
          {[
            ['green', 'under 50% of the time used'],
            ['yellow', '50 to 75%'],
            ['orange', '75 to 100%, alert the scheduler'],
            ['late', 'promise broken'],
          ].map(([k, l]) => (
            <span key={k} className="inline-flex items-center gap-1.5">
              <span className={cn('size-2 rounded-full', CLOCK_STYLE[k])} />
              {l}
            </span>
          ))}
        </div>

        {visible.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">No breakdown requested yet at {hhmm(now)}.</p>
        ) : (
          <ul ref={listRef} className="mt-3 divide-y divide-slate-100">
            {visible.map(({ j, s }) => (
              <li key={j.visit_id} data-flip={j.visit_id} className="-mx-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-2 py-2.5 text-sm hover:bg-slate-50">
                <span className={cn('size-2.5 shrink-0 rounded-full', CLOCK_STYLE[s!.kind])} />
                <span className="w-44 min-w-0 truncate">
                  <CustomerLink id={j.customer_id} name={j.customer_name} onOpen={onOpenCustomer} />
                </span>
                <span className="font-mono text-xs text-slate-500">{j.visit_id}</span>
                <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">{j.promise}</span>
                <span className="text-xs text-slate-500">
                  requested <span className="text-slate-700 tabular-nums">{hhmm(ms(j.requested))}</span>
                </span>
                <span className="h-3 w-px bg-slate-200" />
                <span className="text-xs text-slate-500">
                  due{' '}
                  <span className="text-slate-700 tabular-nums">
                    {new Date(j.deadline).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}
                  </span>
                </span>
                <div className="ml-auto flex w-64 items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                    <div className={cn('h-full', CLOCK_STYLE[s!.kind])} style={{ width: `${Math.min(100, s!.pct)}%` }} />
                  </div>
                  <span className={cn('w-36 text-right text-xs tabular-nums', s!.kind === 'late' || s!.kind === 'missed' ? 'font-semibold text-red-600' : 'text-slate-700')}>
                    {s!.label}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 border-t border-slate-100 pt-3">
          <div className="text-xs font-medium text-slate-500">Promises</div>
          <dl className="mt-2 grid gap-x-6 gap-y-2 text-xs sm:grid-cols-2 lg:grid-cols-5">
            {Object.entries(data.rules).map(([k, v]) => (
              <div key={k}>
                <dt className="font-medium text-slate-900 capitalize">{k}</dt>
                <dd className="text-slate-500">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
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
    <div className="space-y-4">
      <LiveMissed onOpenCustomer={onOpenCustomer} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          [`${st.calls_in_window}`, 'Support calls', `${day}, ${data.window}`],
          [`${st.missed_calls}`, 'Missed', 'calls nobody answered'],
          [`${st.missed_callers}`, 'Customers to call back', 'one entry per caller'],
          [`${st.never_got_through}`, 'Never got through', 'no answered call that day'],
        ].map(([n, l, sub]) => (
          <div key={l} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="text-xs font-medium text-slate-500">{l}</div>
            <div className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">{n}</div>
            <div className="mt-1 text-xs text-slate-500">{sub}</div>
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900">Callback queue, most urgent first</h3>
            <div className="mt-0.5 text-xs text-slate-500">{data.ranking}. Every missed caller gets an instant text.</div>
          </div>
          <span className="ml-auto">
            <SourceTag source="telephonie/appels_aircall.csv" />
          </span>
        </div>
        <ol className="mt-2 divide-y divide-slate-100">
          {data.queue.map((q, i) => {
            const isDone = done.has(q.phone)
            return (
              <li key={q.phone} className={cn('-mx-2 grid items-start gap-3 rounded-md px-2 py-3 text-sm hover:bg-slate-50 md:grid-cols-[1.5rem_1fr_1fr_auto]', isDone && 'opacity-50')}>
                <span className="text-xs font-medium text-slate-400 tabular-nums">{i + 1}</span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <CustomerLink id={q.customer_id} name={q.customer_name} onOpen={onOpenCustomer} />
                    <BranchBadge branch={(q.queue === 'SAV Lyon' ? 'lyon' : 'paris') as Branch} />
                    {q.tier ? (
                      <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium', q.tier === 'Premium' ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-700')}>
                        {q.tier}
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded-full bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-500 ring-1 ring-slate-200 ring-inset">no contract</span>
                    )}
                    {q.open_job && <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">open job {q.open_job}</span>}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span className="tabular-nums">{q.phone}</span>
                    <span className="h-3 w-px bg-slate-200" />
                    <span>
                      missed {q.missed_count}× at <span className="tabular-nums">{q.missed_at.join(', ')}</span>
                    </span>
                    <span className="h-3 w-px bg-slate-200" />
                    <span className="text-slate-700">{q.what_happened}</span>
                  </div>
                </div>
                <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                  <div className="mb-0.5 font-medium text-slate-500">Instant text</div>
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
            toast.warning('Missed call added to the callback list.')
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
    <div className="rounded-xl border border-red-200 bg-white p-4 shadow-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="relative flex size-2.5">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-red-400 opacity-75" />
          <span className="relative inline-flex size-2.5 rounded-full bg-red-500" />
        </span>
        <h3 className="text-sm font-semibold text-slate-900">Missed on the live line today</h3>
        <span className="inline-flex items-center rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">Live</span>
        <span className="w-full text-xs text-slate-500">Updates by itself. A caller who hangs up before anyone answers lands here, ranked.</span>
      </div>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">No missed calls on the live line yet.</p>
      ) : (
        <ol className="mt-2 divide-y divide-slate-100">
          {[...items]
            .sort((a, b) => Number(!!a.called_back) - Number(!!b.called_back) || b.score - a.score)
            .map((q) => (
              <li
                key={q.id}
                className={cn(
                  '-mx-2 grid items-start gap-3 rounded-md px-2 py-3 text-sm md:grid-cols-[1fr_1fr_auto]',
                  q.called_back && 'opacity-50',
                  q.id != null && fresh.has(q.id) && 'animate-in fade-in slide-in-from-top-2 bg-red-50/60',
                )}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <PhoneMissedIcon className="size-4 text-red-500" />
                    <CustomerLink id={q.customer_id} name={q.customer_name} onOpen={onOpenCustomer} />
                    {q.tier ? (
                      <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium', q.tier === 'Premium' ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-700')}>
                        {q.tier}
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded-full bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-500 ring-1 ring-slate-200 ring-inset">no contract</span>
                    )}
                    {q.open_job && <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">open job {q.open_job}</span>}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span className="tabular-nums">{q.phone}</span>
                    <span className="h-3 w-px bg-slate-200" />
                    <span>
                      missed at <span className="tabular-nums">{q.missed_at.join(', ')}</span>
                    </span>
                    <span className="h-3 w-px bg-slate-200" />
                    <span className="text-slate-700">{q.what_happened}</span>
                  </div>
                </div>
                <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                  <div className="mb-0.5 font-medium text-slate-500">Instant text</div>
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
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 shadow-xs">
          <div className="text-xs font-medium text-red-700">Refunds owed to contract customers</div>
          <div className="mt-1 text-2xl font-semibold text-red-700 tabular-nums">
            {fmtEur(total)} <span className="text-sm font-medium">excl. VAT</span>
          </div>
          <div className="mt-1 text-xs text-red-700/80">visits the contract says cost €0, 24 months</div>
        </div>
        {(['paris', 'lyon'] as const).map((b) =>
          data.summary[b] ? (
            <div key={b} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <BranchBadge branch={b} />
                <span>refunds</span>
              </div>
              <div className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">
                {fmtEur(data.summary[b].refund_ht)}{' '}
                <span className="text-sm font-medium text-slate-500">on {data.summary[b].refund_invoices} invoices</span>
              </div>
              <div className="mt-1 text-xs text-slate-500">
                plus {data.summary[b].review_invoices} invoices to review ({fmtEur(data.summary[b].review_billed_ht)} billed)
              </div>
            </div>
          ) : null,
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="inline-flex gap-1 rounded-lg bg-slate-100 p-1">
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
              className={cn('h-7 rounded-md px-2.5 font-medium', show === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900')}
            >
              {l}
            </button>
          ))}
          </div>
          <div className="inline-flex gap-1 rounded-lg bg-slate-100 p-1">
          {(['', 'paris', 'lyon'] as const).map((b) => (
            <button
              key={b || 'all'}
              type="button"
              onClick={() => setBranch(b)}
              className={cn('h-7 rounded-md px-2.5 font-medium capitalize', branch === b ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900')}
            >
              {b || 'All'}
            </button>
          ))}
          </div>
          <span className="ml-auto font-medium text-slate-500 tabular-nums">{items.length} shown</span>
        </div>
        <div className="mt-3 max-h-[560px] overflow-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 border-b border-slate-200 bg-white text-left text-xs text-slate-500">
              <tr>
                <th className="py-2 font-medium">Invoice</th>
                <th className="py-2 font-medium">Customer</th>
                <th className="py-2 font-medium">Visit</th>
                <th className="py-2 font-medium">Contract</th>
                <th className="py-2 text-right font-medium">Billed excl. VAT</th>
                <th className="py-2 text-right font-medium">{show === 'refund' ? 'Refund' : ''}</th>
                <th className="py-2 pl-3 font-medium">Why</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((f) => (
                <tr key={f.invoice_id} className="align-top hover:bg-slate-50">
                  <td className="py-2 pr-2 font-mono">
                    {f.invoice_id}
                    <div className="font-sans text-slate-500">{f.date}</div>
                  </td>
                  <td className="py-2 pr-2">
                    <CustomerLink id={f.customer_id} name={f.customer_name} onOpen={onOpenCustomer} />
                  </td>
                  <td className="py-2 pr-2">
                    <span className="font-mono">{f.visit_id}</span>
                    <div className="text-slate-500">{f.visit_type.replace(/_/g, ' ')}</div>
                  </td>
                  <td className="py-2 pr-2">
                    <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium', f.tier === 'Premium' ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-700')}>{f.tier}</span>
                    <div className="mt-0.5 font-mono text-slate-500">{f.contract_id}</div>
                  </td>
                  <td className="py-2 pr-2 text-right text-slate-700 tabular-nums">{fmtEur(f.billed_ht)}</td>
                  <td className="py-2 pr-2 text-right font-semibold text-red-600 tabular-nums">{f.certain ? fmtEur(f.refund_ht) : ''}</td>
                  <td className="py-2 pl-3 text-slate-700">{f.rule}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-500">{data.method}</p>
      </div>
    </div>
  )
}
