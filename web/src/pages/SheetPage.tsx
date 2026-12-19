import { useEffect, useRef, useState } from 'react'
import { AlertTriangleIcon, CameraIcon, CheckCircle2Icon, Loader2Icon, RotateCcwIcon } from 'lucide-react'
import { api, type Sheet } from '@/lib/api'
import { fmtEur, fmtMinutes, fmtShortDate } from '@/lib/format'

type Phase = 'idle' | 'reading' | 'done' | 'error'

const MAX_SIDE = 1600

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('This image could not be opened'))
    }
    img.src = url
  })
}

/** Phone photos are 5-12 MB: shrink to 1600 px on the long side, JPEG 0.85, before sending. */
async function downscale(file: File): Promise<Blob> {
  try {
    const img = await loadImage(file)
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
    const w = Math.max(1, Math.round(img.naturalWidth * scale))
    const h = Math.max(1, Math.round(img.naturalHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.drawImage(img, 0, 0, w, h)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    return blob ?? file
  } catch {
    // A format the browser cannot draw (e.g. HEIC on some phones): send the original, the server decides.
    return file
  }
}

/** Technician's screen (open #/sheet on the phone): photograph the signed job sheet, the hub drafts the invoice. */
export function SheetPage() {
  const [phase, setPhase] = useState<Phase>('idle')
  const [preview, setPreview] = useState<string | null>(null)
  const [secs, setSecs] = useState(0)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [error, setError] = useState<string | null>(null)
  const lastBlob = useRef<Blob | null>(null)

  useEffect(() => {
    document.title = 'Brévane Job sheet'
  }, [])

  useEffect(() => {
    if (phase !== 'reading') return
    const t = setInterval(() => setSecs((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [phase])

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview)
  }, [preview])

  async function send(blob: Blob) {
    lastBlob.current = blob
    setSecs(0)
    setError(null)
    setSheet(null)
    setPhase('reading')
    try {
      const s = await api.jobsheetUpload(blob)
      setSheet(s)
      if (s.status === 'error') {
        setError(s.detail || 'The sheet could not be read.')
        setPhase('error')
      } else setPhase('done')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setPhase('error')
    }
  }

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // picking the same photo again must fire a change
    if (!file) return
    setPhase('reading')
    setSecs(0)
    setError(null)
    setSheet(null)
    const blob = await downscale(file)
    setPreview(URL.createObjectURL(blob))
    await send(blob)
  }

  function reset() {
    setPhase('idle')
    setPreview(null)
    setSheet(null)
    setError(null)
    lastBlob.current = null
  }

  const x = sheet?.extracted ?? null
  const inv = sheet?.invoice ?? null
  const customer = sheet?.match.customer_name || x?.customer_name || null
  const onSite = fmtMinutes(x?.minutes)

  return (
    <div className="flex min-h-[100dvh] flex-col bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 px-5 pt-8 pb-10 text-white">
      <header className="flex items-center gap-3">
        <div className="flex size-10 items-center justify-center rounded-full bg-emerald-600 text-lg font-semibold">B</div>
        <div>
          <div className="text-xs font-medium tracking-wide text-emerald-400 uppercase">Brévane</div>
          <h1 className="text-lg leading-tight font-semibold">Job sheet</h1>
          <div className="mt-0.5 text-xs text-slate-400">Photograph the signed sheet, the office gets the draft invoice</div>
        </div>
      </header>

      {phase === 'idle' ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
          <label className="flex w-full max-w-sm cursor-pointer flex-col items-center gap-3 rounded-2xl bg-emerald-500 px-6 py-10 text-lg font-semibold shadow-lg shadow-emerald-500/30 active:scale-[0.98]">
            <CameraIcon className="size-12" />
            Take a photo of the job sheet
            <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => void onPick(e)} />
          </label>
          <label className="cursor-pointer text-sm text-slate-300 underline underline-offset-4">
            Choose from gallery
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => void onPick(e)} />
          </label>
          <p className="max-w-xs text-xs text-slate-500">
            Keep the whole page in the frame, flat and well lit, with the customer signature visible.
          </p>
        </div>
      ) : (
        <div className="mx-auto mt-5 flex w-full max-w-md flex-1 flex-col gap-4">
          {preview ? (
            <img
              src={preview}
              alt="Photographed job sheet"
              className={phase === 'done' ? 'max-h-40 w-full rounded-xl bg-black/40 object-contain' : 'max-h-[45dvh] w-full rounded-xl bg-black/40 object-contain'}
            />
          ) : null}

          {phase === 'reading' ? (
            <div className="flex flex-col items-center gap-2 py-4 text-center" aria-live="polite">
              <Loader2Icon className="size-9 animate-spin text-emerald-400" />
              <div className="text-lg font-medium">Reading the sheet…</div>
              <div className="font-mono text-sm text-slate-400">{secs} s</div>
              <p className="max-w-xs text-xs text-slate-500">
                Reading the handwriting, finding the customer, checking the contract and pricing the job. This usually takes 10 to 25 seconds.
              </p>
            </div>
          ) : null}

          {phase === 'error' ? (
            <div className="flex flex-col gap-4">
              <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-200" role="alert">
                <div className="mb-1 flex items-center gap-2 font-semibold text-red-300">
                  <AlertTriangleIcon className="size-4" />
                  The sheet could not be read
                </div>
                {error}
              </div>
              {lastBlob.current ? (
                <button
                  type="button"
                  onClick={() => void send(lastBlob.current!)}
                  className="flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-500 font-semibold active:scale-[0.98]"
                >
                  <RotateCcwIcon className="size-5" />
                  Try again
                </button>
              ) : null}
              <button type="button" onClick={reset} className="text-sm text-slate-300 underline underline-offset-4">
                Take another photo
              </button>
            </div>
          ) : null}

          {phase === 'done' && sheet ? (
            <div className="flex flex-col gap-4">
              <div className="rounded-xl bg-white p-4 text-slate-900">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-semibold">{customer ?? 'Customer not recognised'}</span>
                  {sheet.contract ? (
                    <span className="rounded bg-indigo-600 px-1.5 text-[11px] font-medium text-white">{sheet.contract.tier}</span>
                  ) : (
                    <span className="rounded bg-slate-100 px-1.5 text-[11px] text-slate-600">no contract</span>
                  )}
                </div>
                <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                  <dt className="text-slate-500">Date</dt>
                  <dd>{x?.date ? fmtShortDate(x.date) : <span className="text-slate-400">Not read</span>}</dd>
                  <dt className="text-slate-500">Time on site</dt>
                  <dd>
                    {onSite ?? <span className="text-slate-400">Not read</span>}
                    {x?.arrival && x?.departure ? <span className="text-slate-500"> ({x.arrival} to {x.departure})</span> : null}
                  </dd>
                  <dt className="text-slate-500">Parts</dt>
                  <dd>
                    {x && x.parts.length ? (
                      <ul>
                        {x.parts.map((p, i) => (
                          <li key={i}>
                            {p.qty} × {p.label}
                            {p.ref ? <span className="font-mono text-xs text-slate-500"> {p.ref}</span> : null}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      'None'
                    )}
                  </dd>
                </dl>
                {inv ? (
                  <>
                    <p className="mt-3 rounded-md bg-indigo-50 p-2 text-sm text-indigo-900">{inv.rule_summary}</p>
                    <div className="mt-3 border-t pt-3">
                      <div className="text-xs text-slate-500">To bill</div>
                      <div className="text-2xl font-semibold">{fmtEur(inv.total_ht)} excl. VAT</div>
                      {inv.covered_ht > 0 ? (
                        <div className="mt-0.5 flex items-center justify-between gap-3 text-sm text-emerald-700"><span>Covered by contract</span><span className="font-medium tabular-nums">{fmtEur(inv.covered_ht)}</span></div>
                      ) : null}
                    </div>
                  </>
                ) : (
                  <p className="mt-3 text-sm text-slate-600">No price yet. The office will complete the invoice.</p>
                )}
                {sheet.warnings.length ? (
                  <ul className="mt-3 space-y-1 rounded-md border border-amber-200 bg-amber-50 p-2 text-sm text-amber-900">
                    {sheet.warnings.map((w, i) => (
                      <li key={i} className="flex gap-1.5">
                        <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
                        {w}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
              <div className="flex items-center justify-center gap-2 text-emerald-300">
                <CheckCircle2Icon className="size-5" />
                Sent to the office for approval.
              </div>
              <button
                type="button"
                onClick={reset}
                className="flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-500 font-semibold active:scale-[0.98]"
              >
                <CameraIcon className="size-5" />
                Scan another sheet
              </button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}
