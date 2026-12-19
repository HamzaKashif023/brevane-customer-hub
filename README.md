# A New Brévane: customer service hub

> **One-line pitch:** A layer on top of Brévane's existing tools (Sellsy, Sage, EBP, Aircall, shared inboxes) that answers "when is my technician coming?" before the customer has to call: one merged Paris + Lyon customer view, a job timeline built only from real records, and status messages sent automatically through n8n.

| Field | Details |
|---|---|
| **Team Name** | A New Brévane |
| **Members** | Hamza Kashif Naqvi (solo) |
| **Live Frontend / App URL (1-Click Testable)** | **https://brevane-customer-hub.onrender.com** |
| **Demo Link** | **https://drive.google.com/file/d/1mXV1Y9UdYAlHhqXRVB_cv5uBWjd-G8PR/view** (pitch deck) |
| **AI Workflow Flowchart** | Just below. Product AI flows in section 5 and [docs/AI_FLOWCHART.md](docs/AI_FLOWCHART.md) |
| **Source** | https://github.com/HamzaKashif023/brevane-customer-hub |

Demo video (2 min 41 s, recorded on the same build and data as the live site): [docs/demo.mp4](docs/demo.mp4)

Presentation: https://drive.google.com/file/d/1mXV1Y9UdYAlHhqXRVB_cv5uBWjd-G8PR/view

> **Judge 1-Click Access:** No login. Open the URL; everything runs on the Brévane dataset loaded server-side.
> **Safety:** the dataset is synthetic. The app never contacts any phone number or email from it: every email goes to a single test inbox (forced server-side **and** hard-coded in the n8n workflow), and SMS are **displayed, not sent**. See "What is real, what is stood in" below.

**What it is.** Brévane is a (synthetic) refrigeration and commercial-kitchen repair company with a Paris and a Lyon branch that run on different tools. This hub sits on top of their exports and gives a customer service rep one screen: the merged customer file, the job timeline, automatic status emails, an AI agent that reads calls and answers the phone when no rep is free, a reader that turns a photo of a paper job sheet into a draft invoice, and a desk view with the service promise clock, the callback queue and an invoice vs contract check. FastAPI backend, React frontend, three n8n workflows, deployed as one Docker container on Render.

## How this was built with AI

![How A New Brévane was built with AI](docs/ai-build-flowchart.png)

One builder directed two AI workers. A chat coordinator (Claude in the Claude Duet app) ran research threads in parallel and passed build requests on. A lead coding agent (Claude Code, on Claude Opus 5.5 and later Claude Fable 5.2) explored the raw French exports, designed the layer, wrote and tested the code, and deployed it, starting parallel sub-agents for wide features. The builder made the decisions and tested on a real phone.

---

## 1. The Problem & Who This Is Built For

- **Target user:** a customer-service rep at Gennevilliers (10 reps) or the single Lyon rep, answering Aircall and the `sav@` inbox.
- **What the interviews claim, and what the raw data proves:**

| Interview claim (customer service manager, `entretiens/04`) | What we measured in the raw exports |
|---|---|
| "On Mondays between 8 and 10 a.m., we lose one call out of three." | `appels_aircall.csv`: **32 %** of Monday 8–10h calls unanswered (4,141 calls) vs **14 %** the rest of the week. ✅ |
| "The call reason, people don't fill it in." | **50 %** of answered calls have an empty or `autre` reason (39,570 / 79,318). ✅ |
| "Half of the calls are to find out when the technician is coming." | Among calls with a real reason, `suivi_intervention` (job follow-up) is the **#1 reason at 38 %**. Mostly ✅ |
| "Find the right customer (duplicates, trade name)" | **90 SIRETs** shared by several customer records, **37** across Paris (Sellsy `CLI-…`) and Lyon (EBP `411LY…`). ✅ |
| (not in the interviews) | **12 %** of all calls come from a customer who already called that same day. |
| (not in the interviews) | **22 of 43** jobs "waiting for a part" (`interventions_planifiees.csv`) wait for a part that the *other* warehouse has in stock (`stock_magasins.csv`). |

