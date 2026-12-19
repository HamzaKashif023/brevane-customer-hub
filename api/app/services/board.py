"""Live board: status changes on top of the 1-5 Dec dispatch snapshot, and the auto-send watcher.

The CSV is a frozen export, so in this demo a change comes from one of three sources:
  - "dispatcher"  : a person moves the job (stands in for the field app / dispatch tool),
  - "call_agent"  : the AI agent decided it from a call transcript,
  - "rep_approved": a rep approved a call-agent proposal that needed review.
Every change is an event. The watcher picks each event up and sends the matching customer
email through n8n on its own: nobody clicks "send". Changes live in memory and can be reset.
"""
from __future__ import annotations

import datetime as dt
import os
import queue
import re
import threading

from app.services import notify as notify_svc
from app.services.data import Store

SLOTS = ["08:00-10:00", "10:00-12:00", "13:30-15:30", "15:30-17:30"]
BOARD_FIRST, BOARD_LAST = dt.date(2026, 12, 1), dt.date(2026, 12, 31)

# action -> (allowed current statuses, new status, customer-update step it triggers)
ACTIONS = {
    "part_received": ({"en_attente_piece"}, "en_attente_piece", "part_arrived"),
    "book_visit": ({"en_attente_piece"}, "planifiee", "visit_booked"),
    "reschedule": ({"planifiee"}, "planifiee", "visit_booked"),
    "technician_on_way": ({"planifiee"}, "en_cours", "technician_on_way"),
    "job_done": ({"en_cours"}, "terminee", "job_done"),
}
ACTION_LABEL = {
    "part_received": "Part received",
    "book_visit": "Visit booked",
    "reschedule": "Visit rescheduled",
    "technician_on_way": "Technician set off",
    "job_done": "Job done",
}
SOURCE_LABEL = {"dispatcher": "Dispatcher", "call_agent": "AI call agent", "rep_approved": "Rep (approved AI proposal)"}
MAX_AUTO_EMAILS = int(os.getenv("MAX_AUTO_EMAILS", "40"))  # protects the demo Gmail account


class BoardError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status, self.detail = status, detail


def norm_slot(slot: str | None) -> str | None:
    m = re.match(r"^\s*(\d{1,2})[:h](\d{2})\s*[-–]\s*(\d{1,2})[:h](\d{2})\s*$", slot or "")
    if not m:
        return None
    s = f"{int(m.group(1)):02d}:{m.group(2)}-{int(m.group(3)):02d}:{m.group(4)}"
    return s if s in SLOTS else None


def check_date(d: str | None) -> str:
    try:
        day = dt.date.fromisoformat((d or "")[:10])
    except ValueError:
        raise BoardError(422, f"Invalid date {d!r} (expected YYYY-MM-DD).")
    if not (BOARD_FIRST <= day <= BOARD_LAST):
        raise BoardError(422, f"{day} is outside the bookable range (December 2026).")
    if day.weekday() >= 5:
        raise BoardError(422, f"{day} is a weekend. Brévane has no weekend visits.")
    return day.isoformat()


