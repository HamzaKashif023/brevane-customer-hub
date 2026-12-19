import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { AlertTriangleIcon, CheckIcon, Loader2Icon, PenLineIcon, ScanLineIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { BranchBadge } from '@/components/BranchBadge'
import { ErrorBox } from '@/components/Section'
import { api, apiUrl, type Sheet, type SheetStatus } from '@/lib/api'
import { fmtEur, fmtMinutes, fmtShortDate } from '@/lib/format'
import { cn } from '@/lib/utils'

const STATUS: Record<SheetStatus, { label: string; cls: string }> = {
  draft: { label: 'Draft', cls: 'bg-amber-50 text-amber-700' },
  approved: { label: 'Approved', cls: 'bg-emerald-50 text-emerald-700' },
  rejected: { label: 'Rejected', cls: 'bg-slate-100 text-slate-600' },
  error: { label: 'Not read', cls: 'bg-red-50 text-red-700' },
}

function StatusBadge({ status }: { status: SheetStatus }) {
  const s = STATUS[status] ?? STATUS.draft
  return <span className={cn('inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium', s.cls)}>{s.label}</span>
}

function when(at: string) {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return at
  const today = new Date().toDateString() === d.toDateString()
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return today ? time : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${time}`
}

const sheetCustomer = (s: Sheet) => s.match.customer_name || s.extracted?.customer_name || null

/** Job sheets photographed by technicians: polls every 3 s, newest first, draft invoice beside the photo. */
export function JobSheets({ onOpenCustomer }: { onOpenCustomer: (id: string) => void }) {
  const [sheets, setSheets] = useState<Sheet[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [fresh, setFresh] = useState<Set<number>>(new Set())
  const known = useRef<Set<number> | null>(null)

  useEffect(() => {
    let alive = true
    let t: ReturnType<typeof setTimeout>
    const tick = async () => {
      try {
        const r = await api.jobsheets()
        if (!alive) return
        const list = r.sheets ?? []
        if (known.current) {
          const added = list.filter((s) => !known.current!.has(s.id))
          if (added.length) {
            setFresh(new Set(added.map((s) => s.id)))
            setSelected(added[0].id) // the list is newest first
            toast.success('New job sheet received')
          }
        } else if (list.length) {
          setSelected((cur) => cur ?? list[0].id)
        }
        known.current = new Set(list.map((s) => s.id))
        setSheets(list)
        setError(null)
      } catch (e) {
        if (alive && !known.current) setError(e instanceof Error ? e.message : String(e))
      }
      if (alive) t = setTimeout(tick, 3000)
    }
    tick()
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [])

  const replace = (s: Sheet) => setSheets((list) => (list ? list.map((x) => (x.id === s.id ? s : x)) : list))

  if (!sheets) {
    if (error) return <ErrorBox>{error}</ErrorBox>
    return (
      <div className="space-y-2">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (sheets.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-slate-200 bg-white px-6 py-16 text-center shadow-xs">
        <ScanLineIcon className="size-10 text-slate-400" />
        <p className="max-w-md text-sm text-slate-500">
          No job sheets yet. Scan the QR code under Phone in the top bar, then photograph a signed job sheet.
        </p>
      </div>
    )
  }

  const current = sheets.find((s) => s.id === selected) ?? sheets[0]
  const drafts = sheets.filter((s) => s.status === 'draft').length

  return (
    <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
      <div className="self-start rounded-xl border border-slate-200 bg-white p-2 shadow-xs">
        <div className="flex flex-wrap items-center gap-2 px-2 pt-2 pb-3">
          <span className="relative flex size-2.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex size-2.5 rounded-full bg-emerald-500" />
          </span>
          <h3 className="text-sm font-semibold text-slate-900">Job sheets received</h3>
          <span className="ml-auto flex items-center gap-1.5">
            <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 tabular-nums">{drafts} to approve</span>
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 tabular-nums">{sheets.length} total</span>
          </span>
        </div>
        <ul className="max-h-[640px] space-y-1 overflow-auto">
          {sheets.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => setSelected(s.id)}
                className={cn(
                  'w-full rounded-lg border px-2.5 py-2 text-left text-sm transition-colors',
                  s.id === current.id ? 'border-indigo-200 bg-indigo-50/60' : 'border-transparent hover:bg-slate-50',
                  fresh.has(s.id) && 'animate-in fade-in slide-in-from-top-2',
                )}
              >
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium text-slate-900">{sheetCustomer(s) ?? 'Customer not recognised'}</span>
                  <StatusBadge status={s.status} />
                </div>
                <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                  <span>{when(s.at)}</span>
                  {s.invoice ? <span className="ml-auto font-medium text-slate-700 tabular-nums">{fmtEur(s.invoice.total_ht)} excl. VAT</span> : null}
                </div>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <SheetDetail key={current.id} sheet={current} onChange={replace} onOpenCustomer={onOpenCustomer} />
    </div>
  )
}

function SheetDetail({
  sheet,
  onChange,
  onOpenCustomer,
}: {
  sheet: Sheet
  onChange: (s: Sheet) => void
  onOpenCustomer: (id: string) => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const [zoom, setZoom] = useState(false)
  const [changing, setChanging] = useState(false)
  const x = sheet.extracted
  const inv = sheet.invoice
  const photo = apiUrl(sheet.photo_url)
  const isDraft = sheet.status === 'draft'

  async function run(name: string, fn: () => Promise<{ ok: boolean; sheet: Sheet }>, done: string) {
    setBusy(name)
    try {
      const r = await fn()
      onChange(r.sheet)
      setChanging(false)
      toast.success(done)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  useEffect(() => {
    if (!zoom) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setZoom(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [zoom])

  const onSite = fmtMinutes(x?.minutes)
  const showCandidates = isDraft && (changing || !sheet.match.customer_id)

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      {/* ---------------------------------------------------------------- photo */}
      <div className="self-start rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="mb-2 flex items-center gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Photo from the technician</h3>
            <div className="mt-0.5 text-xs text-slate-500">
              received <span className="tabular-nums">{when(sheet.at)}</span>
            </div>
          </div>
          <span className="ml-auto text-xs text-slate-400">Click to enlarge</span>
        </div>
        <button type="button" onClick={() => setZoom(true)} className="block w-full cursor-zoom-in rounded-lg bg-slate-100" aria-label="Enlarge the photo">
          <img src={photo} alt="Photographed job sheet" className="mx-auto max-h-[520px] w-full rounded-md object-contain" />
        </button>
        {x ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium',
                x.signed_by_customer ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700',
              )}
            >
              <PenLineIcon className="size-3.5" />
              {x.signed_by_customer ? 'Signed by the customer' : 'No customer signature found'}
            </span>
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700 tabular-nums">Reading confidence {Math.round(x.confidence * 100)}%</span>
            {sheet.model ? <span className="text-slate-500">read by {sheet.model}</span> : null}
          </div>
        ) : null}
      </div>

      {/* ---------------------------------------------------------------- draft invoice */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        {sheet.status === 'error' ? (
          <div>
            <h3 className="text-sm font-semibold text-slate-900">This sheet could not be read</h3>
            <div className="mt-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700" role="alert">
              {sheet.detail || 'The photo could not be read. Ask the technician to photograph the sheet again.'}
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-slate-900">
                {sheet.status === 'approved' ? 'Invoice' : 'Draft invoice'}
                {inv?.number ? <span className="ml-2 font-mono text-sm font-normal text-slate-500">{inv.number}</span> : null}
              </h3>
              <StatusBadge status={sheet.status} />
              {sheet.status === 'approved' && sheet.approved_at ? (
                <span className="text-xs text-slate-500">approved {when(sheet.approved_at)}</span>
              ) : null}
            </div>

            {/* customer */}
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-sm">
              {sheet.match.customer_id ? (
                <button
                  type="button"
                  onClick={() => onOpenCustomer(sheet.match.customer_id!)}
                  className="text-left text-base font-semibold text-indigo-600 hover:underline"
                >
                  {sheet.match.customer_name || sheet.match.customer_id}
                </button>
              ) : (
                <span className="text-base font-semibold text-amber-700">
                  {x?.customer_name ? `No customer found for “${x.customer_name}”` : 'Customer not recognised'}
                </span>
              )}
              {sheet.match.customer_id ? <span className="font-mono text-xs text-slate-500">{sheet.match.customer_id}</span> : null}
              {(inv?.branch ?? sheet.match.branch) ? <BranchBadge branch={inv?.branch ?? sheet.match.branch} /> : null}
              {sheet.contract ? (
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
                    sheet.contract.tier === 'Premium' ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-700',
                  )}
                  title={sheet.contract.id}
                >
                  {sheet.contract.tier} <span className="font-mono opacity-80">{sheet.contract.id}</span>
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-500 ring-1 ring-slate-200 ring-inset">no contract</span>
              )}
              {isDraft && sheet.match.customer_id && sheet.match.candidates.length > 0 ? (
                <button type="button" onClick={() => setChanging((c) => !c)} className="ml-1 text-xs text-slate-500 underline hover:text-slate-900">
                  {changing ? 'Keep this customer' : 'Wrong customer?'}
                </button>
              ) : null}
            </div>
            {sheet.match.how ? (
              <div className="mt-1 flex items-center gap-2 text-xs">
                <span className="font-medium text-slate-500">Matched by</span>
                <span className="text-slate-700">{sheet.match.how}</span>
              </div>
            ) : null}

            {showCandidates ? (
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
                <div className="text-xs font-medium text-amber-900">
                  {sheet.match.customer_id ? 'Pick the right customer' : 'Pick the customer to price this sheet'}
                </div>
                {sheet.match.candidates.length ? (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {sheet.match.candidates.map((c) => (
                      <Button
                        key={c.id}
                        size="sm"
                        variant={c.id === sheet.match.customer_id ? 'default' : 'outline'}
                        disabled={busy !== null || c.id === sheet.match.customer_id}
                        onClick={() => void run(`c:${c.id}`, () => api.jobsheetSetCustomer(sheet.id, c.id), 'Customer changed, invoice re-priced')}
                      >
                        {busy === `c:${c.id}` ? <Loader2Icon className="animate-spin" /> : null}
                        {c.name}
                        {c.city ? <span className="font-normal opacity-60">{c.city}</span> : null}
                      </Button>
                    ))}
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-amber-900">No similar customer was found in the customer files.</p>
                )}
              </div>
            ) : null}

            {/* visit */}
            {x ? (
              <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-lg border border-slate-100 bg-slate-50 p-3 text-sm text-slate-700 sm:grid-cols-[auto_1fr_auto_1fr]">
                <dt className="text-slate-500">Visit date</dt>
                <dd>{x.date ? fmtShortDate(x.date) : <span className="text-slate-400">Not read</span>}</dd>
                <dt className="text-slate-500">Technician</dt>
                <dd>{x.technician || <span className="text-slate-400">Not read</span>}</dd>
                <dt className="text-slate-500">Equipment</dt>
                <dd>{x.equipment || <span className="text-slate-400">Not read</span>}</dd>
                <dt className="text-slate-500">Time on site</dt>
                <dd>
                  {onSite ?? <span className="text-slate-400">Not read</span>}
                  {x.arrival && x.departure ? (
                    <span className="text-slate-500">
                      {' '}
                      ({x.arrival} to {x.departure})
                    </span>
                  ) : null}
                </dd>
                {x.visit_type ? (
                  <>
                    <dt className="text-slate-500">Visit type</dt>
                    <dd>{x.visit_type.replace(/_/g, ' ')}</dd>
                  </>
                ) : null}
                {x.site_address || x.city ? (
                  <>
                    <dt className="text-slate-500">Site</dt>
                    <dd>{[x.site_address, x.city].filter(Boolean).join(', ')}</dd>
                  </>
                ) : null}
                <dt className="text-slate-500">Work done</dt>
                <dd className="sm:col-span-3">{x.work_done || <span className="text-slate-400">Not read</span>}</dd>
              </dl>
            ) : null}

            {/* lines */}
            {inv ? (
              <>
                <table className="mt-4 w-full text-sm">
                  <thead className="text-left text-xs text-slate-500">
                    <tr className="border-b border-slate-200">
                      <th className="py-1 font-medium">Line</th>
                      <th className="py-1 text-right font-medium">Qty</th>
                      <th className="py-1 text-right font-medium">Unit price</th>
                      <th className="py-1 text-right font-medium">Amount</th>
                      <th className="py-1 text-right font-medium">Billed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {inv.lines.map((l, i) => (
                      <tr key={i} className="align-top hover:bg-slate-50">
                        <td className="py-2 pr-2">
                          <span className={cn(l.covered && 'text-slate-400 line-through')}>{l.label}</span>
                          {l.covered ? (
                            <span className="ml-2 inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-emerald-700">
                              covered by contract
                            </span>
                          ) : null}
                          {l.note ? <div className="text-xs text-slate-500">{l.note}</div> : null}
                        </td>
                        <td className={cn('py-2 pr-2 text-right whitespace-nowrap tabular-nums', l.covered && 'text-slate-400')}>
                          {l.qty} {l.unit}
                        </td>
                        <td className={cn('py-2 pr-2 text-right whitespace-nowrap tabular-nums', l.covered && 'text-slate-400')}>{fmtEur(l.unit_price)}</td>
                        <td className={cn('py-2 pr-2 text-right whitespace-nowrap tabular-nums', l.covered && 'text-slate-400 line-through')}>{fmtEur(l.amount)}</td>
                        <td className={cn('py-2 text-right font-medium whitespace-nowrap tabular-nums', l.covered && 'text-emerald-700')}>{fmtEur(l.billed)}</td>
                      </tr>
                    ))}
                    {inv.lines.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-2 text-slate-500">
                          No billable line was found on this sheet.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>

                <div className="mt-2 flex justify-end border-t border-slate-200 pt-3">
                  <dl className="grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm tabular-nums">
                    <dt className="text-slate-500">Total excl. VAT</dt>
                    <dd className="text-right">{fmtEur(inv.total_ht)}</dd>
                    <dt className="text-slate-500">VAT 20%</dt>
                    <dd className="text-right">{fmtEur(inv.vat)}</dd>
                    <dt className="text-base font-semibold text-slate-900">Total incl. VAT</dt>
                    <dd className="text-right text-base font-semibold text-slate-900">{fmtEur(inv.total_ttc)}</dd>
                    <dt className="mt-1 text-emerald-700">Covered by contract</dt>
                    <dd className="mt-1 text-right font-medium text-emerald-700">{fmtEur(inv.covered_ht)}</dd>
                  </dl>
                </div>

                <div className="mt-4 rounded-lg border border-indigo-100 bg-indigo-50 p-3 text-sm text-indigo-900">
                  <div className="mb-0.5 text-xs font-medium text-indigo-600">Contract rule applied</div>
                  {inv.rule_summary}
                </div>
              </>
            ) : (
              <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-500">
                {sheet.match.customer_id ? 'No invoice could be priced from this sheet.' : 'Pick the customer above to price this sheet.'}
              </p>
            )}
          </>
        )}

        {sheet.warnings.length ? (
          <ul className="mt-3 space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            {sheet.warnings.map((w, i) => (
              <li key={i} className="flex gap-1.5">
                <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
                {w}
              </li>
            ))}
          </ul>
        ) : null}

        {isDraft ? (
          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
            <Button
              disabled={busy !== null || !inv}
              onClick={() => void run('approve', () => api.jobsheetApprove(sheet.id), 'Invoice approved')}
              className="bg-emerald-600 hover:bg-emerald-700"
            >
              {busy === 'approve' ? <Loader2Icon className="animate-spin" /> : <CheckIcon />}
              Approve invoice
            </Button>
            <Button variant="outline" disabled={busy !== null} onClick={() => void run('reject', () => api.jobsheetReject(sheet.id), 'Job sheet rejected')}>
              {busy === 'reject' ? <Loader2Icon className="animate-spin" /> : <XIcon />}
              Reject
            </Button>
            <span className="text-xs text-slate-500">Nothing is invoiced until the office approves.</span>
          </div>
        ) : sheet.status === 'approved' ? (
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
            <CheckIcon className="size-4" />
            <span>
              <span className="font-semibold">Approved.</span>
              {inv?.number ? (
                <>
                  {' '}
                  Invoice <span className="font-mono font-semibold">{inv.number}</span> created
                </>
              ) : null}
              {inv ? ` for ${fmtEur(inv.total_ttc)} incl. VAT.` : null}
            </span>
          </div>
        ) : sheet.status === 'rejected' ? (
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
            <span className="font-semibold">Rejected.</span> No invoice was created from this sheet.{sheet.detail ? ` ${sheet.detail}` : ''}
          </div>
        ) : null}
      </div>

      {zoom ? (
        <div
          className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-black/80 p-4"
          onClick={() => setZoom(false)}
          role="dialog"
          aria-label="Job sheet photo"
        >
          <img src={photo} alt="Photographed job sheet, enlarged" className="max-h-full max-w-full rounded-md object-contain" />
          <button type="button" aria-label="Close" className="absolute top-4 right-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20">
            <XIcon className="size-5" />
          </button>
        </div>
      ) : null}
    </div>
  )
}
