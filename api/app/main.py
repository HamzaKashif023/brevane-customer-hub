"""FastAPI entry point: HTTP routes only. Logic lives in app/services/*, AI integrations in ai.py."""
import hmac
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from dotenv import load_dotenv

# Load api/.env, then drop blank keys so SDKs don't treat "" as a real credential.
load_dotenv(Path(__file__).resolve().parent.parent / ".env")
for _k in ("ANTHROPIC_API_KEY", "OPENAI_API_KEY"):
    if not os.environ.get(_k, "").strip():
        os.environ.pop(_k, None)

from fastapi import FastAPI, File, Form, Header, HTTPException, Query, UploadFile  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.responses import JSONResponse  # noqa: E402
from pydantic import BaseModel  # noqa: E402

from app import ai  # noqa: E402
from app.services import customers as customers_svc  # noqa: E402
from app.services.calls import CALLS  # noqa: E402
from app.services import call_agent  # noqa: E402
from app.services.board import BOARD, BoardError  # noqa: E402
from app.services.insights import INSIGHTS  # noqa: E402
from app.services import notify as notify_svc  # noqa: E402
from app.services import phone as phone_svc  # noqa: E402
from app.services import voice_agent  # noqa: E402
from fastapi import Request  # noqa: E402
from fastapi.responses import Response  # noqa: E402
from app.services import timeline as timeline_svc  # noqa: E402
from app.services.data import DATA_DIR, get_store  # noqa: E402
from app.services import jobsheets as jobsheets_svc  # noqa: E402


@asynccontextmanager
async def lifespan(_app: FastAPI):
    store = get_store()
    store.load()  # everything in memory once (~6 s)
    CALLS.build(store)  # phone -> customer index
    BOARD.start(store)  # live board + auto-send watcher
    INSIGHTS.build(store)  # caller warnings, promise clock, callback queue, invoice check (~10 s)
    print(f"[brevane] data loaded from {DATA_DIR} in {store.load_seconds}s: {store.counts()}", flush=True)
    yield


app = FastAPI(title="Brévane customer service hub API", lifespan=lifespan)
# Public read API once deployed: any origin, no credentials. (Dev uses the Vite proxy anyway.)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


class ChatIn(BaseModel):
    prompt: str
    provider: Literal["anthropic", "openai"] = "openai"
    system: str | None = None


class NotifyIn(BaseModel):
    step: str


class IncomingCallIn(BaseModel):
    phone: str | None = None
    called: str | None = None
    call_sid: str | None = None
    provider: str | None = "twilio"


class SimulateCallIn(BaseModel):
    customer_id: str | None = None


class BoardChangeIn(BaseModel):
    action: Literal["part_received", "book_visit", "reschedule", "technician_on_way", "job_done"]
    date: str | None = None
    slot: str | None = None


class SelfServiceIn(BaseModel):
    kind: Literal["certificate", "invoice_copy"]


class AutoSendIn(BaseModel):
    enabled: bool


class AnalyzeIn(BaseModel):
    transcript: str
    customer_id: str | None = None
    job_id: str | None = None
    source: Literal["sample", "recording", "typed", "aircall"] = "typed"
    auto_apply: bool = True


def _board_err(e: BoardError):
    return JSONResponse({"ok": False, "detail": e.detail}, status_code=e.status)


@app.get("/api/health")
def health():
    store = get_store()
    return {
        "status": "ok",
        "data_loaded": store.loaded,
        "counts": store.counts(),
        "load_seconds": store.load_seconds,
        "n8n_configured": notify_svc.n8n_configured(),
        "demo_inbox": notify_svc.demo_inbox(),
        "anthropic_key": ai.has_anthropic(),
        "openai_key": ai.has_openai(),
    }


@app.get("/api/customers")
def customers(q: str = "", limit: int = Query(20, ge=1, le=200)):
    return customers_svc.search(get_store(), q, limit)


@app.get("/api/customers/{customer_id}")
def customer_detail(customer_id: str):
    d = customers_svc.detail(get_store(), customer_id.strip())
    if d is None:
        raise HTTPException(404, f"Unknown customer: {customer_id}")
    if INSIGHTS.ready:
        for it in d["invoices"]["items"]:
            f = INSIGHTS.flagged_by_invoice.get(it["id"])
            it["contract_check"] = {k: f[k] for k in ("rule", "refund_ht", "certain", "contract_id", "tier")} if f else None
    return d


@app.get("/api/customers/{customer_id}/warnings")
def customer_warnings(customer_id: str):
    cid = customer_id.strip()
    if cid not in get_store().cust:
        raise HTTPException(404, f"Unknown customer: {customer_id}")
    return INSIGHTS.warnings(cid)


