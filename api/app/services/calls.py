"""Live incoming-call card: phone normalization, phone -> customer index, in-memory event list."""
from __future__ import annotations

import os
import re
import threading
from collections import deque
from datetime import datetime, timezone

from app.services.data import Store

DEFAULT_DEMO_CUSTOMER = "CLI-10820"
MATCH_CRM = "numéro client"
MATCH_DEMO = "numéro démo (remplaçant)"
MATCH_UNKNOWN = "inconnu"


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
        return "numéro masqué"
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
        self.next_id = 1
        self.lock = threading.Lock()
        self.store: Store | None = None

    def build(self, store: Store) -> None:
        self.store = store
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
    def _add(self, phone: str | None, cid: str | None, match: str, simulated: bool, provider: str) -> dict:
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
            }
            self.next_id += 1
            self.events.append(ev)
        return ev

    def incoming(self, raw_phone: str | None, provider: str = "twilio") -> dict:
        p = normalize_phone(raw_phone)
        demo = self.demo_phone()
        if p and demo and p == demo:
            return self._add(p, self.demo_customer_id(), MATCH_DEMO, False, provider or "twilio")
        cid = self.index.get(p) if p else None
        return self._add(p, cid, MATCH_CRM if cid else MATCH_UNKNOWN, False, provider or "twilio")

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
            return [e for e in self.events if e["id"] > after]


CALLS = CallService()
