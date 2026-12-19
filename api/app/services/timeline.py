"""Dispatch board items + job timeline derived ONLY from real records + deterministic English customer messages.

Rules (honesty first):
- part_ordered  = done if the original visit (intervention_origine) exists in the history files.
- part_arrived  = done if statut planifiee/en_cours AND the dispatch note says the part was received;
                  current if statut en_attente_piece.
- visit_booked  = done if statut planifiee/en_cours (date = date_prevue + slot); upcoming while waiting for the part.
- technician_on_way = done only if statut en_cours.
- job_done      = always upcoming (the export has no completion data for the Dec 1-5 jobs).
Nothing is ever marked done without a field that says so; each step cites that field in `evidence`.
User-facing labels and messages are English; quoted record text (dispatch notes, visit reports) stays in French.
"""
from __future__ import annotations

import re

from app.services.data import Store

BRANCH = {"Gennevilliers": "paris", "Vénissieux": "lyon"}
STATUS_LABEL = {
    "planifiee": "Scheduled",
    "en_cours": "Technician on the way / on site",
    "en_attente_piece": "Waiting for part",
    "terminee": "Job done",
}
TYPE_LABEL = {"depannage": "Repair", "revisite": "Return visit with part", "preventive": "Preventive visit"}
STEP_LABEL = {
    "part_ordered": "Part ordered",
    "part_arrived": "Part received",
    "visit_booked": "Visit booked",
    "technician_on_way": "Technician on the way",
    "job_done": "Job done",
}
STEP_KEYS = list(STEP_LABEL)
DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
          "November", "December"]
SIGNATURE = "Brévane Customer Service"
RECEIVED_RE = re.compile(r"Pi[eè]ce\s+\S+\s+re[cç]ue", re.IGNORECASE)


# ---------------------------------------------------------------- formatting
def fmt_date(iso: str | None) -> str | None:
    """'2026-12-01' -> 'Tuesday 1 December'."""
    if not iso:
        return None
    import datetime as dt
    try:
        d = dt.date.fromisoformat(iso[:10])
    except ValueError:
        return iso
    return f"{DAYS[d.weekday()]} {d.day} {MONTHS[d.month - 1]}"


def fmt_slot(slot: str | None) -> str | None:
    """'8:00-10:00' -> '08:00-10:00'."""
    m = re.match(r"^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$", slot or "")
    if not m:
        return slot or None
    return f"{int(m.group(1)):02d}:{m.group(2)}-{int(m.group(3)):02d}:{m.group(4)}"


def _quote(text: str | None, n: int = 180) -> str:
    t = re.sub(r"\s+", " ", text or "").strip()
    return t if len(t) <= n else t[: n - 1].rstrip() + "…"


def _sms(text: str) -> str:
    text = re.sub(r"\s+", " ", text).strip()
    return text if len(text) <= 160 else text[:159].rstrip() + "…"


# ---------------------------------------------------------------- board items
def job_item(store: Store, j: dict) -> dict:
    return {
        "id": j["planif_id"],
        "date": j["date_prevue"] or None,
        "slot": j["creneau_prevu"] or None,
        "branch": BRANCH.get(j["agence"], j["agence"].lower() or None),
        "customer_id": j["client_ref"],
        "customer_name": j["client_nom"] or (store.cust.get(j["client_ref"], {}).get("name")),
        "equipment_id": j["equipement_id"] or None,
        "type": j["type"],
        "type_label": TYPE_LABEL.get(j["type"], j["type"]),
        "priority": j["priorite"] or None,
        "technician": j["technicien"] or None,
        "technician_name": store.staff_name(j["technicien"]),
        "status": j["statut"],
        "status_label": ("Part received, visit to book" if j["statut"] == "en_attente_piece" and j.get("_part_received")
                         else STATUS_LABEL.get(j["statut"], j["statut"])),
        "changed_live": bool(j.get("_events")),
        "part_expected": j["piece_attendue"] or None,
        "origin_visit": j["intervention_origine"] or None,
        "dispatch_note": j["notes_dispatch"] or None,
    }


def list_jobs(store: Store, date: str | None = None, branch: str | None = None, status: str | None = None) -> dict:
    items = [job_item(store, j) for j in store.jobs]
    if date:
        items = [i for i in items if i["date"] == date]
    if branch:
        items = [i for i in items if i["branch"] == branch]
    if status:
        items = [i for i in items if i["status"] == status]
    items.sort(key=lambda i: (i["date"] or "", i["slot"] or "", i["id"]))
    return {"jobs": items, "total": len(items)}


# ---------------------------------------------------------------- messages
# Equipment types, brands and part labels come from the French data and are kept as-is.
def _equip_phrase(eq: dict | None) -> str:
    if not eq:
        return "your equipment"
    t = (eq.get("type") or "equipment").lower()
    return f"your {t} {eq.get('brand') or ''}".strip()


