"""Dispatch board items + job timeline derived ONLY from real records + deterministic French messages.

Rules (honesty first):
- part_ordered  = done if the original visit (intervention_origine) exists in the history files.
- part_arrived  = done if statut planifiee/en_cours AND the dispatch note says the part was received;
                  current if statut en_attente_piece.
- visit_booked  = done if statut planifiee/en_cours (date = date_prevue + slot); upcoming while waiting for the part.
- technician_on_way = done only if statut en_cours.
- job_done      = always upcoming (the export has no completion data for the Dec 1-5 jobs).
Nothing is ever marked done without a field that says so; each step cites that field in `evidence`.
"""
from __future__ import annotations

import re

from app.services.data import Store

BRANCH = {"Gennevilliers": "paris", "Vénissieux": "lyon"}
STATUS_FR = {
    "planifiee": "Planifiée",
    "en_cours": "Technicien en route ou sur site",
    "en_attente_piece": "En attente de pièce",
}
TYPE_FR = {"depannage": "Dépannage", "revisite": "Retour avec pièce", "preventive": "Visite préventive"}
STEP_LABEL = {
    "part_ordered": "Pièce commandée",
    "part_arrived": "Pièce reçue",
    "visit_booked": "Visite planifiée",
    "technician_on_way": "Technicien en route",
    "job_done": "Intervention terminée",
}
STEP_KEYS = list(STEP_LABEL)
JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre",
        "novembre", "décembre"]
SIGNATURE = "Le service client Brévane"
RECEIVED_RE = re.compile(r"Pi[eè]ce\s+\S+\s+re[cç]ue", re.IGNORECASE)


# ---------------------------------------------------------------- formatting
def date_fr(iso: str | None) -> str | None:
    if not iso:
        return None
    import datetime as dt
    try:
        d = dt.date.fromisoformat(iso[:10])
    except ValueError:
        return iso
    return f"{JOURS[d.weekday()]} {d.day}{'er' if d.day == 1 else ''} {MOIS[d.month - 1]}"


def slot_fr(slot: str | None) -> str | None:
    m = re.match(r"^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$", slot or "")
    if not m:
        return slot or None
    return f"entre {int(m.group(1))}h{m.group(2)} et {int(m.group(3))}h{m.group(4)}"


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
        "type_label_fr": TYPE_FR.get(j["type"], j["type"]),
        "priority": j["priorite"] or None,
        "technician": j["technicien"] or None,
        "technician_name": store.staff_name(j["technicien"]),
        "status": j["statut"],
        "status_label_fr": STATUS_FR.get(j["statut"], j["statut"]),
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
def _equip_phrase(eq: dict | None) -> str:
    if not eq:
        return "votre équipement"
    t = (eq.get("type") or "équipement").lower()
    return f"votre {t} {eq.get('brand') or ''}".strip()


def _equip_short(eq: dict | None) -> str:
    return (eq.get("type") or "équipement").lower() if eq else "équipement"