- **Why current tools fail:** status lives in the field app, the customer in Sellsy *or* EBP, invoices in Sage *or* EBP, emails in Outlook. The rep juggles four tools while the customer waits, and nobody tells the customer anything until they call.

## 2. What We Built

1. **Customer 360, Paris + Lyon merged**: search by name, ID, city, postcode, phone or SIRET; see contracts, open jobs, invoices (unpaid / overdue), recent Aircall calls and emails, plus the duplicate record in the other branch. Every row shows the source file it came from.
2. **Job timeline on the real 1–5 Dec dispatch board**: for each job: part ordered → part received → visit booked → technician on the way → job done. **Each step is derived from a real record** (original visit report, dispatch note, schedule status) and quotes it as evidence; steps not reached are shown as "upcoming", never faked.
3. **Automatic customer updates (live board + watcher)**: when a job moves on the board (part received, visit booked or moved, technician set off, job done), a watcher sends the matching email through **n8n → Gmail** on its own, with no "send" click. The email is filled with real values (customer, part, slot, technician) and goes to the demo inbox only; the SMS is shown as a labelled mock. The 1–5 Dec export is frozen, so board changes come from the dispatcher buttons (standing in for the field app) or the AI call agent, and can be reset.
4. **AI call agent (call → transcript → board change)**: the agent (OpenAI `gpt-6.3-astra`, strict JSON output) reads a call transcript with the caller's open jobs, decides whether a visit was booked or moved, and on high confidence updates the board itself, which triggers the customer email. The server checks every proposal (right customer, allowed status change, weekday in December, real slot); unclear calls go to a rep to approve or dismiss. Input: synthetic sample transcripts built from real jobs (labelled: the data has no recordings), a live microphone recording transcribed by OpenAI `gpt-4o-transcribe`, or a pasted transcript. In production the recording and transcript come from Aircall's call-ended webhook.
5. **Live incoming-call card**: a call to the demo number goes Twilio → n8n → the hub, which looks up the caller and pops their card before anyone answers. A "Simulate incoming call" button triggers the exact same path without a phone.
6. **Caller-card warnings**: before the rep says hello: contract lapsed, renewal due (express contracts, 60 days), machines overdue for the legal leak check (charge × GWP rule from the refrigerant memo), open quotes, and the job they are probably calling about. One-click "Email leak-check certificate" and "Email invoice copy" go out through n8n.
7. **Desk → Service promise clock**: every Paris breakdown request on a real day, with a countdown to its contract promise (Premium P1 4 h, Confort 24 business h, Essentiel 48 business h), green → red, and a "Play the day" replay. The list is sorted by urgency: broken promises still open on top, then the least time left, finished jobs at the bottom. Over 24 months, 64% of Premium P1 breakdowns started after 4 hours (388 of 603).
8. **Desk → Missed-call callbacks**: the worst real Monday morning (10 Aug 2026, 08:00–10:00: 26 missed calls, 20 callers, 5 never got through) as a callback queue ranked by contract tier, repeat calls and open jobs, with the instant text each caller would get (displayed, not sent). Calls missed live on the phone line (see 10) join the same list while the Desk is open, and a rep can mark them as called back.
9. **Desk → Invoice vs contract check**: visit invoices joined to the visit and the contract active that day. Visits the contract says cost €0 (Premium visits, preventive visits, leak checks) give the refund list: €38.1k excl. VAT (Lyon 132 invoices, €29.0k; Paris 35, €9.2k). Confort breakdowns and return visits billed at least travel + labour are listed to review (no line detail to price them). Red badges show on the customer's invoices.

