import { useState } from 'react'
import { toast } from 'sonner'
import { CheckIcon, Loader2Icon, SendIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MessagePreview } from '@/components/MessagePreview'
import { api, type NotifyResult, type TimelineStep as Step } from '@/lib/api'
import { fmtDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'

type SendState =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'ok'; result: NotifyResult }
  | { kind: 'error'; detail: string }

export function TimelineStep({ jobId, step, isLast }: { jobId: string; step: Step; isLast: boolean }) {
  const [send, setSend] = useState<SendState>({ kind: 'idle' })
  const reached = step.state === 'done' || step.state === 'current'

  async function notify() {
    setSend({ kind: 'sending' })
    try {
      const r = await api.notify(jobId, step.key)
      if (r.ok && r.email?.sent) {
        setSend({ kind: 'ok', result: r })
        toast.success(`Email “${step.label}” sent to the customer`)
      } else {
        const detail = r.detail || (r.email && !r.email.sent ? 'The API reports the email was not sent.' : 'Unexpected response from the server.')
        setSend({ kind: 'error', detail })
        toast.error('Send failed', { description: detail })
      }
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e)
      setSend({ kind: 'error', detail })
      toast.error('Send failed', { description: detail })
    }
  }

  return (
    <li className="relative flex gap-3">
      {/* rail */}
      <div className="flex flex-col items-center pt-0.5">
        <span
          className={cn(
            'z-10 flex size-5 shrink-0 items-center justify-center rounded-full',
            step.state === 'done' && 'bg-emerald-500 text-white',
            step.state === 'current' && 'bg-white ring-2 ring-indigo-600',
            step.state === 'upcoming' && 'bg-white ring-1 ring-slate-300',
          )}
        >
          {step.state === 'done' ? (
            <CheckIcon className="size-3" strokeWidth={3} />
          ) : step.state === 'current' ? (
            <span className="size-2 rounded-full bg-indigo-600" />
          ) : null}
        </span>
        {!isLast && <span className={cn('mt-1 w-px flex-1', step.state === 'done' ? 'bg-emerald-300' : 'bg-slate-200')} />}
      </div>

      <div className={cn('min-w-0 flex-1', isLast ? 'pb-1' : 'pb-5')}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={cn('text-sm font-medium', step.state === 'upcoming' ? 'text-slate-500' : 'text-slate-900')}>
            {step.label}
          </span>
          {step.state === 'done' && (
            <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
              Done
            </span>
          )}
          {step.state === 'current' && (
            <span className="inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">
              Current step
            </span>
          )}
          {step.state === 'upcoming' && (
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
              Upcoming
            </span>
          )}
          <span className="ml-auto text-xs text-slate-400">
            {step.date ? fmtDateTime(step.date) : reached ? 'Date not recorded' : ''}
          </span>
        </div>

        {step.evidence && (
          <div className="mt-1.5 text-xs">
            <div className="font-medium text-slate-500">Evidence</div>
            <p className="text-slate-700">{step.evidence}</p>
          </div>
        )}

        <div className="mt-2">
          <MessagePreview message={step.message} />
        </div>

        {(step.notifications ?? []).map((n) => (
          <div
            key={n.event_id}
            className={cn(
              'mt-2 rounded-lg px-2.5 py-2 text-xs',
              n.state === 'sent' && 'bg-emerald-50 text-emerald-800',
              (n.state === 'queued' || n.state === 'sending') && 'bg-indigo-50 text-indigo-800',
              (n.state === 'failed' || n.state === 'skipped') && 'bg-red-50 text-red-700',
              n.state === 'off' && 'bg-slate-100 text-slate-600',
            )}
          >
            {n.state === 'sent' ? (
              <>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="inline-flex items-center gap-1">
                    <CheckIcon className="size-3.5" />
                    <b className="font-semibold">Sent automatically</b>
                  </span>
                  <span>at {n.at?.slice(11, 16)}</span>
                  <span>after board change #{n.event_id}</span>
                  <span>by {n.source_label}</span>
                  {n.n8n_execution && (
                    <span>
                      n8n execution <span className="font-mono">{n.n8n_execution}</span>
                    </span>
                  )}
                </div>
                {n.sms && (
                  <div className="mt-1.5 flex flex-wrap items-start gap-2 text-slate-700">
                    <span className="inline-flex shrink-0 items-center rounded-full bg-white px-2 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-slate-200">
                      SMS text
                    </span>
                    <span className="min-w-0 flex-1">{n.sms.text}</span>
                  </div>
                )}
              </>
            ) : n.state === 'queued' || n.state === 'sending' ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="inline-flex items-center gap-1 font-medium">
                  <Loader2Icon className="size-3.5 animate-spin" />
                  Sending automatically…
                </span>
                <span>after board change #{n.event_id}</span>
                <span>by {n.source_label}</span>
              </div>
            ) : n.state === 'off' ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium">No email, auto-send was off</span>
                <span>board change #{n.event_id}</span>
                <span>by {n.source_label}</span>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <b className="font-semibold">Automatic send failed</b>
                  <span>after board change #{n.event_id}</span>
                </div>
                {n.detail && <p className="mt-0.5">{n.detail}</p>}
              </>
            )}
          </div>
        ))}

        {reached && step.message && (
          <div className="mt-1.5 space-y-2">
            <Button
              size="sm"
              variant="ghost"
              className="-ml-2 h-7 text-xs text-slate-500 hover:text-slate-900"
              onClick={notify}
              disabled={send.kind === 'sending'}
            >
              {send.kind === 'sending' ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
              {send.kind === 'sending' ? 'Sending…' : 'Send again by hand'}
            </Button>

            {send.kind === 'ok' && (
              <div className="space-y-1.5 rounded-lg bg-emerald-50 px-2.5 py-2 text-xs text-emerald-800">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="inline-flex items-center gap-1 font-medium">
                    <CheckIcon className="size-3.5" />
                    Email sent to the customer
                  </span>
                  {send.result.email?.gmail_message_id && (
                    <span>
                      Message id <span className="font-mono">{send.result.email.gmail_message_id}</span>
                    </span>
                  )}
                  {send.result.n8n_execution && (
                    <span>
                      n8n execution <span className="font-mono">{send.result.n8n_execution}</span>
                    </span>
                  )}
                </div>
                {send.result.sms && (
                  <div className="flex flex-wrap items-start gap-2">
                    <span className="inline-flex shrink-0 items-center rounded-full bg-white px-2 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-slate-200">
                      SMS text
                    </span>
                    <span className="min-w-0 flex-1 text-slate-700">{send.result.sms.text || 'No SMS text'}</span>
                  </div>
                )}
              </div>
            )}

            {send.kind === 'error' && (
              <div className="rounded-lg bg-red-50 px-2.5 py-2 text-xs text-red-700">
                <div className="font-medium">Email not sent</div>
                <p className="mt-0.5">{send.detail}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </li>
  )
}
