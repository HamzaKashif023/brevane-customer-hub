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
    if (!confirm('Undo every board change made in this demo session?')) return
    await api.resetBoard()
    sig.current = ''
    toast.success('Board reset to the 1–5 Dec export.')
    onBoardChange()
  }

  return (
    <div className="rounded-lg border bg-card px-3 py-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <ActivityIcon className="size-4 text-indigo-600" />
        <span className="text-sm font-semibold">Live board</span>
        <span className="text-muted-foreground">
          A watcher emails the customer every time a job moves. Nobody clicks send.
        </span>
        <button
          type="button"
          onClick={toggle}
          className={cn(
            'ml-auto inline-flex h-6 items-center gap-1 rounded-full px-2 font-medium',
            data.auto_send ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600',
          )}
          title="Turn automatic customer emails on or off"
        >
          <span className={cn('size-2 rounded-full', data.auto_send ? 'bg-emerald-600' : 'bg-slate-400')} />
          Auto-send {data.auto_send ? 'on' : 'off'}
        </button>
        <span className="text-muted-foreground">{data.emails_sent} sent this session</span>
        {data.events.length > 0 && (
          <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={reset}>
            <RotateCcwIcon /> Reset demo
          </Button>
        )}
      </div>
      {events.length === 0 ? (
        <p className="mt-1 text-[11px] text-muted-foreground">
          No changes yet. Open a job, then move it on the board or let the AI call agent read a call.
        </p>
      ) : (
        <ul className="mt-1.5 space-y-1">
          {events.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-x-2 text-xs">
              <span className="font-mono text-muted-foreground">{e.at.slice(11, 16)}</span>
              {e.source === 'call_agent' ? (
                <BotIcon className="size-3.5 text-indigo-600" />
              ) : (
                <UserIcon className="size-3.5 text-slate-500" />
              )}
              <button type="button" className="font-mono text-indigo-700 hover:underline" onClick={() => onSelectJob(e.job_id)}>
                {e.job_id}
              </button>
              <span className="truncate">{e.customer_name}</span>
              <span className="font-medium">{e.action_label}</span>
              <span className="text-muted-foreground">by {e.source_label}</span>
              <span className="ml-auto">
                {e.notification.state === 'sent' ? (
                  <span className="text-emerald-700">
                    <CheckIcon className="mr-0.5 inline size-3.5" />
                    email sent {e.notification.at?.slice(11, 16)}
                  </span>
                ) : e.notification.state === 'queued' || e.notification.state === 'sending' ? (
                  <span className="text-indigo-700">
                    <Loader2Icon className="mr-0.5 inline size-3.5 animate-spin" />
                    sending…
                  </span>
                ) : e.notification.state === 'off' ? (
                  <span className="text-muted-foreground">auto-send off</span>
                ) : (
                  <span className="text-red-700" title={e.notification.detail}>
                    <XIcon className="mr-0.5 inline size-3.5" />
                    email failed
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
