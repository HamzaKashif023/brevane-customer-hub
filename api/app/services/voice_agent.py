"""AI agent on the phone line: picks up when no rep answers within the ring time.

Flow (Twilio): caller -> n8n incoming-call workflow (rings the hub) -> TwiML pause (ring time) ->
<Redirect> /api/voice/answer -> greeting + <Gather speech> -> /api/voice/turn (one model call per turn) ->
... -> /api/voice/finish: the whole conversation goes through the same call agent as recorded calls
(call_agent.analyze: model proposes, server rules check, board change, automatic customer email).
A rep who pressed Answer during the ring time takes the call instead; a caller who hangs up first is a missed call.
"""
from __future__ import annotations

import json
import os
import threading
from xml.sax.saxutils import escape

from app.services import call_agent
from app.services.board import BoardError
from app.services.call_agent import DAYS, DEMO_TODAY, SLOT_WORDS, _context, _fix_text, _say_date
from app.services.calls import CALLS, normalize_phone
from app.services.data import Store

VOICE_MODEL = os.getenv("VOICE_MODEL") or call_agent.AGENT_MODEL
LANG = "en-GB"
VOICE = os.getenv("VOICE_NAME") or "Polly.Amy-Neural"  # Twilio neural voice, British English
MAX_TURNS = 8

SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["say", "end_call", "flag_for_colleague", "agreed_change"],
    "properties": {
        "say": {"type": "string", "description": "What you say next, spoken English, at most two short sentences."},
        "end_call": {"type": "boolean"},
        "flag_for_colleague": {"type": ["string", "null"], "description": "Short note for the colleague who will call back, or null when nothing needs a person."},
        "agreed_change": {"type": "boolean", "description": "True only when the caller confirmed a new date and slot for one of their jobs."},
    },
}

SYSTEM = """You are the phone assistant of Brévane, a refrigeration and commercial-kitchen repair company in Paris and Lyon.
You pick up when no colleague is free. You speak to the caller, so keep every reply to one or two short spoken sentences,
plain English, no lists, no symbols, no IDs read out letter by letter.

You know the caller's file (JSON below): their name, contract, open jobs (status, planned date, slot, technician, expected
part, allowed actions), unpaid and overdue invoices, and the alerts on the file (for example a machine overdue for its
legal leak check, with the date it was last checked and the date it was due).

Your job is to RESOLVE the caller's issue yourself whenever the file lets you:
- Explain what the file says in plain words: where a job stands, why something shows as overdue (give the dates from the
  file), which invoices are unpaid and their amounts, what the contract covers.
- Book a visit for a job waiting for its part when they say the part has arrived, or move an already booked visit.
  Offer or accept a weekday in December 2026 after today ({today}), and one of these slots: {slots}.
  Repeat the day and slot back and get a clear yes. When they confirm, say you are updating the booking now and set
  agreed_change true.
- If the caller disputes what the file says, or asks for something you cannot do from the file (a refund, a correction to
  the record, a complaint, a cancellation, a new breakdown): first tell them what the file shows, then say you are flagging
  it for a colleague who will call back within the hour, and put a short precise note for that colleague in
  flag_for_colleague (what the caller says, what the file says, what they want). Then ask if there is anything else you
  can help with. Do NOT end the call in that same reply.

Ending the call: set end_call true ONLY after the caller has clearly said they need nothing more or said goodbye
("no thanks", "that's all", "all right, bye"). Then say a short warm goodbye. Never hang up right after giving
information or flagging something; always give the caller the chance to reply first.
Never invent dates, prices or facts that are not in the file."""

_sessions: dict[str, dict] = {}
_lock = threading.Lock()


def _xml(body: str) -> str:
    return f'<?xml version="1.0" encoding="UTF-8"?><Response>{body}</Response>'


def _say(text: str) -> str:
    return f'<Say voice="{VOICE}" language="{LANG}">{escape(text)}</Say>'


def _gather(text: str) -> str:
    return (f'<Gather input="speech" action="/api/voice/turn" method="POST" language="{LANG}" speechTimeout="auto" '
            f'timeout="6" actionOnEmptyResult="true">{_say(text)}</Gather>')


def _caller_phone(form: dict) -> str | None:
    raw = form.get("From") or ""
    if raw.startswith("client:"):
        raw = "+" + raw.split(":", 1)[1]
    return normalize_phone(raw)


def _first_name(contact: str | None) -> str | None:
    if not contact:
        return None
    parts = [p for p in str(contact).replace(".", " ").split() if p.lower() not in ("m", "mme", "mr", "mrs", "ms")]
    return parts[0] if parts else None


