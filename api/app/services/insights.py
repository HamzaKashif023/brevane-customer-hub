"""Four upgrades computed once from the case data at startup.

1. warnings(cid)        caller-card warnings: lapsed contract, renewal due, leak check overdue, open quote, today's job
2. promises             service-promise clock: replay a real day of breakdown requests against the contract promise
3. missed_calls         callback queue for a real Monday 08:00-10:00, ranked by contract tier and repeat calls
4. invoice_check        visit invoices that the contract says should not have been billed, with a refund list

Every number cites its file. Estimates are labelled as estimates.
"""
from __future__ import annotations

import datetime as dt
import math
import re
from collections import Counter, defaultdict

import pandas as pd

from app.services.data import REF_DATE, Store, fr_number, parse_dates, read_csv

REF = dt.date.fromisoformat(REF_DATE)
GWP = {"R404A": 3922, "R134a": 1430, "R452A": 2140, "R449A": 1397, "R290": 3, "R744": 1}  # memo_fluides_frigorigenes_2026
RATE = {"paris": {"travel": 79, "labour": 92, "leak": 145}, "lyon": {"travel": 69, "labour": 86, "leak": 135}}  # grille_tarifaire_2026
TIER_RANK = {"Premium": 3, "Confort": 2, "Essentiel": 1}
SRC_QUOTES, SRC_PARC = "commerce/devis.csv", "parc/parc_equipements.csv"
SRC_IDF, SRC_LYON = "interventions/interventions_idf.csv", "interventions/interventions_lyon.csv"
SRC_CALLS = "telephonie/appels_aircall.csv"
QUOTE_OPEN = {"sans_reponse": "no answer from customer", "en_attente": "waiting for customer", "a_envoyer": "not sent yet"}


def _d(s: str | None) -> dt.date | None:
    try:
        return dt.date.fromisoformat((s or "")[:10])
    except ValueError:
        return None


def _anniversary_after(start: dt.date, ref: dt.date) -> dt.date:
    y = ref.year
    while True:
        try:
            a = start.replace(year=y)
        except ValueError:  # 29 Feb
            a = dt.date(y, 3, 1)
        if a > ref:
            return a
        y += 1


def _minutes(x) -> float | None:
    """Paris: minutes as number. Lyon: '0h34'."""
    if x is None or x == "":
        return None
    m = re.match(r"^\s*(\d+)\s*h\s*(\d+)?\s*$", str(x))
    if m:
        return int(m.group(1)) * 60 + int(m.group(2) or 0)
    try:
        return float(x)
    except ValueError:
        return None


def _labour_cost(minutes: float | None, rate: float) -> float:
    """Billed per half-hour started, one-hour minimum (rate card)."""
    if not minutes or minutes <= 0:
        return rate
    return max(1.0, math.ceil(minutes / 30) / 2) * rate