10. **Phone page (`#/call`)**: a phone-style page (QR code in the hub header) that calls the hub from the browser with the Twilio Voice SDK. The call goes Twilio → n8n → hub and the caller's card pops up on the Desk. If the caller cuts the call before anyone answers, it shows up as a missed call in the callback list. The rep's **Answer** button moves the live call to the rep's browser with two-way audio.
11. **AI phone agent**: if no rep presses Answer within about 5 seconds of ringing, the AI agent picks up. It speaks with a neural British voice (Twilio `Polly.Amy-Neural`), answers from the caller's file (jobs, contract, unpaid invoices, alerts), can book or move a visit for one of the caller's jobs (same server rules check as the call agent, then the customer email goes out), and flags anything it cannot do for a colleague, which puts the call on the callback list with a note. It stays on the line until the caller says goodbye (limit: 8 caller turns). The transcript is shown on the call card.
12. **Job sheet photo → draft invoice (`#/sheet`, Desk → Job sheets to invoices)**: a technician photographs the paper job sheet. A vision model only reads the sheet (strict JSON). Plain code then matches the customer, finds the contract active on the visit date, prices labour, travel and parts from the 2026 price list and parts catalogue, and applies contract coverage. The result is a draft: an office person corrects the customer if needed, then approves or rejects. An approved invoice appears in the customer's invoices as unpaid. Test sheets are in [docs/job-sheets](docs/job-sheets/README.md).

### What is real, what is stood in

| Part | Status |
|---|---|
| Data | Synthetic case data from the organizers' repo (customers, jobs, invoices, calls, emails). No real customer exists. |
| Customer emails | Really sent through n8n and Gmail, but only ever to one test inbox. No address from the data is contacted. |
| SMS and the "instant text" to missed callers | Displayed in the app, not sent. |
| Phone call | A real call, but through a Twilio trial account from the browser phone page (`#/call`), not from the public phone network. The caller is one linked demo phone, mapped to one synthetic customer and labelled as a demo stand-in. |
| AI phone agent | Real: live speech in, model reply, neural voice out, real board change after the rules check. |
| Call recordings | The data has none. The call agent reads synthetic sample transcripts (labelled), a live microphone recording, or pasted text. In production these would come from Aircall. |
| Dispatch board | The 1 to 5 Dec export is frozen. Changes come from dispatcher buttons (standing in for the field app), the call agent or the phone agent. |
| Job sheets | The test sheets are synthetic images; the blank form can be printed and filled in by pen. Reading and pricing are real. |
| Storage | Board changes, calls, job sheets and approved invoices live in server memory. Nothing is written back to Sellsy, Sage or EBP, and a restart or **Reset demo** clears them. |

## 3. Live Proof & How to Test in 60 Seconds

1. **Customers** → search `CLI-10820` (Paris, 7 unpaid invoices, open job) or `411LY0724` (Lyon, 12 unpaid). Duplicate across branches: `411LY2090` ↔ `CLI-30109`.
2. **Schedule 1–5 Dec** → open `PLAN-2026-0008` (part arrived, return visit booked), `PLAN-2026-0080` (waiting for part), `PLAN-2026-0145` (technician on site).
3. Open `PLAN-2026-0080` (waiting for part) → **AI call agent → Sample calls → "Part has arrived: visit agreed on the phone" → Let the agent read it**. The agent books the visit, the board changes, and "Sent automatically" appears on the timeline with the n8n execution id (or the real error).
4. Click **Technician set off**, then **Job done**: each move emails the customer on its own. **Reset demo** undoes the session's changes.
5. **Desk** → open the tabs: Service promise clock, Missed-call callbacks, Invoice vs contract check, Job sheets to invoices. For job sheets, upload `docs/job-sheets/sheet-confort.png`, check the draft invoice, approve it, then open customer `411LY0128` to see the invoice.
6. **Phone** (needs a microphone): open `#/call` on a phone via the QR button in the header and call. Leave it ringing and the AI agent picks up; or press **Answer** on the Desk to take the call in the browser.

## 4. Business Value & Bigger Vision