def answer(store: Store, form: dict) -> str:
    sid = form.get("CallSid") or ""
    ev = CALLS.by_sid(sid) or CALLS.latest_ringing(_caller_phone(form))
    if ev and ev["state"] == "answered":
        # A rep pressed Answer: bridge the caller to the hub (the rep's browser).
        return _xml('<Dial answerOnBridge="true" timeout="15" action="/api/voice/dial-done" method="POST">'
                    '<Client>hub_rep</Client></Dial>')
    if ev and ev["state"] == "missed":
        return _xml("<Hangup/>")
    cid = ev["customer_id"] if ev else None
    if not cid or cid not in store.cust:
        if ev:
            CALLS.set_ai(ev["id"], "AI agent did not recognise the caller, handed to a rep")
            CALLS.hand_over(ev["id"], "Number not in any customer file")
        return _xml(_say("Hello, you have reached Brévane. All our colleagues are busy and we could not find your number "
                         "in our files. A colleague will call you back within the hour. Goodbye.") + "<Hangup/>")
    ctx = _context(store, cid) | _file_facts(store, cid)
    with _lock:
        _sessions[sid] = {"event_id": ev["id"], "customer_id": cid, "ctx": ctx, "turns": []}
    CALLS.set_ai(ev["id"], "AI agent picked up and is listening")
    name = _first_name(ctx.get("contact"))
    hello = (f"Hello{(' ' + name) if name else ''}, you have reached Brévane. All our colleagues are busy, so I am the "
             f"virtual assistant, and I have your file for {ctx.get('customer_name')} in front of me. How can I help?")
    _log(sid, "Agent", hello)
    return _xml(_gather(hello) + '<Redirect method="POST">/api/voice/turn</Redirect>')


def dial_done(form: dict) -> str:
    """After the bridge to the rep: a normal end just hangs up; a failed bridge apologises."""
    if (form.get("DialCallStatus") or "") in ("completed", "answered"):
        return _xml("<Hangup/>")
    return _xml(_say("Sorry, we could not connect you. A colleague will call you back within the hour. Goodbye.") + "<Hangup/>")


def _file_facts(store: Store, cid: str) -> dict:
    """What a rep sees on the caller card: contract, alerts, unpaid invoices. Lets the agent explain, not just defer."""
    out: dict = {}
    try:
        from app.services.insights import INSIGHTS
        w = INSIGHTS.warnings(cid)
        out["active_contract"] = w.get("active_contract")
        out["alerts_on_file"] = [x["text"] for x in w.get("warnings", [])]
    except Exception:
        pass
    inv = store.invoices_by.get(cid, [])
    unpaid = [i for i in inv if i["status"] != "paid"]
    out["unpaid_invoices"] = [{"number": i["id"], "date": i["date"], "amount_incl_vat": i["total_ttc"], "due": i["due"],
                               "overdue": i["status"] == "overdue"} for i in unpaid[:8]]
    out["unpaid_total_incl_vat"] = round(float(sum(i["total_ttc"] or 0 for i in unpaid)), 2)
    return out


def _log(sid: str, who: str, text: str) -> None:
    with _lock:
        s = _sessions.get(sid)
        if s is not None:
            s["turns"].append((who, text))


def _transcript(s: dict) -> str:
    return "\n".join(f"{w}: {t}" for w, t in s["turns"])


def _ask(s: dict) -> dict:
    from openai import OpenAI

    today = f"{DAYS[DEMO_TODAY.weekday()]} {DEMO_TODAY.isoformat()}"
    slots = "; ".join(f"{k} ({v})" for k, v in SLOT_WORDS.items())
    resp = OpenAI().responses.create(
        model=VOICE_MODEL,
        instructions=SYSTEM.format(today=today, slots=slots),
        input=f"Caller's file (JSON):\n{json.dumps(s['ctx'], ensure_ascii=False)}\n\nConversation so far:\n{_transcript(s)}\n\nYour next reply:",
        text={"format": {"type": "json_schema", "name": "voice_turn", "schema": SCHEMA, "strict": True}},
    )
    return {k: _fix_text(v) for k, v in json.loads(resp.output_text).items()}


