# Brévane customer service hub — API contract (source of truth for web <-> api)

All routes are under `/api`. JSON only. ALL user-facing text is ENGLISH (labels, statuses, customer email/SMS). Raw record content (customer names, dispatch notes, report quotes used as evidence) stays in its original French.
Branch values: `"paris"` (Gennevilliers / Sellsy / Sage, CLI-xxxxx) or `"lyon"` (Vénissieux / EBP, 411LYxxxx).
Dates: ISO strings (`YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`), already normalized by the API (Lyon mixed formats parsed server-side). Money: numbers in euros (French decimals parsed server-side).
Every list item that came from a source file carries `source` = the dataset file it came from (e.g. `"finance/factures_lyon_ebp.csv"`), so the UI can show provenance.

## GET /api/health
`{ "status": "ok", "data_loaded": true, "counts": { "customers": 5381, ... }, "n8n_configured": bool, "demo_inbox": "hkashif023@gmail.com" }`

## GET /api/customers?q=<text>&limit=20
Search by name, customer ID, city, postal code, SIRET (spaces stripped) or phone. Paris + Lyon merged.
```json
{ "results": [ { "id": "CLI-10004", "name": "Pausa Café Puteaux", "branch": "paris", "city": "Puteaux",
  "postal_code": "92800", "segment": "Café-bar-brasserie", "active": true, "open_jobs": 1 } ], "total": 37 }
```

## GET /api/customers/{id}
```json
{
  "customer": { "id", "name", "branch", "group": "Pausa Café" | null, "segment", "address", "postal_code", "city",
    "siret", "contact": str|null, "phone": str|null, "email": str|null, "active": bool, "created": "YYYY-MM-DD"|null,
    "credit_limit": number|null, "source" },
  "related_ids": ["411LY0100"],            // same SIRET in the other branch (duplicates exist), may be []
  "contracts": [ { "id", "tier", "status", "start", "end", "annual_price_ht", "machines", "renewal", "source" } ],
  "open_jobs": [ { "id": "PLAN-2026-0008", "date", "slot", "type", "priority", "status", "status_label",
    "equipment_id", "technician", "part_expected": str|null, "source" } ],
  "invoices": { "unpaid_count", "unpaid_total_ttc", "overdue_count",
    "items": [ { "id", "date", "nature", "total_ht", "total_ttc", "due", "paid_on": str|null,
      "reminders": int, "status": "paid"|"unpaid"|"overdue", "source" } ] },   // most recent 20
  "calls": [ { "datetime", "queue", "answered": bool, "wait_s", "duration_s", "agent", "reason", "note", "source" } ],  // most recent 10
  "emails": [ { "id", "thread", "datetime", "mailbox", "from", "to", "subject", "snippet", "attachments": [str],
    "match": "email address" | "customer name", "source" } ]   // most recent 10; match = how it was linked
}
```
404 `{ "detail": "..." }` if unknown.

## GET /api/jobs?date=2026-12-01&branch=paris|lyon&status=planifiee|en_cours|en_attente_piece
Dispatch board from `interventions/interventions_planifiees.csv` (1–5 Dec 2026, 190 rows). All filters optional.
```json
{ "jobs": [ { "id", "date", "slot", "branch", "customer_id", "customer_name", "equipment_id", "type", "type_label",
  "priority", "technician", "technician_name": str|null, "status", "status_label", "part_expected": str|null,
  "origin_visit": str|null, "dispatch_note" } ], "total": 190 }
```

## GET /api/jobs/{id}/timeline
Steps are DERIVED FROM REAL RECORDS ONLY. A step not yet reached is `"upcoming"` — never faked as done.
```json
{
  "job": { ...same fields as a /api/jobs item },
  "customer": { "id", "name", "branch", "city" },
  "equipment": { "id", "type", "brand", "model", "location" } | null,
  "part": { "ref", "label", "stock_paris", "stock_lyon" } | null,
  "origin_visit": { "id", "date", "technician", "summary", "source" } | null,
  "steps": [
    { "key": "visit_booked" | "technician_on_way" | "part_ordered" | "part_arrived" | "job_done",
      "label": "Visit booked", "state": "done" | "current" | "upcoming",
      "date": str|null, "evidence": "Dispatch note: « Pièce COMP-KAL-114 reçue… »" | null,
      "message": { "subject": "…", "email_body": "Hello …", "sms": "≤160 chars" } }
  ]
}
```
Step order: revisits (part involved) = part_ordered → part_arrived → visit_booked → technician_on_way → job_done.
Repair/preventive without part = visit_booked → technician_on_way → job_done.

