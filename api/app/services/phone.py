"""Phone page: lets the linked mobile "ring" the hub.

Two ways in, both through the same n8n incoming-call workflow as a real Twilio number:
- voice: a Twilio Voice SDK call from the phone's browser to a TwiML App whose voice URL is the n8n webhook
  (needs no bought number). This module only mints the short-lived access token.
- dial: the app posts a Twilio-shaped request (From = linked mobile) to the same n8n webhook, for phones
  where the browser call can't start (no microphone permission, etc.).
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import time
import uuid

import httpx

from app.services.calls import CALLS, phone_display

DEFAULT_INCOMING_URL = "https://n8n-vm-hamza-new.duckdns.org/webhook/brevane-incoming-call"


class PhoneError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status = status
        self.detail = detail


def incoming_url() -> str:
    return (os.getenv("N8N_INCOMING_CALL_URL") or "").strip() or DEFAULT_INCOMING_URL


def _voice_env() -> dict | None:
    keys = ("TWILIO_ACCOUNT_SID", "TWILIO_API_KEY_SID", "TWILIO_API_KEY_SECRET", "TWILIO_TWIML_APP_SID")
    vals = {k: (os.getenv(k) or "").strip() for k in keys}
    return vals if all(vals.values()) else None


def identity() -> str | None:
    """Voice SDK identity = the linked mobile's digits, so Twilio sends From='client:33…' and the app
    normalizes it back to the same +33 number."""
    p = CALLS.demo_phone()
    return re.sub(r"\D", "", p) if p else None


def config() -> dict:
    info = CALLS.demo_info()
    p = CALLS.demo_phone()
    return {
        "caller_display": phone_display(p) if p else None,
        "customer_id": info["demo_customer_id"],
        "customer_name": info["demo_customer_name"],
        "phone_configured": bool(p),
        "voice_enabled": bool(_voice_env() and p),
        "line_name": "Brévane customer service",
    }


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


REP_IDENTITY = "hub_rep"


def rep_token() -> dict:
    """Token for the hub (laptop): receives the call when a rep presses Answer."""
    return voice_token(ttl=3600, ident=REP_IDENTITY, incoming=True)


def redirect_call(call_sid: str | None, url: str) -> bool:
    """Move a live Twilio call to new TwiML right away (used when a rep presses Answer during the ring time)."""
    env = _voice_env()
    if not env or not call_sid or not call_sid.startswith("CA"):
        return False
    try:
        r = httpx.post(f"https://api.twilio.com/2010-04-01/Accounts/{env['TWILIO_ACCOUNT_SID']}/Calls/{call_sid}.json",
                       auth=(env["TWILIO_API_KEY_SID"], env["TWILIO_API_KEY_SECRET"]),
                       data={"Url": url, "Method": "POST"}, timeout=8.0)
        return r.status_code < 300
    except httpx.HTTPError:
        return False


def public_base() -> str:
    return (os.getenv("PUBLIC_BASE_URL") or os.getenv("RENDER_EXTERNAL_URL") or "").rstrip("/")


def voice_token(ttl: int = 600, ident: str | None = None, incoming: bool = False) -> dict:
    env = _voice_env()
    ident = ident or identity()
    if not env or not ident:
        raise PhoneError(503, "Browser calling is not configured on this server.")
    now = int(time.time())
    header = {"typ": "JWT", "alg": "HS256", "cty": "twilio-fpa;v=1"}
    payload = {
        "jti": f"{env['TWILIO_API_KEY_SID']}-{now}",
        "iss": env["TWILIO_API_KEY_SID"],
        "sub": env["TWILIO_ACCOUNT_SID"],
        "iat": now,
        "exp": now + ttl,
        "grants": {
            "identity": ident,
            "voice": {"incoming": {"allow": incoming}, "outgoing": {"application_sid": env["TWILIO_TWIML_APP_SID"]}},
        },
    }
    signing = _b64(json.dumps(header, separators=(",", ":")).encode()) + "." + _b64(
        json.dumps(payload, separators=(",", ":")).encode()
    )
    sig = hmac.new(env["TWILIO_API_KEY_SECRET"].encode(), signing.encode(), hashlib.sha256).digest()
    return {"token": signing + "." + _b64(sig), "identity": ident, "expires_in": ttl, "ice_servers": _ice_servers(env)}


def _ice_servers(env: dict) -> list[dict]:
    """Twilio TURN relays (incl. TCP/TLS 443) so the call's audio gets through Wi-Fi that blocks UDP."""
    try:
        r = httpx.post(f"https://api.twilio.com/2010-04-01/Accounts/{env['TWILIO_ACCOUNT_SID']}/Tokens.json",
                       auth=(env["TWILIO_API_KEY_SID"], env["TWILIO_API_KEY_SECRET"]), data={"Ttl": "3600"}, timeout=8.0)
        out = []
        for s in r.json().get("ice_servers", []):
            url = s.get("urls") or s.get("url")
            if url:
                out.append({k: v for k, v in {"urls": url, "username": s.get("username"), "credential": s.get("credential")}.items() if v})
        return out
    except Exception:
        return []


def dial() -> dict:
    """Ring the hub from the linked mobile through the n8n incoming-call workflow (no browser audio)."""
    p = CALLS.demo_phone()
    if not p:
        raise PhoneError(503, "No linked mobile number is configured on this server.")
    before = CALLS.next_id
    form = {
        "From": p,
        "To": (os.getenv("TWILIO_NUMBER") or "").strip() or "brevane-hub",
        "CallSid": "WEB" + uuid.uuid4().hex[:30],
        "Direction": "inbound",
    }
    try:
        r = httpx.post(incoming_url(), data=form, timeout=20.0)
    except httpx.HTTPError as e:
        raise PhoneError(502, f"The call workflow did not answer ({type(e).__name__}).")
    if r.status_code >= 400:
        raise PhoneError(502, f"The call workflow returned HTTP {r.status_code}.")
    events = [e for e in CALLS.list(before - 1)]
    return {"ok": True, "via": "n8n", "event": events[-1] if events else None}



def hang_up() -> dict:
    """The caller cut the call: if nobody answered yet, it becomes a missed call (and joins the callback list)."""
    ev = CALLS.hang_up(CALLS.demo_phone())
    return {"ok": True, "missed": bool(ev), "event": ev}
