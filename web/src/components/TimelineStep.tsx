import { useState } from 'react'
import { toast } from 'sonner'
import { CheckIcon, CircleDotIcon, CircleIcon, Loader2Icon, SendIcon } from 'lucide-react'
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
        toast.success(`E-mail « ${step.label_fr} » envoyé à ${r.email.to ?? 'la boîte démo'}`)
      } else {
        const detail = r.detail || (r.email && !r.email.sent ? "L'API indique que l'e-mail n'a pas été envoyé." : 'Réponse inattendue du serveur.')
        setSend({ kind: 'error', detail })
        toast.error(`Échec de l'envoi : ${detail}`)
      }
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e)
      setSend({ kind: 'error', detail })
      toast.error(`Échec de l'envoi : ${detail}`)
    }
  }

  return (
    <li className="relative flex gap-3">
      {/* rail */}
      <div className="flex flex-col items-center">
        <span
          className={cn(
            'z-10 flex size-6 shrink-0 items-center justify-center rounded-full border-2',
            step.state === 'done' && 'border-emerald-600 bg-emerald-600 text-white',
            step.state === 'current' && 'border-indigo-600 bg-white text-indigo-600 ring-4 ring-indigo-100',
            step.state === 'upcoming' && 'border-slate-300 bg-white text-slate-300',
          )}
        >
          {step.state === 'done' ? (
            <CheckIcon className="size-3.5" />
          ) : step.state === 'current' ? (
            <CircleDotIcon className="size-3.5" />
          ) : (
            <CircleIcon className="size-3" />
          )}
        </span>
        {!isLast && (
          <span className={cn('w-0.5 flex-1', step.state === 'done' ? 'bg-emerald-600' : 'bg-slate-200')} />
        )}
      </div>

      <div
        className={cn(
          'mb-4 min-w-0 flex-1 rounded-lg border p-3',
          step.state === 'current' && 'border-indigo-300 bg-indigo-50/40 shadow-sm',
          step.state === 'upcoming' && 'border-dashed bg-slate-50/50 text-slate-500',
        )}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn('text-sm font-semibold', step.state === 'upcoming' && 'text-slate-500')}>{step.label_fr}</span>
          {step.state === 'done' && (
            <span className="rounded bg-emerald-100 px-1.5 text-[11px] font-medium text-emerald-800">Fait</span>
          )}
          {step.state === 'current' && (
            <span className="rounded bg-indigo-600 px-1.5 text-[11px] font-medium text-white">Étape actuelle</span>
          )}
          {step.state === 'upcoming' && (
            <span className="rounded bg-slate-200 px-1.5 text-[11px] font-medium text-slate-600">à venir</span>
          )}
          <span className="ml-auto text-xs text-muted-foreground">{step.date ? fmtDateTime(step.date) : reached ? 'date non renseignée' : ''}</span>
        </div>

        {step.evidence && (
          <p className="mt-1 text-xs text-slate-600 italic">
            <span className="not-italic text-muted-foreground">Preuve : </span>
            {step.evidence}
          </p>
        )}

        <div className="mt-2">
          <MessagePreview message={step.message} />
        </div>

        {reached && step.message && (
          <div className="mt-2 space-y-2">
            <Button size="sm" variant={step.state === 'current' ? 'default' : 'outline'} onClick={notify} disabled={send.kind === 'sending'}>
              {send.kind === 'sending' ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
              {send.kind === 'sending' ? 'Envoi en cours…' : send.kind === 'ok' ? 'Renvoyer l’e-mail (boîte démo)' : 'Envoyer l’e-mail au client (boîte démo)'}
            </Button>

            {send.kind === 'ok' && (
              <div className="space-y-1.5 rounded-md border border-emerald-200 bg-emerald-50 p-2 text-xs">
                <div className="text-emerald-900">
                  <CheckIcon className="mr-1 inline size-3.5" />
                  E-mail envoyé à <span className="font-medium">{send.result.email?.to ?? '—'}</span>
                  {send.result.email?.gmail_message_id && (
                    <span className="text-emerald-800"> (id <span className="font-mono">{send.result.email.gmail_message_id}</span>)</span>
                  )}
                  {send.result.n8n_execution && (
                    <span className="text-emerald-800"> · exécution n8n <span className="font-mono">{send.result.n8n_execution}</span></span>
                  )}
                </div>
                {send.result.sms && (
                  <div className="flex flex-wrap items-start gap-1.5">
                    <span className="inline-flex h-5 shrink-0 items-center rounded bg-slate-200 px-1.5 text-[11px] font-medium text-slate-700">
                      SMS simulé — non envoyé
                    </span>
                    <span className="text-slate-700">{send.result.sms.text || '—'}</span>
                  </div>
                )}
              </div>
            )}

            {send.kind === 'error' && (
              <div className="rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-800">
                <span className="font-medium">E-mail non envoyé.</span> Détail renvoyé par l’API : {send.detail}
              </div>
            )}
          </div>
        )}
      </div>
    </li>
  )
}
