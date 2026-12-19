import { useEffect, useState } from 'react'
import { CalendarDaysIcon, UsersIcon } from 'lucide-react'
import { Toaster } from '@/components/ui/sonner'
import { HealthIndicator } from '@/components/HealthIndicator'
import { IncomingCall, SimulateCallButton } from '@/components/IncomingCall'
import { CustomerPage } from '@/pages/CustomerPage'
import { DispatchPage } from '@/pages/DispatchPage'
import { cn } from '@/lib/utils'

type View = 'clients' | 'planning'
type Route = { view: View; customerId: string | null; jobId: string | null }

// Tiny hash router: #/clients/CLI-10004 or #/planning/PLAN-2026-0008 (survives refresh, back button works).
function parseHash(): Route {
  const [, view, id] = window.location.hash.split('/')
  const decoded = id ? decodeURIComponent(id) : null
  if (view === 'planning') return { view: 'planning', customerId: null, jobId: decoded }
  return { view: 'clients', customerId: decoded, jobId: null }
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

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="sticky top-0 z-20 flex h-12 items-center gap-4 bg-slate-900 px-4 text-white">
        <div className="flex items-baseline gap-2">
          <span className="text-base font-semibold tracking-tight">Brévane</span>
          <span className="text-slate-400">·</span>
          <span className="text-sm text-slate-200">Hub service client</span>
        </div>
        <nav className="flex gap-1">
          <NavTab active={route.view === 'clients'} onClick={() => go('clients', lastCustomer)} icon={<UsersIcon />}>
            Clients
          </NavTab>
          <NavTab active={route.view === 'planning'} onClick={() => go('planning', lastJob)} icon={<CalendarDaysIcon />}>
            Planning 1–5 déc.
          </NavTab>
        </nav>
        <div className="ml-auto flex items-center gap-4">
          <SimulateCallButton />
          <HealthIndicator />
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1500px] flex-1 p-4">
        {route.view === 'clients' ? (
          <CustomerPage
            customerId={route.customerId}
            onSelectCustomer={(id) => go('clients', id)}
            onOpenJob={(id) => go('planning', id)}
          />
        ) : (
          <DispatchPage
            jobId={route.jobId}
            onSelectJob={(id) => go('planning', id)}
            onOpenCustomer={(id) => go('clients', id)}
          />
        )}
      </main>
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
        'inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm transition-colors [&_svg]:size-4',
        active ? 'bg-white/15 text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white',
      )}
    >
      {icon}
      {children}
    </button>
  )
}
