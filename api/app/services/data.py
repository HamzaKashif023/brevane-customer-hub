"""Load the Brévane data room once, normalize it, and build per-customer indexes.

No HTTP here. Everything is read-only: the data directory is never written to.
Data dir: env BREVANE_DATA_DIR, else ../case/data relative to the api/ folder.
"""
from __future__ import annotations

import json
import os
import re
import time
import unicodedata
from collections import defaultdict
from pathlib import Path

import pandas as pd

API_ROOT = Path(__file__).resolve().parents[2]  # .../api
DATA_DIR = Path(os.getenv("BREVANE_DATA_DIR") or (API_ROOT.parent / "case" / "data")).resolve()

# Reference "today" for overdue computation = the data export date (SCHEMA.json _meta.export_date).
REF_DATE = "2026-12-01"

LYON_FILES = {
    "crm/clients_lyon_ebp.csv",
    "finance/factures_lyon_ebp.csv",
    "interventions/interventions_lyon.csv",
}


# ---------------------------------------------------------------- helpers
def read_csv(rel: str) -> pd.DataFrame:
    sep = ";" if rel in LYON_FILES else ","
    df = pd.read_csv(DATA_DIR / rel, sep=sep, dtype=str, keep_default_na=False, encoding="utf-8-sig")
    return df.apply(lambda s: s.str.strip())


def fr_number(s: pd.Series) -> pd.Series:
    cleaned = s.str.replace("\u00a0", "", regex=False).str.replace("\u202f", "", regex=False)
    cleaned = cleaned.str.replace(" ", "", regex=False).str.replace(",", ".", regex=False)
    return pd.to_numeric(cleaned, errors="coerce")


def parse_dates(s: pd.Series) -> pd.Series:
    """ISO (with optional time), dd/mm/yyyy[ HH:MM] or dd/mm/yy -> 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:MM' strings ('' if unparseable)."""
    out = pd.Series("", index=s.index, dtype=object)
    iso = s.str.match(r"^\d{4}-\d{2}-\d{2}")
    fr4 = s.str.match(r"^\d{1,2}/\d{1,2}/\d{4}")
    fr2 = s.str.match(r"^\d{1,2}/\d{1,2}/\d{2}(\s|$)")
    has_time = s.str.contains(r"\d{1,2}:\d{2}", regex=True)
    for mask, fmt in ((iso, None), (fr4, "%d/%m/%Y"), (fr2, "%d/%m/%y")):
        if not mask.any():
            continue
        part = s[mask]
        date_part = part.str.extract(r"^(\S+)")[0]
        if fmt is None:
            d = pd.to_datetime(date_part, format="%Y-%m-%d", errors="coerce")
        else:
            d = pd.to_datetime(date_part, format=fmt, errors="coerce")
        tm = part.str.extract(r"(\d{1,2}:\d{2})")[0].fillna("")
        res = d.dt.strftime("%Y-%m-%d").fillna("")
        with_t = has_time[mask] & (res != "")
        res = res.where(~with_t, res + "T" + tm.str.zfill(5))
        out[mask] = res
    return out


def norm_text(x: str) -> str:
    """lowercase, strip accents, non-alnum -> single spaces."""
    if not x:
        return ""
    x = unicodedata.normalize("NFKD", str(x))
    x = "".join(c for c in x if not unicodedata.combining(c)).lower()
    return re.sub(r"[^a-z0-9]+", " ", x).strip()


def digits(x: str) -> str:
    return re.sub(r"\D", "", x or "")


def nn(x):
    """'' / NaN -> None."""
    if x is None:
        return None
    if isinstance(x, float) and pd.isna(x):
        return None
    if isinstance(x, str) and x == "":
        return None
    return x


def records_by(df: pd.DataFrame, key: str) -> dict[str, list[dict]]:
    out: dict[str, list[dict]] = defaultdict(list)
    for rec in df.to_dict(orient="records"):
        k = rec.get(key)
        if k:
            out[k].append(rec)
    return dict(out)


