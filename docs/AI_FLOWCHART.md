# AI flowchart

Where AI sits in the Brévane customer service hub, and where plain rules and people stay in charge.

Colour key used in every diagram: **purple = AI step**, **blue = rules / code**, **orange = a person decides**, grey = input or output.

![AI workflow overview](ai-flowchart.png)

## A. Overview

```mermaid
flowchart LR
  classDef ai fill:#ede9fe,stroke:#6d28d9,stroke-width:2px,color:#1e1b4b
  classDef rule fill:#e0f2fe,stroke:#0369a1,stroke-width:2px,color:#0c4a6e
  classDef human fill:#ffedd5,stroke:#c2410c,stroke-width:2px,color:#7c2d12
  classDef io fill:#f8fafc,stroke:#64748b,stroke-width:1.5px,color:#0f172a

  subgraph IN["Inputs"]
    direction TB
    I1(["Phone call<br/>via Twilio"]):::io
    I2(["Call transcript<br/>or mic recording"]):::io
    I4(["Board change<br/>by dispatcher"]):::io
    I3(["Job sheet photo<br/>from a phone"]):::io
  end

  subgraph N1["n8n"]
    W1["Incoming call workflow<br/>rings the hub"]:::rule
  end

  subgraph HUB["FastAPI hub, AI steps call OpenAI models"]
    M1["Match caller<br/>by phone number"]:::rule
    A1["AI phone agent<br/>gpt-6.3-astra"]:::ai
    A2["Speech to text<br/>gpt-4o-transcribe"]:::ai
    A3["AI call agent<br/>gpt-6.3-astra"]:::ai
    R1["Board rules<br/>check"]:::rule
    H1{{"Rep approves<br/>unsure changes"}}:::human
    B1["Dispatch board<br/>updated"]:::rule
    R2["Auto-send<br/>watcher"]:::rule
    A4["Job sheet reader<br/>gpt-5.4-mini, then<br/>gpt-6.3-astra"]:::ai
    R3["Customer match,<br/>pricing rules"]:::rule
    D1["Draft invoice"]:::rule
    H2{{"Office approves<br/>or rejects"}}:::human
  end

  subgraph N2["n8n"]
    W2["Notify workflow<br/>Gmail node"]:::rule
  end

  O1(["Caller card<br/>on rep screen"]):::io
  O2(["Callback list<br/>on the Desk"]):::io
  O4(["Customer email"]):::io
  O6(["Invoice in<br/>customer file"]):::io

  I1 --> W1 --> M1
  M1 --> O1
  M1 -- "no rep answers" --> A1
  A1 -- "flagged or missed" --> O2
  A1 -- "change agreed" --> A3
  I2 --> A2 --> A3
  A3 --> R1
  R1 -- "confident" --> B1
  R1 -- "unsure" --> H1 --> B1
  I4 --> B1
  B1 --> R2 --> W2 --> O4
  I3 --> A4 --> R3 --> D1 --> H2 --> O6

  subgraph KEY["Legend"]
    direction LR
    K1["AI step"]:::ai
    K2["Rules / code"]:::rule
    K3{{"Person decides"}}:::human
  end
```

The models only read, listen and propose. Every board change is checked by server rules, prices come from the price list and contract terms, and a person approves unsure changes and every invoice.

## B. AI phone agent

```mermaid
flowchart TB
  classDef ai fill:#ede9fe,stroke:#6d28d9,stroke-width:2px,color:#1e1b4b
  classDef rule fill:#e0f2fe,stroke:#0369a1,stroke-width:2px,color:#0c4a6e
  classDef human fill:#ffedd5,stroke:#c2410c,stroke-width:2px,color:#7c2d12
  classDef io fill:#f8fafc,stroke:#64748b,stroke-width:1.5px,color:#0f172a

  C1(["Customer calls<br/>the Twilio number"]):::io
  C2["n8n posts the call<br/>to /api/calls/incoming"]:::rule
  C3["Caller card shown<br/>matched by number"]:::rule
  C4["Ring time<br/>about 5 seconds"]:::rule
  C5{"Who takes<br/>the call?"}:::rule
  P1{{"Rep clicks Answer"}}:::human
  P2["Two-way audio bridge<br/>to rep browser"]:::rule
  P3(["Missed call"]):::io
  V1["AI agent picks up<br/>/api/voice/answer"]:::ai
  V2["Twilio speech to text<br/>hears the caller"]:::ai
  V3["gpt-6.3-astra reply<br/>as strict JSON"]:::ai
  V4["Neural voice speaks<br/>Polly.Amy-Neural"]:::ai
  V5{"What did the<br/>reply decide?"}:::rule
  D1["Answer from<br/>customer file"]:::ai
  D2["Reschedule the job<br/>/api/voice/finish"]:::ai
  D3["Flag for<br/>a colleague"]:::ai
  D4["Call agent and<br/>board rules check"]:::rule
  D5["Board updated,<br/>email sent"]:::rule
  E1{"Caller said<br/>goodbye?"}:::ai
  E2(["Result on Desk<br/>callback list"]):::io

  C1 --> C2 --> C3 --> C4 --> C5
  C5 -- "rep answers" --> P1 --> P2
  C5 -- "caller hangs up" --> P3 --> E2
  C5 -- "nobody answers" --> V1 --> V2 --> V3 --> V4 --> V5
  V5 --> D1 --> E1
  V5 --> D2 --> D4 --> D5 --> E1
  V5 --> D3 --> E1
  E1 -- "no, next turn" --> V2
  E1 -- "yes, hang up" --> E2
```