def _equip_short(eq: dict | None) -> str:
    return (eq.get("type") or "equipment").lower() if eq else "equipment"


def build_message(step: str, state: str, ctx: dict) -> dict:
    name, job_id = ctx["customer_name"], ctx["job_id"]
    equip, equip_s = _equip_phrase(ctx["equipment"]), _equip_short(ctx["equipment"])
    part = ctx["part"]
    part_txt = f"{part['label']} (ref. {part['ref']})" if part and part.get("label") else (part["ref"] if part else None)
    tech = ctx["tech_first"]
    # gender-neutral wording: "Stéphane from our technical team ..."
    tech_txt = f"{tech} from our technical team" if tech else "Our technician"
    d, s = fmt_date(ctx["date"]), fmt_slot(ctx["slot"])
    when = f"on {d}, {s}" if d and s else (f"on {d}" if d else "on a date still to be confirmed")
    origin_d = fmt_date(ctx["origin_date"])

    if step == "part_ordered":
        subject = f"{name}, part ordered for {equip}"
        lines = [
            f"Following our technician's visit{(' on ' + origin_d) if origin_d else ''} to service {equip}, "
            f"a replacement part is needed ({part_txt or 'part to be ordered'}).",
            "This part has now been ordered. We will get back to you as soon as it arrives to arrange an appointment.",
        ]
        sms = f"Brévane here. The part for your {equip_s} ({part['ref'] if part else ''}) has been ordered. We'll contact you once it arrives. Ref {job_id}"
    elif step == "part_arrived" and state == "current":
        subject = f"{name}, your part is on its way"
        lines = [
            f"We are waiting for delivery of the part needed to repair {equip} ({part_txt or 'part on order'}).",
            "As soon as it arrives, we will contact you to set a date for our technician's return visit.",
            "We apologise for the delay and thank you for your patience.",
        ]
        sms = f"Brévane here. We're waiting for the part for your {equip_s}. We'll call you as soon as it arrives to book the visit. Ref {job_id}"
    elif step == "part_arrived":
        subject = f"{name}, your part has arrived"
        lines = [
            f"Good news, the part {part_txt or ''} has arrived.".replace("  ", " "),
            f"{tech_txt} will come back {when} to complete the repair of {equip}.",
        ]
        sms = f"Brévane here. The part for your {equip_s} has arrived. Technician returns {when}. Ref {job_id}"
    elif step == "visit_booked":
        kind = ctx["type_label"].lower()
        kind = kind if "visit" in kind else f"{kind} visit"
        moved = ctx.get("rescheduled")
        subject = f"{name}, visit {'moved to' if moved else 'booked'} {('' if moved else 'for ') + d if d else ''}".strip()
        lines = [
            (f"As agreed on the phone, your {kind} for {equip} has been moved to {when}." if moved
             else f"We have booked a {kind} for {equip} {when}."),
            f"It will be carried out by {tech} from our technical team." if tech else "",
            "Please make sure the equipment is accessible. If this time no longer suits you, simply reply to this message.",
        ]
        sms = f"Brévane here. Visit for your {equip_s} booked {when}{(' with ' + tech) if tech else ''}. Ref {job_id}"
    elif step == "technician_on_way":
        subject = f"{name}, your technician is on the way"
        lines = [
            f"{tech_txt} is on the way or already on site for the work on {equip}"
            f"{(' scheduled ' + when) if d else ''}.",
            "Please make sure they can access the equipment.",
        ]
        sms = f"Brévane here. {tech or 'Our technician'} is on the way or on site for your {equip_s} ({s or 'today'}). Ref {job_id}"
    else:  # job_done
        subject = f"{name}, job completed"
        lines = [
            f"The work on {equip} is complete.",
            "You will receive the visit report shortly. Please don't hesitate to contact us if you notice any problem.",
        ]
        sms = f"Brévane here. The work on your {equip_s} is complete. Thank you for your trust. Ref {job_id}"

    body = "Hello,\n\n" + f"We are contacting you about your business, {name}.\n\n" \
        + "\n".join(x for x in lines if x) \
        + f"\n\nYour job reference is {job_id}\n\nKind regards,\n{SIGNATURE}"
    return {"subject": subject, "email_body": body, "sms": _sms(sms)}


