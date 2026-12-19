import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowRightIcon, CalendarDaysIcon, PackageIcon, RefreshCwIcon, WrenchIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { BranchBadge } from '@/components/BranchBadge'
import { Empty, ErrorBox } from '@/components/Section'
import { SourceTag } from '@/components/SourceTag'
import { JobStatusBadge, PriorityBadge } from '@/components/StatusBadge'
import { TimelineStep } from '@/components/TimelineStep'
import { JobControls } from '@/components/JobControls'
import { CallAgentPanel } from '@/components/CallAgentPanel'
import { BoardActivity } from '@/components/BoardActivity'
import { api, type Branch, type Job, type JobStatus, type Timeline } from '@/lib/api'
import { fmtDate, fmtShortDate } from '@/lib/format'
import { cn } from '@/lib/utils'

const DAYS = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']
const DAY_LABEL = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric' })
const BOARD_SOURCE = 'interventions/interventions_planifiees.csv'

export function DispatchPage({
  jobId,
  onSelectJob,
  onOpenCustomer,
}: {
  jobId: string | null
  onSelectJob: (id: string) => void
  onOpenCustomer: (id: string) => void
}) {
  const [day, setDay] = useState<string>('')
  const [branch, setBranch] = useState<Branch | ''>('')
  const [status, setStatus] = useState<JobStatus | ''>('')
  const [jobs, setJobs] = useState<Job[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [boardVersion, setBoardVersion] = useState(0)
  const bumpBoard = useCallback(() => setBoardVersion((n) => n + 1), [])

  useEffect(() => {
    let alive = true
    setJobs(null)
    setError(null)
    api
      .jobs({ date: day || undefined, branch: branch || undefined, status: status || undefined })
      .then((r) => alive && setJobs(r.jobs ?? []))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      alive = false
    }
  }, [day, branch, status, reload, boardVersion])

  const sorted = useMemo(
    () =>
      [...(jobs ?? [])].sort(
        (a, b) => (a.date ?? '').localeCompare(b.date ?? '') || (a.slot ?? '').localeCompare(b.slot ?? ''),
      ),
    [jobs],
  )

  return (
    <div className="space-y-4">
      <BoardActivity onBoardChange={bumpBoard} onSelectJob={onSelectJob} />

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-xs">
        <FilterGroup label="Day">
          <Seg active={day === ''} onClick={() => setDay('')}>
            All
          </Seg>
          {DAYS.map((d) => (
            <Seg key={d} active={day === d} onClick={() => setDay(d)}>
              {DAY_LABEL.format(new Date(d + 'T00:00'))}
            </Seg>
          ))}
        </FilterGroup>
        <FilterGroup label="Branch">
          <Seg active={branch === ''} onClick={() => setBranch('')}>
            All
          </Seg>
          <Seg active={branch === 'paris'} onClick={() => setBranch('paris')}>
            Paris
          </Seg>
          <Seg active={branch === 'lyon'} onClick={() => setBranch('lyon')}>
            Lyon
          </Seg>
        </FilterGroup>
        <FilterGroup label="Status">
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as JobStatus | '')}
            className="h-7 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
            aria-label="Filter by status"
          >
            <option value="">All statuses</option>
            <option value="planifiee">Scheduled</option>
            <option value="en_cours">In progress</option>
            <option value="en_attente_piece">Waiting for part</option>
            <option value="terminee">Job done</option>
          </select>
        </FilterGroup>
        <Button size="icon-sm" variant="ghost" className="ml-auto text-slate-500" title="Refresh" aria-label="Refresh" onClick={() => setReload((n) => n + 1)}>
          <RefreshCwIcon />
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        {/* Board */}
        <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs lg:max-h-[calc(100vh-13rem)]">
          <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              Scheduled jobs
              {jobs && (
                <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                  {jobs.length}
                </span>
              )}
            </h3>
            <SourceTag source={BOARD_SOURCE} />
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {error && (
              <div className="p-4">
                <ErrorBox>
                  <span className="block font-medium">Could not load the schedule</span>
                  <span className="block">{error}</span>
                </ErrorBox>
              </div>
            )}
            {!error && !jobs && (
              <div className="space-y-2 p-4">
                {Array.from({ length: 8 }).map((_, i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            )}
            {jobs && jobs.length === 0 && <Empty>No jobs match these filters.</Empty>}
            {sorted.length > 0 && (
              <ul className="divide-y divide-slate-100">
                {sorted.map((j) => (
                  <li key={j.id}>
                    <button
                      type="button"
                      onClick={() => onSelectJob(j.id)}
                      className={cn(
                        'grid w-full grid-cols-[4.75rem_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-2.5 text-left transition-colors hover:bg-slate-50',
                        jobId === j.id && 'bg-indigo-50 ring-1 ring-inset ring-indigo-200 hover:bg-indigo-50',
                      )}
                    >
                      <div className="text-xs leading-tight">
                        <div className="font-medium text-slate-900">{fmtShortDate(j.date).replace(/ 2026$/, '')}</div>
                        <div className="mt-0.5 tabular-nums text-slate-500">{j.slot || 'No slot'}</div>
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium text-slate-900">
                            {j.customer_name || j.customer_id || 'Unknown customer'}
                          </span>
                          <BranchBadge branch={j.branch} className="h-4 text-[10px]" />
                        </div>
                        <div className="mt-0.5 flex min-w-0 items-center gap-x-2 text-xs text-slate-500">
                          <span className="shrink-0 font-mono">{j.id}</span>
                          <span className="h-3 w-px shrink-0 bg-slate-200" />
                          <span className="truncate">{j.type_label || j.type || 'Type not set'}</span>
                          <span className="h-3 w-px shrink-0 bg-slate-200" />
                          <span className="truncate">{j.technician_name || j.technician || 'Technician not assigned'}</span>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <JobStatusBadge status={j.status} label={j.status_label} />
                        <PriorityBadge priority={j.priority} />
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Timeline */}
        <section className="min-w-0">
          {jobId ? (
            <JobTimeline key={jobId} jobId={jobId} onOpenCustomer={onOpenCustomer} boardVersion={boardVersion} />
          ) : (
            <div className="flex h-64 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-200 bg-white text-center">
              <span className="flex size-10 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                <CalendarDaysIcon className="size-5" />
              </span>
              <div>
                <div className="text-sm font-semibold text-slate-900">No job selected</div>
                <div className="text-sm text-slate-500">Select a job to see its step-by-step tracking.</div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}

function JobTimeline({
  jobId,
  onOpenCustomer,
  boardVersion,
}: {
  jobId: string
  onOpenCustomer: (id: string) => void
  boardVersion: number
}) {
  const [data, setData] = useState<Timeline | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const refresh = () => setTick((n) => n + 1)

  // While an automatic email is on its way, re-read the timeline every 1.5 s.
  const pending = (data?.board?.events ?? []).some((e) => e.notification.state === 'queued' || e.notification.state === 'sending')
  useEffect(() => {
    if (!pending) return
    const t = setTimeout(refresh, 1500)
    return () => clearTimeout(t)
  }, [pending, data])

  useEffect(() => {
    let alive = true
    api
      .timeline(jobId)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      alive = false
    }
  }, [jobId, tick, boardVersion])

  if (error)
    return (
      <ErrorBox>
        <span className="block font-medium">Could not load tracking for {jobId}</span>
        <span className="block">{error}</span>
      </ErrorBox>
    )
  if (!data)
    return (
      <div className="space-y-3">
        <Skeleton className="h-28 w-full" />
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-20 w-full" />
        ))}
      </div>
    )

  const { job, customer, equipment, part, origin_visit: visit } = data
  const steps = data.steps ?? []
  const customerId = customer?.id ?? job.customer_id

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-medium text-slate-500">{job.id}</span>
          <JobStatusBadge status={job.status} label={job.status_label} />
          <PriorityBadge priority={job.priority} />
          <BranchBadge branch={job.branch ?? customer?.branch} />
          <span className="ml-auto">
            <SourceTag source={job.source ?? BOARD_SOURCE} />
          </span>
        </div>
        <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          {customerId ? (
            <button
              type="button"
              onClick={() => onOpenCustomer(customerId)}
              className="inline-flex items-center gap-1 text-base font-semibold text-slate-900 hover:text-indigo-700"
              title="Open customer file"
            >
              {customer?.name || job.customer_name || customerId}
              <ArrowRightIcon className="size-3.5 text-indigo-600" />
            </button>
          ) : (
            <span className="text-base font-semibold text-slate-900">{job.customer_name || 'Unknown customer'}</span>
          )}
          {customer?.city && <span className="text-sm text-slate-500">{customer.city}</span>}
        </div>

        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-slate-100 pt-3 sm:grid-cols-4">
          <Field label="Date">{fmtDate(job.date)}</Field>
          <Field label="Slot">{job.slot || 'Not set'}</Field>
          <Field label="Type">{job.type_label || job.type || 'Not set'}</Field>
          <Field label="Technician">{job.technician_name || job.technician || 'Not assigned'}</Field>
        </dl>

        {(equipment || part) && (
          <div className="mt-3 grid gap-3 border-t border-slate-100 pt-3 text-xs sm:grid-cols-2">
            {equipment && (
              <div className="flex items-start gap-2">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                  <WrenchIcon className="size-3.5" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900">
                    {[equipment.type, equipment.brand, equipment.model].filter(Boolean).join(' ') || equipment.id}
                  </div>
                  <div className="flex flex-wrap gap-x-2 text-slate-500">
                    <span className="font-mono">{equipment.id}</span>
                    {equipment.location && <span>{equipment.location}</span>}
                  </div>
                </div>
              </div>
            )}
            {part && (
              <div className="flex items-start gap-2">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                  <PackageIcon className="size-3.5" />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-sm font-medium text-slate-900">{part.label || 'Part'}</span>
                    <span className="font-mono text-slate-500">{part.ref}</span>
                  </div>
                  <div className="flex flex-wrap gap-x-3 text-slate-500">
                    <span>
                      Paris stock <span className="font-medium text-slate-900">{part.stock_paris ?? 'unknown'}</span>
                    </span>
                    <span>
                      Lyon stock <span className="font-medium text-slate-900">{part.stock_lyon ?? 'unknown'}</span>
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {visit && (
          <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-medium text-slate-900">
                Original visit <span className="font-mono font-normal text-slate-500">{visit.id}</span>
              </span>
              <span className="text-slate-500">{fmtDate(visit.date)}</span>
              {visit.technician && <span className="text-slate-500">{visit.technician}</span>}
            </div>
            {visit.summary && <p className="mt-1 text-slate-700">{visit.summary}</p>}
            <div className="mt-1">
              <SourceTag source={visit.source} />
            </div>
          </div>
        )}
        {job.dispatch_note && (
          <div className="mt-3 text-xs">
            <div className="font-medium text-slate-500">Dispatch note</div>
            <p className="mt-0.5 border-l-2 border-slate-200 pl-2.5 italic text-slate-700">“{job.dispatch_note}”</p>
          </div>
        )}
      </div>

      <JobControls key={`${job.status}-${job.date}-${job.slot}`} data={data} onChanged={refresh} />
      <CallAgentPanel jobId={job.id} onChanged={refresh} />

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-slate-900">Customer updates</h3>
          {data.board && !data.board.auto_send && (
            <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
              Auto-send is off
            </span>
          )}
        </div>
        <p className="mt-0.5 mb-4 text-xs text-slate-500">Emails are sent automatically when the job moves.</p>
        {steps.length === 0 ? (
          <Empty>No steps available for this job.</Empty>
        ) : (
          <ol>
            {steps.map((s, i) => (
              <TimelineStep key={s.key} jobId={job.id} step={s} isLast={i === steps.length - 1} />
            ))}
          </ol>
        )}
      </div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-900">{children}</dd>
    </div>
  )
}

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs font-medium text-slate-500">{label}</span>
      <div className="flex flex-wrap gap-0.5">{children}</div>
    </div>
  )
}

function Seg({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'h-7 rounded-md px-2.5 text-xs font-medium capitalize transition-colors',
        active ? 'bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-200' : 'text-slate-600 hover:bg-slate-100',
      )}
    >
      {children}
    </button>
  )
}
