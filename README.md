# Brévane · Hub service client — Brévane 2.0

> **One-line pitch:** A layer on top of Brévane's existing tools (Sellsy, Sage, EBP, Aircall, shared inboxes) that answers "when is my technician coming?" before the customer has to call — one merged Paris + Lyon customer view, a job timeline built only from real records, and French status messages sent automatically through n8n.

| Field | Details |
|---|---|
| **Team Name** | `TBD` |
| **Builders (2)** | `TBD` · `TBD` |
| **Live Frontend / App URL (1-Click Testable)** | **https://brevane-customer-hub.onrender.com** |
| **Demo Link** | **TBD** |
| **AI Agent Orchestration Chart** | **Embedded in Section 5 below** |

> **Judge 1-Click Access:** No login. Open the URL; everything runs on the Brévane dataset loaded server-side.
> **Safety:** the dataset is synthetic. The app never contacts any phone number or email from it: every email goes to a single demo inbox (forced server-side **and** hard-coded in the n8n workflow), and SMS are **simulated and labelled as such**.

---

## 1. The Problem & Who This Is Built For

- **Target user:** a customer-service rep at Gennevilliers (10 reps) or the single Lyon rep, answering Aircall and the `sav@` inbox.
- **What the interviews claim — and what the raw data proves:**

| Interview claim (customer service manager, `entretiens/04`) | What we measured in the raw exports |
|---|---|
| "On Mondays between 8 and 10 a.m., we lose one call out of three." | `appels_aircall.csv`: **32 %** of Monday 8–10h calls unanswered (4,141 calls) vs **14 %** the rest of the week. ✅ |
| "The call reason, people don't fill it in." | **50 %** of answered calls have an empty or `autre` reason (39,570 / 79,318). ✅ |
| "Half of the calls are to find out when the technician is coming." | Among calls with a real reason, `suivi_intervention` (job follow-up) is the **#1 reason at 38 %**. Mostly ✅ |
| "Find the right customer (duplicates, trade name)" | **90 SIRETs** shared by several customer records, **37** across Paris (Sellsy `CLI-…`) and Lyon (EBP `411LY…`). ✅ |
| — | **12 %** of all calls come from a customer who already called that same day. |
| — | **22 of 43** jobs "waiting for a part" (`interventions_planifiees.csv`) wait for a part that the *other* warehouse has in stock (`stock_magasins.csv`). |

- **Why current tools fail:** status lives in the field app, the customer in Sellsy *or* EBP, invoices in Sage *or* EBP, emails in Outlook. The rep juggles four tools while the customer waits — and nobody tells the customer anything until they call.

## 2. What We Built

1. **Customer 360, Paris + Lyon merged** — search by name, ID, city, postcode, phone or SIRET; see contracts, open jobs, invoices (unpaid / overdue), recent Aircall calls and emails, plus the duplicate record in the other branch. Every row shows the source file it came from.
2. **Job timeline on the real 1–5 Dec dispatch board** — for each job: part ordered → part received → visit booked → technician on the way → job done. **Each step is derived from a real record** (original visit report, dispatch note, schedule status) and quotes it as evidence; steps not reached are shown as "upcoming", never faked.
3. **Automatic customer updates (live board + watcher)** — when a job moves on the board (part received, visit booked or moved, technician set off, job done), a watcher sends the matching email through **n8n → Gmail** on its own, with no "send" click. The email is filled with real values (customer, part, slot, technician) and goes to the demo inbox only; the SMS is shown as a labelled mock. The 1–5 Dec export is frozen, so board changes come from the dispatcher buttons (standing in for the field app) or the AI call agent, and can be reset.
4. **AI call agent (call → transcript → board change)** — the agent (OpenAI `gpt-6.3-astra`, strict JSON output) reads a call transcript with the caller's open jobs, decides whether a visit was booked or moved, and on high confidence updates the board itself, which triggers the customer email. The server checks every proposal (right customer, allowed status change, weekday in December, real slot); unclear calls go to a rep to approve or dismiss. Input: synthetic sample transcripts built from real jobs (labelled: the data has no recordings), a live microphone recording transcribed by OpenAI `gpt-4o-transcribe`, or a pasted transcript. In production the recording and transcript come from Aircall's call-ended webhook.
5. **Live incoming-call card** — a call to the demo number goes Twilio → n8n → the hub, which looks up the caller and pops their card before anyone answers. A "Simulate incoming call" button triggers the exact same path without a phone.
6. **Caller-card warnings** — before the rep says hello: contract lapsed, renewal due (express contracts, 60 days), machines overdue for the legal leak check (charge × GWP rule from the refrigerant memo), open quotes, and the job they are probably calling about. One-click "Email leak-check certificate" and "Email invoice copy" go out through n8n.
7. **Desk → Service promise clock** — every Paris breakdown request on a real day, with a countdown to its contract promise (Premium P1 4 h, Confort 24 business h, Essentiel 48 business h), green → red, and a "Play the day" replay. Over 24 months, 64% of Premium P1 breakdowns started after 4 hours (388 of 603).
8. **Desk → Missed-call callbacks** — the worst real Monday morning (10 Aug 2026, 08:00–10:00: 26 missed calls, 20 callers, 5 never got through) as a callback queue ranked by contract tier, repeat calls and open jobs, with the instant text each caller gets.
9. **Desk → Invoice vs contract check** — visit invoices joined to the visit and the contract active that day. Visits the contract says cost €0 (Premium visits, preventive visits, leak checks) give the refund list: €38.1k excl. VAT (Lyon 132 invoices, €29.0k; Paris 35, €9.2k). Confort breakdowns and return visits billed at least travel + labour are listed to review (no line detail to price them). Red badges show on the customer's invoices.

