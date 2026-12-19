import { useState } from 'react'
import { ChevronDownIcon, ChevronRightIcon, MailIcon, MessageSquareIcon } from 'lucide-react'
import type { StepMessage } from '@/lib/api'

/** Expandable preview of the French customer message (e-mail + SMS) for a timeline step. */
export function MessagePreview({ message, defaultOpen = false }: { message: StepMessage | null; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  if (!message || (!message.subject && !message.email_body && !message.sms)) {
    return <p className="text-[11px] text-muted-foreground">Aucun message client prévu pour cette étape.</p>
  }
  return (
    <div className="rounded-md border bg-slate-50/70">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-1.5 px-2 py-1.5 text-left text-xs hover:bg-slate-100"
        aria-expanded={open}
      >
        {open ? <ChevronDownIcon className="size-3.5" /> : <ChevronRightIcon className="size-3.5" />}
        <MailIcon className="size-3.5 text-muted-foreground" />
        <span className="text-muted-foreground">Message client :</span>
        <span className="truncate font-medium">{message.subject || '(sans objet)'}</span>
      </button>
      {open && (
        <div className="space-y-2 border-t px-3 py-2 text-xs">
          <div>
            <div className="mb-0.5 text-[11px] font-medium text-muted-foreground">Objet</div>
            <div className="font-medium">{message.subject || '—'}</div>
          </div>
          <div>
            <div className="mb-0.5 text-[11px] font-medium text-muted-foreground">Corps de l’e-mail</div>
            <div className="whitespace-pre-wrap rounded border bg-white p-2 leading-relaxed">{message.email_body || '—'}</div>
          </div>
          <div>
            <div className="mb-0.5 flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
              <MessageSquareIcon className="size-3" /> SMS
              {message.sms && <span className="font-normal">({message.sms.length} caractères)</span>}
            </div>
            <div className="rounded border bg-white p-2">{message.sms || '—'}</div>
          </div>
        </div>
      )}
    </div>
  )
}