- **A New Brévane, zero hiring:** fewer "where is my technician?" calls (the #1 tagged reason) because customers are told at each step; faster calls because the caller's whole history is on one card; Paris and Lyon finally share one view.
- **Beyond Brévane:** any field-service SME with split tools gets the same layer without replacing its software: the data stays where it is.

## 5. AI Workflow Visual Flowchart

### AI flowchart

![AI flowchart](docs/ai-flowchart.png)

Details: [docs/AI_FLOWCHART.md](docs/AI_FLOWCHART.md). The diagram below shows how the project was built.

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
    subgraph P3["3 · Parallel build: 3 sub-agents"]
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

- **Models used to build:** Claude Opus 5.5 (Claude Code) as lead: data discovery, contract, integration and QA; three Claude sub-agents built backend, frontend and n8n in parallel against one written API contract.
- **Models in the product** (defaults in the code, each can be changed by an environment variable):

| Model | Where | What it does |
|---|---|---|
| OpenAI `gpt-6.3-astra` | `call_agent.py` | Reads a call transcript and proposes a booking change as strict JSON. The server checks it before anything changes. |
| OpenAI `gpt-6.3-astra` | `voice_agent.py` | The AI phone agent: one reply per caller turn, strict JSON (what to say, end the call, flag for a colleague, change agreed). |
| OpenAI `gpt-4o-transcribe` | `call_agent.py` | Turns a microphone recording into text. |
| OpenAI `gpt-5.4-mini`, then `gpt-6.3-astra` | `jobsheets.py` | Reads the job sheet photo. The small model goes first; the large one re-reads sheets the small one is not sure about. |
| Twilio speech recognition and `Polly.Amy-Neural` | `voice_agent.py` | Speech to text and text to speech on the phone line. |

- **No model in the message path:** customer emails and texts are fixed English templates filled from the data, and invoice prices come from the price list in code, so nothing can be invented.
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
  phone page #/call (Twilio Voice SDK in the browser) ──► same Twilio ──► n8n path
  rep presses Answer ──► live call moved to the rep's browser (two-way audio)
  nobody answers (about 5 s) ──► /api/voice/answer ──► AI phone agent (speech ⇄ OpenAI ⇄ neural voice)
               ──► agreed change ──► call agent + rules check ──► board change ──► email
  caller hangs up first ──► missed call ──► callback list on the Desk
Job sheet photo (#/sheet) ──► vision model reads (JSON) ──► code: customer match, contract, pricing
               ──► draft invoice ──► office approves ──► customer's invoices
```

- **Code layout:** `web/` (interface) · `api/app/services/` (logic: `data.py`, `customers.py`, `timeline.py`, `notify.py`, `calls.py`, `board.py` live board + auto-send watcher, `call_agent.py`, `phone.py` browser phone tokens, `voice_agent.py` AI phone agent, `jobsheets.py`, `insights.py` warnings, promise clock, callbacks, invoice check) · `api/app/main.py` (routes, listed in [docs/API_CONTRACT.md](docs/API_CONTRACT.md)) · `n8n/` (exported workflows, secrets removed) · dataset fetched from the organizers' repo at build time.
- **External services:** OpenAI (call agent, phone agent, transcription, job sheet reading), n8n (self-hosted), Gmail via n8n, Twilio Programmable Voice and Voice SDK (trial account), Render.
- **Open source:** FastAPI, pandas, React, Vite, Tailwind, shadcn/ui, [n8n-skills](https://github.com/czlonkowski/n8n-skills).

### n8n workflows

The three exports in `n8n/` have secrets replaced by `<SECRET>`.

| File | What it does |
|---|---|
| `n8n/brevane-notify.workflow.json` | Webhook → checks the `X-Brevane-Secret` header → Gmail node sends the customer email to the test inbox → returns the Gmail message id and the n8n execution id. The SMS text is returned as a mock. |
| `n8n/brevane-incoming-call.workflow.json` | Twilio voice webhook → posts the caller's number to `POST /api/calls/incoming` → answers Twilio with a short greeting, a pause, then a redirect to `/api/voice/answer`. |
| `n8n/brevane-keep-awake.workflow.json` | Every 10 minutes, calls `/api/health` so the Render instance does not go to sleep. |

To import: in n8n, create a workflow, open the menu → **Import from file**, pick the JSON. Then:

1. Replace `<SECRET>` (notify: the "Check Secret" node; incoming call: the `X-Brevane-Secret` header) with the same value as `N8N_WEBHOOK_SECRET` in `api/.env`.
2. In the notify workflow, attach your own Gmail OAuth2 credential and set the "Send to" address to your test inbox.
3. Replace `https://brevane-customer-hub.onrender.com` with your own hub URL in the incoming-call and keep-awake workflows.
4. Activate the workflows. Put the notify webhook URL in `N8N_WEBHOOK_URL`, and set the incoming-call webhook URL as the voice URL of your Twilio number or TwiML App (and in `N8N_INCOMING_CALL_URL`).

## Run locally (developers only; judges use the live URL)

Needs Python 3.13, Node 22 and git. On Windows PowerShell, from the repo root:

```powershell
# 1. Synthetic case data (same commit the Dockerfile pins); the API reads case/data
git clone https://github.com/abhinxx/kaoly-hackathon-2026 case
git -C case checkout c15718258f037136489e2aea5a8225390ad3687d

# 2. Backend
cd api
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
copy .env.example .env      # then fill in the keys
cd ..
.\start-api.ps1             # FastAPI on http://localhost:8000

# 3. Frontend (second terminal)
cd web
npm install
cd ..
.\start-web.ps1             # UI on http://localhost:5173, /api is proxied to :8000
```

Or as one container, the same way Render builds it (the image fetches the data itself):

```powershell
docker build -t brevane-hub .
docker run -p 7860:7860 --env-file api/.env brevane-hub    # http://localhost:7860
```

**Environment variables** (`api/.env`, never committed). Without `OPENAI_API_KEY` the AI features report that they are off; without the n8n variables no email is sent; without the Twilio variables browser calling is off. Everything else still works.

| Variable | Used for |
|---|---|
| `OPENAI_API_KEY` | Call agent, phone agent, transcription, job sheet reading |
| `N8N_WEBHOOK_URL`, `N8N_WEBHOOK_SECRET` | Sending emails through the notify workflow; checking calls from the incoming-call workflow |
| `DEMO_INBOX` | The one inbox every email goes to |
| `DEMO_CALLER_PHONE`, `DEMO_CALLER_CUSTOMER_ID` | The linked demo phone and the synthetic customer it stands in for |
| `TWILIO_ACCOUNT_SID`, `TWILIO_API_KEY_SID`, `TWILIO_API_KEY_SECRET`, `TWILIO_TWIML_APP_SID` | Browser calling (`#/call`) and the Answer button |
| `TWILIO_NUMBER` | Display only |
| `PUBLIC_BASE_URL` | Public URL of the hub, used to move a live call when a rep answers (on Render, `RENDER_EXTERNAL_URL` is used) |
| `N8N_INCOMING_CALL_URL` | Incoming-call webhook used by the no-audio fallback on the phone page |
| `OPENAI_MODEL`, `VOICE_MODEL`, `VISION_MODEL`, `FAST_VISION_MODEL`, `TRANSCRIBE_MODEL`, `VOICE_NAME` | Optional model and voice overrides |
| `AUTO_NOTIFY`, `MAX_AUTO_EMAILS`, `AUTO_APPLY_CONFIDENCE` | Optional: auto-send on or off, email cap (40), confidence needed for the call agent to act alone (0.8) |
| `BREVANE_DATA_DIR`, `WEB_DIST_DIR` | Set by the Dockerfile: data folder and built frontend |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | Optional, only for the developer route `POST /api/ai/chat` |