If no rep answers during the ring time, the agent talks with the caller turn by turn, using only the facts in the customer file. It ends the call when the caller says goodbye (with a safety limit of 8 caller turns), and anything it flagged lands on the Desk callback list for a person.

## C. AI call agent on transcripts

```mermaid
flowchart LR
  classDef ai fill:#ede9fe,stroke:#6d28d9,stroke-width:2px,color:#1e1b4b
  classDef rule fill:#e0f2fe,stroke:#0369a1,stroke-width:2px,color:#0c4a6e
  classDef human fill:#ffedd5,stroke:#c2410c,stroke-width:2px,color:#7c2d12
  classDef io fill:#f8fafc,stroke:#64748b,stroke-width:1.5px,color:#0f172a

  T1(["Mic recording"]):::io
  T2["Transcription<br/>gpt-4o-transcribe"]:::ai
  T3(["Call transcript"]):::io
  T4["Did the job change?<br/>gpt-6.3-astra, strict JSON"]:::ai
  T5{"Board rules<br/>check"}:::rule
  T6(["No change,<br/>logged only"]):::io
  T7{{"Rep approves<br/>or dismisses"}}:::human
  T8["Board updated"]:::rule
  T9["Watcher sees<br/>the change"]:::rule
  T10["n8n notify workflow<br/>Gmail node"]:::rule
  T11(["Customer email"]):::io

  T1 --> T2 --> T3 --> T4 --> T5
  T5 -- "no change or rule broken" --> T6
  T5 -- "confidence under 0.8" --> T7 --> T8
  T5 -- "passes, confident" --> T8
  T8 --> T9 --> T10 --> T11
```

The model only proposes a booking or a reschedule. The server checks customer, job status, date and slot before the board changes, and the watcher then sends the step email through n8n with nobody clicking send.

## D. Job sheet photo to invoice

```mermaid
flowchart LR
  classDef ai fill:#ede9fe,stroke:#6d28d9,stroke-width:2px,color:#1e1b4b
  classDef rule fill:#e0f2fe,stroke:#0369a1,stroke-width:2px,color:#0c4a6e
  classDef human fill:#ffedd5,stroke:#c2410c,stroke-width:2px,color:#7c2d12
  classDef io fill:#f8fafc,stroke:#64748b,stroke-width:1.5px,color:#0f172a

  J1(["Phone photo of<br/>paper job sheet"]):::io
  J2["Fast vision read<br/>gpt-5.4-mini"]:::ai
  J3{"Confident and<br/>key fields read?"}:::rule
  J4["Bigger model re-reads<br/>gpt-6.3-astra"]:::ai
  J5["Customer match<br/>number or name"]:::rule
  J6["Pricing by rules:<br/>price list, contract terms"]:::rule
  J7(["Draft invoice<br/>with warnings"]):::io
  J8{{"Person approves<br/>or rejects"}}:::human
  J9(["Invoice in<br/>customer invoices"]):::io
  J10(["Rejected,<br/>nothing billed"]):::io

  J1 --> J2 --> J3
  J3 -- "yes" --> J5
  J3 -- "under 0.85 or missing" --> J4 --> J5
  J5 --> J6 --> J7 --> J8
  J8 -- "approve" --> J9
  J8 -- "reject" --> J10
```

AI only reads the handwriting. Customer match, contract cover, parts prices and VAT are computed by code, and the invoice stays a draft until a person approves it.

## Where to find it in the code

| Step | File |
| --- | --- |
| AI phone agent | `api/app/services/voice_agent.py`, routes `/api/voice/*` in `api/app/main.py` |
| Incoming call workflow | `n8n/brevane-incoming-call.workflow.json` |
| AI call agent and transcription | `api/app/services/call_agent.py` |
| Board rules and auto-send watcher | `api/app/services/board.py`, `api/app/services/notify.py` |
| Customer email workflow | `n8n/brevane-notify.workflow.json` |
| Job sheet reading and pricing | `api/app/services/jobsheets.py` |