# ---------------------------------------------------------------- timeline
def timeline(store: Store, job_id: str) -> dict | None:
    j = store.jobs_by_id.get(job_id)
    if j is None:
        return None
    item = job_item(store, j)
    status, note = j["statut"], j["notes_dispatch"]
    cust = store.cust.get(j["client_ref"])
    eq = store.equipment.get(j["equipement_id"])
    part = store.parts.get(j["piece_attendue"]) if j["piece_attendue"] else None
    if j["piece_attendue"] and part is None:
        part = {"ref": j["piece_attendue"], "label": None, "stock_paris": None, "stock_lyon": None}
    origin = store.history.get(j["intervention_origine"]) if j["intervention_origine"] else None
    src = store.jobs_src
    booked = status in ("planifiee", "en_cours", "terminee")
    from app.services.board import BOARD, SLOTS
    events = BOARD.list(job_id=job_id)

    def live(*actions):
        """Latest live board event for these actions, as evidence text."""
        ev = next((e for e in reversed(events) if e["action"] in actions), None)
        if not ev:
            return None
        why = f". {ev['reason']}" if ev.get("reason") else ""
        return (f"Live board change #{ev['id']} at {ev['at'][11:16]} by {ev['source_label']}, {ev['action_label']}"
                f" (status {ev['before']['status']} → {ev['after']['status']}){why}")
    slot_start = (j["creneau_prevu"] or "").split("-")[0]

    ctx = {
        "job_id": job_id, "customer_name": item["customer_name"], "equipment": eq, "part": part,
        "tech_first": store.staff_first_name(j["technicien"]), "date": j["date_prevue"], "slot": j["creneau_prevu"],
        "origin_date": origin["date"] if origin else None, "type_label": item["type_label"],
        "rescheduled": bool(events) and next((e["action"] for e in reversed(events)
                                              if e["action"] in ("book_visit", "reschedule")), None) == "reschedule",
    }

    steps = []

    def add(key, state, date, evidence):
        steps.append({"key": key, "label": STEP_LABEL[key], "state": state, "date": date, "evidence": evidence,
                      "message": build_message(key, state, ctx)})

    if j["piece_attendue"] or j["intervention_origine"]:
        # part_ordered
        if origin:
            add("part_ordered", "done", origin["date"],
                f"Visit report {origin['id']} of {origin['date']} ({origin['source']}, field {origin['field']}) says "
                f"« {_quote(origin['summary'])} »")
        else:
            add("part_ordered", "upcoming", None, None)
        # part_arrived
        stock_txt = ""
        if part and (part["stock_paris"] is not None or part["stock_lyon"] is not None):
            stock_txt = (f". Store stock (stock/stock_magasins.csv) Gennevilliers {part['stock_paris']}, "
                         f"Vénissieux {part['stock_lyon']}")
        if live("part_received", "book_visit"):
            add("part_arrived", "done", None, live("part_received", "book_visit"))
        elif status == "en_attente_piece":
            add("part_arrived", "current", None,
                f"{src} statut = en_attente_piece; dispatch note « {_quote(note)} »{stock_txt}")
        elif booked and RECEIVED_RE.search(note or ""):
            add("part_arrived", "done", None, f"Dispatch note ({src}) « {_quote(note)} »")
        else:
            add("part_arrived", "upcoming", None, None)

    # visit_booked
    if booked:
        add("visit_booked", "done", f"{j['date_prevue']}T{slot_start}" if slot_start else j["date_prevue"],
            live("book_visit", "reschedule") or f"{src} statut = {status}, date_prevue {j['date_prevue']}, creneau_prevu {j['creneau_prevu']}, "
            f"technicien {j['technicien']}")
    else:
        add("visit_booked", "upcoming", None,
            f"{src} statut = {status}. date_prevue {j['date_prevue']} is filled in but not confirmed until the part is received")
    # technician_on_way
    if live("technician_on_way"):
        add("technician_on_way", "done", j["date_prevue"], live("technician_on_way"))
    elif status in ("en_cours", "terminee"):
        add("technician_on_way", "done", j["date_prevue"], f"{src} statut = en_cours; dispatch note « {_quote(note)} »")
    else:
        add("technician_on_way", "upcoming", None, None)
    # job_done
    if status == "terminee":
        add("job_done", "done", None, live("job_done"))
    else:
        add("job_done", "upcoming", None, None)

    for s in steps:  # automatic sends recorded by the watcher for this step
        s["notifications"] = [{"event_id": e["id"], "at": e["at"], "source_label": e["source_label"],
                               **e["notification"]} for e in events if e["step"] == s["key"]]

    return {
        "job": item,
        "customer": {"id": j["client_ref"], "name": item["customer_name"],
                     "branch": cust["branch"] if cust else item["branch"], "city": cust["city"] if cust else None},
        "equipment": {k: eq[k] for k in ("id", "type", "brand", "model", "location")} if eq else None,
        "part": part,
        "origin_visit": {k: origin[k] for k in ("id", "date", "technician", "summary", "source")} if origin else None,
        "steps": steps,
        "board": {"allowed_actions": BOARD.allowed_actions(j), "auto_send": BOARD.auto_send,
                  "events": events, "slots": SLOTS},
    }