class Insights:
    def __init__(self):
        self.ready = False

    # ------------------------------------------------------------------ load
    def build(self, store: Store):
        self.store = store
        self._contracts(store)
        self._machines()
        self._quotes()
        self._visits()
        self._invoice_check(store)
        self._promises(store)
        self._missed_calls(store)
        self.ready = True

    def _contracts(self, store: Store):
        self.contracts = defaultdict(list)
        for cid, ks in store.contracts_by.items():
            for k in ks:
                self.contracts[cid].append({**k, "start_d": _d(k["start"]), "end_d": _d(k["end"])})

    def active_contract(self, cid: str, day: dt.date | None) -> dict | None:
        if day is None:
            return None
        best = None
        for k in self.contracts.get(cid, []):
            if k["start_d"] and k["start_d"] <= day and (k["end_d"] is None or day <= k["end_d"]):
                if best is None or TIER_RANK.get(k["tier"], 0) > TIER_RANK.get(best["tier"], 0):
                    best = k
        return best

    def _machines(self):
        q = read_csv(SRC_PARC)
        self.machines = defaultdict(list)
        self.machine_contract = {}
        for r in q.to_dict(orient="records"):
            self.machine_contract[r["equipement_id"]] = r["contrat_id"] or None
            gwp = GWP.get(r["fluide"])
            try:
                kg = float(str(r["charge_kg"]).replace(",", "."))
            except ValueError:
                kg = None
            t = round(kg * gwp / 1000, 1) if (kg and gwp) else None
            months = 6 if t and t >= 50 else 12 if t and t >= 5 else None
            last = _d(r["dernier_controle_etancheite"])
            due = None
            if months:
                base = last or _d(r["date_mise_en_service"])
                if base:
                    due = (pd.Timestamp(base) + pd.DateOffset(months=months)).date()
            self.machines[r["client_ref"]].append({
                "id": r["equipement_id"], "type": r["type"], "brand": r["marque"], "refrigerant": r["fluide"] or None,
                "charge_kg": kg, "t_co2e": t, "check_every_months": months, "last_check": last.isoformat() if last else None,
                "next_check_due": due.isoformat() if due else None,
                "overdue": bool(due and due < REF), "contract_id": r["contrat_id"] or None, "source": SRC_PARC,
            })

    def _quotes(self):
        q = read_csv(SRC_QUOTES)
        self.quotes = defaultdict(list)
        for r in q.to_dict(orient="records"):
            if r["statut"] in QUOTE_OPEN:
                self.quotes[r["client_ref"]].append({
                    "id": r["devis_id"], "subject": r["objet"], "amount_ht": float(fr_number(pd.Series([r["montant_ht"]]))[0] or 0),
                    "requested": r["date_demande"] or None, "sent": r["date_envoi"] or None, "status": r["statut"],
                    "status_label": QUOTE_OPEN[r["statut"]], "source": SRC_QUOTES,
                })

    def _visits(self):
        p = read_csv(SRC_IDF)
        p_req, p_start = parse_dates(p["date_demande"]), parse_dates(p["debut_intervention"])
        self.visits = {}
        self.idf_visits = []
        for r, req, start in zip(p.to_dict(orient="records"), p_req, p_start):
            v = {"id": r["intervention_id"], "branch": "paris", "client_ref": r["client_ref"], "type": r["type"],
                 "priority": r["priorite"], "requested": req, "start": start, "minutes": _minutes(r["duree_sur_site_min"]),
                 "equipment_id": r["equipement_id"], "status": r["statut"], "source": SRC_IDF}
            self.visits[v["id"]] = v
            self.idf_visits.append(v)
        lmap = {"DEP": "depannage", "RETOUR": "revisite", "PREV": "preventive", "CTRL FLUIDE": "controle_etancheite",
                "INSTAL": "installation", "VISITE": "visite_devis"}
        l = read_csv(SRC_LYON)
        l_date = parse_dates(l["Date interv"])
        for r, d in zip(l.to_dict(orient="records"), l_date):
            self.visits[r["N° bon"]] = {"id": r["N° bon"], "branch": "lyon", "client_ref": r["Code client"],
                                        "type": lmap.get(r["Type"], r["Type"]), "priority": r["Prio"], "requested": None,
                                        "start": d, "minutes": _minutes(r["Durée"]), "equipment_id": None,
                                        "status": r["Etat"], "source": SRC_LYON}

    # ------------------------------------------------------------------ 1. caller-card warnings
    def warnings(self, cid: str) -> dict:
        out = []
        ks = self.contracts.get(cid, [])
        active = self.active_contract(cid, REF)
        lapsed = [k for k in ks if k["status"].startswith("échu")]
        if not active and lapsed:
            k = max(lapsed, key=lambda k: k["end_d"] or dt.date.min)
            out.append({"kind": "contract_lapsed", "level": "red",
                        "text": f"Contract {k['id']} ({k['tier']}) lapsed on {k['end']} and was not renewed. The customer may think they are still covered.",
                        "source": k["source"]})
        if active and active["renewal"] == "expresse" and active["start_d"]:
            nxt = _anniversary_after(active["start_d"], REF)
            days = (nxt - REF).days
            if days <= 60:
                out.append({"kind": "renewal_due", "level": "amber",
                            "text": f"Contract {active['id']} ({active['tier']}) ends on {nxt.isoformat()} unless the customer signs the renewal. {days} days left. Offer it on this call.",
                            "source": active["source"]})
        overdue = [m for m in self.machines.get(cid, []) if m["overdue"]]
        if overdue:
            m = overdue[0]
            out.append({"kind": "leak_check_overdue", "level": "red",
                        "text": f"{len(overdue)} machine(s) overdue for the legal leak check, e.g. {m['type']} {m['id']} "
                                f"({m['refrigerant']}, {m['t_co2e']} t CO2e, "
                                + (f"last checked {m['last_check']}, was due {m['next_check_due']})." if m['last_check']
                                   else "no leak check on record).") + " Offer the check on this call.",
                        "machines": overdue[:5], "source": SRC_PARC})
        qs = self.quotes.get(cid, [])
        if qs:
            q = max(qs, key=lambda q: q["requested"] or "")
            out.append({"kind": "open_quote", "level": "amber",
                        "text": f"{len(qs)} open quote(s), latest {q['id']} “{q['subject']}”, €{q['amount_ht']:,.0f} excl. VAT, {q['status_label']}"
                                f"{' (sent ' + q['sent'] + ')' if q['sent'] else ''}.",
                        "quotes": qs[:5], "source": SRC_QUOTES})
        jobs = self.store.jobs_by_client.get(cid, [])
        if jobs:
            j = sorted(jobs, key=lambda j: (j["date_prevue"], j["creneau_prevu"]))[0]
            out.append({"kind": "probably_calling_about", "level": "blue",
                        "text": f"Probably calling about job {j['planif_id']} on {j['date_prevue']} {j['creneau_prevu']} ({j['statut']}).",
                        "job_id": j["planif_id"], "source": self.store.jobs_src})
        machines = self.machines.get(cid, [])
        cert = next((m for m in machines if m["last_check"]), None)
        inv = next((i for i in self.store.invoices_by.get(cid, []) if i["status"] != "paid"), None) or \
            next(iter(self.store.invoices_by.get(cid, [])), None)
        return {"warnings": out, "active_contract": {k: active[k] for k in ("id", "tier", "renewal")} if active else None,
                "actions": {"certificate": {"machine_id": cert["id"], "last_check": cert["last_check"]} if cert else None,
                            "invoice_copy": {"invoice_id": inv["id"], "total_ttc": inv["total_ttc"]} if inv else None}}

    def self_service_email(self, cid: str, kind: str) -> dict:
        c = self.store.cust[cid]
        if kind == "certificate":
            m = next((m for m in self.machines.get(cid, []) if m["last_check"]), None)
            if not m:
                raise ValueError("No leak check on record for this customer.")
            subject = f"{c['name']}, leak-check certificate for {m['type']} {m['id']}"
            body = (f"Hello,\n\nAs requested on the phone, here is the record of the last regulatory leak check on your "
                    f"{m['type']} {m['brand']} ({m['id']}).\n\nRefrigerant {m['refrigerant']}, {m['charge_kg']} kg "
                    f"({m['t_co2e']} t CO2e)\nLast check on {m['last_check']}\nNext check due on {m['next_check_due']}\n\n"
                    f"The signed certificate is available on request.\n\nKind regards,\nBrévane Customer Service")
            sms = f"Brévane here. Your leak-check certificate for {m['id']} has been emailed to you."
        else:
            inv = next((i for i in self.store.invoices_by.get(cid, []) if i["status"] != "paid"), None) or \
                next(iter(self.store.invoices_by.get(cid, [])), None)
            if not inv:
                raise ValueError("No invoice on record for this customer.")
            subject = f"{c['name']}, copy of invoice {inv['id']}"
            body = (f"Hello,\n\nAs requested, here is a copy of invoice {inv['id']} dated {inv['date']}, for "
                    f"€{inv['total_ttc']:,.2f} incl. VAT, due {inv['due'] or 'on receipt'} ({inv['status']}).\n\n"
                    f"Please contact us if you have any question about this invoice.\n\nKind regards,\nBrévane Customer Service")
            sms = f"Brévane here. A copy of invoice {inv['id']} has been emailed to you."
        return {"subject": subject, "email_body": body, "sms": sms}

    # ------------------------------------------------------------------ 2. service-promise clock
    @staticmethod
    def _promise(tier: str | None, prio: str) -> tuple[str, float, bool] | None:
        """(label, hours, business_hours). From conditions_contrats_2026."""
        if tier == "Premium":
            return ("Premium P1, 4 h", 4, False) if prio == "P1" else ("Premium, 24 business h", 24, True)
        if tier == "Confort":
            return ("Confort, 24 business h", 24, True)
        if tier == "Essentiel":
            return ("Essentiel, 48 business h", 48, True)
        return None

    @staticmethod
    def _add_business_hours(t: dt.datetime, hours: float) -> dt.datetime:
        """Business hours = weekdays 08:00-18:00 (assumption: the contract does not define them)."""
        left = hours * 60
        cur = t
        while left > 0:
            if cur.weekday() >= 5 or cur.hour >= 18:
                cur = (cur + dt.timedelta(days=1)).replace(hour=8, minute=0)
                continue
            if cur.hour < 8:
                cur = cur.replace(hour=8, minute=0)
            end = cur.replace(hour=18, minute=0)
            step = min(left, (end - cur).total_seconds() / 60)
            cur += dt.timedelta(minutes=step)
            left -= step
        return cur

    def _deadline(self, req: dt.datetime, p: tuple) -> dt.datetime:
        return self._add_business_hours(req, p[1]) if p[2] else req + dt.timedelta(hours=p[1])

    def _promises(self, store: Store):
        def ts(s):
            try:
                return dt.datetime.fromisoformat(s[:16]) if s else None
            except ValueError:
                return None
        stats = Counter()
        rows = []
        for v in self.idf_visits:
            if v["type"] != "depannage":
                continue
            req, start = ts(v["requested"]), ts(v["start"])
            if not req:
                continue
            k = self.active_contract(v["client_ref"], req.date())
            p = self._promise(k["tier"] if k else None, v["priority"])
            if not p:
                continue
            dl = self._deadline(req, p)
            late = start is None or start > dl
            stats[(p[0], "late" if late else "ok")] += 1
            rows.append((v, req, start, dl, p, k))
        self.promise_stats = [{"promise": name, "jobs": stats[(name, "ok")] + stats[(name, "late")],
                               "late": stats[(name, "late")],
                               "late_pct": round(100 * stats[(name, "late")] / max(1, stats[(name, "ok")] + stats[(name, "late")]))}
                              for name in sorted({n for n, _ in stats})]
        # replay day: the last weekday in the data with enough contract breakdowns
        by_day = defaultdict(list)
        for row in rows:
            by_day[row[1].date()].append(row)
        last = max(by_day)
        recent = [d for d in by_day if d.weekday() < 5 and (last - d).days <= 90]

        def busy(d):  # a busy recent day with broken promises makes the clock worth watching
            rs = by_day[d]
            late = sum(1 for _, _, st, dl, _, _ in rs if st is None or st > dl)
            return (late * 2 + len(rs), d)
        day = max(recent, key=busy)
        self.replay_day = day.isoformat()
        self.replay = []
        for v, req, start, dl, p, k in sorted(by_day[day], key=lambda r: r[1]):
            self.replay.append({
                "visit_id": v["id"], "customer_id": v["client_ref"],
                "customer_name": (store.cust.get(v["client_ref"]) or {}).get("name"),
                "priority": v["priority"], "tier": k["tier"], "contract_id": k["id"], "promise": p[0],
                "requested": req.isoformat(timespec="minutes"), "deadline": dl.isoformat(timespec="minutes"),
                "started": start.isoformat(timespec="minutes") if start else None,
                "status": v["status"], "source": SRC_IDF,
            })

    def promises(self) -> dict:
        return {"day": self.replay_day, "jobs": self.replay, "stats": self.promise_stats,
                "rules": {"Premium P1": "4 hours, round the clock", "Premium other": "24 business hours (assumption)",
                          "Confort": "24 business hours", "Essentiel": "48 business hours",
                          "business hours": "weekdays 08:00-18:00 (assumed, not defined in the contract)"},
                "source": f"{SRC_IDF} + contrats/contrats_maintenance.csv + conditions_contrats_2026"}

    # ------------------------------------------------------------------ 3. missed-call callback queue
    def _missed_calls(self, store: Store):
        from app.services.calls import CALLS, normalize_phone
        c = read_csv(SRC_CALLS)
        c = c[c["file"].isin(["SAV IDF", "SAV Lyon"])].copy()
        c["dt"] = c["date_heure"].str[:16]
        mondays = sorted({d for d in c["dt"].str[:10] if dt.date.fromisoformat(d).weekday() == 0})
        win = c[(c["dt"].str[11:16] >= "08:00") & (c["dt"].str[11:16] < "10:00") & (c["decroche"] == "non")]
        per_day = win["dt"].str[:10].value_counts()
        day = max(mondays, key=lambda d: (per_day.get(d, 0), d))  # the worst real Monday morning
        self.callback_day = day
        today = c[c["dt"].str[:10] == day].sort_values("dt")
        window = today[(today["dt"] >= f"{day} 08:00") & (today["dt"] < f"{day} 10:00")]
        missed = window[window["decroche"] == "non"]
        later = today.to_dict(orient="records")
        groups = {}
        for r in missed.to_dict(orient="records"):
            ph = normalize_phone(r["numero_appelant"]) or r["numero_appelant"]
            g = groups.setdefault(ph, {"phone": r["numero_appelant"], "missed": [], "queue": r["file"],
                                       "customer_id": r["client_ref"] or CALLS.index.get(ph)})
            g["missed"].append(r["dt"][11:16])
        queue = []
        for ph, g in groups.items():
            cid = g["customer_id"]
            cust = store.cust.get(cid) if cid else None
            k = self.active_contract(cid, dt.date.fromisoformat(day)) if cid else None
            jobs = store.jobs_by_client.get(cid, []) if cid else []
            last_missed = g["missed"][-1]
            after = [x for x in later if (normalize_phone(x["numero_appelant"]) or x["numero_appelant"]) == ph
                     and x["dt"][11:16] > last_missed and x["decroche"] == "oui"]
            score = TIER_RANK.get(k["tier"], 0) * 10 if k else 0
            score += 3 * (len(g["missed"]) - 1) + (5 if jobs else 0)
            queue.append({
                "phone": g["phone"], "queue": g["queue"], "missed_at": g["missed"], "missed_count": len(g["missed"]),
                "customer_id": cid, "customer_name": cust["name"] if cust else None,
                "tier": k["tier"] if k else None, "open_job": jobs[0]["planif_id"] if jobs else None,
                "score": score,
                "what_happened": (f"Got through at {after[0]['dt'][11:16]} after calling again" if after
                                  else "Never got through that day"),
                "sms_mock": f"Brévane here. Sorry we missed your call at {g['missed'][0]}. We will call you back within the hour. "
                            f"You can also reply to this text with your problem.",
                "source": SRC_CALLS,
            })
        queue.sort(key=lambda q: (-q["score"], q["missed_at"][0]))
        self.callbacks = queue
        self.callback_stats = {"calls_in_window": len(window), "missed_calls": len(missed),
                               "missed_callers": len(queue),
                               "never_got_through": sum(1 for q in queue if q["what_happened"].startswith("Never"))}

    def live_missed(self, store: Store) -> list[dict]:
        """Calls missed today on the live line (caller hung up before anyone answered), ranked like the replay queue."""
        from app.services.calls import CALLS
        out = []
        today = dt.date.fromisoformat(REF_DATE)
        for e in CALLS.missed_list():
            cid = e["customer_id"]
            cust = store.cust.get(cid) if cid else None
            k = self.active_contract(cid, today) if cid else None
            jobs = store.jobs_by_client.get(cid, []) if cid else []
            hhmm = _paris_hhmm(e["ended_at"] or e["at"])
            score = (TIER_RANK.get(k["tier"], 0) * 10 if k else 0) + (5 if jobs else 0)
            out.append({
                "id": e["id"], "live": True, "phone": e["phone_display"],
                "queue": "AI agent handover" if e.get("handover_reason") else "Live line",
                "missed_at": [hhmm], "missed_count": 1, "customer_id": cid,
                "customer_name": cust["name"] if cust else None, "tier": k["tier"] if k else None,
                "open_job": jobs[0]["planif_id"] if jobs else None, "score": score,
                "what_happened": (e["handover_reason"] if e.get("handover_reason")
                                  else f"Hung up after {e['ring_seconds'] or 0} s of ringing, nobody answered"),
                "sms_mock": f"Brévane here. Sorry we missed your call at {hhmm}. We will call you back within the hour. "
                            f"You can also reply to this text with your problem.",
                "called_back": e["called_back"], "source": "live line (this session)",
            })
        return out

    def missed_calls(self) -> dict:
        return {"day": self.callback_day, "window": "08:00-10:00", "queues": ["SAV IDF", "SAV Lyon"],
                "stats": self.callback_stats, "queue": self.callbacks,
                "ranking": "Contract tier (Premium > Confort > Essentiel > none), then repeat calls, then an open job on the board"}

    # ------------------------------------------------------------------ 4. invoice vs contract check
    def _invoice_check(self, store: Store):
        p = read_csv("finance/factures_idf_sage.csv")
        l = read_csv("finance/factures_lyon_ebp.csv")
        rows = [("paris", r["numero"], r["client_ref"], r["date_facture"], r["nature"].lower(), r["intervention_id"],
                 r["montant_ht"], "finance/factures_idf_sage.csv") for r in p.to_dict(orient="records")]
        l_dates = parse_dates(l["Date"])
        rows += [("lyon", r["N° pièce"], r["Code client"], d, r["Nature"].lower(), r["Réf. bon"], r["Total HT"],
                  "finance/factures_lyon_ebp.csv") for r, d in zip(l.to_dict(orient="records"), l_dates)]
        flagged = []
        for branch, inv_id, cid, inv_date, nature, visit_id, ht_raw, src in rows:
            if nature != "intervention" or not visit_id:
                continue
            ht = float(fr_number(pd.Series([ht_raw]))[0] or 0)
            if ht <= 0:
                continue
            v = self.visits.get(visit_id)
            if not v:
                continue
            day = _d(v["start"]) or _d(inv_date)
            k = self.active_contract(cid, day)
            if not k:
                continue
            if branch == "paris" and v["equipment_id"]:  # Paris: is this machine on the contract?
                mc = self.machine_contract.get(v["equipment_id"])
                if mc and mc != k["id"]:
                    continue
            rate = RATE[branch]
            t, tier = v["type"], k["tier"]
            rule, refund, sure = None, 0.0, True
            if tier == "Premium" and t in ("depannage", "revisite", "preventive", "controle_etancheite"):
                rule, refund = "Premium covers travel, labour and parts, so the visit should cost €0", ht
            elif t in ("preventive", "controle_etancheite"):
                rule, refund = f"{'Preventive visit' if t == 'preventive' else 'Leak check'} is included in every plan and should cost €0", ht
            elif t == "revisite" or (tier == "Confort" and t == "depannage"):
                est = rate["travel"] + _labour_cost(v["minutes"], rate["labour"])
                if ht >= est:
                    rule = ("Return visit. Travel and labour are never billed to contract customers" if t == "revisite"
                            else "Confort covers travel and labour, so only parts may be billed")
                    refund, sure = 0.0, False
            if rule:
                flagged.append({"invoice_id": inv_id, "branch": branch, "customer_id": cid,
                                "customer_name": (store.cust.get(cid) or {}).get("name"), "date": inv_date[:10],
                                "visit_id": visit_id, "visit_type": t, "contract_id": k["id"], "tier": tier,
                                "billed_ht": round(ht, 2), "refund_ht": round(refund, 2), "certain": sure,
                                "rule": rule, "source": src})
        self.flagged = sorted(flagged, key=lambda f: (not f["certain"], -f["billed_ht"]))
        self.flagged_by_invoice = {f["invoice_id"]: f for f in flagged}
        summ = defaultdict(lambda: {"refund_invoices": 0, "refund_ht": 0.0, "review_invoices": 0, "review_billed_ht": 0.0})
        for f in flagged:
            s = summ[f["branch"]]
            if f["certain"]:
                s["refund_invoices"] += 1
                s["refund_ht"] += f["refund_ht"]
            else:  # cannot be priced without invoice lines: listed for review, kept out of the € total
                s["review_invoices"] += 1
                s["review_billed_ht"] += f["billed_ht"]
        self.invoice_summary = {b: {k: round(v, 2) if isinstance(v, float) else v for k, v in s.items()} for b, s in summ.items()}

    def invoice_check(self, branch: str | None = None, limit: int = 200) -> dict:
        items = [f for f in self.flagged if branch is None or f["branch"] == branch]
        return {"summary": self.invoice_summary, "total": len(items), "items": items[:limit],
                "method": ("Visit invoices joined to the visit and to the contract active on the visit date. "
                           "Refunds are counted only where the contract says the visit costs €0 (Premium visits, preventive visits, "
                           "leak checks). Confort breakdowns and return visits billed at least travel + labour (rate card x time "
                           "on site) are listed to review, with no € total. Invoices have no line detail, so parts cannot be "
                           "separated from travel and labour."),
                "sources": ["finance/factures_idf_sage.csv", "finance/factures_lyon_ebp.csv", SRC_IDF, SRC_LYON,
                            "contrats/contrats_maintenance.csv", "documents/conditions_contrats_2026.md",
                            "documents/grille_tarifaire_2026.md"]}


def _paris_hhmm(iso_utc: str) -> str:
    try:
        from zoneinfo import ZoneInfo
        t = dt.datetime.strptime(iso_utc, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)
        return t.astimezone(ZoneInfo("Europe/Paris")).strftime("%H:%M")
    except Exception:
        return iso_utc[11:16]


INSIGHTS = Insights()
