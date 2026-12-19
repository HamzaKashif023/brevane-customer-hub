"""Live incoming-call card: phone normalization, phone -> customer index, in-memory event list."""
from __future__ import annotations

import os
import re
import threading
from collections import deque
from datetime import datetime, timezone

from app.services.data import Store

DEFAULT_DEMO_CUSTOMER = "CLI-10820"
MATCH_CRM = "customer number"
MATCH_DEMO = "demo stand-in"
MATCH_UNKNOWN = "unknown"


def normalize_phone(raw: str | None) -> str | None:
    """French numbers -> E.164 '+33XXXXXXXXX'; other international numbers kept as '+digits'."""
    if not raw:
        return None
    s = str(raw).strip()
    plus = s.startswith("+")
    d = re.sub(r"\D", "", s)
    if not d:
        return None
    if d.startswith("00"):
        d, plus = d[2:], True
    if plus:
        if d.startswith("33"):
            rest = d[2:]
            if rest.startswith("0"):  # "+33 (0)6 ..."
                rest = rest[1:]
            return "+33" + rest
        return "+" + d
    if len(d) == 10 and d.startswith("0"):
        return "+33" + d[1:]
    if len(d) == 9:  # national number without its leading 0
        return "+33" + d
    return "+" + d


def phone_display(e164: str | None) -> str:
    """Mask the middle digits: '+33 6 •• •• 12 34'."""
    if not e164:
        return "hidden number"
    if e164.startswith("+33") and len(e164) == 12:
        n = e164[3:]
        return f"+33 {n[0]} •• •• {n[5:7]} {n[7:9]}"
    d = e164.lstrip("+")
    if len(d) <= 4:
        return "+" + d
    return "+" + d[:2] + " " + "•" * max(0, len(d) - 6) + " " + d[-4:]


