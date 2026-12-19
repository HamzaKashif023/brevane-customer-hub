import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ActivityIcon, BotIcon, CheckIcon, Loader2Icon, RotateCcwIcon, UserIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api, type BoardEventsResult } from '@/lib/api'
import { cn } from '@/lib/utils'

/** Live board activity: every change and the email the watcher sent for it, plus the auto-send switch. */
export function BoardActivity({
  onBoardChange,
  onSelectJob,
}: {
  onBoardChange: () => void
  onSelectJob: (id: string) => void
}) {
  const [data, setData] = useState<BoardEventsResult | null>(null)
  const sig = useRef('')

  useEffect(() => {
    let alive = true
    const load = () =>
      api
        .boardEvents()
        .then((r) => {
          if (!alive) return
          setData(r)
          const s = r.events.map((e) => `${e.id}:${e.notification.state}`).join(',')
          if (sig.current && s !== sig.current) onBoardChange()
          sig.current = s
        })
        .catch(() => {})
    load()
    const t = setInterval(load, 3000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [onBoardChange])

  if (!data) return null
  const events = [...data.events].reverse().slice(0, 6)

  async function toggle() {
    const r = await api.setAutoSend(!data!.auto_send)
    setData({ ...data!, auto_send: r.auto_send })
    onBoardChange()
  }

  async function reset() {
    if (!confirm('Undo every board change made in this session?')) return
    await api.resetBoard()
    sig.current = ''
    toast.success('Board reset to the 1 to 5 Dec export.')
    onBoardChange()
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-xs">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
          <ActivityIcon className="size-4" />
        </span>
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-900">Live board</div>
          <div className="text-xs text-slate-500">A watcher emails the customer every time a job moves. Nobody clicks send.</div>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
            {data.emails_sent} sent this session
          </span>
          <button
            type="button"
            onClick={toggle}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium transition-colors',
              data.auto_send ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100' : 'bg-slate-100 text-slate-700 hover:bg-slate-200',
            )}
            title="Turn automatic customer emails on or off"
          >
            <span className={cn('size-1.5 rounded-full', data.auto_send ? 'bg-emerald-500' : 'bg-slate-400')} />
            Auto-send {data.auto_send ? 'on' : 'off'}
          </button>
          {data.events.length > 0 && (
            <Button size="sm" variant="ghost" className="h-7 text-xs text-slate-500 hover:text-slate-900" onClick={reset}>
              <RotateCcwIcon /> Reset board
            </Button>
          )}
        </div>
      </div>
      {events.length === 0 ? (
        <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
          No changes yet. Open a job, then move it on the board or let the AI call agent read a call.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          {events.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-xs hover:bg-slate-50">
              <span className="w-10 shrink-0 tabular-nums text-slate-400">{e.at.slice(11, 16)}</span>
              <span
                className={cn(
                  'flex size-5 shrink-0 items-center justify-center rounded-full',
                  e.source === 'call_agent' ? 'bg-indigo-50 text-indigo-600' : 'bg-slate-100 text-slate-500',
                )}
              >
                {e.source === 'call_agent' ? <BotIcon className="size-3" /> : <UserIcon className="size-3" />}
              </span>
              <button type="button" className="font-mono text-indigo-700 hover:underline" onClick={() => onSelectJob(e.job_id)}>
                {e.job_id}
              </button>
              <span className="truncate text-slate-700">{e.customer_name}</span>
              <span className="font-medium text-slate-900">{e.action_label}</span>
              <span className="text-slate-500">by {e.source_label}</span>
              <span className="ml-auto">
                {e.notification.state === 'sent' ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                    <CheckIcon className="size-3" />
                    Email sent {e.notification.at?.slice(11, 16)}
                  </span>
                ) : e.notification.state === 'queued' || e.notification.state === 'sending' ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">
                    <Loader2Icon className="size-3 animate-spin" />
                    Sending…
                  </span>
                ) : e.notification.state === 'off' ? (
                  <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                    Auto-send off
                  </span>
                ) : (
                  <span
                    className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700"
                    title={e.notification.detail}
                  >
                    <XIcon className="size-3" />
                    Email failed
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
