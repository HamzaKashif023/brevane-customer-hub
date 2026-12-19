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

from fastapi import FastAPI, Header, HTTPException, Query  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.responses import JSONResponse  # noqa: E402
from pydantic import BaseModel  # noqa: E402

from app import ai  # noqa: E402
from app.services import customers as customers_svc  # noqa: E402
from app.services.calls import CALLS  # noqa: E402
from app.services import notify as notify_svc  # noqa: E402
from app.services import timeline as timeline_svc  # noqa: E402
from app.services.data import DATA_DIR, get_store  # noqa: E402


@asynccontextmanager
async def lifespan(_app: FastAPI):
    store = get_store()
    store.load()  # everything in memory once (~6 s)
    CALLS.build(store)  # phone -> customer index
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
        raise HTTPException(404, f"Client inconnu : {customer_id}")
    return d


@app.get("/api/jobs")
def jobs(date: str | None = None, branch: Literal["paris", "lyon"] | None = None,
         status: Literal["planifiee", "en_cours", "en_attente_piece"] | None = None):
    return timeline_svc.list_jobs(get_store(), date, branch, status)


@app.get("/api/jobs/{job_id}/timeline")
def job_timeline(job_id: str):
    t = timeline_svc.timeline(get_store(), job_id.strip())
    if t is None:
        raise HTTPException(404, f"Intervention inconnue : {job_id}")
    return t


@app.post("/api/jobs/{job_id}/notify")
def job_notify(job_id: str, body: NotifyIn):
    t = timeline_svc.timeline(get_store(), job_id.strip())
    if t is None:
        return JSONResponse({"ok": False, "detail": f"Intervention inconnue : {job_id}"}, status_code=404)
    step = next((s for s in t["steps"] if s["key"] == body.step), None)
    if step is None:
        keys = [s["key"] for s in t["steps"]]
        return JSONResponse({"ok": False, "detail": f"Étape « {body.step} » absente de ce dossier (étapes : {keys})"},
                            status_code=422)
    if step["state"] == "upcoming":
        return JSONResponse({"ok": False, "detail": f"Étape « {step['label_fr']} » pas encore atteinte d'après les données : "
                             "aucune notification envoyée."}, status_code=409)
    try:
        return notify_svc.send(job_id, step, t["customer"]["name"])
    except notify_svc.NotifyError as e:
        return JSONResponse({"ok": False, "detail": e.detail}, status_code=e.status)


@app.post("/api/ai/chat")
def chat(body: ChatIn):
    fn = ai.ask_claude if body.provider == "anthropic" else ai.ask_openai
    return fn(body.prompt, body.system)


# ---------------------------------------------------------------- live incoming-call card
@app.post("/api/calls/incoming")
def calls_incoming(body: IncomingCallIn, x_brevane_secret: str | None = Header(default=None)):
    expected = os.getenv("N8N_WEBHOOK_SECRET", "")
    if not expected or not hmac.compare_digest((x_brevane_secret or "").encode(), expected.encode()):
        return JSONResponse({"ok": False, "detail": "Secret X-Brevane-Secret invalide ou non configuré."}, status_code=401)
    return {"ok": True, "event": CALLS.incoming(body.phone, body.provider or "twilio")}


@app.post("/api/calls/simulate")
def calls_simulate(body: SimulateCallIn | None = None):
    cid = body.customer_id if body else None
    ev = CALLS.simulate(cid)
    if ev is None:
        return JSONResponse({"ok": False, "detail": f"Client inconnu : {cid}"}, status_code=404)
    return {"ok": True, "event": ev}


@app.get("/api/calls/events")
def calls_events(after: int = 0):
    return {"events": CALLS.list(after)}


@app.get("/api/calls/demo")
def calls_demo():
    return CALLS.demo_info()


# Production: serve the built React app from the same origin (must stay LAST: catch-all route).
from app.static import mount_frontend  # noqa: E402

mount_frontend(app)