def turn(store: Store, form: dict) -> str:
    sid = form.get("CallSid") or ""
    s = _sessions.get(sid)
    if not s:
        return _xml(_say("Sorry, I lost track of this call. A colleague will call you back. Goodbye.") + "<Hangup/>")
    heard = (form.get("SpeechResult") or "").strip()
    if heard:
        _log(sid, "Customer", heard)
        CALLS.set_ai(s["event_id"], f"AI agent on the call. Caller said “{heard[:120]}”")
    else:
        s["silences"] = s.get("silences", 0) + 1
        if s["silences"] >= 2:
            if s["turns"] and any(w == "Customer" for w, _ in s["turns"]):
                _close(store, s, sid)  # the caller simply hung up or stopped talking after being helped
                return _xml(_say("Thank you for calling Brévane. Goodbye.") + "<Hangup/>")
            CALLS.hand_over(s["event_id"], "Caller went silent with the AI agent")
            return _xml(_say("I can't hear you. A colleague will call you back shortly. Goodbye.") + "<Hangup/>")
        return _xml(_gather("Sorry, I didn't catch that. How can I help?") + '<Redirect method="POST">/api/voice/turn</Redirect>')
    if not os.getenv("OPENAI_API_KEY"):
        CALLS.hand_over(s["event_id"], "AI agent unavailable (no OpenAI key)")
        return _xml(_say("A colleague will call you back within the hour. Goodbye.") + "<Hangup/>")
    try:
        d = _ask(s)
    except Exception as e:  # honest failure: hand over, never pretend
        CALLS.hand_over(s["event_id"], f"AI agent error ({type(e).__name__})")
        return _xml(_say("Sorry, I am having trouble. A colleague will call you back within the hour. Goodbye.") + "<Hangup/>")
    say = d["say"].strip() or "Sorry, could you say that again?"
    _log(sid, "Agent", say)
    user_turns = sum(1 for w, _ in s["turns"] if w == "Customer")
    if d.get("flag_for_colleague"):
        s.setdefault("flags", []).append(d["flag_for_colleague"].strip())
        CALLS.set_ai(s["event_id"], "AI agent flagged this for a colleague. " + d["flag_for_colleague"].strip()[:200])
    if d["agreed_change"]:
        CALLS.set_ai(s["event_id"], "AI agent is updating the board, the caller agreed a change")
        return _xml(_say(say) + '<Redirect method="POST">/api/voice/finish</Redirect>')
    if d["end_call"] or user_turns >= MAX_TURNS:
        _close(store, s, sid)
        return _xml(_say(say) + "<Hangup/>")
    return _xml(_gather(say) + '<Redirect method="POST">/api/voice/turn</Redirect>')


def _close(store: Store, s: dict, sid: str) -> None:
    """Call over: anything flagged goes to the callback list for a person, with the agent's note."""
    if not s.get("recorded"):
        _record(store, s, sid)
        s["recorded"] = True
    if s.get("flags"):
        CALLS.hand_over(s["event_id"], "Flagged by the AI agent. " + " ".join(s["flags"])[:600])
    else:
        CALLS.set_ai(s["event_id"], s.get("outcome") or "AI agent answered the caller and closed the call", done=True)


def _last_customer(s: dict) -> str:
    for w, t in reversed(s["turns"]):
        if w == "Customer":
            return t
    return ""


def _record(store: Store, s: dict, sid: str):
    """Every AI-handled call goes through the call agent too, so it shows in the agent log with its transcript."""
    try:
        return call_agent.analyze(store, _transcript(s), s["customer_id"], "phone_ai")
    except BoardError:
        return None


def finish(store: Store, form: dict) -> str:
    sid = form.get("CallSid") or ""
    s = _sessions.get(sid)
    if not s:
        return _xml(_say("A colleague will confirm by email. Goodbye.") + "<Hangup/>")
    rec = _record(store, s, sid) or {}
    s["recorded"] = True
    st = rec.get("status")
    d = rec.get("decision") or {}
    if st == "applied":
        when = f"{_say_date(d['date'])}, {SLOT_WORDS.get(d['slot'], d['slot'])}"
        s["outcome"] = f"AI agent updated job {d.get('job_id')}, {when}. Confirmation email on its way."
        CALLS.set_ai(s["event_id"], s["outcome"])
        msg = f"Done. Your visit is booked for {when}, and a confirmation email is on its way. Is there anything else I can help you with?"
    elif st == "needs_review":
        s["outcome"] = "AI agent left the change waiting for a rep to approve"
        CALLS.set_ai(s["event_id"], s["outcome"])
        msg = "Thank you. A colleague will check this booking and confirm it by email shortly. Is there anything else I can help you with?"
    else:
        s.setdefault("flags", []).append(f"The agent could not apply the change the caller agreed ({rec.get('detail') or st or 'no decision'}).")
        CALLS.set_ai(s["event_id"], "AI agent could not apply the change and flagged it for a colleague")
        msg = "I could not update the booking myself, so I have flagged it and a colleague will call you back within the hour. Is there anything else I can help you with?"
    _log(sid, "Agent", msg)
    return _xml(_gather(msg) + '<Redirect method="POST">/api/voice/turn</Redirect>')


def caller_hung_up(store: Store, phone: str | None) -> bool:
    """The caller cut the call while talking to the agent: close it properly (flags go to the callback list)."""
    with CALLS.lock:
        ids = {e["id"] for e in CALLS.events if e["phone_e164"] == phone and e["state"] == "ai"}
    done = False
    for sid, s in list(_sessions.items()):
        if s["event_id"] in ids and not s.get("closed"):
            s["closed"] = True
            _close(store, s, sid)
            done = True
    return done


def transcript_for(event_id: int) -> list[dict] | None:
    with _lock:
        for s in _sessions.values():
            if s["event_id"] == event_id:
                return [{"who": w, "text": t} for w, t in s["turns"]]
    return None

