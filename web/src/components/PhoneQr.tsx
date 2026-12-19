import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { PhoneIcon, QrCodeIcon, ScanLineIcon, XIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

type Target = 'call' | 'sheet'

const TARGETS: Record<Target, { label: string; hash: string; hint: string }> = {
  call: {
    label: 'Call the hub',
    hash: '#/call',
    hint: 'Scan with the linked mobile, tap the green button, and the caller card opens here.',
  },
  sheet: {
    label: 'Scan a job sheet',
    hash: '#/sheet',
    hint: 'Scan, photograph a signed job sheet, and the draft invoice appears under Desk, Job sheets.',
  },
}

/** Header button: QR codes that open the phone screens (#/call and #/sheet) on a mobile. */
export function PhoneQrButton() {
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState<Target>('call')
  const [imgs, setImgs] = useState<Partial<Record<Target, string>>>({})
  const base = `${window.location.origin}${window.location.pathname}`
  const url = `${base}${TARGETS[target].hash}`
  const img = imgs[target]

  useEffect(() => {
    if (!open || img) return
    let alive = true
    QRCode.toDataURL(url, { width: 240, margin: 1 })
      .then((d) => {
        if (alive) setImgs((m) => ({ ...m, [target]: d }))
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [open, img, url, target])

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="Open a phone screen on your mobile"
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 [&_svg]:size-4"
      >
        <QrCodeIcon />
        Phone
      </button>
      {open ? (
        <div className="absolute right-0 top-10 z-50 w-72 rounded-xl border border-slate-200 bg-white p-4 text-slate-900 shadow-xl">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-900">Open on your phone</span>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="text-slate-500 hover:text-slate-900">
              <XIcon className="size-4" />
            </button>
          </div>
          <div className="mb-3 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1" role="tablist">
            {(Object.keys(TARGETS) as Target[]).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={target === t}
                onClick={() => setTarget(t)}
                className={cn(
                  'inline-flex h-7 items-center justify-center gap-1 rounded-md text-xs font-medium [&_svg]:size-3.5',
                  target === t ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900',
                )}
              >
                {t === 'call' ? <PhoneIcon /> : <ScanLineIcon />}
                {TARGETS[t].label}
              </button>
            ))}
          </div>
          {img ? (
            <img src={img} alt={`QR code for ${TARGETS[target].label}`} className="mx-auto size-60" />
          ) : (
            <div className="mx-auto size-60 animate-pulse rounded bg-slate-100" />
          )}
          <p className="mt-2 text-xs text-slate-600">{TARGETS[target].hint}</p>
          <p className="mt-1 break-all text-[11px] text-slate-400">{url}</p>
        </div>
      ) : null}
    </div>
  )
}