## 3. Live Proof & How to Test in 60 Seconds

1. **Customers** → search `CLI-10820` (Paris, 7 unpaid invoices, open job) or `411LY0724` (Lyon, 12 unpaid). Duplicate across branches: `411LY2090` ↔ `CLI-30109`.
2. **Schedule 1–5 Dec** → open `PLAN-2026-0008` (part arrived, return visit booked), `PLAN-2026-0080` (waiting for part), `PLAN-2026-0145` (technician on site).
3. Open `PLAN-2026-0080` (waiting for part) → **AI call agent → Sample calls → "Part has arrived: visit agreed on the phone" → Let the agent read it**. The agent books the visit, the board changes, and "Sent automatically" appears on the timeline with the n8n execution id (or the real error).
4. Click **Technician set off**, then **Job done**: each move emails the customer on its own. **Reset demo** undoes the session's changes.

## 4. Business Value & Bigger Vision

- **Brévane 2.0, zero hiring:** fewer "where is my technician?" calls (the #1 tagged reason) because customers are told at each step; faster calls because the caller's whole history is on one card; Paris and Lyon finally share one view.
- **Beyond Brévane:** any field-service SME with split tools gets the same layer without replacing its software — the data stays where it is.

## 5. AI Workflow Visual Flowchart

```mermaid
flowchart TD
    subgraph P1["1 · Discovery (lead agent: Claude Opus 5.5 in Claude Code)"]
        RAW["Brévane data room<br/>20 tables · 37k emails · 93k calls · 15 interviews"]
        READ["Read SCHEMA.json, rules, interviews<br/>Sampled Paris vs Lyon formats"]
        VERIFY["Checked interview claims<br/>against raw call logs (Python)"]
        RAW --> READ --> VERIFY
    end
    subgraph P2["2 · Architecture lock"]
        CONTRACT["API contract (docs/API_CONTRACT.md)<br/>shared source of truth for all agents"]
    end
    subgraph P3["3 · Parallel build — 3 sub-agents"]
        A["Backend agent<br/>FastAPI + pandas: Paris/Lyon normalization,<br/>customer 360, evidence-based timeline"]
        B["Frontend agent<br/>React + Vite + shadcn, English UI,<br/>provenance tags, call pop-up"]
        C["n8n agent<br/>REST API + n8n-skills: Gmail notify +<br/>Twilio incoming-call workflows"]
    end
    subgraph RT["Runtime AI (in the product)"]
        CALL["Call transcript<br/>(Aircall in production)"] --> AG["AI call agent<br/>OpenAI, strict JSON decision"]
        AG --> RULES["Server rules check<br/>or rep approval"] --> BOARD["Live board change"] --> W["Watcher → n8n → Gmail"]
    end
    subgraph P4["4 · Verification"]
        T1["Each agent: curl / headless-browser tests"]
        T2["Lead: end-to-end on real IDs,<br/>secret-leak scan before every commit"]
    end
    subgraph P5["5 · Ship"]
        D["Docker → Render<br/>(one URL: UI + API + data)"]
    end
    READ --> CONTRACT
    VERIFY --> CONTRACT
    CONTRACT --> A & B & C
    A & B & C --> T1 --> T2 --> D
    A -.builds.-> AG
```

- **Models & roles:** Claude Opus 5.5 (Claude Code) as lead: data discovery, contract, integration and QA; three Claude sub-agents built backend, frontend and n8n in parallel against one written API contract. Customer messages are deterministic English templates filled from the data (no LLM in the message path, so nothing can be invented).
- **Orchestration:** the contract was written first so agents never waited on each other; each owned separate folders; only the lead committed.
- **Verification:** every timeline step must cite the record it comes from; agents tested on real IDs; the lead re-ran the must-work path end to end and scanned exports for secrets before each commit.

## 6. Architecture, External APIs & Credits

```
Browser ──► FastAPI (Render) ── loads ──► Brévane CSV/JSONL (pinned case repo commit)
  board change (dispatcher button or AI call agent) ──► watcher ──► POST n8n webhook
               ▼
           n8n (own VM) ── Gmail node ──► demo inbox only      SMS: simulated, labelled
Call transcript (sample / mic → OpenAI transcribe / pasted) ──► AI call agent (OpenAI, JSON schema)
               ──► server rules check ──► board change (or rep review) ──► watcher ──► email
Twilio call ──► n8n webhook ── TwiML greeting + POST /api/calls/incoming ──► hub pop-up card
```

- **Code layout:** `web/` (interface) · `api/app/services/` (logic: `data.py`, `customers.py`, `timeline.py`, `notify.py`, `calls.py`, `board.py` live board + auto-send watcher, `call_agent.py`) · `api/app/main.py` (routes) · `n8n/` (exported workflows, secrets removed) · dataset fetched from the organizers' repo at build time.
- **External services:** OpenAI (call agent + transcription), n8n (self-hosted), Gmail via n8n, Twilio Programmable Voice, Render.
- **Open source:** FastAPI, pandas, React, Vite, Tailwind, shadcn/ui, [n8n-skills](https://github.com/czlonkowski/n8n-skills).

## Run locally (developers only — judges use the live URL)

```powershell
.\start-api.ps1   # FastAPI on :8000 (needs api/.env, see api/.env.example)
.\start-web.ps1   # UI on :5173
```
