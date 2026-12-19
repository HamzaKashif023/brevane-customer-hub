// All backend calls live here. The UI never calls fetch directly.
// Base is relative ("/api", proxied by Vite in dev) unless VITE_API_BASE is set at build time.

const BASE = ((import.meta.env.VITE_API_BASE as string | undefined) ?? '').replace(/\/$/, '') + '/api'

export type Branch = 'paris' | 'lyon'
export type JobStatus = 'planifiee' | 'en_cours' | 'en_attente_piece'
export type StepKey = 'visit_booked' | 'technician_on_way' | 'part_ordered' | 'part_arrived' | 'job_done'
export type StepState = 'done' | 'current' | 'upcoming'
export type InvoiceStatus = 'payée' | 'impayée' | 'en retard'

export type Health = {
  status: string
  data_loaded: boolean
  counts: Record<string, number> | null
  n8n_configured: boolean
  demo_inbox: string | null
}

export type CustomerSearchItem = {
  id: string
  name: string
  branch: Branch
  city: string | null
  postal_code: string | null
  segment: string | null
  active: boolean | null
  open_jobs: number | null
}
export type CustomerSearchResult = { results: CustomerSearchItem[]; total: number }

export type Customer = {
  id: string
  name: string
  branch: Branch
  group: string | null
  segment: string | null
  address: string | null
  postal_code: string | null
  city: string | null
  siret: string | null
  contact: string | null
  phone: string | null
  email: string | null
  active: boolean | null
  created: string | null
  credit_limit: number | null
  source: string | null
}

export type Contract = {
  id: string
  tier: string | null
  status: string | null
  start: string | null
  end: string | null
  annual_price_ht: number | null
  machines: string | number | null
  renewal: string | null
  source: string | null
}

export type OpenJob = {
  id: string
  date: string | null
  slot: string | null
  type: string | null
  priority: string | null
  status: string | null
  status_label_fr: string | null
  equipment_id: string | null
  technician: string | null
  part_expected: string | null
  source: string | null
}

export type Invoice = {
  id: string
  date: string | null
  nature: string | null
  total_ht: number | null
  total_ttc: number | null
  due: string | null
  paid_on: string | null
  reminders: number | null
  status: InvoiceStatus | string | null
  source: string | null
}

export type Invoices = {
  unpaid_count: number | null
  unpaid_total_ttc: number | null
  overdue_count: number | null
  items: Invoice[]
}

export type Call = {
  datetime: string | null
  queue: string | null
  answered: boolean | null
  wait_s: number | null
  duration_s: number | null
  agent: string | null
  reason: string | null
  note: string | null
  source: string | null
}

export type Email = {
  id: string
  thread: string | null
  datetime: string | null
  mailbox: string | null
  from: string | null
  to: string | null
  subject: string | null
  snippet: string | null
  attachments: string[] | null
  match: 'adresse email' | 'nom du client' | string | null
  source: string | null
}

export type CustomerDetail = {
  customer: Customer
  related_ids: string[] | null
  contracts: Contract[] | null
  open_jobs: OpenJob[] | null
  invoices: Invoices | null
  calls: Call[] | null
  emails: Email[] | null
}

export type Job = {
  id: string
  date: string | null
  slot: string | null
  branch: Branch | null
  customer_id: string | null
  customer_name: string | null
  equipment_id: string | null
  type: string | null
  type_label_fr: string | null
  priority: string | null
  technician: string | null
  technician_name: string | null
  status: JobStatus | string | null
  status_label_fr: string | null
  part_expected: string | null
  origin_visit: string | null
  dispatch_note: string | null
  source?: string | null
}
export type JobsResult = { jobs: Job[]; total: number }
export type JobFilters = { date?: string; branch?: Branch; status?: JobStatus }

export type StepMessage = { subject: string | null; email_body: string | null; sms: string | null }
export type TimelineStep = {
  key: StepKey
  label_fr: string
  state: StepState
  date: string | null
  evidence: string | null
  message: StepMessage | null
}
export type Timeline = {
  job: Job
  customer: { id: string; name: string; branch: Branch; city: string | null } | null
  equipment: { id: string; type: string | null; brand: string | null; model: string | null; location: string | null } | null
  part: { ref: string; label: string | null; stock_paris: number | null; stock_lyon: number | null } | null
  origin_visit: { id: string; date: string | null; technician: string | null; summary: string | null; source: string | null } | null
  steps: TimelineStep[]
}

export type NotifyResult = {
  ok: boolean
  email: { sent: boolean; to: string | null; gmail_message_id: string | null } | null
  sms: { mock: boolean; text: string | null; note: string | null } | null
  n8n_execution: string | null
  detail?: string
}

export type CallMatch = 'numéro client' | 'numéro démo (remplaçant)' | 'inconnu'
export type CallEvent = {
  id: number
  at: string | null
  phone_display: string | null
  customer_id: string | null
  customer_name: string | null
  branch: Branch | null
  match: CallMatch | string | null
  simulated: boolean
  provider: 'twilio' | 'simulation' | string | null
}
export type CallEventsResult = { events: CallEvent[] }
export type SimulateCallResult = { ok: boolean; event: CallEvent | null; detail?: string }
export type CallsDemo = {
  demo_customer_id: string | null
  demo_customer_name: string | null
  phone_configured: boolean
  twilio_number: string | null
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, { headers: { 'Content-Type': 'application/json' }, ...init })
  } catch (e) {
    throw new ApiError(0, `Serveur injoignable (${e instanceof Error ? e.message : String(e)})`)
  }
  const text = await res.text()
  let body: unknown = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = null
  }
  if (!res.ok) {
    const detail =
      body && typeof body === 'object' && 'detail' in body
        ? typeof (body as { detail: unknown }).detail === 'string'
          ? (body as { detail: string }).detail
          : JSON.stringify((body as { detail: unknown }).detail)
        : text || res.statusText
    throw new ApiError(res.status, `${res.status} — ${detail}`)
  }
  if (body === null) throw new ApiError(res.status, 'Réponse vide ou non-JSON du serveur')
  return body as T
}

function qs(params: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') sp.set(k, String(v))
  const s = sp.toString()
  return s ? `?${s}` : ''
}

export const api = {
  health: () => req<Health>('/health'),
  searchCustomers: (q: string, limit = 20, signal?: AbortSignal) =>
    req<CustomerSearchResult>(`/customers${qs({ q, limit })}`, { signal }),
  customer: (id: string) => req<CustomerDetail>(`/customers/${encodeURIComponent(id)}`),
  jobs: (f: JobFilters = {}) => req<JobsResult>(`/jobs${qs(f)}`),
  timeline: (id: string) => req<Timeline>(`/jobs/${encodeURIComponent(id)}/timeline`),
  notify: (id: string, step: StepKey) =>
    req<NotifyResult>(`/jobs/${encodeURIComponent(id)}/notify`, { method: 'POST', body: JSON.stringify({ step }) }),
  /** Without `after`, returns the recent buffer (used once at load to learn the latest id). */
  callsEvents: (after?: number) => req<CallEventsResult>(`/calls/events${qs({ after })}`),
  /** No customerId -> the backend picks the demo customer. */
  callsSimulate: (customerId?: string) =>
    req<SimulateCallResult>('/calls/simulate', {
      method: 'POST',
      body: JSON.stringify(customerId ? { customer_id: customerId } : {}),
    }),
  callsDemo: () => req<CallsDemo>('/calls/demo'),
}
