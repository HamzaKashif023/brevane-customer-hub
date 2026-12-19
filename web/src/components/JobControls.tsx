import { useState } from 'react'
import { toast } from 'sonner'
import { CalendarClockIcon, CheckCheckIcon, Loader2Icon, PackageCheckIcon, TruckIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api, type BoardAction, type Timeline } from '@/lib/api'

const ACTION_UI: Record<BoardAction, { label: string; icon: typeof TruckIcon; hint: string }> = {
  part_received: { label: 'Part received at warehouse', icon: PackageCheckIcon, hint: 'Stock scan' },
  book_visit: { label: 'Book return visit', icon: CalendarClockIcon, hint: 'Dispatcher' },
  reschedule: { label: 'Reschedule visit', icon: CalendarClockIcon, hint: 'Dispatcher' },
  technician_on_way: { label: 'Technician set off', icon: TruckIcon, hint: 'Field app' },
  job_done: { label: 'Job done', icon: CheckCheckIcon, hint: 'Field app' },
}

/** Moves the job on the live board. Stands in for the field app / dispatch tool events. */
export function JobControls({ data, onChanged }: { data: Timeline; onChanged: () => void }) {
  const board = data.board
  const [busy, setBusy] = useState<BoardAction | null>(null)
  const [picking, setPicking] = useState<BoardAction | null>(null)
  const [date, setDate] = useState(data.job.date ?? '2026-12-03')
  const [slot, setSlot] = useState(data.job.slot ?? '10:00-12:00')
  if (!board) return null
  const actions = board.allowed_actions

  async function run(action: BoardAction) {
    setBusy(action)
    try {
      const withDate = action === 'book_visit' || action === 'reschedule'
      const r = await api.changeJob(data.job.id, action, withDate ? date : undefined, withDate ? slot : undefined)
      toast.success(
        `${r.event.action_label}. ${board!.auto_send ? 'The customer email is being sent automatically.' : 'Auto-send is off: no email.'}`,
      )
      setPicking(null)
      onChanged()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="text-sm font-semibold">Move this job on the board</h3>
        <span className="text-[11px] text-muted-foreground">
          Stands in for the field app and dispatch tool. Each change emails the customer on its own
          {board.auto_send ? '' : ' (auto-send is off)'}.
        </span>
      </div>
      {actions.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">No further step for this job.</p>
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">
          {actions.map((a) => {
            const ui = ACTION_UI[a]
            const Icon = ui.icon
            const needsDate = a === 'book_visit' || a === 'reschedule'
            return (
              <Button
                key={a}
                size="sm"
                variant={picking === a ? 'default' : 'outline'}
                disabled={busy !== null}
                onClick={() => (needsDate ? setPicking(picking === a ? null : a) : run(a))}
                title={ui.hint}
              >
                {busy === a ? <Loader2Icon className="animate-spin" /> : <Icon />}
                {ui.label}
              </Button>
            )
          })}
        </div>
      )}
      {picking && (
        <div className="mt-2 flex flex-wrap items-end gap-2 rounded-md bg-slate-50 p-2 text-xs">
          <label className="flex flex-col gap-0.5">
            <span className="text-muted-foreground">Date (weekday, Dec 2026)</span>
            <input
              type="date"
              min="2026-12-01"
              max="2026-12-31"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="h-8 rounded-md border bg-white px-2"
            />
          </label>
          <label className="flex flex-col gap-0.5">
            <span className="text-muted-foreground">Slot</span>
            <select value={slot} onChange={(e) => setSlot(e.target.value)} className="h-8 rounded-md border bg-white px-2">
              {board.slots.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <Button size="sm" onClick={() => run(picking)} disabled={busy !== null}>
            {busy ? <Loader2Icon className="animate-spin" /> : null}
            Confirm {ACTION_UI[picking].label.toLowerCase()}
          </Button>
        </div>
      )}
    </div>
  )
}