@app.post("/api/customers/{customer_id}/send")
def customer_send(customer_id: str, body: SelfServiceIn):
    store = get_store()
    cid = customer_id.strip()
    if cid not in store.cust:
        return JSONResponse({"ok": False, "detail": f"Unknown customer: {customer_id}"}, status_code=404)
    try:
        msg = INSIGHTS.self_service_email(cid, body.kind)
    except ValueError as e:
        return JSONResponse({"ok": False, "detail": str(e)}, status_code=409)
    label = "Leak-check certificate" if body.kind == "certificate" else "Invoice copy"
    try:
        return notify_svc.send(cid, {"key": body.kind, "label": label, "message": msg}, store.cust[cid]["name"])
    except notify_svc.NotifyError as e:
        return JSONResponse({"ok": False, "detail": e.detail}, status_code=e.status)


@app.get("/api/promises")
def promises():
    return INSIGHTS.promises()


@app.get("/api/callbacks")
def callbacks():
    return INSIGHTS.missed_calls() | {"live": INSIGHTS.live_missed(get_store())}


@app.get("/api/invoice-check")
def invoice_check(branch: Literal["paris", "lyon"] | None = None, limit: int = Query(200, ge=1, le=2000)):
    return INSIGHTS.invoice_check(branch, limit)


@app.get("/api/jobs")
def jobs(date: str | None = None, branch: Literal["paris", "lyon"] | None = None,
         status: Literal["planifiee", "en_cours", "en_attente_piece", "terminee"] | None = None):
    return timeline_svc.list_jobs(get_store(), date, branch, status)


@app.get("/api/jobs/{job_id}/timeline")
def job_timeline(job_id: str):
    t = timeline_svc.timeline(get_store(), job_id.strip())
    if t is None:
        raise HTTPException(404, f"Unknown job: {job_id}")
    return t


@app.post("/api/jobs/{job_id}/notify")
def job_notify(job_id: str, body: NotifyIn):
    t = timeline_svc.timeline(get_store(), job_id.strip())
    if t is None:
        return JSONResponse({"ok": False, "detail": f"Unknown job: {job_id}"}, status_code=404)
    step = next((s for s in t["steps"] if s["key"] == body.step), None)
    if step is None:
        keys = [s["key"] for s in t["steps"]]
        return JSONResponse({"ok": False, "detail": f"Step \"{body.step}\" is not part of this job (steps: {keys})"},
                            status_code=422)
    if step["state"] == "upcoming":
        return JSONResponse({"ok": False, "detail": f"Step \"{step['label']}\" has not been reached yet according to the data: "
                             "no notification sent."}, status_code=409)
    try:
        return notify_svc.send(job_id, step, t["customer"]["name"])
    except notify_svc.NotifyError as e:
        return JSONResponse({"ok": False, "detail": e.detail}, status_code=e.status)


@app.post("/api/ai/chat")
def chat(body: ChatIn):
    fn = ai.ask_claude if body.provider == "anthropic" else ai.ask_openai
    return fn(body.prompt, body.system)


# ---------------------------------------------------------------- live board + auto-send
@app.post("/api/jobs/{job_id}/change")
def job_change(job_id: str, body: BoardChangeIn):
    try:
        return {"ok": True, "event": BOARD.apply(job_id.strip(), body.action, date=body.date, slot=body.slot,
                                                 source="dispatcher")}
    except BoardError as e:
        return _board_err(e)


@app.get("/api/board/events")
def board_events(after: int = 0):
    return {"events": BOARD.list(after), "auto_send": BOARD.auto_send, "emails_sent": BOARD.emails_sent}


@app.post("/api/board/auto-send")
def board_auto_send(body: AutoSendIn):
    BOARD.auto_send = body.enabled
    return {"auto_send": BOARD.auto_send}


@app.post("/api/board/reset")
def board_reset():
    BOARD.reset()
    call_agent.LOG.reset()
    CALLS.reset()
    jobsheets_svc.reset()
    for _rows in get_store().invoices_by.values():
        _rows[:] = [r for r in _rows if not r.get("_from_sheet")]
    return {"ok": True}


# ---------------------------------------------------------------- AI call agent
@app.get("/api/jobs/{job_id}/sample-calls")
def sample_calls(job_id: str):
    return {"samples": call_agent.samples(get_store(), job_id.strip())}


