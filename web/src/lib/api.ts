// All backend calls live here. The UI never calls fetch directly.
// Base is relative ("/api", proxied by Vite in dev) unless VITE_API_BASE is set at build time.

const BASE = ((import.meta.env.VITE_API_BASE as string | undefined) ?? '').replace(/\/$/, '') + '/api'

export type Branch = 'paris' | 'lyon'
export type JobStatus = 'planifiee' | 'en_cours' | 'en_attente_piece' | 'terminee'
export type StepKey = 'visit_booked' | 'technician_on_way' | 'part_ordered' | 'part_arrived' | 'job_done'
export type StepState = 'done' | 'current' | 'upcoming'
export type InvoiceStatus = 'paid' | 'unpaid' | 'overdue'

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
  status_label: string | null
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
  contract_check?: { rule: string; refund_ht: number; certain: boolean; contract_id: string; tier: string } | null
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
  match: 'email address' | 'customer name' | string | null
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
  type_label: string | null
  priority: string | null
  technician: string | null
  technician_name: string | null
  status: JobStatus | string | null
  status_label: string | null
  part_expected: string | null
  origin_visit: string | null
  dispatch_note: string | null
  changed_live?: boolean
  source?: string | null
}
export type JobsResult = { jobs: Job[]; total: number }
export type JobFilters = { date?: string; branch?: Branch; status?: JobStatus }

export type StepMessage = { subject: string | null; email_body: string | null; sms: string | null }
export type TimelineStep = {
  key: StepKey
  label: string
  state: StepState
  date: string | null
  evidence: string | null
  message: StepMessage | null
  notifications?: StepNotification[]
}
export type NotificationState = 'queued' | 'sending' | 'sent' | 'failed' | 'skipped' | 'off'
export type Notification = {
  state: NotificationState
  at?: string
  to?: string
  gmail_message_id?: string | null
  n8n_execution?: string | null
  subject?: string
  sms?: { mock: boolean; text: string | null; note: string | null } | null
  detail?: string
}
export type StepNotification = Notification & { event_id: number; source_label: string }
export type BoardAction = 'part_received' | 'book_visit' | 'reschedule' | 'technician_on_way' | 'job_done'
export type BoardEvent = {
  id: number
  at: string
  job_id: string
  customer_id: string
  customer_name: string
  action: BoardAction
  action_label: string
  source: 'dispatcher' | 'call_agent' | 'rep_approved'
  source_label: string
  reason: string | null
  call_id: number | null
  before: { status: string; date: string; slot: string }
  after: { status: string; date: string; slot: string }
  step: StepKey
  notification: Notification
}
export type BoardEventsResult = { events: BoardEvent[]; auto_send: boolean; emails_sent: number }
export type SampleCall = { key: string; title: string; expect: string; transcript: string; label: string }
export type CallDecision = {
  intent: string
  job_id: string | null
  action: 'book_visit' | 'reschedule' | 'none'
  date: string | null
  slot: string | null
  confidence: number
  needs_human: boolean
  summary: string
  reasoning: string
  evidence_quote: string | null
  follow_up_for_rep: string | null
}
export type CallAnalysis = {
  id: number
  at: string
  source: string
  customer_id: string
  customer_name: string | null
  job_id: string | null
  transcript: string
  model: string
  status: 'applied' | 'needs_review' | 'no_change' | 'rejected_by_rules' | 'dismissed' | 'error'
  detail?: string
  decision?: CallDecision
  validation?: { ok: boolean; change: boolean; detail: string }
  event_id?: number
  applied_by?: string
}
export type Timeline = {
  job: Job
  customer: { id: string; name: string; branch: Branch; city: string | null } | null
  equipment: { id: string; type: string | null; brand: string | null; model: string | null; location: string | null } | null
  part: { ref: string; label: string | null; stock_paris: number | null; stock_lyon: number | null } | null
  origin_visit: { id: string; date: string | null; technician: string | null; summary: string | null; source: string | null } | null
  steps: TimelineStep[]
  board?: { allowed_actions: BoardAction[]; auto_send: boolean; events: BoardEvent[]; slots: string[] }
}

export type NotifyResult = {
  ok: boolean
  email: { sent: boolean; to: string | null; gmail_message_id: string | null } | null
  sms: { mock: boolean; text: string | null; note: string | null } | null
  n8n_execution: string | null
  detail?: string
}

export type CallMatch = 'customer number' | 'demo stand-in' | 'unknown'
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
  state?: CallStateName
  ai_status?: string | null
  ring_seconds?: number | null
  ended_at?: string | null
}
export type CallStateName = 'ringing' | 'answered' | 'missed' | 'ai' | 'ai_done' | 'handover'
export type CallState = { id: number; state: CallStateName; ring_seconds: number | null; ended_at: string | null; ai_status: string | null }
export type CallEventsResult = { events: CallEvent[] }
export type SimulateCallResult = { ok: boolean; event: CallEvent | null; detail?: string }
export type CallsDemo = {
  demo_customer_id: string | null
  demo_customer_name: string | null
  phone_configured: boolean
  twilio_number: string | null
}


