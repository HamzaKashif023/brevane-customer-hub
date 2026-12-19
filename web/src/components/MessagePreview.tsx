import { useState } from 'react'
import { ChevronDownIcon, ChevronRightIcon, MailIcon, MessageSquareIcon } from 'lucide-react'
import type { StepMessage } from '@/lib/api'

/** Expandable preview of the customer message (e-mail + SMS) for a timeline step. */
export function MessagePreview({ message, defaultOpen = false }: { message: StepMessage | null; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  if (!message || (!message.subject && !message.email_body && !message.sms)) {
    return <p className="text-xs text-slate-400">No customer message planned for this step.</p>
  }
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs hover:bg-slate-50"
        aria-expanded={open}
      >
        {open ? (
          <ChevronDownIcon className="size-3.5 shrink-0 text-slate-400" />
        ) : (
          <ChevronRightIcon className="size-3.5 shrink-0 text-slate-400" />
        )}
        <MailIcon className="size-3.5 shrink-0 text-slate-400" />
        <span className="shrink-0 font-medium text-slate-500">Customer message</span>
        <span className="truncate font-medium text-slate-900">{message.subject || 'No subject'}</span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-slate-100 bg-slate-50/60 px-3 py-3 text-xs">
          <div>
            <div className="mb-1 text-xs font-medium text-slate-500">Subject</div>
            <div className="font-medium text-slate-900">{message.subject || 'No subject'}</div>
          </div>
          <div>
            <div className="mb-1 text-xs font-medium text-slate-500">Email body</div>
            <div className="whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-2.5 leading-relaxed text-slate-700">
              {message.email_body || 'No email body'}
            </div>
          </div>
          <div>
            <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <MessageSquareIcon className="size-3" /> SMS
              {message.sms && <span className="font-normal text-slate-400">{message.sms.length} characters</span>}
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-slate-700">{message.sms || 'No SMS text'}</div>
          </div>
        </div>
      )}
    </div>
  )
}