class Board:
    def __init__(self):
        self.lock = threading.Lock()
        self.events: list[dict] = []
        self.original: dict[str, dict] = {}  # job_id -> record before the first change
        self.auto_send = os.getenv("AUTO_NOTIFY", "1") != "0"
        self.emails_sent = 0
        self.q: queue.Queue = queue.Queue()
        self.store: Store | None = None
        self._worker: threading.Thread | None = None

    def start(self, store: Store):
        self.store = store
        if self._worker is None:
            self._worker = threading.Thread(target=self._run, name="auto-send", daemon=True)
            self._worker.start()

    # ------------------------------------------------------------ changes
    def allowed_actions(self, job: dict) -> list[str]:
        st = job["statut"]
        acts = [a for a, (frm, _, _) in ACTIONS.items() if st in frm]
        if "part_received" in acts and job.get("_part_received"):
            acts.remove("part_received")
        return acts

    def apply(self, job_id: str, action: str, *, date: str | None = None, slot: str | None = None,
              source: str = "dispatcher", reason: str | None = None, call_id: int | None = None) -> dict:
        store = self.store
        job = store.jobs_by_id.get(job_id) if store else None
        if job is None:
            raise BoardError(404, f"Unknown job {job_id}")
        if action not in ACTIONS:
            raise BoardError(422, f"Unknown action {action}")
        with self.lock:
            frm, new_status, step = ACTIONS[action]
            if action not in self.allowed_actions(job):
                raise BoardError(409, f"“{ACTION_LABEL[action]}” is not possible while the job is "
                                      f"“{job['statut']}”{' (part already received)' if job.get('_part_received') else ''}.")
            changes = {}
            if action in ("book_visit", "reschedule"):
                new_date = check_date(date or job["date_prevue"])
                new_slot = norm_slot(slot or job["creneau_prevu"])
                if not new_slot:
                    raise BoardError(422, f"Invalid slot {slot!r}. Valid slots are {', '.join(SLOTS)}.")
                if action == "reschedule" and (new_date, new_slot) == (job["date_prevue"], job["creneau_prevu"]):
                    raise BoardError(409, "That is already the booked date and slot.")
                changes |= {"date_prevue": new_date, "creneau_prevu": new_slot}
            self.original.setdefault(job_id, {k: v for k, v in job.items()})
            before = {"status": job["statut"], "date": job["date_prevue"], "slot": job["creneau_prevu"]}
            job.update(changes)
            job["statut"] = new_status
            if action in ("part_received", "book_visit"):
                job["_part_received"] = True
            ev = {
                "id": len(self.events) + 1,
                "at": dt.datetime.now().isoformat(timespec="seconds"),
                "job_id": job_id, "customer_id": job["client_ref"], "customer_name": job["client_nom"],
                "action": action, "action_label": ACTION_LABEL[action],
                "source": source, "source_label": SOURCE_LABEL.get(source, source),
                "reason": reason, "call_id": call_id,
                "before": before,
                "after": {"status": job["statut"], "date": job["date_prevue"], "slot": job["creneau_prevu"]},
                "step": step,
                "notification": {"state": "queued" if self.auto_send else "off"},
            }
            job.setdefault("_events", []).append(ev["id"])
            self.events.append(ev)
        if self.auto_send:
            self.q.put(ev["id"])
        return ev

    def reset(self):
        with self.lock:
            for job_id, rec in self.original.items():
                job = self.store.jobs_by_id[job_id]
                job.clear()
                job.update(rec)
            self.original.clear()
            self.events.clear()

    def list(self, after: int = 0, job_id: str | None = None) -> list[dict]:
        with self.lock:
            return [e for e in self.events if e["id"] > after and (job_id is None or e["job_id"] == job_id)]

    def event(self, eid: int) -> dict | None:
        return self.events[eid - 1] if 0 < eid <= len(self.events) else None

    # ------------------------------------------------------------ watcher: auto-send
    def _run(self):
        from app.services import timeline as timeline_svc  # avoid import cycle
        while True:
            eid = self.q.get()
            ev = self.event(eid)
            if ev is None:
                continue
            if self.emails_sent >= MAX_AUTO_EMAILS:
                ev["notification"] = {"state": "skipped", "detail": f"Session limit of {MAX_AUTO_EMAILS} automatic emails reached."}
                continue
            ev["notification"] = {"state": "sending"}
            try:
                t = timeline_svc.timeline(self.store, ev["job_id"])
                step = next((s for s in t["steps"] if s["key"] == ev["step"]), None)
                if step is None or step["state"] == "upcoming":
                    raise notify_svc.NotifyError(409, f"Step {ev['step']} is not reached on the timeline.")
                res = notify_svc.send(ev["job_id"], step, t["customer"]["name"])
                self.emails_sent += 1
                ev["notification"] = {"state": "sent", "at": dt.datetime.now().isoformat(timespec="seconds"),
                                      "to": res["email"]["to"], "gmail_message_id": res["email"].get("gmail_message_id"),
                                      "n8n_execution": res.get("n8n_execution"), "subject": step["message"]["subject"],
                                      "sms": res.get("sms")}
            except notify_svc.NotifyError as e:
                ev["notification"] = {"state": "failed", "detail": e.detail}
            except Exception as e:  # never kill the watcher
                ev["notification"] = {"state": "failed", "detail": f"{type(e).__name__}: {e}"}


BOARD = Board()