@app.post("/api/calls/transcribe")
async def calls_transcribe(audio: UploadFile = File(...)):
    data = await audio.read()
    if len(data) > 20_000_000:
        return JSONResponse({"ok": False, "detail": "Recording is over 20 MB."}, status_code=413)
    try:
        return {"ok": True, **call_agent.transcribe(data, audio.filename or "call.webm")}
    except BoardError as e:
        return _board_err(e)


@app.post("/api/calls/analyze")
def calls_analyze(body: AnalyzeIn):
    store = get_store()
    cid = body.customer_id
    if not cid and body.job_id and body.job_id in store.jobs_by_id:
        cid = store.jobs_by_id[body.job_id]["client_ref"]
    if not cid:
        return JSONResponse({"ok": False, "detail": "Give customer_id or job_id."}, status_code=422)
    try:
        return {"ok": True, "call": call_agent.analyze(store, body.transcript, cid, body.source, body.job_id, body.auto_apply)}
    except BoardError as e:
        return _board_err(e)


@app.get("/api/calls/agent")
def calls_agent_log(job_id: str | None = None):
    return {"calls": call_agent.LOG.list(job_id)}


@app.post("/api/calls/agent/{call_id}/approve")
def calls_agent_approve(call_id: int):
    try:
        return {"ok": True, "call": call_agent.approve(get_store(), call_id)}
    except BoardError as e:
        return _board_err(e)


@app.post("/api/calls/agent/{call_id}/dismiss")
def calls_agent_dismiss(call_id: int):
    try:
        return {"ok": True, "call": call_agent.dismiss(call_id)}
    except BoardError as e:
        return _board_err(e)


# ---------------------------------------------------------------- live incoming-call card
@app.post("/api/calls/incoming")
def calls_incoming(body: IncomingCallIn, x_brevane_secret: str | None = Header(default=None)):
    expected = os.getenv("N8N_WEBHOOK_SECRET", "")
    if not expected or not hmac.compare_digest((x_brevane_secret or "").encode(), expected.encode()):
        return JSONResponse({"ok": False, "detail": "X-Brevane-Secret is invalid or not configured."}, status_code=401)
    return {"ok": True, "event": CALLS.incoming(body.phone, body.provider or "twilio", body.call_sid)}


@app.post("/api/calls/simulate")
def calls_simulate(body: SimulateCallIn | None = None):
    cid = body.customer_id if body else None
    ev = CALLS.simulate(cid)
    if ev is None:
        return JSONResponse({"ok": False, "detail": f"Unknown customer: {cid}"}, status_code=404)
    return {"ok": True, "event": ev}


@app.get("/api/calls/events")
def calls_events(after: int = 0):
    return {"events": CALLS.list(after)}


@app.get("/api/calls/demo")
def calls_demo():
    return CALLS.demo_info()


# ---------------------------------------------------------------- phone page (#/call)
@app.get("/api/phone/config")
def phone_config():
    return phone_svc.config()


@app.get("/api/phone/voice-token")
def phone_voice_token():
    try:
        return phone_svc.voice_token()
    except phone_svc.PhoneError as e:
        return JSONResponse({"ok": False, "detail": e.detail}, status_code=e.status)


# ---------------------------------------------------------------- AI agent on the phone line (Twilio TwiML)
async def _form(request: Request) -> dict:
    return {k: str(v) for k, v in (await request.form()).items()}


@app.post("/api/voice/answer")
async def voice_answer(request: Request):
    return Response(voice_agent.answer(get_store(), await _form(request)), media_type="text/xml")


@app.post("/api/voice/turn")
async def voice_turn(request: Request):
    form = await _form(request)
    from starlette.concurrency import run_in_threadpool
    return Response(await run_in_threadpool(voice_agent.turn, get_store(), form), media_type="text/xml")


@app.post("/api/voice/finish")
async def voice_finish(request: Request):
    form = await _form(request)
    from starlette.concurrency import run_in_threadpool
    return Response(await run_in_threadpool(voice_agent.finish, get_store(), form), media_type="text/xml")


@app.post("/api/voice/dial-done")
async def voice_dial_done(request: Request):
    return Response(voice_agent.dial_done(await _form(request)), media_type="text/xml")


@app.get("/api/calls/{event_id}/transcript")
def call_transcript(event_id: int):
    return {"turns": voice_agent.transcript_for(event_id) or []}


@app.post("/api/phone/hangup")
def phone_hangup():
    out = phone_svc.hang_up()
    if not out["missed"]:
        voice_agent.caller_hung_up(get_store(), CALLS.demo_phone())
    return out


@app.get("/api/calls/state")
def calls_state(ids: str = ""):
    wanted = [int(x) for x in ids.split(",") if x.strip().isdigit()]
    return {"states": CALLS.states(wanted)}


