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

## Desk: caller warnings, promise clock, callbacks, invoice check

| Route | Body / query | Returns |
|---|---|---|
| `GET /api/customers/{id}/warnings` | | Warnings for the caller card (contract lapsed, renewal due, machines overdue for the leak check, open quotes, the job they are probably calling about); 404 unknown customer |
| `POST /api/customers/{id}/send` | `{kind}`, kind ∈ certificate, invoice_copy | Sends the leak-check certificate or an invoice copy through n8n (test inbox only); 404 unknown customer, 409 nothing to send |
| `GET /api/promises` | | Paris breakdown requests of one real day with the contract promise each one runs against (the UI sorts by urgency) |
| `GET /api/callbacks` | | Callback queue of the worst real Monday morning, plus `live`: calls missed on the phone line in this session |
| `POST /api/callbacks/live/{event_id}/called-back` | | `{ok}`; marks a live missed call as called back |
| `GET /api/invoice-check?branch=paris\|lyon&limit=200` | | Visit invoices that do not match the contract active on the visit date (refund list and review list) |
| `POST /api/ai/chat` | `{prompt, provider?, system?}`, provider ∈ openai (default), anthropic | One model reply; developer utility, not used by the product pages |

`GET /api/customers/{id}` also returns `contract_check` on each invoice (`{rule, refund_ht, certain, contract_id, tier}` or null).

## Phone page (`#/call`) and AI agent on the phone line

The phone page calls the hub from a browser with the Twilio Voice SDK. The call goes Twilio → n8n incoming-call workflow → `POST /api/calls/incoming`, then Twilio is redirected to `/api/voice/answer`. A call event now also carries `state` ∈ ringing, ai, ai_done, handover, answered, missed.

| Route | Body / query | Returns |
|---|---|---|
| `GET /api/phone/config` | | `{caller_display, customer_id, customer_name, phone_configured, voice_enabled, line_name}` |
| `GET /api/phone/voice-token` | | `{token, identity, expires_in, ice_servers}` for the caller's browser; 503 if Twilio is not configured |
| `GET /api/phone/rep-token` | | Same shape, for the rep's browser (identity `hub_rep`, may receive calls); 503 if not configured |
| `POST /api/phone/dial` | | `{ok, via, event}`; rings the hub through the n8n workflow without audio (fallback when the browser call cannot start) |
| `POST /api/phone/hangup` | | `{ok, missed, event}`; caller cut the call. If nobody had answered it becomes a missed call on the callback list |
| `GET /api/calls/state?ids=1,2` | | `{states: [{id, state, ring_seconds, ended_at, ai_status}]}` |
| `POST /api/calls/{event_id}/answer` | | `{ok, event, bridged}`; rep pressed Answer. `bridged` is true when the live Twilio call was moved to the rep's browser |
| `GET /api/calls/{event_id}/transcript` | | `{turns}`; what the AI agent and the caller said |
| `POST /api/voice/answer` | Twilio form | TwiML. Rep already pressed Answer: `<Dial><Client>hub_rep</Client>`. Otherwise the AI agent greets the caller and listens (`<Gather input="speech">`) |
| `POST /api/voice/turn` | Twilio form (`SpeechResult`) | TwiML; one model call per caller turn (strict JSON: `say, end_call, flag_for_colleague, agreed_change`) |
| `POST /api/voice/finish` | Twilio form | TwiML; runs the conversation through the call agent (same rules check as `/api/calls/analyze`) to apply the agreed booking change, then keeps listening |
| `POST /api/voice/dial-done` | Twilio form | TwiML; ends the call after the rep leg, or apologises if the rep could not be reached |

The `/api/voice/*` routes are called by Twilio, not by the web app.

## Paper job sheets (`#/sheet` page, Desk tab)

A photo of a paper job sheet is read by a vision model (strict JSON), then plain code matches the customer, finds the contract active on the visit date and prices a draft invoice. Sheets live in memory (last 30).

| Route | Body / query | Returns |
|---|---|---|
| `POST /api/jobsheets` | multipart `photo` (JPEG/PNG/WebP/GIF, max 12 MB) | `{ok, sheet}`; sheet = `{id, at, status, detail, photo_url, model, extracted, match, contract, invoice, warnings, approved_at}`; 422 not an image or too large |
| `GET /api/jobsheets` | | `{sheets}` |
| `GET /api/jobsheets/{id}` | | The sheet; 404 unknown |
| `GET /api/jobsheets/{id}/photo` | | The stored image |
| `POST /api/jobsheets/{id}/customer` | `{customer_id}` | `{ok, sheet}`; corrects the matched customer and reprices |
| `POST /api/jobsheets/{id}/approve` | | `{ok, sheet}`; the draft invoice gets a number and joins the customer's invoices (unpaid, due in 30 days, in memory); 409 if not a draft |
| `POST /api/jobsheets/{id}/reject` | | `{ok, sheet}` |
