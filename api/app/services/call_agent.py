"""AI call agent: call recording -> transcript -> decision -> board change -> automatic customer email.

In production the input is Aircall: its call.ended webhook gives the recording and Aircall AI the transcript.
The case data has no recordings, so this demo takes:
  - a synthetic sample transcript built from a real job on the board (labelled as synthetic), or
  - a live recording from the browser microphone, transcribed by OpenAI, or
  - a transcript typed by hand.
The model only proposes. The server checks the proposal against the board (right customer, allowed status
change, weekday in December, real slot) before anything changes. Low confidence goes to a rep for approval.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import threading

from app.services.board import ACTION_LABEL, BOARD, SLOTS, BoardError, check_date, norm_slot
from app.services.data import Store
from app.services.timeline import STATUS_LABEL, TYPE_LABEL

AGENT_MODEL = os.getenv("OPENAI_MODEL") or "gpt-6.3-astra"
TRANSCRIBE_MODEL = os.getenv("TRANSCRIBE_MODEL") or "gpt-4o-transcribe"
AUTO_APPLY_CONFIDENCE = float(os.getenv("AUTO_APPLY_CONFIDENCE", "0.8"))
DEMO_TODAY = dt.date(2026, 12, 1)  # the board export starts Tuesday 1 December 2026
DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
SLOT_WORDS = {"08:00-10:00": "between 8 and 10 in the morning", "10:00-12:00": "between 10 and noon",
              "13:30-15:30": "between half past one and half past three", "15:30-17:30": "between half past three and half past five"}
INTENTS = ["book_visit", "reschedule_visit", "ask_technician_eta", "ask_part_status", "cancel_visit",
           "new_breakdown", "billing_question", "other"]

SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["intent", "job_id", "action", "date", "slot", "confidence", "needs_human", "summary",
                 "reasoning", "evidence_quote", "follow_up_for_rep"],
    "properties": {
        "intent": {"type": "string", "enum": INTENTS},
        "job_id": {"type": ["string", "null"], "description": "The job the call is about, from the list given, or null."},
        "action": {"type": "string", "enum": ["book_visit", "reschedule", "none"]},
        "date": {"type": ["string", "null"], "description": "YYYY-MM-DD agreed in the call, or null."},
        "slot": {"type": ["string", "null"], "enum": SLOTS + [None]},
        "confidence": {"type": "number", "description": "0 to 1: how sure you are both sides agreed this change."},
        "needs_human": {"type": "boolean"},
        "summary": {"type": "string", "description": "One or two sentences, English."},
        "reasoning": {"type": "string", "description": "Why this action, short, English."},
        "evidence_quote": {"type": ["string", "null"], "description": "The exact transcript words that settle it."},
        "follow_up_for_rep": {"type": ["string", "null"], "description": "Anything a person still has to do."},
    },
}

SYSTEM = """You read phone-call transcripts for Brévane, a refrigeration and commercial-kitchen repair company,
and decide whether the call changed a job on the dispatch board.

Rules:
- Only use action "book_visit" or "reschedule" when BOTH sides clearly agreed a specific date and slot in the call.
  "book_visit" is for a job waiting for its part (status en_attente_piece); "reschedule" moves a job that already
  has a booked visit (status planifiee). Use only actions listed as allowed for that job.
- The date must be a weekday in December 2026, written YYYY-MM-DD. Today is {today}. Resolve "Thursday",
  "tomorrow", "the 4th" against today. The slot must be one of: {slots}.
- A job waiting for its part can be booked once the part is in: if the call says the part has arrived, that is
  enough, and booking records the arrival too. Do not ask for a person just because the board has not marked it yet.
- If the customer only asks a question, is unsure, says they will call back, wants to cancel, or reports a new
  problem: action "none", and say in follow_up_for_rep what a person should do.
