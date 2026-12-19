# Brévane · Hub service client — Brévane 2.0

> **One-line pitch:** A layer on top of Brévane's existing tools (Sellsy, Sage, EBP, Aircall, shared inboxes) that answers "when is my technician coming?" before the customer has to call — one merged Paris + Lyon customer view, a job timeline built only from real records, and French status messages sent automatically through n8n.

| Field | Details |
|---|---|
| **Team Name** | `TBD` |
| **Builders (2)** | `TBD` · `TBD` |
| **Live Frontend / App URL (1-Click Testable)** | **TBD (Hugging Face Space)** |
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
3. **Proactive customer messages** — for each reached step, an email + SMS in English filled with real values (customer, part, slot, technician). One click sends it through **n8n → Gmail** to the demo inbox; the SMS is shown as a labelled mock.
4. **Live incoming-call card** — a call to the demo number goes Twilio → n8n → the hub, which looks up the caller and pops their card before anyone answers. A "Simulate incoming call" button triggers the exact same path without a phone.

## 3. Live Proof & How to Test in 60 Seconds

1. **Customers** → search `CLI-10820` (Paris, 7 unpaid invoices, open job) or `411LY0724` (Lyon, 12 unpaid). Duplicate across branches: `411LY2090` ↔ `CLI-30109`.
2. **Schedule 1–5 Dec** → open `PLAN-2026-0008` (part arrived, return visit booked), `PLAN-2026-0080` (waiting for part), `PLAN-2026-0145` (technician on site).
3. Expand a step → read the customer message → **Send email to customer (demo inbox)** → the real n8n/Gmail result (message id or the real error) is shown.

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
        B["Frontend agent<br/>React + Vite + shadcn, French UI,<br/>provenance tags, call pop-up"]
        C["n8n agent<br/>REST API + n8n-skills: Gmail notify +<br/>Twilio incoming-call workflows"]
    end
    subgraph P4["4 · Verification"]
        T1["Each agent: curl / headless-browser tests"]
        T2["Lead: end-to-end on real IDs,<br/>secret-leak scan before every commit"]
    end
    subgraph P5["5 · Ship"]
        D["Docker → Hugging Face Space<br/>(one URL: UI + API + data)"]
    end
    READ --> CONTRACT
    VERIFY --> CONTRACT
    CONTRACT --> A & B & C
    A & B & C --> T1 --> T2 --> D
```

- **Models & roles:** Claude Opus 5.5 (Claude Code) as lead: data discovery, contract, integration and QA; three Claude sub-agents built backend, frontend and n8n in parallel against one written API contract. Customer messages are deterministic English templates filled from the data (no LLM in the message path, so nothing can be invented).
- **Orchestration:** the contract was written first so agents never waited on each other; each owned separate folders; only the lead committed.
- **Verification:** every timeline step must cite the record it comes from; agents tested on real IDs; the lead re-ran the must-work path end to end and scanned exports for secrets before each commit.

## 6. Architecture, External APIs & Credits

```
Browser ──► FastAPI (Hugging Face Space) ── loads ──► Brévane CSV/JSONL (pinned case repo commit)
               │  POST /api/jobs/{id}/notify
               ▼
           n8n (own VM) ── Gmail node ──► demo inbox only      SMS: simulated, labelled
Twilio call ──► n8n webhook ── TwiML greeting + POST /api/calls/incoming ──► hub pop-up card
```

- **Code layout:** `web/` (interface) · `api/app/services/` (logic: `data.py`, `customers.py`, `timeline.py`, `notify.py`, `calls.py`) · `api/app/main.py` (routes) · `n8n/` (exported workflows, secrets removed) · dataset fetched from the organizers' repo at build time.
- **External services:** n8n (self-hosted), Gmail via n8n, Twilio Programmable Voice, Hugging Face Spaces.
- **Open source:** FastAPI, pandas, React, Vite, Tailwind, shadcn/ui, [n8n-skills](https://github.com/czlonkowski/n8n-skills).

## Run locally (developers only — judges use the live URL)

```powershell
.\start-api.ps1   # FastAPI on :8000 (needs api/.env, see api/.env.example)
.\start-web.ps1   # UI on :5173
```