@app.post("/api/calls/{event_id}/answer")
def calls_answer(event_id: int):
    ev = CALLS.answer(event_id)
    if ev is None:
        return JSONResponse({"ok": False, "detail": f"Unknown call: {event_id}"}, status_code=404)
    sid = ev.pop("call_sid", None)
    base = phone_svc.public_base()
    bridged = bool(base) and phone_svc.redirect_call(sid, f"{base}/api/voice/answer")
    return {"ok": True, "event": ev, "bridged": bridged}


@app.get("/api/phone/rep-token")
def phone_rep_token():
    try:
        return phone_svc.rep_token()
    except phone_svc.PhoneError as e:
        return JSONResponse({"ok": False, "detail": e.detail}, status_code=e.status)


@app.post("/api/callbacks/live/{event_id}/called-back")
def callbacks_live_done(event_id: int):
    return {"ok": CALLS.mark_called_back(event_id)}


@app.post("/api/phone/dial")
def phone_dial():
    try:
        return phone_svc.dial()
    except phone_svc.PhoneError as e:
        return JSONResponse({"ok": False, "detail": e.detail}, status_code=e.status)


# ---------------------------------------------------------------- paper job sheets (photo -> draft invoice)
class SheetCustomerIn(BaseModel):
    customer_id: str


def _sheet_err(e: jobsheets_svc.SheetError):
    return JSONResponse({"ok": False, "detail": e.detail}, status_code=e.status)


@app.post("/api/jobsheets")
async def jobsheets_create(photo: UploadFile = File(...)):
    data = await photo.read()
    try:
        return {"ok": True, "sheet": jobsheets_svc.SHEETS.create(get_store(), data, photo.content_type, photo.filename)}
    except jobsheets_svc.SheetError as e:
        return _sheet_err(e)


@app.get("/api/jobsheets")
def jobsheets_list():
    return {"sheets": jobsheets_svc.SHEETS.list()}


@app.get("/api/jobsheets/{sheet_id}")
def jobsheets_get(sheet_id: int):
    try:
        return jobsheets_svc.SHEETS.get(sheet_id)
    except jobsheets_svc.SheetError as e:
        return _sheet_err(e)


@app.get("/api/jobsheets/{sheet_id}/photo")
def jobsheets_photo(sheet_id: int):
    try:
        data, ctype = jobsheets_svc.SHEETS.photo(sheet_id)
    except jobsheets_svc.SheetError as e:
        return _sheet_err(e)
    return Response(content=data, media_type=ctype, headers={"Cache-Control": "private, max-age=3600"})


def _post_sheet_invoice(sheet: dict) -> None:
    """An approved job-sheet invoice joins the customer's invoices right away (unpaid, due in 30 days)."""
    import datetime as _dt
    inv, cid = sheet.get("invoice"), (sheet.get("match") or {}).get("customer_id")
    if not inv or not cid:
        return
    today = _dt.date.today()
    row = {"id": inv["number"], "date": today.isoformat(), "nature": "intervention", "total_ht": inv["total_ht"],
           "total_ttc": inv["total_ttc"], "due": (today + _dt.timedelta(days=30)).isoformat(), "paid_on": None,
           "reminders": 0, "status": "unpaid" if inv["total_ttc"] > 0 else "paid",
           "source": f"job sheet {sheet['id']} approved in the hub", "_from_sheet": True}
    get_store().invoices_by.setdefault(cid, []).insert(0, row)


@app.post("/api/jobsheets/{sheet_id}/approve")
def jobsheets_approve(sheet_id: int):
    try:
        sheet = jobsheets_svc.SHEETS.approve(sheet_id)
        _post_sheet_invoice(sheet)
        return {"ok": True, "sheet": sheet}
    except jobsheets_svc.SheetError as e:
        return _sheet_err(e)


@app.post("/api/jobsheets/{sheet_id}/reject")
def jobsheets_reject(sheet_id: int):
    try:
        return {"ok": True, "sheet": jobsheets_svc.SHEETS.reject(sheet_id)}
    except jobsheets_svc.SheetError as e:
        return _sheet_err(e)


@app.post("/api/jobsheets/{sheet_id}/customer")
def jobsheets_customer(sheet_id: int, body: SheetCustomerIn):
    try:
        return {"ok": True, "sheet": jobsheets_svc.SHEETS.set_customer(get_store(), sheet_id, body.customer_id)}
    except jobsheets_svc.SheetError as e:
        return _sheet_err(e)


# Production: serve the built React app from the same origin (must stay LAST: catch-all route).
from app.static import mount_frontend  # noqa: E402

mount_frontend(app)