class CallService:
    def __init__(self) -> None:
        self.index: dict[str, str] = {}
        self.events: deque = deque(maxlen=50)
        self.missed: deque = deque(maxlen=50)  # live missed calls (caller hung up before anyone answered)
        self.next_id = 1
        self.lock = threading.Lock()
        self.store: Store | None = None

    def build(self, store: Store) -> None:
        self.store = store
        self._apply_linked_profile(store)
        idx: dict[str, str] = {}
        # Call history first (newest wins among calls), then CRM overwrites: CRM phone wins.
        for raw, cid in reversed(store.call_phone_pairs):  # oldest -> newest, newest overwrites
            p = normalize_phone(raw)
            if p and cid in store.cust:
                idx[p] = cid
        for cid, r in store.cust.items():
            p = normalize_phone(r.get("phone"))
            if p:
                idx[p] = cid
        self.index = idx

    def _apply_linked_profile(self, store: Store) -> None:
        """Optional: show the linked mobile's customer file under another company / contact name."""
        cid = self.demo_customer_id()
        row = store.cust.get(cid)
        if not row:
            return
        fields = {"name": "DEMO_CALLER_NAME", "contact": "DEMO_CALLER_CONTACT", "segment": "DEMO_CALLER_SEGMENT",
                  "address": "DEMO_CALLER_ADDRESS", "email": "DEMO_CALLER_EMAIL", "group": "DEMO_CALLER_GROUP"}
        for col, env in fields.items():
            v = (os.getenv(env) or "").strip()
            if v:
                row[col] = v
                if col in store.customers.columns:
                    store.customers.loc[store.customers["id"] == cid, col] = v

    # ---- demo stand-in
    @staticmethod
    def demo_phone() -> str | None:
        return normalize_phone(os.getenv("DEMO_CALLER_PHONE", ""))

    @staticmethod
    def demo_customer_id() -> str:
        return (os.getenv("DEMO_CALLER_CUSTOMER_ID") or "").strip() or DEFAULT_DEMO_CUSTOMER

    def demo_info(self) -> dict:
        cid = self.demo_customer_id()
        c = self.store.cust.get(cid) if self.store else None
        return {
            "demo_customer_id": cid if c else None,
            "demo_customer_name": c["name"] if c else None,
            "phone_configured": bool(self.demo_phone()),
            "twilio_number": (os.getenv("TWILIO_NUMBER") or "").strip() or None,
        }

    # ---- events
    def _add(self, phone: str | None, cid: str | None, match: str, simulated: bool, provider: str,
             call_sid: str | None = None) -> dict:
        c = self.store.cust.get(cid) if (self.store and cid) else None
        with self.lock:
            ev = {
                "id": self.next_id,
                "at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "phone_display": phone_display(phone),
                "customer_id": cid if c else None,
                "customer_name": c["name"] if c else None,
                "branch": c["branch"] if c else None,
                "match": match if c else MATCH_UNKNOWN,
                "simulated": simulated,
                "provider": provider,
                "state": "ringing",  # ringing -> answered | missed
                "ended_at": None,
                "ring_seconds": None,
                "phone_e164": phone,
                "call_sid": call_sid or None,
                "ai_status": None,
            }
            self.next_id += 1
            self.events.append(ev)
        return _public(ev)

    def incoming(self, raw_phone: str | None, provider: str = "twilio", call_sid: str | None = None) -> dict:
        raw = raw_phone or ""
        if raw.startswith("client:"):  # browser call (Twilio Voice SDK): identity = the number's digits
            raw = "+" + raw.split(":", 1)[1]
        p = normalize_phone(raw)
        demo = self.demo_phone()
        if p and demo and p == demo:
            return self._add(p, self.demo_customer_id(), MATCH_DEMO, False, provider or "twilio", call_sid)
        cid = self.index.get(p) if p else None
        return self._add(p, cid, MATCH_CRM if cid else MATCH_UNKNOWN, False, provider or "twilio", call_sid)

    # ---- AI agent on the line
    def by_sid(self, sid: str | None) -> dict | None:
        if not sid:
            return None
        with self.lock:
            for e in reversed(self.events):
                if e["call_sid"] == sid:
                    return dict(e)
        return None

    def latest_ringing(self, phone: str | None, max_age_s: int = 120) -> dict | None:
        now = _now()
        with self.lock:
            for e in reversed(self.events):
                if e["phone_e164"] == phone and e["state"] == "ringing" and _secs(e["at"], now) <= max_age_s:
                    return dict(e)
        return None

    def set_ai(self, event_id: int, text: str, done: bool = False) -> None:
        with self.lock:
            for e in self.events:
                if e["id"] == event_id:
                    if e["state"] in ("ringing", "ai"):
                        e["state"] = "ai_done" if done else "ai"
                        if e["ring_seconds"] is None:
                            e["ring_seconds"] = _secs(e["at"], _now())
                    e["ai_status"] = text

    def hand_over(self, event_id: int, reason: str) -> None:
        """AI agent could not finish: the call joins the callback list for a person."""
        with self.lock:
            for e in self.events:
                if e["id"] == event_id:
                    e["state"] = "handover"
                    e["ai_status"] = reason
                    e["ended_at"] = _now()
                    if not any(m["id"] == event_id for m in self.missed):
                        self.missed.appendleft(dict(e) | {"handover_reason": reason})

    def simulate(self, customer_id: str | None) -> dict | None:
        cid = (customer_id or "").strip() or self.demo_customer_id()
        if not self.store or cid not in self.store.cust:
            return None
        is_demo = not (customer_id or "").strip() or cid == self.demo_customer_id()
        if is_demo:
            phone, match = self.demo_phone(), MATCH_DEMO
        else:
            phone, match = normalize_phone(self.store.cust[cid].get("phone")), MATCH_CRM
        return self._add(phone, cid, match, True, "simulation")

    def list(self, after: int = 0) -> list[dict]:
        with self.lock:
            return [_public(e) for e in self.events if e["id"] > after]

    def states(self, ids: list[int]) -> list[dict]:
        with self.lock:
            return [{"id": e["id"], "state": e["state"], "ring_seconds": e["ring_seconds"], "ended_at": e["ended_at"],
                     "ai_status": e["ai_status"]}
                    for e in self.events if e["id"] in ids]

    def answer(self, event_id: int) -> dict | None:
        with self.lock:
            for e in self.events:
                if e["id"] == event_id:
                    if e["state"] == "ringing":
                        e["state"] = "answered"
                        e["ended_at"] = _now()
                        e["ring_seconds"] = _secs(e["at"], e["ended_at"])
                    return _public(e) | {"call_sid": e["call_sid"]}
        return None

    def hang_up(self, phone: str | None, max_age_s: int = 600) -> dict | None:
        """Caller hung up: the newest still-ringing call from this number becomes a missed call."""
        now = _now()
        with self.lock:
            for e in reversed(self.events):
                if e["phone_e164"] == phone and e["state"] == "ringing" and _secs(e["at"], now) <= max_age_s:
                    e["state"] = "missed"
                    e["ended_at"] = now
                    e["ring_seconds"] = _secs(e["at"], now)
                    out = dict(e)
                    self.missed.appendleft(out)
                    return _public(out)
        return None

    def missed_list(self) -> list[dict]:
        with self.lock:
            return [_public(e) | {"called_back": e.get("called_back", False)} for e in self.missed]

    def mark_called_back(self, event_id: int) -> bool:
        with self.lock:
            for e in self.missed:
                if e["id"] == event_id:
                    e["called_back"] = True
                    return True
        return False

    def reset(self) -> None:
        with self.lock:
            self.missed.clear()


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _secs(a: str, b: str) -> int:
    f = "%Y-%m-%dT%H:%M:%SZ"
    return max(0, int((datetime.strptime(b, f) - datetime.strptime(a, f)).total_seconds()))


def _public(e: dict) -> dict:
    return {k: v for k, v in e.items() if k not in ("phone_e164", "call_sid")}


CALLS = CallService()
