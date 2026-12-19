import { useEffect, useState } from 'react'
import {
  ArrowRightIcon,
  Building2Icon,
  MailIcon,
  MapPinIcon,
  PaperclipIcon,
  PhoneIcon,
  PhoneIncomingIcon,
  PhoneMissedIcon,
  UserIcon,
  UsersIcon,
} from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { BranchBadge } from '@/components/BranchBadge'
import { CustomerSearch } from '@/components/CustomerSearch'
import { SimulateCallButton } from '@/components/IncomingCall'
import { Empty, ErrorBox, Section } from '@/components/Section'
import { SourceTag } from '@/components/SourceTag'
import { InvoiceStatusBadge, JobStatusBadge, PriorityBadge } from '@/components/StatusBadge'
import { api, type CustomerDetail } from '@/lib/api'
import { fmtDate, fmtDateTime, fmtDuration, fmtEur, fmtShortDate, contractStatusLabel, renewalLabel, jobTypeLabel } from '@/lib/format'
import { CustomerWarnings } from '@/components/CustomerWarnings'
import { cn } from '@/lib/utils'

export function CustomerPage({
  customerId,
  onSelectCustomer,
  onOpenJob,
}: {
  customerId: string | null
  onSelectCustomer: (id: string) => void
  onOpenJob: (jobId: string) => void
}) {
  return (
    <div className="grid h-full min-h-0 gap-4 lg:grid-cols-[340px_1fr]">
      <aside className="flex min-h-0 flex-col lg:max-h-[calc(100vh-7rem)]">
        <CustomerSearch selectedId={customerId} onSelect={onSelectCustomer} />
      </aside>
      <div className="min-w-0">
        {customerId ? (
          <CustomerView key={customerId} id={customerId} onSelectCustomer={onSelectCustomer} onOpenJob={onOpenJob} />
        ) : (
          <div className="flex h-64 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-300 bg-white/60 text-center">
            <span className="flex size-10 items-center justify-center rounded-full bg-slate-100 text-slate-500">
              <UsersIcon className="size-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900">No customer selected</p>
              <p className="mt-0.5 text-sm text-slate-500">Search for a customer, then select them to see their full file.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function CustomerView({
  id,
  onSelectCustomer,
  onOpenJob,
}: {
  id: string
  onSelectCustomer: (id: string) => void
  onOpenJob: (jobId: string) => void
}) {
  const [data, setData] = useState<CustomerDetail | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    api
      .customer(id)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      alive = false
    }
  }, [id])

  if (error)
    return (
      <ErrorBox>
        <div className="font-medium">Could not load customer file {id}</div>
        <div className="text-xs">{error}</div>
      </ErrorBox>
    )
  if (!data) return <CustomerSkeleton />

  const c = data.customer
  const related = data.related_ids ?? []
  const contracts = data.contracts ?? []
  const jobs = data.open_jobs ?? []
  const inv = data.invoices
  const invoices = inv?.items ?? []
  const calls = data.calls ?? []
  const emails = data.emails ?? []
  const address = [c.address, [c.postal_code, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')

  return (
    <div className="space-y-4">
      {/* Header */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span
              aria-hidden
              className="flex size-12 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-base font-semibold text-indigo-700"
            >
              {initials(c.name)}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-semibold text-slate-900">{c.name || 'Unnamed customer'}</h2>
                <BranchBadge branch={c.branch} />
                <span
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium',
                    c.active === false ? 'bg-slate-100 text-slate-700' : 'bg-emerald-50 text-emerald-700',
                  )}
                >
                  <span className={cn('size-1.5 rounded-full', c.active === false ? 'bg-slate-400' : 'bg-emerald-500')} />
                  {c.active === false ? 'Inactive' : c.active === true ? 'Active' : 'Status unknown'}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                <span className="font-mono">{c.id}</span>
                {c.group && <span>Group {c.group}</span>}
                {c.segment && <span>{c.segment}</span>}
                {c.created && <span>Customer since {fmtShortDate(c.created)}</span>}
              </div>
            </div>
          </div>
          <div className="flex flex-col items-end gap-2">
            <SimulateCallButton customerId={c.id} label="Test a call from this customer" variant="inline" />
            <SourceTag source={c.source} />
          </div>
        </div>

        <dl className="mt-4 grid gap-x-6 gap-y-3 border-t border-slate-100 pt-4 text-sm sm:grid-cols-2 xl:grid-cols-3">
          <Info icon={<MapPinIcon />} label="Address">
            {address || NONE}
          </Info>
          <Info icon={<UserIcon />} label="Contact">
            {c.contact || NONE}
          </Info>
          <Info icon={<PhoneIcon />} label="Phone">
            {c.phone ? (
              <a className="text-indigo-600 hover:underline" href={`tel:${c.phone.replace(/\s/g, '')}`}>
                {c.phone}
              </a>
            ) : (
              NONE
            )}
          </Info>
          <Info icon={<MailIcon />} label="Email">
            {c.email || NONE}
          </Info>
          <Info icon={<Building2Icon />} label="SIRET">
            {c.siret ? <span className="font-mono">{c.siret}</span> : NONE}
          </Info>
          {c.credit_limit != null && (
            <Info icon={<span className="text-xs">€</span>} label="Credit limit">
              {fmtEur(c.credit_limit)}
            </Info>
          )}
        </dl>

        {related.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs">
            <span className="font-medium text-amber-800">Same SIRET at the other branch</span>
            {related.map((rid) => (
              <button
                key={rid}
                type="button"
                onClick={() => onSelectCustomer(rid)}
                className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-white px-2 py-0.5 font-mono text-[11px] text-amber-800 hover:bg-amber-100"
              >
                {rid}
                <ArrowRightIcon className="size-3" />
              </button>
            ))}
          </div>
        )}
      </section>

      <CustomerWarnings customerId={c.id} />

      <div className="grid gap-4 xl:grid-cols-2">
        {/* Open jobs */}
        <Section title="Open jobs" count={jobs.length}>
          {jobs.length === 0 ? (
            <Empty>No open jobs.</Empty>
          ) : (
            <ul className="-mx-4 -my-4 divide-y divide-slate-100">
              {jobs.map((j) => (
                <li key={j.id}>
                  <button
                    type="button"
                    onClick={() => onOpenJob(j.id)}
                    className="group w-full space-y-1.5 px-4 py-3 text-left transition-colors hover:bg-slate-50"
                    title="Open the tracking view for this job"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-mono text-xs text-slate-900">{j.id}</span>
                      <JobStatusBadge status={j.status} label={j.status_label} />
                      {j.priority && <PriorityBadge priority={j.priority} />}
                      <span className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-indigo-600 opacity-70 group-hover:opacity-100">
                        Track <ArrowRightIcon className="size-3" />
                      </span>
                    </div>
                    <div className={META}>
                      <span>{fmtDate(j.date)}</span>
                      {j.slot && <span>{j.slot}</span>}
                      {j.type && <span>{jobTypeLabel(j.type)}</span>}
                      {j.technician && <span>{j.technician}</span>}
                      {j.equipment_id && (
                        <span>
                          Equipment <span className="font-mono">{j.equipment_id}</span>
                        </span>
                      )}
                    </div>
                    {j.part_expected && (
                      <div className="text-xs text-amber-800">
                        <span className="font-medium">Part expected</span> {j.part_expected}
                      </div>
                    )}
                    <div>
                      <SourceTag source={j.source} />
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Section>

        {/* Contracts */}
        <Section title="Contracts" count={contracts.length}>
          {contracts.length === 0 ? (
            <Empty>No maintenance contract.</Empty>
          ) : (
            <ul className="-my-4 divide-y divide-slate-100">
              {contracts.map((k) => (
                <li key={k.id} className="space-y-1.5 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-slate-900">{k.tier || 'Contract'}</span>
                    <span className="font-mono text-xs text-slate-500">{k.id}</span>
                    {k.status && <span className={CHIP}>{contractStatusLabel(k.status)}</span>}
                    <span className="ml-auto text-sm font-medium text-slate-900">
                      {fmtEur(k.annual_price_ht)} <span className="text-xs font-normal text-slate-500">excl. VAT per year</span>
                    </span>
                  </div>
                  <div className={META}>
                    <span>
                      From {fmtShortDate(k.start)} to {fmtShortDate(k.end)}
                    </span>
                    {k.renewal && (
                      <span>
                        Renewal <span className="font-medium text-slate-700">{renewalLabel(k.renewal)}</span>
                      </span>
                    )}
                    {k.machines != null && k.machines !== '' && (
                      <span>
                        Machines <span className="font-medium text-slate-700">{k.machines}</span>
                      </span>
                    )}
                  </div>
                  <SourceTag source={k.source} />
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      {/* Invoices */}
      <Section title="Invoices" count={invoices.length} right={<span className="text-xs text-slate-500">20 most recent</span>}>
        {inv && (
          <div className="mb-4 flex flex-wrap gap-3">
            <Stat
              tone={(inv.unpaid_count ?? 0) > 0 ? 'warn' : 'ok'}
              label="Unpaid"
              value={String(inv.unpaid_count ?? 0)}
              detail={`${fmtEur(inv.unpaid_total_ttc ?? 0)} incl. VAT`}
            />
            <Stat tone={(inv.overdue_count ?? 0) > 0 ? 'bad' : 'ok'} label="Overdue" value={String(inv.overdue_count ?? 0)} />
          </div>
        )}
        {invoices.length === 0 ? (
          <Empty>No invoices.</Empty>
        ) : (
          <div className="-mx-4 -mb-4 overflow-x-auto">
            <table className="w-full text-sm text-slate-700">
              <thead className="text-left text-xs font-medium text-slate-500">
                <tr className="border-y border-slate-100 bg-slate-50/60">
                  <th className="py-2 pr-3 pl-4 font-medium">No.</th>
                  <th className="py-2 pr-3 font-medium">Date</th>
                  <th className="py-2 pr-3 font-medium">Type</th>
                  <th className="py-2 pr-3 text-right font-medium">Excl. VAT</th>
                  <th className="py-2 pr-3 text-right font-medium">Incl. VAT</th>
                  <th className="py-2 pr-3 font-medium">Due</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-4 font-medium">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((f) => (
                  <tr key={f.id} className="align-top hover:bg-slate-50">
                    <td className="py-2 pr-3 pl-4 font-mono text-xs text-slate-900">{f.id}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{fmtShortDate(f.date)}</td>
                    <td className="py-2 pr-3">{f.nature || NONE}</td>
                    <td className="py-2 pr-3 text-right whitespace-nowrap tabular-nums">{fmtEur(f.total_ht)}</td>
                    <td className="py-2 pr-3 text-right font-medium whitespace-nowrap text-slate-900 tabular-nums">{fmtEur(f.total_ttc)}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">
                      {fmtShortDate(f.due)}
                      {f.paid_on && <div className="text-xs text-slate-500">Paid on {fmtShortDate(f.paid_on)}</div>}
                      {!!f.reminders && (
                        <div className="text-xs text-red-700">
                          {f.reminders} reminder{f.reminders > 1 ? 's' : ''}
                        </div>
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      <InvoiceStatusBadge status={f.status} />
                      {f.contract_check && (
                        <div
                          className={cn(
                            'mt-1 w-fit rounded-lg px-2 py-1 text-xs font-medium',
                            f.contract_check.certain ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800',
                          )}
                          title={f.contract_check.rule}
                        >
                          {f.contract_check.certain ? (
                            <>
                              <div>Should be €0 under {f.contract_check.tier}</div>
                              <div className="font-normal">Refund {fmtEur(f.contract_check.refund_ht)} excl. VAT</div>
                            </>
                          ) : (
                            `Check against ${f.contract_check.tier} contract`
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-2 pr-4">
                      <SourceTag source={f.source} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <div className="grid gap-4 xl:grid-cols-2">
        {/* Calls */}
        <Section title="Recent calls" count={calls.length}>
          {calls.length === 0 ? (
            <Empty>No calls recorded.</Empty>
          ) : (
            <ul className="-my-4 divide-y divide-slate-100">
              {calls.map((call, i) => (
                <li key={`${call.datetime}-${i}`} className="space-y-1 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    {call.answered === false ? (
                      <PhoneMissedIcon className="size-3.5 text-red-600" />
                    ) : (
                      <PhoneIncomingIcon className="size-3.5 text-emerald-600" />
                    )}
                    <span className="text-xs font-medium text-slate-900">{fmtDateTime(call.datetime)}</span>
                    {call.queue && <span className={CHIP}>{call.queue}</span>}
                    <span className="ml-auto flex items-center gap-x-3 text-xs text-slate-500">
                      {call.answered === false ? (
                        <span className="font-medium text-red-700">Missed</span>
                      ) : (
                        <span>Duration {fmtDuration(call.duration_s)}</span>
                      )}
                      {call.wait_s != null && <span>Wait {fmtDuration(call.wait_s)}</span>}
                    </span>
                  </div>
                  {(call.reason || call.agent) && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      {call.reason && <span className="font-medium text-slate-900">{call.reason}</span>}
                      {call.agent && (
                        <span className="text-slate-500">
                          Agent <span className="font-medium text-slate-700">{call.agent}</span>
                        </span>
                      )}
                    </div>
                  )}
                  {call.note && <p className="text-xs text-slate-500">{call.note}</p>}
                  <SourceTag source={call.source} />
                </li>
              ))}
            </ul>
          )}
        </Section>

        {/* Emails */}
        <Section title="Recent emails" count={emails.length}>
          {emails.length === 0 ? (
            <Empty>No emails linked to this customer.</Empty>
          ) : (
            <ul className="-my-4 divide-y divide-slate-100">
              {emails.map((m) => (
                <li key={m.id} className="space-y-1 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 truncate font-medium text-slate-900">{m.subject || '(no subject)'}</span>
                    {m.match && (
                      <span
                        className={cn(
                          'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium',
                          m.match === 'email address' ? 'bg-emerald-50 text-emerald-700' : 'bg-indigo-50 text-indigo-700',
                        )}
                        title="How this email was linked to the customer"
                      >
                        Linked by {m.match}
                      </span>
                    )}
                  </div>
                  <div className={META}>
                    <span>{fmtDateTime(m.datetime)}</span>
                    {m.mailbox && (
                      <span>
                        Mailbox <span className="font-medium text-slate-700">{m.mailbox}</span>
                      </span>
                    )}
                    {m.from && <span>From {m.from}</span>}
                  </div>
                  {m.snippet && <p className="line-clamp-2 text-xs text-slate-600">{m.snippet}</p>}
                  {m.attachments && m.attachments.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                      <PaperclipIcon className="size-3" />
                      {m.attachments.join(', ')}
                    </div>
                  )}
                  <SourceTag source={m.source} />
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  )
}

const NONE = <span className="text-slate-400">Not on file</span>
const META = 'flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500'
const CHIP = 'inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700'

function initials(name: string | null | undefined): string {
  const words = (name ?? '').split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '').slice(0, 2)
  return letters.toUpperCase() || '?'
}

function Info({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-2">
      <span className="mt-0.5 text-slate-400 [&_svg]:size-4">{icon}</span>
      <div className="min-w-0">
        <dt className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</dt>
        <dd className="break-words text-slate-900">{children}</dd>
      </div>
    </div>
  )
}

function Stat({ label, value, detail, tone }: { label: string; value: string; detail?: string; tone: 'ok' | 'warn' | 'bad' }) {
  return (
    <div
      className={cn(
        'min-w-32 rounded-lg px-3 py-2',
        tone === 'ok' && 'bg-emerald-50 text-emerald-700',
        tone === 'warn' && 'bg-amber-50 text-amber-800',
        tone === 'bad' && 'bg-red-50 text-red-700',
      )}
    >
      <div className="text-xs font-medium tracking-wide uppercase opacity-80">{label}</div>
      <div className="flex items-baseline gap-2">
        <span className="text-lg font-semibold tabular-nums">{value}</span>
        {detail && <span className="text-xs">{detail}</span>}
      </div>
    </div>
  )
}

function CustomerSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-40 w-full rounded-xl" />
      <div className="grid gap-4 xl:grid-cols-2">
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-32 rounded-xl" />
      </div>
      <Skeleton className="h-48 w-full rounded-xl" />
    </div>
  )
}