def build_message(step: str, state: str, ctx: dict) -> dict:
    name, job_id = ctx["customer_name"], ctx["job_id"]
    equip, equip_s = _equip_phrase(ctx["equipment"]), _equip_short(ctx["equipment"])
    part = ctx["part"]
    part_txt = f"{part['label']} (réf. {part['ref']})" if part else None
    part_s = part["label"] if part else "la pièce"
    tech = ctx["tech_first"]
    # gender-neutral wording: "Stéphane, de notre équipe technique, ..."
    tech_txt = f"{tech}, de notre équipe technique," if tech else "Notre technicien"
    d, s = date_fr(ctx["date"]), slot_fr(ctx["slot"])
    when = f"le {d} {s}" if d and s else (f"le {d}" if d else "à une date à confirmer")
    origin_d = date_fr(ctx["origin_date"])

    if step == "part_ordered":
        subject = f"{name} – pièce commandée pour {equip}"
        lines = [
            f"Suite au passage de notre technicien{(' le ' + origin_d) if origin_d else ''} sur {equip}, "
            f"une pièce de remplacement est nécessaire : {part_txt or 'pièce à commander'}.",
            "Cette pièce a été commandée. Nous reviendrons vers vous dès sa réception afin de convenir d'un rendez-vous.",
        ]
        sms = f"Brévane : la pièce pour votre {equip_s} ({part['ref'] if part else ''}) est commandée. Nous vous recontactons dès réception. Dossier {job_id}"
    elif step == "part_arrived" and state == "current":
        subject = f"{name} – votre pièce est en cours d'approvisionnement"
        lines = [
            f"Nous attendons la livraison de la pièce nécessaire à la réparation de {equip} : {part_txt or 'pièce commandée'}.",
            "Dès sa réception, nous vous contacterons pour fixer la date de retour de notre technicien.",
            "Nous vous prions de nous excuser pour ce délai et vous remercions de votre patience.",
        ]
        sms = f"Brévane : nous attendons la livraison de la pièce pour votre {equip_s}. Nous vous appelons dès réception pour fixer le RDV. Dossier {job_id}"
    elif step == "part_arrived":
        subject = f"{name} – votre pièce est arrivée"
        lines = [
            f"Bonne nouvelle : la pièce {part_txt or ''} est arrivée.".replace("  ", " "),
            f"{tech_txt} reviendra {when} pour terminer la réparation de {equip}.",
        ]
        sms = f"Brévane : la pièce pour votre {equip_s} est arrivée. Retour du technicien {when}. Dossier {job_id}"
    elif step == "visit_booked":
        subject = f"{name} – intervention planifiée {('le ' + d) if d else ''}".strip()
        lines = [
            f"Votre intervention ({ctx['type_label'].lower()}) sur {equip} est planifiée {when}.",
            f"Elle sera réalisée par {tech}, de notre équipe technique." if tech else "",
            "Merci de vous assurer que l'équipement sera accessible. En cas d'empêchement, répondez simplement à ce message.",
        ]
        sms = f"Brévane : intervention {('sur ' + equip_s) if equip_s else ''} planifiée {when}{(' avec ' + tech) if tech else ''}. Dossier {job_id}"
    elif step == "technician_on_way":
        subject = f"{name} – votre technicien arrive"
        lines = [
            f"{tech_txt} est en route ou déjà sur place pour l'intervention sur {equip}"
            f"{(' prévue ' + when) if d else ''}.",
            "Merci de lui réserver un accès à l'équipement.",
        ]
        sms = f"Brévane : {tech or 'notre technicien'} est en route ou sur place pour votre {equip_s} ({s or 'créneau du jour'}). Dossier {job_id}"
    else:  # job_done
        subject = f"{name} – intervention terminée"
        lines = [
            f"L'intervention sur {equip} est terminée.",
            "Le compte rendu vous sera transmis. N'hésitez pas à nous contacter si vous constatez le moindre souci.",
        ]
        sms = f"Brévane : l'intervention sur votre {equip_s} est terminée. Merci de votre confiance. Dossier {job_id}"

    body = "Bonjour,\n\n" + f"Nous vous contactons au sujet de votre établissement {name}.\n\n" \
        + "\n".join(x for x in lines if x) \
        + f"\n\nRéférence de votre dossier : {job_id}\n\nBien cordialement,\n{SIGNATURE}"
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
    booked = status in ("planifiee", "en_cours")
    slot_start = (j["creneau_prevu"] or "").split("-")[0]

    ctx = {
        "job_id": job_id, "customer_name": item["customer_name"], "equipment": eq, "part": part,
        "tech_first": store.staff_first_name(j["technicien"]), "date": j["date_prevue"], "slot": j["creneau_prevu"],
        "origin_date": origin["date"] if origin else None, "type_label": item["type_label_fr"],
    }

    steps = []

    def add(key, state, date, evidence):
        steps.append({"key": key, "label_fr": STEP_LABEL[key], "state": state, "date": date, "evidence": evidence,
                      "message": build_message(key, state, ctx)})

    if j["piece_attendue"] or j["intervention_origine"]:
        # part_ordered
        if origin:
            add("part_ordered", "done", origin["date"],
                f"Rapport {origin['id']} du {origin['date']} ({origin['source']}, champ {origin['field']}) : "
                f"« {_quote(origin['summary'])} »")
        else:
            add("part_ordered", "upcoming", None, None)
        # part_arrived
        stock_txt = ""
        if part and (part["stock_paris"] is not None or part["stock_lyon"] is not None):
            stock_txt = (f" — Stock magasins (stock/stock_magasins.csv) : Gennevilliers {part['stock_paris']}, "
                         f"Vénissieux {part['stock_lyon']}")
        if status == "en_attente_piece":
            add("part_arrived", "current", None,
                f"{src} : statut « en_attente_piece » ; note dispatch : « {_quote(note)} »{stock_txt}")
        elif booked and RECEIVED_RE.search(note or ""):
            add("part_arrived", "done", None, f"Note dispatch ({src}) : « {_quote(note)} »")
        else:
            add("part_arrived", "upcoming", None, None)

    # visit_booked
    if booked:
        add("visit_booked", "done", f"{j['date_prevue']}T{slot_start}" if slot_start else j["date_prevue"],
            f"{src} : statut « {status} », date_prevue {j['date_prevue']}, creneau_prevu {j['creneau_prevu']}, "
            f"technicien {j['technicien']}")
    else:
        add("visit_booked", "upcoming", None,
            f"{src} : statut « {status} » — date_prevue {j['date_prevue']} renseignée mais non confirmée tant que la pièce n'est pas reçue")
    # technician_on_way
    if status == "en_cours":
        add("technician_on_way", "done", j["date_prevue"], f"{src} : statut « en_cours » ; note dispatch : « {_quote(note)} »")
    else:
        add("technician_on_way", "upcoming", None, None)
    # job_done
    add("job_done", "upcoming", None, None)

    return {
        "job": item,
        "customer": {"id": j["client_ref"], "name": item["customer_name"],
                     "branch": cust["branch"] if cust else item["branch"], "city": cust["city"] if cust else None},
        "equipment": {k: eq[k] for k in ("id", "type", "brand", "model", "location")} if eq else None,
        "part": part,
        "origin_visit": {k: origin[k] for k in ("id", "date", "technician", "summary", "source")} if origin else None,
        "steps": steps,
    }