## POST /api/jobs/{id}/notify   body `{ "step": "<step key>" }`
Server builds the message for that step and POSTs it to the n8n webhook. **Recipient is forced server-side to the demo inbox** (`DEMO_INBOX` env); customer emails from the dataset are NEVER used.
```json
{ "ok": true, "email": { "sent": true, "to": "hkashif023@gmail.com", "gmail_message_id": "..." },
  "sms": { "mock": true, "text": "...", "note": "Simulated SMS — no real SMS sent" },
  "n8n_execution": "..."|null }
```
If n8n is not configured or fails: HTTP 502 `{ "ok": false, "detail": "<real error>" }`. Never report a send that did not happen.

## Live incoming-call card (Twilio → n8n → app)

Call event shape (`CallEvent`):
```json
{ "id": 3, "at": "2026-12-19T13:05:12Z", "phone_display": "+33 6 •• •• 12 34",
  "customer_id": "CLI-10004" | null, "customer_name": str|null, "branch": "paris"|"lyon"|null,
  "match": "customer number" | "demo stand-in" | "unknown",
  "simulated": bool, "provider": "twilio" | "simulation" }
```
- `match = "demo stand-in"`: the caller is the presenter's real phone (env `DEMO_CALLER_PHONE`), mapped to one synthetic customer (env `DEMO_CALLER_CUSTOMER_ID`). The UI must label this clearly as a demo stand-in.
- `match = "customer number"`: the number matched a customer phone in the CRM (Paris `telephone`, Lyon `Tél`, or a past Aircall `numero_appelant` → `client_ref`).

### POST /api/calls/incoming  (called by n8n; header `X-Brevane-Secret` = N8N_WEBHOOK_SECRET, else 401)
Body `{ "phone": "+33612341234", "called": "+1555...", "call_sid": "CA...", "provider": "twilio" }` → `{ "ok": true, "event": CallEvent }`

### POST /api/calls/simulate  body `{ "customer_id": "CLI-10004" }` (or `{}` → the demo customer)
Backup for the stage demo. Creates an event with `simulated: true`, `provider: "simulation"` → `{ "ok": true, "event": CallEvent }`

### GET /api/calls/events?after=<id>
Polling (every 2 s) → `{ "events": [CallEvent, ...] }` newest last, only ids > after; in-memory, last 50.

### GET /api/calls/demo
`{ "demo_customer_id": str|null, "demo_customer_name": str|null, "phone_configured": bool, "twilio_number": str|null }`
The card itself reuses `GET /api/customers/{id}`.

## Live board, auto-send and AI call agent

Board changes live in memory on top of the 1–5 Dec export; `POST /api/board/reset` undoes them. Every change is an event; a watcher sends the matching customer email through n8n on its own (when auto-send is on, capped at `MAX_AUTO_EMAILS`, default 40).

| Route | Body / query | Returns |
|---|---|---|
| `POST /api/jobs/{id}/change` | `{action, date?, slot?}`, action ∈ part_received, book_visit, reschedule, technician_on_way, job_done | `{ok, event}`; 409 if not allowed from the current status, 422 bad date/slot |
| `GET /api/board/events?after=` | | `{events, auto_send, emails_sent}`; each event has `notification.state` ∈ queued, sending, sent, failed, skipped, off |
| `POST /api/board/auto-send` | `{enabled}` | `{auto_send}` |
| `POST /api/board/reset` | | `{ok}` (also clears the call-agent log) |
| `GET /api/jobs/{id}/sample-calls` | | `{samples: [{key, title, expect, transcript, label}]}`: synthetic, labelled |
| `POST /api/calls/transcribe` | multipart `audio` | `{ok, text, model}` |
| `POST /api/calls/analyze` | `{transcript, job_id? , customer_id?, source, auto_apply?}` | `{ok, call}`; `call.status` ∈ applied, needs_review, no_change, rejected_by_rules, error |
| `GET /api/calls/agent?job_id=` | | `{calls}` |
| `POST /api/calls/agent/{id}/approve` · `/dismiss` | | `{ok, call}` |

`GET /api/jobs/{id}/timeline` now also returns `board: {allowed_actions, auto_send, events, slots}` and each step's `notifications`. Job status may be `terminee` (job done).
