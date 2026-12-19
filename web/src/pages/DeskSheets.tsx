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
  draft: { label: 'Draft', cls: 'bg-amber-100 text-amber-800' },
  approved: { label: 'Approved', cls: 'bg-emerald-100 text-emerald-800' },
  rejected: { label: 'Rejected', cls: 'bg-slate-200 text-slate-700' },
  error: { label: 'Not read', cls: 'bg-red-100 text-red-800' },
}

function StatusBadge({ status }: { status: SheetStatus }) {
  const s = STATUS[status] ?? STATUS.draft
  return <span className={cn('inline-flex h-5 shrink-0 items-center rounded px-1.5 text-[11px] font-semibold', s.cls)}>{s.label}</span>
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
      <div className="flex flex-col items-center gap-3 rounded-lg border bg-card px-6 py-16 text-center">
        <ScanLineIcon className="size-10 text-slate-400" />
        <p className="max-w-md text-sm text-muted-foreground">
          No job sheets yet. Scan the QR code under Phone in the top bar, then photograph a signed job sheet.
        </p>
      </div>
    )
  }

  const current = sheets.find((s) => s.id === selected) ?? sheets[0]
  const drafts = sheets.filter((s) => s.status === 'draft').length

  return (
    <div className="grid gap-3 lg:grid-cols-[300px_1fr]">
      <div className="self-start rounded-lg border bg-card p-2">
        <div className="flex items-center gap-2 px-1 pb-2">
          <span className="relative flex size-2.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex size-2.5 rounded-full bg-emerald-500" />
          </span>
          <h3 className="text-sm font-semibold">Job sheets received</h3>
          <span className="ml-auto text-[11px] text-muted-foreground">
            {drafts} to approve · {sheets.length} total
          </span>
        </div>
        <ul className="max-h-[640px] space-y-1 overflow-auto">
          {sheets.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => setSelected(s.id)}
                className={cn(
                  'w-full rounded-md border px-2 py-1.5 text-left text-sm',
                  s.id === current.id ? 'border-slate-900 bg-slate-50' : 'border-transparent hover:bg-muted',
                  fresh.has(s.id) && 'animate-in fade-in slide-in-from-top-2',
                )}
              >
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium">{sheetCustomer(s) ?? 'Customer not recognised'}</span>
                  <StatusBadge status={s.status} />
                </div>
                <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                  <span>{when(s.at)}</span>
                  {s.invoice ? <span className="ml-auto font-medium text-slate-800">{fmtEur(s.invoice.total_ht)} excl. VAT</span> : null}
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
    <div className="grid gap-3 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      {/* ---------------------------------------------------------------- photo */}
      <div className="self-start rounded-lg border bg-card p-3">
        <div className="mb-2 flex items-center gap-2">
          <h3 className="text-sm font-semibold">Photo from the technician</h3>
          <span className="ml-auto text-[11px] text-muted-foreground">received {when(sheet.at)} · click to enlarge</span>
        </div>
        <button type="button" onClick={() => setZoom(true)} className="block w-full cursor-zoom-in rounded-md bg-slate-100" aria-label="Enlarge the photo">
          <img src={photo} alt="Photographed job sheet" className="mx-auto max-h-[520px] w-full rounded-md object-contain" />
        </button>
        {x ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium',
                x.signed_by_customer ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800',
              )}
            >
              <PenLineIcon className="size-3.5" />
              {x.signed_by_customer ? 'Signed by the customer' : 'No customer signature found'}
            </span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">Reading confidence {Math.round(x.confidence * 100)}%</span>
            {sheet.model ? <span className="text-muted-foreground">read by {sheet.model}</span> : null}
          </div>
        ) : null}
      </div>

      {/* ---------------------------------------------------------------- draft invoice */}
      <div className="rounded-lg border bg-card p-4">
        {sheet.status === 'error' ? (
          <div>
            <h3 className="text-sm font-semibold">This sheet could not be read</h3>
            <div className="mt-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">
              {sheet.detail || 'The photo could not be read. Ask the technician to photograph the sheet again.'}
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold">
                {sheet.status === 'approved' ? 'Invoice' : 'Draft invoice'}
                {inv?.number ? <span className="ml-2 font-mono text-sm">{inv.number}</span> : null}
              </h3>
              <StatusBadge status={sheet.status} />
              {sheet.status === 'approved' && sheet.approved_at ? (
                <span className="text-xs text-muted-foreground">approved {when(sheet.approved_at)}</span>
              ) : null}
            </div>

            {/* customer */}
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-sm">
              {sheet.match.customer_id ? (
                <button
                  type="button"
                  onClick={() => onOpenCustomer(sheet.match.customer_id!)}
                  className="text-left text-base font-semibold text-indigo-700 hover:underline"
                >
                  {sheet.match.customer_name || sheet.match.customer_id}
                </button>
              ) : (
                <span className="text-base font-semibold text-amber-800">
                  {x?.customer_name ? `“${x.customer_name}”: customer not found` : 'Customer not recognised'}
                </span>
              )}
              {sheet.match.customer_id ? <span className="font-mono text-xs text-muted-foreground">{sheet.match.customer_id}</span> : null}
              {(inv?.branch ?? sheet.match.branch) ? <BranchBadge branch={inv?.branch ?? sheet.match.branch} /> : null}
              {sheet.contract ? (
                <span
                  className={cn(
                    'rounded px-1.5 text-[11px] font-medium',
                    sheet.contract.tier === 'Premium' ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-800',
                  )}
                  title={sheet.contract.id}
                >
                  {sheet.contract.tier} <span className="font-mono opacity-80">{sheet.contract.id}</span>
                </span>
              ) : (
                <span className="rounded bg-slate-100 px-1.5 text-[11px] text-slate-600">no contract</span>
              )}
              {isDraft && sheet.match.customer_id && sheet.match.candidates.length > 0 ? (
                <button type="button" onClick={() => setChanging((c) => !c)} className="ml-1 text-xs text-slate-500 underline hover:text-slate-900">
                  {changing ? 'Keep this customer' : 'Wrong customer?'}
                </button>
              ) : null}
            </div>
            {sheet.match.how ? <div className="mt-0.5 text-xs text-muted-foreground">Matched by: {sheet.match.how}</div> : null}

            {showCandidates ? (
              <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 p-2">
                <div className="text-xs font-medium text-amber-900">
                  {sheet.match.customer_id ? 'Pick the right customer:' : 'Pick the customer to price this sheet:'}
                </div>
                {sheet.match.candidates.length ? (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {sheet.match.candidates.map((c) => (
                      <Button
                        key={c.id}
                        size="sm"
                        variant={c.id === sheet.match.customer_id ? 'default' : 'outline'}
                        disabled={busy !== null || c.id === sheet.match.customer_id}
                        onClick={() => void run(`c:${c.id}`, () => api.jobsheetSetCustomer(sheet.id, c.id), 'Customer changed: invoice re-priced')}
                      >
                        {busy === `c:${c.id}` ? <Loader2Icon className="animate-spin" /> : null}
                        {c.name}
                        {c.city ? <span className="opacity-70">· {c.city}</span> : null}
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
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-md bg-slate-50 p-3 text-sm sm:grid-cols-[auto_1fr_auto_1fr]">
                <dt className="text-muted-foreground">Visit date</dt>
                <dd>{x.date ? fmtShortDate(x.date) : '—'}</dd>
                <dt className="text-muted-foreground">Technician</dt>
                <dd>{x.technician || '—'}</dd>
                <dt className="text-muted-foreground">Equipment</dt>
                <dd>{x.equipment || '—'}</dd>
                <dt className="text-muted-foreground">Time on site</dt>
                <dd>
                  {onSite ?? '—'}
                  {x.arrival && x.departure ? (
                    <span className="text-muted-foreground">
                      {' '}
                      ({x.arrival} to {x.departure})
                    </span>
                  ) : null}
                </dd>
                {x.visit_type ? (
                  <>
                    <dt className="text-muted-foreground">Visit type</dt>
                    <dd>{x.visit_type.replace(/_/g, ' ')}</dd>
                  </>
                ) : null}
                {x.site_address || x.city ? (
                  <>
                    <dt className="text-muted-foreground">Site</dt>
                    <dd>{[x.site_address, x.city].filter(Boolean).join(', ')}</dd>
                  </>
                ) : null}
                <dt className="text-muted-foreground">Work done</dt>
                <dd className="sm:col-span-3">{x.work_done || '—'}</dd>
              </dl>
            ) : null}

            {/* lines */}
            {inv ? (
              <>
                <table className="mt-3 w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr className="border-b">
                      <th className="py-1 font-medium">Line</th>
                      <th className="py-1 text-right font-medium">Qty</th>
                      <th className="py-1 text-right font-medium">Unit price</th>
                      <th className="py-1 text-right font-medium">Amount</th>
                      <th className="py-1 text-right font-medium">Billed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {inv.lines.map((l, i) => (
                      <tr key={i} className="align-top">
                        <td className="py-1.5 pr-2">
                          <span className={cn(l.covered && 'text-slate-400 line-through')}>{l.label}</span>
                          {l.covered ? (
                            <span className="ml-2 inline-flex items-center rounded bg-emerald-100 px-1.5 text-[11px] font-medium whitespace-nowrap text-emerald-800">
                              covered by contract
                            </span>
                          ) : null}
                          {l.note ? <div className="text-xs text-muted-foreground">{l.note}</div> : null}
                        </td>
                        <td className={cn('py-1.5 pr-2 text-right whitespace-nowrap', l.covered && 'text-slate-400')}>
                          {l.qty} {l.unit}
                        </td>
                        <td className={cn('py-1.5 pr-2 text-right whitespace-nowrap', l.covered && 'text-slate-400')}>{fmtEur(l.unit_price)}</td>
                        <td className={cn('py-1.5 pr-2 text-right whitespace-nowrap', l.covered && 'text-slate-400 line-through')}>{fmtEur(l.amount)}</td>
                        <td className={cn('py-1.5 text-right font-medium whitespace-nowrap', l.covered && 'text-emerald-700')}>{fmtEur(l.billed)}</td>
                      </tr>
                    ))}
                    {inv.lines.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-2 text-muted-foreground">
                          No billable line was found on this sheet.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>

                <div className="mt-2 flex justify-end border-t pt-2">
                  <dl className="grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-0.5 text-sm">
                    <dt className="text-muted-foreground">Total excl. VAT</dt>
                    <dd className="text-right">{fmtEur(inv.total_ht)}</dd>
                    <dt className="text-muted-foreground">VAT 20%</dt>
                    <dd className="text-right">{fmtEur(inv.vat)}</dd>
                    <dt className="text-base font-semibold">Total incl. VAT</dt>
                    <dd className="text-right text-base font-semibold">{fmtEur(inv.total_ttc)}</dd>
                    <dt className="mt-1 text-emerald-700">Covered by contract</dt>
                    <dd className="mt-1 text-right font-medium text-emerald-700">{fmtEur(inv.covered_ht)}</dd>
                  </dl>
                </div>

                <p className="mt-3 rounded-md border border-indigo-200 bg-indigo-50 p-2.5 text-sm text-indigo-900">
                  <span className="font-semibold">Contract rule applied: </span>
                  {inv.rule_summary}
                </p>
              </>
            ) : (
              <p className="mt-3 rounded-md bg-slate-50 p-3 text-sm text-muted-foreground">
                {sheet.match.customer_id ? 'No invoice could be priced from this sheet.' : 'Pick the customer above to price this sheet.'}
              </p>
            )}
          </>
        )}

        {sheet.warnings.length ? (
          <ul className="mt-3 space-y-1 rounded-md border border-amber-200 bg-amber-50 p-2.5 text-sm text-amber-900">
            {sheet.warnings.map((w, i) => (
              <li key={i} className="flex gap-1.5">
                <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
                {w}
              </li>
            ))}
          </ul>
        ) : null}

        {isDraft ? (
          <div className="mt-4 flex flex-wrap items-center gap-2">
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
            <span className="text-xs text-muted-foreground">Nothing is invoiced until the office approves.</span>
          </div>
        ) : sheet.status === 'approved' ? (
          <div className="mt-4 flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-2.5 text-sm text-emerald-900">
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
          <div className="mt-4 rounded-md border bg-slate-50 p-2.5 text-sm text-slate-700">
            Rejected: no invoice was created from this sheet.{sheet.detail ? ` ${sheet.detail}` : ''}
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
