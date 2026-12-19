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

  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      <aside className="sticky top-0 flex h-screen w-52 shrink-0 flex-col border-r border-slate-200 bg-slate-100">
        <div className="px-5 pt-6 pb-5">
          <div className="font-display text-[26px] leading-none font-semibold tracking-tight text-slate-900 italic">
            Brévane<span className="text-indigo-500 not-italic">.</span>
          </div>
          <div className="mt-1.5 text-[11px] tracking-[0.14em] text-slate-500 uppercase">Service hub</div>
        </div>
        <nav className="flex flex-col gap-0.5 px-3">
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
        <div className="mt-auto px-5 py-4">
          <HealthIndicator />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-end gap-4 border-b border-slate-200 bg-slate-50/90 px-8 pt-5 pb-4 backdrop-blur">
          <div className="min-w-0">
            <div className="text-[11px] tracking-[0.14em] text-slate-500 uppercase">{today}</div>
            <h1 className="mt-0.5 truncate text-[28px] leading-tight text-slate-900">{title}</h1>
          </div>
          <p className="hidden min-w-0 truncate pb-1.5 text-sm text-slate-500 lg:block">{subtitle}</p>
          <div className="ml-auto flex items-center gap-2 pb-1">
            <PhoneQrButton />
            <SimulateCallButton />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1500px] flex-1 px-8 py-6">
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
        'relative flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors [&_svg]:size-4',
        active
          ? 'bg-white font-semibold text-slate-900 shadow-sm ring-1 ring-slate-200 before:absolute before:top-2 before:bottom-2 before:-left-3 before:w-[3px] before:rounded-r before:bg-indigo-500'
          : 'font-medium text-slate-600 hover:bg-slate-200/60 hover:text-slate-900',
      )}
    >
      {icon}
      {children}
    </button>
  )
}
