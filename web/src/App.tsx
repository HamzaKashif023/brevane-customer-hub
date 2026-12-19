import { useEffect, useState } from 'react'
import { CalendarDaysIcon, GaugeIcon, UsersIcon } from 'lucide-react'
import { Toaster } from '@/components/ui/sonner'
import { HealthIndicator } from '@/components/HealthIndicator'
import { IncomingCall, SimulateCallButton } from '@/components/IncomingCall'
import { CustomerPage } from '@/pages/CustomerPage'
import { DispatchPage } from '@/pages/DispatchPage'
import { DeskPage, type DeskTab } from '@/pages/DeskPage'
import { PhonePage } from '@/pages/PhonePage'
import { SheetPage } from '@/pages/SheetPage'
import { PhoneQrButton } from '@/components/PhoneQr'
import { cn } from '@/lib/utils'

type View = 'customers' | 'schedule' | 'desk'
type Route = { view: View; customerId: string | null; jobId: string | null }

// Tiny hash router: #/customers/CLI-10004 or #/schedule/PLAN-2026-0008 (survives refresh, back button works).
function parseHash(): Route {
  const [, view, id] = window.location.hash.split('/')
  const decoded = id ? decodeURIComponent(id) : null
  if (view === 'schedule' || view === 'planning') return { view: 'schedule', customerId: null, jobId: decoded }
  if (view === 'desk') return { view: 'desk', customerId: null, jobId: decoded }
  return { view: 'customers', customerId: decoded, jobId: null }
}

export default function App() {
  const [route, setRoute] = useState<Route>(parseHash)
  // Remember the last selection of each view when switching tabs.
  const [lastCustomer, setLastCustomer] = useState<string | null>(route.customerId)
  const [lastJob, setLastJob] = useState<string | null>(route.jobId)

  useEffect(() => {
    const onHash = () => setRoute(parseHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    if (route.customerId) setLastCustomer(route.customerId)
    if (route.jobId) setLastJob(route.jobId)
  }, [route])

  const go = (view: View, id: string | null) => {
    window.location.hash = `/${view}${id ? '/' + encodeURIComponent(id) : ''}`
  }

  // Phone screen for the linked mobile: no hub chrome, no caller-card overlay.
  if (window.location.hash.startsWith('#/call')) return <PhonePage />
  // Job-sheet scanner for the technician's mobile.
  if (window.location.hash.startsWith('#/sheet')) return <SheetPage />

  const title = route.view === 'customers' ? 'Customers' : route.view === 'schedule' ? 'Schedule' : 'Service desk'
  const subtitle =
    route.view === 'customers'
      ? 'One file per customer across Paris and Lyon'
      : route.view === 'schedule'
        ? 'Dispatch board for 1 to 5 December'
        : 'Deadlines, callbacks, invoice checks and job sheets'

  return (
    <div className="flex min-h-screen bg-slate-50">
      <aside className="sticky top-0 flex h-screen w-56 shrink-0 flex-col bg-slate-900 text-white">
        <div className="flex h-14 items-center gap-2.5 px-4">
          <span className="flex size-8 items-center justify-center rounded-lg bg-emerald-500 text-sm font-bold">B</span>
          <div className="leading-tight">
            <div className="text-sm font-semibold tracking-tight">Brévane</div>
            <div className="text-[11px] text-slate-400">Customer Service Hub</div>
          </div>
        </div>
        <nav className="mt-2 flex flex-col gap-0.5 px-2">
          <div className="px-2 pt-2 pb-1 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">Workspace</div>
          <NavTab active={route.view === 'customers'} onClick={() => go('customers', lastCustomer)} icon={<UsersIcon />}>
            Customers
          </NavTab>
          <NavTab active={route.view === 'schedule'} onClick={() => go('schedule', lastJob)} icon={<CalendarDaysIcon />}>
            Schedule
          </NavTab>
          <NavTab active={route.view === 'desk'} onClick={() => go('desk', 'promises')} icon={<GaugeIcon />}>
            Desk
          </NavTab>
        </nav>
        <div className="mt-auto border-t border-white/10 p-3">
          <HealthIndicator />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-4 border-b border-slate-800 bg-slate-900 px-5 text-white">
          <div className="min-w-0 leading-tight">
            <h1 className="truncate text-sm font-semibold">{title}</h1>
            <p className="truncate text-xs text-slate-400">{subtitle}</p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <PhoneQrButton />
            <SimulateCallButton />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1500px] flex-1 p-5">
          {route.view === 'customers' ? (
            <CustomerPage
              customerId={route.customerId}
              onSelectCustomer={(id) => go('customers', id)}
              onOpenJob={(id) => go('schedule', id)}
            />
          ) : route.view === 'desk' ? (
            <DeskPage
              tab={(['promises', 'callbacks', 'invoices', 'sheets'].includes(route.jobId ?? '') ? route.jobId : 'promises') as DeskTab}
              onTab={(t) => go('desk', t)}
              onOpenCustomer={(id) => go('customers', id)}
            />
          ) : (
            <DispatchPage
              jobId={route.jobId}
              onSelectJob={(id) => go('schedule', id)}
              onOpenCustomer={(id) => go('customers', id)}
            />
          )}
        </main>
      </div>
      <IncomingCall />
      <Toaster position="bottom-right" richColors />
    </div>
  )
}

function NavTab({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean
  onClick: () => void
  icon: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium transition-colors [&_svg]:size-4',
        active ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white',
      )}
    >
      {icon}
      {children}
    </button>
  )
}