- Set needs_human true when anything is ambiguous, contradictory, or outside the rules. Never invent a date.
- The transcript may be in French or English. Write summary, reasoning and follow-up in English.
- confidence is how sure you are that the change you return was really agreed (0 to 1)."""


class AgentLog:
    def __init__(self):
        self.lock = threading.Lock()
        self.calls: list[dict] = []

    def add(self, rec: dict) -> dict:
        with self.lock:
            rec["id"] = len(self.calls) + 1
            self.calls.append(rec)
        return rec

    def get(self, cid: int) -> dict | None:
        return self.calls[cid - 1] if 0 < cid <= len(self.calls) else None

    def list(self, job_id: str | None = None) -> list[dict]:
        return [c for c in self.calls if job_id is None or c.get("job_id") == job_id]

    def reset(self):
        with self.lock:
            self.calls.clear()


LOG = AgentLog()


# ---------------------------------------------------------------- context
def _jobs_for(store: Store, customer_id: str) -> list[dict]:
    out = []
    for j in store.jobs_by_client.get(customer_id, []):
        eq = store.equipment.get(j["equipement_id"]) or {}
        out.append({
            "job_id": j["planif_id"], "status": j["statut"],
            "status_label": STATUS_LABEL.get(j["statut"], j["statut"]),
            "part_received": bool(j.get("_part_received")),
            "type": TYPE_LABEL.get(j["type"], j["type"]), "equipment": eq.get("type"),
            "planned_date": j["date_prevue"], "planned_slot": j["creneau_prevu"],
            "part_expected": j["piece_attendue"] or None,
            "technician": store.staff_first_name(j["technicien"]),
            "allowed_actions": [a for a in BOARD.allowed_actions(j) if a in ("book_visit", "reschedule")],
        })
    return out


def _context(store: Store, customer_id: str) -> dict:
    c = store.cust.get(customer_id) or {}
    return {"customer_id": customer_id, "customer_name": c.get("name"), "contact": c.get("contact"),
            "jobs": _jobs_for(store, customer_id)}


# ---------------------------------------------------------------- the model call
def _ask_model(transcript: str, ctx: dict) -> dict:
    from openai import OpenAI

    today = f"{DAYS[DEMO_TODAY.weekday()]} {DEMO_TODAY.isoformat()}"
    resp = OpenAI().responses.create(
        model=AGENT_MODEL,
        instructions=SYSTEM.format(today=today, slots=", ".join(SLOTS)),
        input=f"Caller and their open jobs (JSON):\n{json.dumps(ctx, ensure_ascii=False)}\n\nTranscript:\n{transcript}",
        text={"format": {"type": "json_schema", "name": "call_decision", "schema": SCHEMA, "strict": True}},
    )
    return {k: _fix_text(v) for k, v in json.loads(resp.output_text).items()}


def _fix_text(v):
    """Repair UTF-8 text that came back decoded as Latin-1 ("BrÃ©vane" -> "Brévane")."""
    if isinstance(v, str) and ("Ã" in v or "Â" in v):
        try:
            return v.encode("latin-1").decode("utf-8")
        except (UnicodeEncodeError, UnicodeDecodeError):
            return v
    return v


def _validate(store: Store, d: dict, ctx: dict) -> dict:
    """Server-side checks. The model never changes the board directly."""
    if d["action"] == "none":
        return {"ok": False, "change": False, "detail": "No board change requested by the call."}
    job = next((j for j in ctx["jobs"] if j["job_id"] == d.get("job_id")), None)
    if job is None:
        return {"ok": False, "change": True, "detail": f"Job {d.get('job_id')!r} is not one of this customer's open jobs."}
    if d["action"] not in job["allowed_actions"]:
        return {"ok": False, "change": True,
                "detail": f"“{ACTION_LABEL[d['action']]}” is not allowed while the job is “{job['status_label']}”."}
    try:
        check_date(d.get("date"))
    except BoardError as e:
        return {"ok": False, "change": True, "detail": e.detail}
    if not norm_slot(d.get("slot")):
        return {"ok": False, "change": True, "detail": f"Slot {d.get('slot')!r} is not a board slot."}
    return {"ok": True, "change": True, "detail": "Proposal passes the board rules."}


def analyze(store: Store, transcript: str, customer_id: str, source: str, job_hint: str | None = None,
            auto_apply: bool = True) -> dict:
    transcript = (transcript or "").strip()
    if not transcript:
        raise BoardError(422, "The transcript is empty.")
    if customer_id not in store.cust:
        raise BoardError(404, f"Unknown customer: {customer_id}")
    ctx = _context(store, customer_id)
    rec = {"at": dt.datetime.now().isoformat(timespec="seconds"), "source": source, "customer_id": customer_id,
           "customer_name": ctx["customer_name"], "job_id": job_hint, "transcript": transcript,
           "model": AGENT_MODEL}
    if not os.getenv("OPENAI_API_KEY"):
        return LOG.add(rec | {"status": "error", "detail": "OPENAI_API_KEY is not set: the agent did not run, nothing changed."})
    try:
        d = _ask_model(transcript, ctx)
    except Exception as e:  # honest failure, no fake decision
        return LOG.add(rec | {"status": "error", "detail": f"Agent call failed ({type(e).__name__}): {e}. Nothing changed."})
    d["slot"] = norm_slot(d.get("slot")) or d.get("slot")
    v = _validate(store, d, ctx)
    rec |= {"decision": d, "validation": v, "job_id": d.get("job_id") or job_hint}
    if not v["change"]:
        rec["status"] = "no_change"
    elif not v["ok"]:
        rec["status"] = "rejected_by_rules"
    elif d["needs_human"] or d["confidence"] < AUTO_APPLY_CONFIDENCE or not auto_apply:
        rec["status"] = "needs_review"
        rec["detail"] = (f"Confidence {d['confidence']:.2f} is below {AUTO_APPLY_CONFIDENCE}" if d["confidence"] < AUTO_APPLY_CONFIDENCE
                         else "The agent asked for a person to check" if d["needs_human"] else "Auto-apply is off")
    else:
        rec = LOG.add(rec)
        return _apply(store, rec, "call_agent")
    return LOG.add(rec)


def _apply(store: Store, rec: dict, source: str) -> dict:
    d = rec["decision"]
    try:
        ev = BOARD.apply(d["job_id"], d["action"], date=d["date"], slot=d["slot"], source=source,
                         reason=d.get("summary"), call_id=rec["id"])
        rec |= {"status": "applied", "event_id": ev["id"], "applied_by": source}
    except BoardError as e:
        rec |= {"status": "rejected_by_rules", "detail": e.detail}
    return rec


def approve(store: Store, call_id: int) -> dict:
    rec = LOG.get(call_id)
    if rec is None:
        raise BoardError(404, f"Unknown call analysis: {call_id}")
    if rec.get("status") != "needs_review":
        raise BoardError(409, f"Call {call_id} is “{rec.get('status')}”, not waiting for review.")
    return _apply(store, rec, "rep_approved")


def dismiss(call_id: int) -> dict:
    rec = LOG.get(call_id)
    if rec is None:
        raise BoardError(404, f"Unknown call analysis: {call_id}")
    if rec.get("status") != "needs_review":
        raise BoardError(409, f"Call {call_id} is “{rec.get('status')}”, not waiting for review.")
    rec["status"] = "dismissed"
    return rec


def transcribe(audio: bytes, filename: str) -> dict:
    if not os.getenv("OPENAI_API_KEY"):
        raise BoardError(503, "OPENAI_API_KEY is not set: cannot transcribe.")
    from openai import OpenAI
    try:
        r = OpenAI().audio.transcriptions.create(model=TRANSCRIBE_MODEL, file=(filename or "call.webm", audio))
    except Exception as e:
        raise BoardError(502, f"Transcription failed ({type(e).__name__}): {e}")
    return {"text": r.text, "model": TRANSCRIBE_MODEL}


# ---------------------------------------------------------------- synthetic sample calls
def _say_date(iso: str) -> str:
    d = dt.date.fromisoformat(iso)
    suf = "th" if 11 <= d.day <= 13 else {1: "st", 2: "nd", 3: "rd"}.get(d.day % 10, "th")
    return f"{DAYS[d.weekday()]} the {d.day}{suf}"


def _next_weekday(iso: str, n: int = 1) -> str:
    d = dt.date.fromisoformat(iso)
    while n:
        d += dt.timedelta(days=1)
        if d.weekday() < 5:
            n -= 1
    return d.isoformat()


def samples(store: Store, job_id: str) -> list[dict]:
    """Synthetic transcripts built from a real job. Labelled: the case data has no call recordings."""
    j = store.jobs_by_id.get(job_id)
    if j is None:
        return []
    c = store.cust.get(j["client_ref"]) or {}
    who = (c.get("contact") or "the manager").split(",")[0]
    biz = j["client_nom"]
    eq = ((store.equipment.get(j["equipement_id"]) or {}).get("type") or "machine").lower()
    tech = store.staff_first_name(j["technicien"]) or "our technician"
    rep = "Rep (Brévane)"
    out = []
    if j["statut"] == "en_attente_piece":
        day = j["date_prevue"] if dt.date.fromisoformat(j["date_prevue"]) > DEMO_TODAY else _next_weekday(DEMO_TODAY.isoformat(), 2)
        slot = "10:00-12:00" if j["creneau_prevu"] != "10:00-12:00" else "13:30-15:30"
        out.append({"key": "book", "title": "Part has arrived: visit agreed on the phone", "expect": "Books the visit, email goes out",
                    "transcript": f"{rep}: Hello, this is Brévane customer service, calling about the {eq} at {biz}.\n"
                                  f"{who}: Oh yes, we've been waiting for that part.\n"
                                  f"{rep}: Good news, the part ({j['piece_attendue']}) arrived at the warehouse this morning. "
                                  f"Can {tech} come and fit it {_say_date(day)}?\n"
                                  f"{who}: {_say_date(day)} works. What time?\n"
                                  f"{rep}: I have {SLOT_WORDS[slot]}.\n"
                                  f"{who}: Perfect, someone will be in the kitchen. Let's do that.\n"
                                  f"{rep}: Booked. You'll get an email confirming it. Goodbye."})
    if j["statut"] == "planifiee":
        new_day = _next_weekday(j["date_prevue"], 1)
        slot = "13:30-15:30" if j["creneau_prevu"] != "13:30-15:30" else "15:30-17:30"
        out.append({"key": "reschedule", "title": "Customer moves the booked visit", "expect": "Reschedules, email goes out",
                    "transcript": f"{who}: Hi, it's {who} from {biz}. You're coming {_say_date(j['date_prevue'])} for the {eq}, "
                                  f"but we have a delivery that morning and nobody can let your technician in.\n"
                                  f"{rep}: No problem. I can offer {_say_date(new_day)}, {SLOT_WORDS[slot]}.\n"
                                  f"{who}: Yes, {_say_date(new_day)} is fine. That time works.\n"
                                  f"{rep}: Done, the visit is moved. You'll receive a confirmation email."})
    out.append({"key": "question", "title": "Customer only asks when the technician comes", "expect": "No change, nothing sent",
                "transcript": f"{who}: Hello, {biz} here. Our {eq} is still not working properly. When is someone coming?\n"
                              f"{rep}: Let me check... it's on our board for {_say_date(j['date_prevue'])}. "
                              f"I'll make sure {tech} has the notes.\n{who}: OK, thanks."})
    out.append({"key": "unclear", "title": "Unclear: customer will call back", "expect": "Goes to a rep for review, or no change",
                "transcript": f"{rep}: Brévane customer service, hello.\n"
                              f"{who}: Hi, about the visit for our {eq}... maybe Thursday could work, or Friday, I need to check with my chef.\n"
                              f"{rep}: Would Thursday morning suit you?\n"
                              f"{who}: Possibly. Let me confirm and I'll call you back this afternoon."})
    for s in out:
        s["label"] = "Synthetic transcript (demo): the case data has no call recordings"
    return out
