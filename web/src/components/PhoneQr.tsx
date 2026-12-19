import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { QrCodeIcon, XIcon } from 'lucide-react'

/** Header button: shows a QR code that opens the phone screen (#/call) on a mobile. */
export function PhoneQrButton() {
  const [open, setOpen] = useState(false)
  const [img, setImg] = useState<string | null>(null)
  const url = `${window.location.origin}${window.location.pathname}#/call`

  useEffect(() => {
    if (!open || img) return
    QRCode.toDataURL(url, { width: 240, margin: 1 }).then(setImg).catch(() => setImg(null))
  }, [open, img, url])

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="Open the phone screen on your mobile"
        className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm text-slate-300 hover:bg-white/10 hover:text-white [&_svg]:size-4"
      >
        <QrCodeIcon />
        Phone
      </button>
      {open ? (
        <div className="absolute right-0 top-10 z-50 w-72 rounded-lg border bg-white p-4 text-slate-900 shadow-xl">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-semibold">Call the hub from your phone</span>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="text-slate-500 hover:text-slate-900">
              <XIcon className="size-4" />
            </button>
          </div>
          {img ? <img src={img} alt="QR code for the phone screen" className="mx-auto size-60" /> : <div className="mx-auto size-60 animate-pulse rounded bg-slate-100" />}
          <p className="mt-2 text-xs text-slate-600">
            Scan with the linked mobile, tap the green button, and the caller card opens here.
          </p>
          <p className="mt-1 break-all text-[11px] text-slate-400">{url}</p>
        </div>
      ) : null}
    </div>
  )
}