# ---------------------------------------------------------------- the store
class Store:
    def __init__(self) -> None:
        self.loaded = False
        self.load_seconds = 0.0
        self.error: str | None = None

    # ---------- customers
    def _load_customers(self):
        src_p = "crm/clients_idf_sellsy.csv"
        p = read_csv(src_p)
        paris = pd.DataFrame({
            "id": p["id_client"], "name": p["raison_sociale"], "branch": "paris",
            "group": p["enseigne_groupe"], "segment": p["segment"], "address": p["adresse"],
            "postal_code": p["code_postal"], "city": p["ville"], "siret": p["siret"].str.replace(" ", "", regex=False),
            "contact": p["contact_principal"], "phone": p["telephone"], "email": p["email"].str.lower(),
            "active": p["statut"].str.lower().eq("actif"), "created": parse_dates(p["date_creation"]),
            "credit_limit": None, "source": src_p,
        })
        src_l = "crm/clients_lyon_ebp.csv"
        l = read_csv(src_l)
        lyon = pd.DataFrame({
            "id": l["Code"], "name": l["Nom"], "branch": "lyon", "group": "",
            # EBP categories are upper-case ("CAFÉ-BAR-BRASSERIE"): present them like Paris segments.
            "segment": l["Catégorie"].str.capitalize(), "address": l["Adresse 1"],
            "postal_code": l["CP"], "city": l["Ville"], "siret": l["Siret"].str.replace(" ", "", regex=False),
            "contact": "", "phone": l["Tél"], "email": "",
            "active": l["Actif"].str.lower().eq("oui"), "created": parse_dates(l["Date création"]),
            "credit_limit": fr_number(l["Encours autorisé"]), "source": src_l,
        })
        c = pd.concat([paris, lyon], ignore_index=True)
        c["name_norm"] = c["name"].map(norm_text)
        c["search_blob"] = (c["name_norm"] + " " + c["id"].str.lower() + " " + c["id"].map(norm_text) + " " + c["city"].map(norm_text) + " "
                            + c["postal_code"] + " " + c["group"].map(norm_text))
        c["digits_blob"] = c["siret"] + " " + c["phone"].map(digits)
        self.customers = c
        self.cust = {r["id"]: r for r in c.to_dict(orient="records")}
        by_siret = defaultdict(list)
        for r in self.cust.values():
            if len(r["siret"]) >= 9:
                by_siret[r["siret"]].append(r["id"])
        self.related = {cid: [o for o in by_siret.get(r["siret"], []) if o != cid] for cid, r in self.cust.items()}
        self.siret_dupes = sum(1 for v in by_siret.values() if len(v) > 1)
        # Same SIRET within ONE branch, and SIRET shared across branches (data-quality facts)
        self.siret_cross_branch = sum(1 for v in by_siret.values()
                                      if len({self.cust[i]["branch"] for i in v}) > 1)

    # ---------- staff
    def _load_staff(self):
        s = read_csv("rh/salaries.csv")
        self.staff = {r["matricule"]: r for r in s.to_dict(orient="records")}
        self.initials_venissieux = defaultdict(list)
        self.initials_all = defaultdict(list)
        for r in self.staff.values():
            self.initials_all[r["initiales"]].append(r)
            if r["site"] == "Vénissieux":
                self.initials_venissieux[r["initiales"]].append(r)

    def staff_name(self, matricule: str | None) -> str | None:
        r = self.staff.get(matricule or "")
        return f"{r['prenom']} {r['nom']}" if r else None

    def staff_first_name(self, matricule: str | None) -> str | None:
        r = self.staff.get(matricule or "")
        return r["prenom"] if r else None

    def lyon_initials_name(self, ini: str) -> str:
        """Lyon slips carry 3-letter initials, which are not unique company-wide. Resolve only if unambiguous at Vénissieux."""
        cands = self.initials_venissieux.get(ini) or []
        if len(cands) == 1:
            return f"{cands[0]['prenom']} {cands[0]['nom']} ({ini})"
        return ini

    # ---------- contracts
    def _load_contracts(self):
        src = "contrats/contrats_maintenance.csv"
        k = read_csv(src)
        df = pd.DataFrame({
            "id": k["contrat_id"], "client_ref": k["client_ref"], "tier": k["formule"], "status": k["statut"],
            "start": parse_dates(k["date_debut"]), "end": parse_dates(k["date_fin"]),
            "annual_price_ht": fr_number(k["prix_annuel_ht"]), "machines": pd.to_numeric(k["nb_equipements"], errors="coerce"),
            "renewal": k["reconduction"], "source": src,
        })
        self.contracts_by = records_by(df, "client_ref")
        self.n_contracts = len(df)

    # ---------- invoices
    def _load_invoices(self):
        src_p = "finance/factures_idf_sage.csv"
        p = read_csv(src_p)
        paris = pd.DataFrame({
            "id": p["numero"], "client_ref": p["client_ref"], "date": parse_dates(p["date_facture"]), "nature": p["nature"].str.lower(),
            "total_ht": fr_number(p["montant_ht"]), "total_ttc": fr_number(p["montant_ttc"]), "due": parse_dates(p["date_echeance"]),
            "paid_on": parse_dates(p["date_reglement"]), "reminders": pd.to_numeric(p["nb_relances"], errors="coerce"), "source": src_p,
        })
        src_l = "finance/factures_lyon_ebp.csv"
        l = read_csv(src_l)
        lyon = pd.DataFrame({
            "id": l["N° pièce"], "client_ref": l["Code client"], "date": parse_dates(l["Date"]), "nature": l["Nature"].str.lower(),
            "total_ht": fr_number(l["Total HT"]), "total_ttc": fr_number(l["Total TTC"]), "due": parse_dates(l["Echéance"]),
            "paid_on": parse_dates(l["Réglée le"]), "reminders": pd.to_numeric(l["Relances"], errors="coerce"), "source": src_l,
        })
        inv = pd.concat([paris, lyon], ignore_index=True)
        inv["reminders"] = inv["reminders"].fillna(0).astype(int)
        unpaid = inv["paid_on"].eq("")
        overdue = unpaid & inv["due"].ne("") & (inv["due"] < REF_DATE)
        inv["status"] = "payée"
        inv.loc[unpaid, "status"] = "impayée"
        inv.loc[overdue, "status"] = "en retard"
        inv = inv.sort_values("date", ascending=False)
        self.invoices_by = records_by(inv, "client_ref")
        self.n_invoices = len(inv)

    # ---------- calls
    def _load_calls(self):
        src = "telephonie/appels_aircall.csv"
        a = read_csv(src)
        df = pd.DataFrame({
            "client_ref": a["client_ref"], "datetime": parse_dates(a["date_heure"]), "queue": a["file"],
            "answered": a["decroche"].str.lower().eq("oui"), "wait_s": pd.to_numeric(a["attente_s"], errors="coerce"),
            "duration_s": pd.to_numeric(a["duree_s"], errors="coerce"), "agent": a["agent"], "reason": a["motif"],
            "note": a["note"], "source": src,
        })
        df = df.sort_values("datetime", ascending=False)
        self.calls_by = records_by(df[df["client_ref"] != ""], "client_ref")
        # (caller number, customer) pairs, newest first -> used by services/calls.py phone index
        df["phone_raw"] = a["numero_appelant"]
        known = df[(df["client_ref"] != "") & (df["phone_raw"] != "")]
        self.call_phone_pairs = list(zip(known["phone_raw"], known["client_ref"]))
        self.n_calls = len(df)

    # ---------- emails (linked by exact Paris email address, else customer name in subject)
    def _load_emails(self):
        src = "messagerie/courriels.jsonl"
        rows = []
        with open(DATA_DIR / src, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line:
                    rows.append(json.loads(line))
        self.n_emails = len(rows)
        by_email = defaultdict(list)
        for cid, r in self.cust.items():
            if r["email"]:
                by_email[r["email"]].append(cid)
        by_name = defaultdict(list)
        for cid, r in self.cust.items():
            if r["name_norm"] and len(r["name_norm"].split()) >= 2:  # avoid one-word names matching anything
                by_name[r["name_norm"]].append(cid)
        max_ng = max(len(n.split()) for n in by_name)
        linked = defaultdict(list)
        n_by_addr = n_by_name = 0
        for e in rows:
            addrs = {str(e.get("de", "")).lower(), str(e.get("a", "")).lower()}
            ids = [cid for a in addrs for cid in by_email.get(a, [])]
            match = "adresse email"
            if not ids:
                toks = norm_text(e.get("objet", "")).split()
                best = None
                for i in range(len(toks)):
                    for j in range(min(len(toks), i + max_ng), i + 1, -1):  # longest first, >=2 words
                        cand = " ".join(toks[i:j])
                        if cand in by_name and (best is None or j - i > len(best.split())):
                            best = cand
                            break
                if best:
                    ids = by_name[best]
                    match = "nom du client"
            if not ids:
                continue
            if match == "adresse email":
                n_by_addr += 1
            else:
                n_by_name += 1
            body = re.sub(r"\s+", " ", str(e.get("corps", ""))).strip()
            item = {
                "id": e.get("id"), "thread": e.get("thread"), "datetime": str(e.get("date", ""))[:16],
                "mailbox": e.get("boite"), "from": e.get("de"), "to": e.get("a"), "subject": e.get("objet"),
                "snippet": body[:240], "attachments": list(e.get("pieces_jointes") or []), "match": match, "source": src,
            }
            for cid in dict.fromkeys(ids):
                linked[cid].append(item)
        for v in linked.values():
            v.sort(key=lambda x: x["datetime"], reverse=True)
        self.emails_by = dict(linked)
        self.n_emails_by_address = n_by_addr
        self.n_emails_by_name = n_by_name

    # ---------- equipment, parts
    def _load_equipment_parts(self):
        src = "parc/parc_equipements.csv"
        q = read_csv(src)
        self.equipment = {r["equipement_id"]: {
            "id": r["equipement_id"], "type": r["type"], "brand": r["marque"], "model": r["modele"],
            "location": r["localisation"], "client_ref": r["client_ref"],
        } for r in q.to_dict(orient="records")}
        cat = read_csv("stock/catalogue_pieces.csv")
        stk = read_csv("stock/stock_magasins.csv")
        stock = {r["ref"]: r for r in stk.to_dict(orient="records")}
        self.parts = {}
        for r in cat.to_dict(orient="records"):
            s = stock.get(r["ref"], {})
            self.parts[r["ref"]] = {
                "ref": r["ref"], "label": r["libelle"],
                "stock_paris": int(s["stock_gennevilliers"]) if s.get("stock_gennevilliers", "").isdigit() else None,
                "stock_lyon": int(s["stock_venissieux"]) if s.get("stock_venissieux", "").isdigit() else None,
            }

    # ---------- interventions history (for origin_visit lookups)
    def _load_history(self):
        src_p = "interventions/interventions_idf.csv"
        p = read_csv(src_p)
        p_start = parse_dates(p["debut_intervention"])
        self.history = {}
        for rec, start in zip(p.to_dict(orient="records"), p_start):
            self.history[rec["intervention_id"]] = {
                "id": rec["intervention_id"], "date": start[:10] or None, "technician_id": rec["technicien"],
                "technician": self.staff_name(rec["technicien"]) or rec["technicien"] or None,
                "summary": rec["compte_rendu"] or None, "result": rec["resultat"], "field": "compte_rendu",
                "source": src_p,
            }
        src_l = "interventions/interventions_lyon.csv"
        l = read_csv(src_l)
        l_date = parse_dates(l["Date interv"])
        for rec, d in zip(l.to_dict(orient="records"), l_date):
            self.history[rec["N° bon"]] = {
                "id": rec["N° bon"], "date": d[:10] or None, "technician_id": None,
                "technician": self.lyon_initials_name(rec["Tech"]) if rec["Tech"] else None,
                "summary": rec["Observations"] or None, "result": rec["Résultat"], "field": "Observations",
                "source": src_l,
            }
        self.n_history = len(p) + len(l)

    # ---------- dispatch board
    def _load_jobs(self):
        src = "interventions/interventions_planifiees.csv"
        j = read_csv(src)
        self.jobs_src = src
        self.jobs = j.to_dict(orient="records")
        self.jobs_by_id = {r["planif_id"]: r for r in self.jobs}
        self.jobs_by_client = records_by(j, "client_ref")

    def load(self) -> "Store":
        t0 = time.perf_counter()
        if not DATA_DIR.exists():
            self.error = f"Data directory not found: {DATA_DIR}"
            raise FileNotFoundError(self.error)
        self._load_staff()
        self._load_customers()
        self._load_contracts()
        self._load_invoices()
        self._load_calls()
        self._load_equipment_parts()
        self._load_history()
        self._load_jobs()
        self._load_emails()
        self.load_seconds = round(time.perf_counter() - t0, 2)
        self.loaded = True
        return self

    def counts(self) -> dict:
        if not self.loaded:
            return {}
        return {
            "customers": len(self.cust), "contracts": self.n_contracts, "invoices": self.n_invoices,
            "calls": self.n_calls, "emails": self.n_emails,
            "emails_linked_by_address": self.n_emails_by_address, "emails_linked_by_name": self.n_emails_by_name,
            "equipment": len(self.equipment), "history_visits": self.n_history, "jobs": len(self.jobs),
            "parts": len(self.parts), "siret_shared_groups": self.siret_dupes,
            "siret_shared_across_branches": self.siret_cross_branch,
        }


STORE = Store()


def get_store() -> Store:
    return STORE
