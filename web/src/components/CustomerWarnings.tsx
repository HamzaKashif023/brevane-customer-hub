import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { AlertTriangleIcon, FileTextIcon, InfoIcon, Loader2Icon, ReceiptIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api, type CustomerWarningsResult } from '@/lib/api'
import { cn } from '@/lib/utils'

const LEVEL: Record<string, string> = {
  red: 'border-red-200 bg-red-50 text-red-700',
  amber: 'border-amber-200 bg-amber-50 text-amber-800',
  blue: 'border-indigo-200 bg-indigo-50 text-indigo-700',
}

/** What the rep should know before saying hello, plus one-click self-service emails. */
export function CustomerWarnings({ customerId, compact = false }: { customerId: string; compact?: boolean }) {
  const [data, setData] = useState<CustomerWarningsResult | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setData(null)
    api
      .customerWarnings(customerId)
      .then((r) => alive && setData(r))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [customerId])

  if (!data) return null

  async function send(kind: 'certificate' | 'invoice_copy') {
    setBusy(kind)
    try {
      const r = await api.sendSelfService(customerId, kind)
      if (r.ok && r.email?.sent) toast.success('Emailed to the customer', r.n8n_execution != null ? { description: `n8n execution ${r.n8n_execution}` } : undefined)
      else toast.error(r.detail || 'Not sent')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  const { warnings, actions } = data
  return (
    <div className={compact ? 'space-y-1' : 'space-y-2'}>
      {warnings.map((w) => (
        <div key={w.kind} className={cn('flex items-start gap-2 border', compact ? 'rounded-md px-2 py-1 text-xs' : 'rounded-xl px-4 py-2.5 text-sm', LEVEL[w.level])}>
          {w.level === 'blue' ? (
            <InfoIcon className="mt-0.5 size-3.5 shrink-0" />
          ) : (
            <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" />
          )}
          <span>{w.text}</span>
        </div>
      ))}
      {(actions.certificate || actions.invoice_copy) && (
        <div className={cn('flex flex-wrap items-center gap-2', compact && 'pt-0.5')}>
          {actions.certificate && (
            <Button size="sm" variant="outline" className={compact ? 'h-6 text-[11px]' : 'h-7 bg-white text-xs'} disabled={busy !== null} onClick={() => send('certificate')}>
              {busy === 'certificate' ? <Loader2Icon className="animate-spin" /> : <FileTextIcon />}
              Email leak-check certificate
            </Button>
          )}
          {actions.invoice_copy && (
            <Button size="sm" variant="outline" className={compact ? 'h-6 text-[11px]' : 'h-7 bg-white text-xs'} disabled={busy !== null} onClick={() => send('invoice_copy')}>
              {busy === 'invoice_copy' ? <Loader2Icon className="animate-spin" /> : <ReceiptIcon />}
              Email invoice copy {actions.invoice_copy.invoice_id}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