export type CustomerWarning = { kind: string; level: 'red' | 'amber' | 'blue'; text: string; source: string; job_id?: string }
export type CustomerWarningsResult = {
  warnings: CustomerWarning[]
  active_contract: { id: string; tier: string; renewal: string } | null
  actions: {
    certificate: { machine_id: string; last_check: string } | null
    invoice_copy: { invoice_id: string; total_ttc: number } | null
  }
}
export type PromiseJob = {
  visit_id: string
  customer_id: string
  customer_name: string | null
  priority: string
  tier: string
  contract_id: string
  promise: string
  requested: string
  deadline: string
  started: string | null
  status: string
  source: string
}
export type PromisesResult = {
  day: string
  jobs: PromiseJob[]
  stats: { promise: string; jobs: number; late: number; late_pct: number }[]
  rules: Record<string, string>
  source: string
}
export type Callback = {
  phone: string
  queue: string
  missed_at: string[]
  missed_count: number
  customer_id: string | null
  customer_name: string | null
  tier: string | null
  open_job: string | null
  score: number
  what_happened: string
  sms_mock: string
  source: string
  id?: number
  live?: boolean
  called_back?: boolean
}
export type CallbacksResult = {
  day: string
  window: string
  queues: string[]
  stats: { calls_in_window: number; missed_calls: number; missed_callers: number; never_got_through: number }
  queue: Callback[]
  ranking: string
  live?: Callback[]
}
export type FlaggedInvoice = {
  invoice_id: string
  branch: Branch
  customer_id: string
  customer_name: string | null
  date: string
  visit_id: string
  visit_type: string
  contract_id: string
  tier: string
  billed_ht: number
  refund_ht: number
  certain: boolean
  rule: string
  source: string
}
export type InvoiceCheckResult = {
  summary: Record<string, { refund_invoices: number; refund_ht: number; review_invoices: number; review_billed_ht: number }>
  total: number
  items: FlaggedInvoice[]
  method: string
  sources: string[]
}

export type PhoneConfig = {
  caller_display: string | null
  customer_id: string | null
  customer_name: string | null
  phone_configured: boolean
  voice_enabled: boolean
  line_name: string
}

export type SheetStatus = 'draft' | 'approved' | 'rejected' | 'error'
export type SheetExtracted = {
  customer_name: string | null
  customer_ref: string | null
  site_address: string | null
  city: string | null
  date: string | null
  technician: string | null
  equipment: string | null
  visit_type: string | null
  arrival: string | null
  departure: string | null
  minutes: number | null
  work_done: string | null
  parts: { label: string; ref: string | null; qty: number }[]
  signed_by_customer: boolean
  confidence: number
}
export type SheetInvoiceLine = {
  label: string
  qty: number
  unit: string
  unit_price: number
  amount: number
  covered: boolean
  billed: number
  note: string | null
}
export type SheetInvoice = {
  number: string | null
  branch: Branch
  lines: SheetInvoiceLine[]
  total_ht: number
  vat: number
  total_ttc: number
  covered_ht: number
  rule_summary: string
}
export type Sheet = {
  id: number
  at: string
  status: SheetStatus
  detail: string | null
  photo_url: string
  model: string
  extracted: SheetExtracted | null
  match: {
    customer_id: string | null
    customer_name: string | null
    branch: Branch | null
    how: string
    candidates: { id: string; name: string; city: string | null }[]
  }
  contract: { id: string; tier: string } | null
  invoice: SheetInvoice | null
  warnings: string[]
  approved_at: string | null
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
    throw new ApiError(0, `Server unreachable (${e instanceof Error ? e.message : String(e)})`)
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
  if (body === null) throw new ApiError(res.status, 'Empty or non-JSON response from server')
  return body as T
}

