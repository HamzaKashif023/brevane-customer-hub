import { useEffect, useMemo, useState } from 'react'
import { ArrowRightIcon, CalendarDaysIcon, InfoIcon, PackageIcon, RefreshCwIcon, WrenchIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { BranchBadge } from '@/components/BranchBadge'
import { Empty, ErrorBox } from '@/components/Section'
import { SourceTag } from '@/components/SourceTag'
import { JobStatusBadge, PriorityBadge } from '@/components/StatusBadge'
import { TimelineStep } from '@/components/TimelineStep'
import { api, type Branch, type Job, type JobStatus, type Timeline } from '@/lib/api'
import { fmtDate, fmtShortDate } from '@/lib/format'
import { cn } from '@/lib/utils'

const DAYS = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']
const DAY_LABEL = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric' })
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
  }, [day, branch, status, reload])

  const sorted = useMemo(
    () =>
      [...(jobs ?? [])].sort(
        (a, b) => (a.date ?? '').localeCompare(b.date ?? '') || (a.slot ?? '').localeCompare(b.slot ?? ''),
      ),
    [jobs],
  )

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2 rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
        <InfoIcon className="mt-px size-3.5 shrink-0" />
        <span>
          <strong>Démo :</strong> tous les e-mails partent vers une boîte de démonstration, jamais vers les vrais clients. SMS
          simulés.
        </span>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border bg-card px-3 py-2">
        <FilterGroup label="Jour">
          <Seg active={day === ''} onClick={() => setDay('')}>
            Tous
          </Seg>
          {DAYS.map((d) => (
            <Seg key={d} active={day === d} onClick={() => setDay(d)}>
              {DAY_LABEL.format(new Date(d + 'T00:00'))}
            </Seg>
          ))}
        </FilterGroup>
        <FilterGroup label="Agence">
          <Seg active={branch === ''} onClick={() => setBranch('')}>
            Toutes
          </Seg>
          <Seg active={branch === 'paris'} onClick={() => setBranch('paris')}>
            Paris
          </Seg>
          <Seg active={branch === 'lyon'} onClick={() => setBranch('lyon')}>
            Lyon
          </Seg>
        </FilterGroup>
        <FilterGroup label="Statut">
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as JobStatus | '')}
            className="h-7 rounded-md border border-input bg-white px-2 text-xs"
            aria-label="Filtrer par statut"
          >
            <option value="">Tous les statuts</option>
            <option value="planifiee">Planifiée</option>
            <option value="en_cours">En cours</option>
            <option value="en_attente_piece">En attente de pièce</option>
          </select>
        </FilterGroup>
        <Button size="icon-sm" variant="ghost" className="ml-auto" title="Actualiser" onClick={() => setReload((n) => n + 1)}>
          <RefreshCwIcon />
        </Button>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        {/* Board */}
        <section className="flex min-h-0 flex-col rounded-lg border bg-card lg:max-h-[calc(100vh-13rem)]">
          <header className="flex items-center justify-between gap-2 border-b px-3 py-2">
            <h3 className="text-sm font-semibold">
              Interventions planifiées
              {jobs && <span className="ml-1.5 font-normal text-muted-foreground">({jobs.length})</span>}
            </h3>
            <SourceTag source={BOARD_SOURCE} />
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {error && (
              <div className="p-3">
                <ErrorBox>Impossible de charger le planning : {error}</ErrorBox>
              </div>
            )}
            {!error && !jobs && (
              <div className="space-y-2 p-3">
                {Array.from({ length: 8 }).map((_, i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            )}
            {jobs && jobs.length === 0 && <Empty>Aucune intervention pour ces filtres.</Empty>}
            {sorted.length > 0 && (
              <ul className="divide-y">
                {sorted.map((j) => (
                  <li key={j.id}>
                    <button
                      type="button"
                      onClick={() => onSelectJob(j.id)}
                      className={cn(
                        'grid w-full grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-x-2 px-3 py-1.5 text-left hover:bg-muted/60',
                        jobId === j.id && 'bg-indigo-50 hover:bg-indigo-50',
                      )}
                    >
                      <div className="text-xs leading-tight">
                        <div className="font-medium">{fmtShortDate(j.date).replace(/ 2026$/, '')}</div>
                        <div className="text-muted-foreground">{j.slot || '—'}</div>
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-medium">{j.customer_name || j.customer_id || '—'}</span>
                          <BranchBadge branch={j.branch} className="h-4 text-[10px]" />
                        </div>
                        <div className="truncate text-[11px] text-muted-foreground">
                          <span className="font-mono">{j.id}</span>
                          {` · ${j.type_label_fr || j.type || '—'}`}
                          {` · ${j.technician_name || j.technician || 'technicien non affecté'}`}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-0.5">
                        <JobStatusBadge status={j.status} label={j.status_label_fr} />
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
            <JobTimeline key={jobId} jobId={jobId} onOpenCustomer={onOpenCustomer} />
          ) : (
            <div className="flex h-64 flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-sm text-muted-foreground">
              <CalendarDaysIcon className="size-6" />
              Sélectionnez une intervention pour voir son suivi étape par étape.
            </div>
          )}
        </section>
      </div>
    </div>
  )
}

function JobTimeline({ jobId, onOpenCustomer }: { jobId: string; onOpenCustomer: (id: string) => void }) {
  const [data, setData] = useState<Timeline | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    api
      .timeline(jobId)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      alive = false
    }
  }, [jobId])

  if (error) return <ErrorBox>Impossible de charger le suivi de {jobId} : {error}</ErrorBox>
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
    <div className="space-y-3">
      <div className="rounded-lg border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-semibold">{job.id}</span>
          <JobStatusBadge status={job.status} label={job.status_label_fr} />
          <PriorityBadge priority={job.priority} />
          <BranchBadge branch={job.branch ?? customer?.branch} />
          <span className="ml-auto">
            <SourceTag source={job.source ?? BOARD_SOURCE} />
          </span>
        </div>
        <div className="mt-1 text-sm">
          {customerId ? (
            <button
              type="button"
              onClick={() => onOpenCustomer(customerId)}
              className="inline-flex items-center gap-1 font-medium text-indigo-700 hover:underline"
              title="Ouvrir la fiche client"
            >
              {customer?.name || job.customer_name || customerId}
              <ArrowRightIcon className="size-3" />
            </button>
          ) : (
            <span className="font-medium">{job.customer_name || '—'}</span>
          )}
          {customer?.city && <span className="text-muted-foreground"> · {customer.city}</span>}
        </div>
        <div className="mt-0.5 text-xs text-muted-foreground">
          {fmtDate(job.date)}
          {job.slot && ` · ${job.slot}`} · {job.type_label_fr || job.type || '—'} ·{' '}
          {job.technician_name || job.technician || 'technicien non affecté'}
        </div>

        <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
          {equipment && (
            <div className="flex items-start gap-1.5">
              <WrenchIcon className="mt-0.5 size-3.5 text-muted-foreground" />
              <div>
                <div className="font-medium">
                  {[equipment.type, equipment.brand, equipment.model].filter(Boolean).join(' · ') || equipment.id}
                </div>
                <div className="text-muted-foreground">
                  <span className="font-mono">{equipment.id}</span>
                  {equipment.location && ` · ${equipment.location}`}
                </div>
              </div>
            </div>
          )}
          {part && (
            <div className="flex items-start gap-1.5">
              <PackageIcon className="mt-0.5 size-3.5 text-muted-foreground" />
              <div>
                <div className="font-medium">
                  {part.label || 'Pièce'} <span className="font-mono font-normal">({part.ref})</span>
                </div>
                <div className="text-muted-foreground">
                  Stock Paris : {part.stock_paris ?? '—'} · Stock Lyon : {part.stock_lyon ?? '—'}
                </div>
              </div>
            </div>
          )}
        </div>

        {visit && (
          <div className="mt-2 rounded-md bg-slate-50 px-2 py-1.5 text-xs">
            <div>
              <span className="font-medium">Visite d’origine {visit.id}</span>
              <span className="text-muted-foreground">
                {' '}
                · {fmtDate(visit.date)}
                {visit.technician && ` · ${visit.technician}`}
              </span>
            </div>
            {visit.summary && <p className="text-slate-700">{visit.summary}</p>}
            <SourceTag source={visit.source} />
          </div>
        )}
        {job.dispatch_note && (
          <p className="mt-2 text-xs text-slate-700">
            <span className="text-muted-foreground">Note dispatch : </span>
            <span className="italic">« {job.dispatch_note} »</span>
          </p>
        )}
      </div>

      <div>
        <h3 className="mb-2 text-sm font-semibold">Suivi client</h3>
        {steps.length === 0 ? (
          <Empty>Aucune étape disponible pour cette intervention.</Empty>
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

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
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
        'h-7 rounded-md px-2 text-xs capitalize transition-colors',
        active ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-muted',
      )}
    >
      {children}
    </button>
  )
}
