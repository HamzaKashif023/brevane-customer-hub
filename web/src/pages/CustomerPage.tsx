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
          <div className="flex h-64 flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-sm text-muted-foreground">
            <UsersIcon className="size-6" />
            Search for a customer, then select them to see their full file.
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

  if (error) return <ErrorBox>Could not load customer file {id}: {error}</ErrorBox>
  if (!data) return <CustomerSkeleton />

  const c = data.customer
  const related = data.related_ids ?? []
  const contracts = data.contracts ?? []
  const jobs = data.open_jobs ?? []
  const inv = data.invoices
  const invoices = inv?.items ?? []
  const calls = data.calls ?? []
  const emails = data.emails ?? []

  return (
    <div className="space-y-3">
      {/* Header */}
      <section className="rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold">{c.name || 'Unnamed customer'}</h2>
              <BranchBadge branch={c.branch} />
              <span
                className={cn(
                  'inline-flex h-5 items-center rounded px-1.5 text-[11px] font-medium',
                  c.active === false ? 'bg-slate-200 text-slate-700' : 'bg-emerald-100 text-emerald-800',
                )}
              >
                {c.active === false ? 'Inactive' : c.active === true ? 'Active' : 'Status unknown'}
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
              <span className="font-mono">{c.id}</span>
              {c.group && <span>· Group {c.group}</span>}
              {c.segment && <span>· {c.segment}</span>}
              {c.created && <span>· customer since {fmtShortDate(c.created)}</span>}
            </div>
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <SourceTag source={c.source} />
            <SimulateCallButton customerId={c.id} label="Test a call from this customer" variant="inline" />
          </div>
        </div>

        <dl className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2 xl:grid-cols-3">
          <Info icon={<MapPinIcon />} label="Address">
            {[c.address, [c.postal_code, c.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') || '—'}
          </Info>
          <Info icon={<UserIcon />} label="Contact">
            {c.contact || '—'}
          </Info>
          <Info icon={<PhoneIcon />} label="Phone">
            {c.phone ? <a className="hover:underline" href={`tel:${c.phone.replace(/\s/g, '')}`}>{c.phone}</a> : '—'}
          </Info>
          <Info icon={<MailIcon />} label="Email">
            {c.email || '—'}
          </Info>
          <Info icon={<Building2Icon />} label="SIRET">
            <span className="font-mono">{c.siret || '—'}</span>
          </Info>
          {c.credit_limit != null && (
            <Info icon={<span className="text-xs">€</span>} label="Credit limit">
              {fmtEur(c.credit_limit)}
            </Info>
          )}
        </dl>

        {related.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-xs">
            <span className="text-amber-900">Same SIRET at the other branch:</span>
            {related.map((rid) => (
              <button
                key={rid}
                type="button"
                onClick={() => onSelectCustomer(rid)}
                className="inline-flex items-center gap-1 rounded border border-amber-300 bg-white px-1.5 py-0.5 font-mono text-[11px] text-amber-900 hover:bg-amber-100"
              >
                {rid}
                <ArrowRightIcon className="size-3" />
              </button>
            ))}
          </div>
        )}
      </section>

      <CustomerWarnings customerId={c.id} />

      <div className="grid gap-3 xl:grid-cols-2">
        {/* Open jobs */}
        <Section title="Open jobs" count={jobs.length}>
          {jobs.length === 0 ? (
            <Empty>No open jobs.</Empty>
          ) : (
            <ul className="-mx-1 space-y-1">
              {jobs.map((j) => (
                <li key={j.id}>
                  <button
                    type="button"
                    onClick={() => onOpenJob(j.id)}
                    className="group w-full rounded-md px-1 py-1.5 text-left hover:bg-muted/60"
                    title="Open the tracking view for this job"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 text-sm">
                      <span className="font-mono text-xs">{j.id}</span>
                      <JobStatusBadge status={j.status} label={j.status_label} />
                      <PriorityBadge priority={j.priority} />
                      <span className="ml-auto inline-flex items-center gap-0.5 text-xs text-indigo-700 opacity-70 group-hover:opacity-100">
                        Track <ArrowRightIcon className="size-3" />
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {fmtDate(j.date)}
                      {j.slot && ` · ${j.slot}`}
                      {j.type && ` · ${jobTypeLabel(j.type)}`}
                      {j.technician && ` · ${j.technician}`}
                      {j.equipment_id && ` · equip. ${j.equipment_id}`}
                    </div>
                    {j.part_expected && (
                      <div className="text-xs text-orange-800">Part expected: {j.part_expected}</div>
                    )}
                    <div className="mt-0.5">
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
            <ul className="space-y-2">
              {contracts.map((k) => (
                <li key={k.id} className="text-sm">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">{k.tier || 'Contract'}</span>
                    <span className="font-mono text-xs text-muted-foreground">{k.id}</span>
                    {k.status && (
                      <span className="inline-flex h-5 items-center rounded bg-slate-100 px-1.5 text-[11px]">{contractStatusLabel(k.status)}</span>
                    )}
                    <span className="ml-auto text-xs font-medium">{fmtEur(k.annual_price_ht)} excl. VAT/yr</span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    from {fmtShortDate(k.start)} to {fmtShortDate(k.end)}
                    {k.renewal && ` · renewal: ${renewalLabel(k.renewal)}`}
                    {k.machines != null && k.machines !== '' && ` · machines: ${k.machines}`}
                  </div>
                  <SourceTag source={k.source} />
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      {/* Invoices */}
      <Section
        title="Invoices"
        count={invoices.length}
        right={<span className="text-[11px] text-muted-foreground">20 most recent</span>}
      >
        {inv && (
          <div className="mb-2 flex flex-wrap gap-2 text-xs">
            <Stat
              tone={(inv.unpaid_count ?? 0) > 0 ? 'warn' : 'ok'}
              label="Unpaid"
              value={`${inv.unpaid_count ?? 0} · ${fmtEur(inv.unpaid_total_ttc ?? 0)} incl. VAT`}
            />
            <Stat tone={(inv.overdue_count ?? 0) > 0 ? 'bad' : 'ok'} label="Overdue" value={String(inv.overdue_count ?? 0)} />
          </div>
        )}
        {invoices.length === 0 ? (
          <Empty>No invoices.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-left text-muted-foreground">
                <tr className="border-b">
                  <th className="py-1 pr-2 font-medium">No.</th>
                  <th className="py-1 pr-2 font-medium">Date</th>
                  <th className="py-1 pr-2 font-medium">Type</th>
                  <th className="py-1 pr-2 text-right font-medium">Excl. VAT</th>
                  <th className="py-1 pr-2 text-right font-medium">Incl. VAT</th>
                  <th className="py-1 pr-2 font-medium">Due</th>
                  <th className="py-1 pr-2 font-medium">Status</th>
                  <th className="py-1 font-medium">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {invoices.map((f) => (
                  <tr key={f.id} className="align-top">
                    <td className="py-1 pr-2 font-mono">{f.id}</td>
                    <td className="py-1 pr-2 whitespace-nowrap">{fmtShortDate(f.date)}</td>
                    <td className="py-1 pr-2">{f.nature || '—'}</td>
                    <td className="py-1 pr-2 text-right whitespace-nowrap">{fmtEur(f.total_ht)}</td>
                    <td className="py-1 pr-2 text-right whitespace-nowrap font-medium">{fmtEur(f.total_ttc)}</td>
                    <td className="py-1 pr-2 whitespace-nowrap">
                      {fmtShortDate(f.due)}
                      {f.paid_on && <div className="text-muted-foreground">paid on {fmtShortDate(f.paid_on)}</div>}
                      {!!f.reminders && <div className="text-red-700">{f.reminders} reminder{f.reminders > 1 ? 's' : ''}</div>}
                    </td>
                    <td className="py-1 pr-2">
                      <InvoiceStatusBadge status={f.status} />
                      {f.contract_check && (
                        <div
                          className={cn(
                            'mt-0.5 inline-flex rounded px-1.5 text-[11px] font-medium',
                            f.contract_check.certain ? 'bg-red-600 text-white' : 'bg-amber-100 text-amber-900',
                          )}
                          title={f.contract_check.rule}
                        >
                          {f.contract_check.certain
                            ? `Should be €0 (${f.contract_check.tier}): refund ${fmtEur(f.contract_check.refund_ht)} excl. VAT`
                            : `Check against ${f.contract_check.tier} contract`}
                        </div>
                      )}
                    </td>
                    <td className="py-1">
                      <SourceTag source={f.source} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <div className="grid gap-3 xl:grid-cols-2">
        {/* Calls */}
        <Section title="Recent calls" count={calls.length}>
          {calls.length === 0 ? (
            <Empty>No calls recorded.</Empty>
          ) : (
            <ul className="divide-y">
              {calls.map((call, i) => (
                <li key={`${call.datetime}-${i}`} className="py-1.5 text-sm first:pt-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {call.answered === false ? (
                      <PhoneMissedIcon className="size-3.5 text-red-600" />
                    ) : (
                      <PhoneIncomingIcon className="size-3.5 text-emerald-600" />
                    )}
                    <span className="text-xs">{fmtDateTime(call.datetime)}</span>
                    {call.queue && <span className="rounded bg-slate-100 px-1 text-[11px]">{call.queue}</span>}
                    <span className="ml-auto text-[11px] text-muted-foreground">
                      {call.answered === false ? 'Missed' : `Duration ${fmtDuration(call.duration_s)}`}
                      {call.wait_s != null && ` · wait ${fmtDuration(call.wait_s)}`}
                    </span>
                  </div>
                  {(call.reason || call.agent) && (
                    <div className="text-xs">
                      {call.reason && <span className="font-medium">{call.reason}</span>}
                      {call.agent && <span className="text-muted-foreground"> · agent: {call.agent}</span>}
                    </div>
                  )}
                  {call.note && <p className="text-xs text-muted-foreground">{call.note}</p>}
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
            <ul className="divide-y">
              {emails.map((m) => (
                <li key={m.id} className="py-1.5 text-sm first:pt-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="min-w-0 flex-1 truncate font-medium">{m.subject || '(no subject)'}</span>
                    {m.match && (
                      <span
                        className={cn(
                          'inline-flex h-4 items-center rounded px-1 text-[10px]',
                          m.match === 'email address' ? 'bg-emerald-50 text-emerald-800' : 'bg-violet-50 text-violet-800',
                        )}
                        title="How this email was linked to the customer"
                      >
                        linked by: {m.match}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {fmtDateTime(m.datetime)}
                    {m.mailbox && <> · mailbox <span className="font-medium">{m.mailbox}</span></>}
                    {m.from && ` · from ${m.from}`}
                  </div>
                  {m.snippet && <p className="line-clamp-2 text-xs text-slate-600">{m.snippet}</p>}
                  {m.attachments && m.attachments.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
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

function Info({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-1.5">
      <span className="mt-0.5 text-muted-foreground [&_svg]:size-3.5">{icon}</span>
      <div className="min-w-0">
        <dt className="text-[11px] text-muted-foreground">{label}</dt>
        <dd className="break-words">{children}</dd>
      </div>
    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: string; tone: 'ok' | 'warn' | 'bad' }) {
  return (
    <div
      className={cn(
        'rounded-md border px-2 py-1',
        tone === 'ok' && 'border-emerald-200 bg-emerald-50 text-emerald-900',
        tone === 'warn' && 'border-amber-200 bg-amber-50 text-amber-900',
        tone === 'bad' && 'border-red-200 bg-red-50 text-red-900',
      )}
    >
      <span className="font-medium">{label}:</span> {value}
    </div>
  )
}

function CustomerSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-36 w-full" />
      <div className="grid gap-3 xl:grid-cols-2">
        <Skeleton className="h-32" />
        <Skeleton className="h-32" />
      </div>
      <Skeleton className="h-48 w-full" />
    </div>
  )
}