/** Absolute URL for a server path such as "/api/jobsheets/3/photo" (same origin logic as BASE). */
export function apiUrl(path: string): string {
  if (/^(https?:|data:|blob:)/.test(path)) return path
  const origin = BASE.slice(0, -'/api'.length)
  return `${origin}${path.startsWith('/') ? '' : '/'}${path}`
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
  callsState: (ids: number[]) => req<{ states: CallState[] }>(`/calls/state?ids=${ids.join(',')}`),
  callTranscript: (id: number) => req<{ turns: { who: string; text: string }[] }>(`/calls/${id}/transcript`),
  callAnswer: (id: number) => req<{ ok: boolean; event: CallEvent }>(`/calls/${id}/answer`, { method: 'POST' }),
  callbackDone: (id: number) => req<{ ok: boolean }>(`/callbacks/live/${id}/called-back`, { method: 'POST' }),
  phoneHangup: () => req<{ ok: boolean; missed: boolean; event: CallEvent | null }>('/phone/hangup', { method: 'POST' }),
  phoneRepToken: () => req<{ token: string; identity: string; expires_in: number; ice_servers?: RTCIceServer[] }>('/phone/rep-token'),
  phoneConfig: () => req<PhoneConfig>('/phone/config'),
  phoneVoiceToken: () => req<{ token: string; identity: string; expires_in: number; ice_servers?: RTCIceServer[] }>('/phone/voice-token'),
  phoneDial: () => req<{ ok: boolean; via: string; event: CallEvent | null }>('/phone/dial', { method: 'POST' }),
  changeJob: (id: string, action: BoardAction, date?: string, slot?: string) =>
    req<{ ok: boolean; event: BoardEvent }>(`/jobs/${encodeURIComponent(id)}/change`, {
      method: 'POST',
      body: JSON.stringify({ action, date, slot }),
    }),
  boardEvents: (after?: number) => req<BoardEventsResult>(`/board/events${qs({ after })}`),
  setAutoSend: (enabled: boolean) =>
    req<{ auto_send: boolean }>('/board/auto-send', { method: 'POST', body: JSON.stringify({ enabled }) }),
  resetBoard: () => req<{ ok: boolean }>('/board/reset', { method: 'POST' }),
  sampleCalls: (id: string) => req<{ samples: SampleCall[] }>(`/jobs/${encodeURIComponent(id)}/sample-calls`),
  analyzeCall: (jobId: string, transcript: string, source: 'sample' | 'recording' | 'typed') =>
    req<{ ok: boolean; call: CallAnalysis }>('/calls/analyze', {
      method: 'POST',
      body: JSON.stringify({ job_id: jobId, transcript, source }),
    }),
  agentCalls: (jobId?: string) => req<{ calls: CallAnalysis[] }>(`/calls/agent${qs({ job_id: jobId })}`),
  approveCall: (id: number) => req<{ ok: boolean; call: CallAnalysis }>(`/calls/agent/${id}/approve`, { method: 'POST' }),
  dismissCall: (id: number) => req<{ ok: boolean; call: CallAnalysis }>(`/calls/agent/${id}/dismiss`, { method: 'POST' }),
  /** multipart upload: do not set Content-Type, the browser adds the boundary */
  customerWarnings: (id: string) => req<CustomerWarningsResult>(`/customers/${encodeURIComponent(id)}/warnings`),
  sendSelfService: (id: string, kind: 'certificate' | 'invoice_copy') =>
    req<NotifyResult>(`/customers/${encodeURIComponent(id)}/send`, { method: 'POST', body: JSON.stringify({ kind }) }),
  promises: () => req<PromisesResult>('/promises'),
  callbacks: () => req<CallbacksResult>('/callbacks'),
  invoiceCheck: (branch?: Branch) => req<InvoiceCheckResult>(`/invoice-check${qs({ branch, limit: 300 })}`),
  jobsheets: () => req<{ sheets: Sheet[] }>('/jobsheets'),
  jobsheet: (id: number) => req<Sheet>(`/jobsheets/${id}`),
  jobsheetApprove: (id: number) => req<{ ok: boolean; sheet: Sheet }>(`/jobsheets/${id}/approve`, { method: 'POST' }),
  jobsheetReject: (id: number) => req<{ ok: boolean; sheet: Sheet }>(`/jobsheets/${id}/reject`, { method: 'POST' }),
  jobsheetSetCustomer: (id: number, customerId: string) =>
    req<{ ok: boolean; sheet: Sheet }>(`/jobsheets/${id}/customer`, {
      method: 'POST',
      body: JSON.stringify({ customer_id: customerId }),
    }),
  /** multipart upload of the photographed job sheet; the AI reading can take 10-25 s */
  jobsheetUpload: async (file: Blob): Promise<Sheet> => {
    const fd = new FormData()
    fd.append('photo', file, 'jobsheet.jpg')
    let res: Response
    try {
      res = await fetch(`${BASE}/jobsheets`, { method: 'POST', body: fd })
    } catch (e) {
      throw new ApiError(0, `Server unreachable (${e instanceof Error ? e.message : String(e)})`)
    }
    const body = await res.json().catch(() => null)
    if (!res.ok || !body?.ok || !body.sheet) {
      const d = body?.detail
      throw new ApiError(res.status, (typeof d === 'string' ? d : d ? JSON.stringify(d) : '') || `The sheet could not be read (${res.status})`)
    }
    return body.sheet as Sheet
  },
  transcribe: async (blob: Blob): Promise<{ ok: boolean; text: string; model: string }> => {
    const fd = new FormData()
    fd.append('audio', blob, 'call.webm')
    const res = await fetch(`${BASE}/calls/transcribe`, { method: 'POST', body: fd })
    const body = await res.json().catch(() => null)
    if (!res.ok || !body?.ok) throw new ApiError(res.status, body?.detail || `Transcription failed (${res.status})`)
    return body
  },
}
