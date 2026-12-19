"""Paper job sheets: photo -> AI reading -> customer match -> contract check -> draft invoice.

A technician photographs the signed paper sheet. The vision model only READS the sheet (strict JSON).
Everything after that is plain code on the company's own rules:
  - customer: number written on the sheet, else name (+ city) against the CRM,
  - contract active on the visit date (INSIGHTS.active_contract),
  - prices from documents/grille_tarifaire_2026.md and stock/catalogue_pieces.csv,
  - coverage from documents/conditions_contrats_2026.md.
The result is a DRAFT: an office person approves or rejects it. Nothing is sent anywhere.
"""
from __future__ import annotations

import base64
import datetime as dt
import difflib
import json
import os
import re
import threading

from app.services.call_agent import _fix_text
from app.services.data import Store, nn, norm_text, read_csv
from app.services.insights import INSIGHTS, RATE, _labour_cost

VISION_MODEL = os.getenv("VISION_MODEL") or os.getenv("OPENAI_MODEL") or "gpt-6.3-astra"
FAST_VISION_MODEL = os.getenv("FAST_VISION_MODEL") or "gpt-5.4-mini"  # first pass; the big model re-reads unclear sheets
MAX_BYTES = 12_000_000
MAX_SHEETS = 30
VAT_RATE = 0.20
LOW_CONFIDENCE = 0.6
IMAGE_TYPES = ("image/jpeg", "image/png", "image/webp", "image/gif")
VISIT_TYPES = ["depannage", "revisite", "preventive", "controle_etancheite", "autre"]
VISIT_LABEL = {"depannage": "breakdown repair", "revisite": "return visit", "preventive": "preventive visit",
               "controle_etancheite": "regulatory leak check", "autre": "other visit"}
SRC_PARTS = "stock/catalogue_pieces.csv"


class SheetError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status, self.detail = status, detail


# ---------------------------------------------------------------- reading the photo
_S = {"type": ["string", "null"]}
SCHEMA = {
    "type": "object", "additionalProperties": False,
    "properties": {
        "customer_name": _S, "customer_ref": _S, "site_address": _S, "city": _S,
        "date": {"type": ["string", "null"], "description": "Visit date as YYYY-MM-DD"},
        "technician": _S, "equipment": _S,
        "visit_type": {"type": ["string", "null"], "enum": VISIT_TYPES + [None]},
        "arrival": {"type": ["string", "null"], "description": "HH:MM, 24 h"},
        "departure": {"type": ["string", "null"], "description": "HH:MM, 24 h"},
        "minutes": {"type": ["integer", "null"], "description": "Time on site in minutes, only if written or both times are readable"},
        "work_done": {"type": ["string", "null"], "description": "Short ENGLISH summary of the work described"},
        "parts": {"type": "array", "items": {
            "type": "object", "additionalProperties": False,
            "properties": {"label": {"type": "string"}, "ref": _S, "qty": {"type": "number"}},
            "required": ["label", "ref", "qty"]}},
        "signed_by_customer": {"type": "boolean"},
        "confidence": {"type": "number", "description": "0..1, how sure you are of the whole reading"},
    },
}
SCHEMA["required"] = list(SCHEMA["properties"])

INSTRUCTIONS = """You read photographed paper job sheets ("bon d'intervention") of Brévane, a French company that
repairs commercial refrigeration and kitchen equipment (branches: Paris / Île-de-France and Lyon). Sheets are in French,
often handwritten.

Copy what is written; never guess. Use null for anything that is absent or unreadable.
- customer_name: the customer's company name exactly as written (keep French spelling and accents).
- customer_ref: the customer number / code if one is written (e.g. "CLI-01234" or a short code), exactly as written.
- date: the visit date as YYYY-MM-DD (French dates are day/month/year).
- visit_type: depannage (breakdown repair), revisite (return visit after a first visit), preventive (maintenance visit),
  controle_etancheite (regulatory leak check), autre. null if the sheet does not say.
- arrival / departure: HH:MM in 24 h. minutes: the time on site if written, or departure minus arrival.
- parts: every part fitted or replaced, with its reference if written (e.g. "COMP-POL-100") and the quantity (1 if not written).
  Keep the label in French as written. Do not list consumables that are not written as parts.
- work_done: one or two short sentences in ENGLISH summarising the work described.
- signed_by_customer: true only if a customer signature (or a name/stamp in the customer signature box) is visible.
- confidence: 0 to 1. Lower it when handwriting is hard to read, the photo is blurred or cropped, or the image is not a job sheet."""


def _sniff(data: bytes) -> str | None:
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    return None


def _fix_deep(v):
    if isinstance(v, dict):
        return {k: _fix_deep(x) for k, x in v.items()}
    if isinstance(v, list):
        return [_fix_deep(x) for x in v]
    return _fix_text(v)


def _read_with(model: str, url: str) -> dict:
    from openai import OpenAI

    resp = OpenAI().responses.create(
        model=model,
        instructions=INSTRUCTIONS,
        input=[{"role": "user", "content": [
            {"type": "input_text", "text": "Read this job sheet and return the fields."},
            {"type": "input_image", "image_url": url, "detail": "high"},
        ]}],
        text={"format": {"type": "json_schema", "name": "job_sheet", "schema": SCHEMA, "strict": True}},
    )
    return _clean_extracted(_fix_deep(json.loads(resp.output_text)))


def _read_photo(data: bytes, ctype: str) -> tuple[dict, str]:
    """Fast model first (about half the time). If it is unsure or misses the basics, the big model reads it again."""
    url = f"data:{ctype};base64,{base64.b64encode(data).decode()}"
    if FAST_VISION_MODEL and FAST_VISION_MODEL != VISION_MODEL:
        try:
            ex = _read_with(FAST_VISION_MODEL, url)
            clear = ((ex.get("confidence") or 0) >= 0.85 and (ex.get("customer_ref") or ex.get("customer_name"))
                     and ex.get("date") and (ex.get("minutes") or (ex.get("arrival") and ex.get("departure"))))
            if clear:
                return ex, FAST_VISION_MODEL
        except Exception:
            pass
    return _read_with(VISION_MODEL, url), VISION_MODEL


def _hhmm(v) -> str | None:
    m = re.search(r"(\d{1,2})\s*[:hH.]\s*(\d{2})?", str(v or ""))
    if not m or int(m.group(1)) > 23 or int(m.group(2) or 0) > 59:
        return None
    return f"{int(m.group(1)):02d}:{int(m.group(2) or 0):02d}"


def _clean_extracted(x: dict) -> dict:
    def s(k):
        v = x.get(k)
        return v.strip() if isinstance(v, str) and v.strip() else None

    date = s("date")
    try:
        date = dt.date.fromisoformat(date[:10]).isoformat() if date else None
    except ValueError:
        date = None
    arr, dep = _hhmm(x.get("arrival")), _hhmm(x.get("departure"))
    minutes = x.get("minutes") if isinstance(x.get("minutes"), (int, float)) and x.get("minutes") > 0 else None
    if arr and dep:  # the two clock times are the stronger evidence
        a, d = (int(arr[:2]) * 60 + int(arr[3:])), (int(dep[:2]) * 60 + int(dep[3:]))
        if d > a:
            minutes = d - a
    parts = []
    for p in x.get("parts") or []:
        label = (p.get("label") or "").strip()
        ref = (p.get("ref") or "").strip() or None
        if not label and not ref:
            continue
        qty = p.get("qty") if isinstance(p.get("qty"), (int, float)) and p.get("qty") > 0 else 1
        parts.append({"label": label or ref, "ref": ref, "qty": int(qty) if float(qty).is_integer() else float(qty)})
    vt = x.get("visit_type") if x.get("visit_type") in VISIT_TYPES else None
    conf = x.get("confidence")
    conf = min(1.0, max(0.0, float(conf))) if isinstance(conf, (int, float)) else 0.0
    return {"customer_name": s("customer_name"), "customer_ref": s("customer_ref"), "site_address": s("site_address"),
            "city": s("city"), "date": date, "technician": s("technician"), "equipment": s("equipment"),
            "visit_type": vt, "arrival": arr, "departure": dep, "minutes": int(minutes) if minutes else None,
            "work_done": s("work_done"), "parts": parts, "signed_by_customer": bool(x.get("signed_by_customer")),
            "confidence": round(conf, 2)}


# ---------------------------------------------------------------- customer match
def _key(x) -> str:
    return re.sub(r"[^a-z0-9]", "", str(x or "").lower())


def _cand(r: dict) -> dict:
    return {"id": r["id"], "name": r["name"], "city": nn(r.get("city"))}


def _name_scores(store: Store, name: str | None, city: str | None) -> list[tuple[float, dict]]:
    qn = norm_text(name or "")
    if not qn:
        return []
    qt, qc = set(qn.split()), norm_text(city or "")
    out = []
    sm = difflib.SequenceMatcher(autojunk=False)
    sm.set_seq2(qn)
    for r in store.cust.values():
        nm = r.get("name_norm") or norm_text(r["name"])
        if not nm:
            continue
        nt = set(nm.split())
        overlap = len(qt & nt) / max(len(qt | nt), 1)
        if overlap == 0 and nm[:3] != qn[:3]:
            continue  # cheap pre-filter: nothing in common
        sm.set_seq1(nm)
        score = max(sm.ratio(), overlap)
        if qn in nm or nm in qn:
            score = max(score, 0.85)
        if qc and norm_text(r.get("city") or "") == qc:
            score += 0.1
        if r.get("active"):
            score += 0.01
        out.append((score, r))
    out.sort(key=lambda t: -t[0])
    return out


def _match(store: Store, ex: dict) -> dict:
    scored = _name_scores(store, ex.get("customer_name"), ex.get("city"))
    alts = [r for s, r in scored if s >= 0.5][:6]
    # 1. a customer number written on the sheet wins
    by_key = {_key(cid): r for cid, r in store.cust.items()}
    blob = " ".join(str(ex.get(k) or "") for k in ("customer_ref", "customer_name", "site_address"))
    refs = [ex.get("customer_ref") or ""] + re.findall(r"[A-Za-z]{1,5}[-\s]?\d{3,}|\b[A-Z0-9][A-Z0-9-]{3,}\b", blob)
    for ref in refs:
        r = by_key.get(_key(ref)) if _key(ref) else None
        if r:
            return _match_out(r, "customer number on the sheet", [a for a in alts if a["id"] != r["id"]])
    # 2. name (+ city)
    if scored and scored[0][0] >= 0.72:
        top_s, top = scored[0]
        second = scored[1][0] if len(scored) > 1 else 0.0
        city_ok = bool(ex.get("city")) and norm_text(top.get("city") or "") == norm_text(ex["city"])
        how = "name + city" if city_ok else "name"
        if top_s - second < 0.03:
            how += " (several customers look alike, check)"
        return _match_out(top, how, [a for a in alts if a["id"] != top["id"]])
    return {"customer_id": None, "customer_name": None, "branch": None, "how": "no match",
            "candidates": [_cand(a) for a in alts[:5]]}


def _match_out(r: dict, how: str, alts: list[dict]) -> dict:
    return {"customer_id": r["id"], "customer_name": r["name"], "branch": r["branch"], "how": how,
            "candidates": [_cand(a) for a in alts[:5]]}


# ---------------------------------------------------------------- parts catalogue
_CATALOGUE: dict | None = None


def _catalogue() -> dict:
    global _CATALOGUE
    if _CATALOGUE is None:
        df = read_csv(SRC_PARTS)
        rows = []
        for r in df.to_dict(orient="records"):
            try:
                price = float(str(r["prix_vente_ht"]).replace(",", "."))
            except ValueError:
                continue
            rows.append({"ref": r["ref"], "label": r["libelle"], "price": price, "norm": norm_text(r["libelle"])})
        _CATALOGUE = {"by_ref": {_key(r["ref"]): r for r in rows}, "rows": rows}
    return _CATALOGUE


def _find_part(p: dict) -> tuple[dict | None, str | None]:
    """-> (catalogue row, how) ; how is None for an exact reference match."""
    cat = _catalogue()
    for cand in (p.get("ref"), p.get("label")):
        if cand and _key(cand) in cat["by_ref"]:
            return cat["by_ref"][_key(cand)], None
    for tok in re.findall(r"[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+", f"{p.get('ref') or ''} {p.get('label') or ''}"):
        if _key(tok) in cat["by_ref"]:
            return cat["by_ref"][_key(tok)], None
    qn = norm_text(p.get("label") or "")
    if not qn:
        return None, None
    best, best_s, second = None, 0.0, 0.0
    sm = difflib.SequenceMatcher(autojunk=False)
    sm.set_seq2(qn)
    for r in cat["rows"]:
        sm.set_seq1(r["norm"])
        s = sm.ratio()
        if s > best_s:
            best, best_s, second = r, s, best_s
        elif s > second:
            second = s
    if best and best_s >= 0.9 and best_s - second >= 0.02:
        return best, "matched on the label"
    return None, None


# ---------------------------------------------------------------- pricing
def _money(x: float) -> float:
    return round(float(x) + 1e-9, 2)


def _line(label, qty, unit, unit_price, covered, note=None) -> dict:
    amount = _money(qty * unit_price)
    return {"label": label, "qty": qty, "unit": unit, "unit_price": _money(unit_price), "amount": amount,
            "covered": bool(covered), "billed": 0.0 if covered else amount, "note": note}


def _price(ex: dict, branch: str, contract: dict | None, warnings: list[str]) -> dict:
    """Rate card + contract conditions (2026 editions). Returns the invoice dict (number not yet assigned)."""
    rate = RATE[branch]
    tier = contract["tier"] if contract else None
    vt = ex.get("visit_type") or "depannage"
    place = "Lyon" if branch == "lyon" else "Île-de-France"
    cover = {"travel": False, "labour": False, "parts": False}
    if tier == "Premium":
        cover = {"travel": True, "labour": True, "parts": True}
        rule = "Premium contract. Travel, labour and parts are all covered, nothing is billed."
    elif tier == "Confort":
        cover = {"travel": True, "labour": True, "parts": False}
        rule = "Confort contract. Travel and labour are covered, only parts are billed."
    elif tier == "Essentiel":
        cover = {"travel": True, "labour": False, "parts": False}
        rule = "Essentiel contract. Travel is covered, labour and parts are billed."
    elif tier:
        rule = f"Contract plan \"{tier}\" is not in the 2026 conditions. Priced at the rate card, check it."
        warnings.append(f"Unknown contract plan \"{tier}\": nothing was treated as covered")
    else:
        rule = "No contract active on the visit date. Travel, labour and parts are billed at the 2026 rate card."

    lines = []
    minutes = ex.get("minutes")
    hours = max(1.0, -(-minutes // 30) / 2) if minutes else 1.0
    labour_amount = _labour_cost(minutes, rate["labour"])
    labour_note = (f"{minutes} min on site, billed per half-hour started, 1 h minimum" if minutes
                   else "Time on site not readable, 1 h minimum applied")
    if not minutes:
        warnings.append("Time on site could not be read, labour priced at the 1 h minimum, check it")

    if vt in ("preventive", "controle_etancheite") and tier in ("Premium", "Confort", "Essentiel"):
        # Preventive visits and the regulatory leak check are included in every plan.
        what = "Preventive visit" if vt == "preventive" else "Regulatory leak check"
        if vt == "controle_etancheite":
            lines.append(_line("Regulatory leak check (flat fee)", 1, "flat", rate["leak"], True, f"Included in the {tier} plan"))
        else:
            lines.append(_line(f"Travel (flat fee, {place})", 1, "flat", rate["travel"], True, f"Preventive visit included in the {tier} plan"))
            lines.append(_line("Labour", hours, "h", rate["labour"], True, f"Preventive visit included in the {tier} plan"))
        rule = (f"{what} is included in the {tier} plan, the visit itself is not billed"
                + (", parts are covered too." if cover["parts"] else ", parts are billed."))
        if vt == "preventive":
            n = 1 if tier == "Essentiel" else 2
            warnings.append(f"{tier} includes {n} preventive visit{'s' if n > 1 else ''} a year, check this one is within the allowance")
    elif vt == "controle_etancheite":
        lines.append(_line("Regulatory leak check (flat fee)", 1, "flat", rate["leak"], False, f"Rate card flat fee, {place}"))
        rule = "No contract active on the visit date. The regulatory leak check is billed at its flat fee, plus parts."
    elif vt == "revisite":
        # Return visits: travel never billed again; labour billed only to customers without a contract.
        lines.append(_line(f"Travel (flat fee, {place})", 1, "flat", rate["travel"], True, "Return visit, travel is never billed again"))
        lines.append(_line("Labour", hours, "h", rate["labour"], bool(tier),
                           ("Return visit, labour is not billed to contract customers" if tier else labour_note)))
        rule = ("Return visit. Travel is never billed again, labour is not billed to contract customers, "
                + ("parts are covered by Premium." if cover["parts"] else "parts are billed.") if tier else
                "Return visit without a contract. Travel is not billed again, labour and parts are billed.")
    else:
        lines.append(_line(f"Travel (flat fee, {place})", 1, "flat", rate["travel"], cover["travel"],
                           f"Included in the {tier} plan" if cover["travel"] else None))
        lines.append(_line("Labour", hours, "h", rate["labour"], cover["labour"],
                           (f"Included in the {tier} plan; " if cover["labour"] else "") + labour_note))
    # keep the labour amount exactly as the shared rule computes it
    for ln in lines:
        if ln["label"] == "Labour":
            ln["amount"] = _money(labour_amount)
            ln["billed"] = 0.0 if ln["covered"] else ln["amount"]

    for p in ex.get("parts") or []:
        row, how = _find_part(p)
        qty = p.get("qty") or 1
        if row is None:
            lines.append(_line(f"Part {p['label']}" + (f" ({p['ref']})" if p.get("ref") else ""), qty, "pc", 0.0, False,
                               "Not found in the parts catalogue"))
            warnings.append(f"Part '{p['label']}' not found in the catalogue, priced at €0, check it")
            continue
        note = "Catalogue selling price" + (f"; {how}, check the reference" if how else "")
        if cover["parts"]:
            note = "Parts included in the Premium plan"
        lines.append(_line(f"Part {row['label']} ({row['ref']})", qty, "pc", row["price"], cover["parts"], note))
        if how:
            warnings.append(f"Part '{p['label']}' had no readable reference, matched to {row['ref']} by its label, check it")

    total_ht = _money(sum(l["billed"] for l in lines))
    vat = _money(total_ht * VAT_RATE)
    return {"number": None, "branch": branch, "lines": lines, "total_ht": total_ht, "vat": vat,
            "total_ttc": _money(total_ht + vat),
            "covered_ht": _money(sum(l["amount"] for l in lines if l["covered"])), "rule_summary": rule}


# ---------------------------------------------------------------- the register
class JobSheets:
    def __init__(self):
        self.lock = threading.Lock()
        self.reset()

    def reset(self):
        with getattr(self, "lock", threading.Lock()):
            self.sheets: dict[int, dict] = {}
            self.photos: dict[int, tuple[bytes, str]] = {}
            self.next_id = 1
            self.counters = {"paris": 0, "lyon": 0}

    # -- helpers
    def _get(self, sid: int) -> dict:
        s = self.sheets.get(sid)
        if s is None:
            raise SheetError(404, f"Unknown job sheet {sid}")
        return s

    def _settle(self, store: Store, s: dict, match: dict):
        """Given the reading and a customer match: contract, invoice, warnings, status."""
        ex = s["extracted"]
        warnings: list[str] = []
        s["match"], s["contract"], s["invoice"], s["status"], s["detail"] = match, None, None, "draft", None
        if not ex["signed_by_customer"]:
            warnings.append("No customer signature")
        if ex["confidence"] < LOW_CONFIDENCE:
            warnings.append(f"Low reading confidence ({round(ex['confidence'] * 100)}%), check every field against the photo")
        cid = match["customer_id"]
        if not cid:
            s["detail"] = ("No customer could be matched from the sheet. Pick the customer to price it."
                           if (ex["customer_name"] or ex["customer_ref"]) else
                           "No customer name or number could be read on the photo. Pick the customer to price it.")
            warnings.append("No customer matched, no invoice drafted")
        else:
            day = None
            if ex["date"]:
                day = dt.date.fromisoformat(ex["date"])
            else:
                warnings.append("Visit date could not be read, no contract was applied, check it")
            k = INSIGHTS.active_contract(cid, day) if INSIGHTS.ready else None
            if not INSIGHTS.ready:
                warnings.append("Contracts are still loading, no contract was applied, re-match the customer in a moment")
            s["contract"] = {"id": str(k["id"]), "tier": k["tier"]} if k else None
            if ex["visit_type"] is None:
                warnings.append("Visit type not written on the sheet, priced as a breakdown repair")
            if "check" in match["how"]:
                warnings.append("Customer match is uncertain, confirm the customer")
            if match["branch"] in RATE:
                s["invoice"] = _price(ex, match["branch"], s["contract"], warnings)
                if k:
                    warnings.append("Contract cover applies only to equipment attached to the contract, confirm the machine on the sheet is one of them")
            else:
                s["detail"] = "The customer's branch is unknown, cannot choose a rate card."
        s["warnings"] = warnings

    # -- API
    def create(self, store: Store, data: bytes, ctype: str | None, filename: str | None = None) -> dict:
        kind = _sniff(data)
        if kind is None:
            if (ctype or "").startswith("image/"):
                raise SheetError(422, "This image format is not supported. Send a JPEG or PNG photo.")
            raise SheetError(422, "The file is not an image. Send a JPEG or PNG photo of the job sheet.")
        if len(data) > MAX_BYTES:
            raise SheetError(422, "Photo is over 12 MB. Send a smaller one.")
        s = {"id": 0, "at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "status": "error",
             "detail": None, "photo_url": "", "model": VISION_MODEL, "extracted": None,
             "match": {"customer_id": None, "customer_name": None, "branch": None, "how": "no match", "candidates": []},
             "contract": None, "invoice": None, "warnings": [], "approved_at": None}
        if not os.getenv("OPENAI_API_KEY"):
            s["detail"] = "OPENAI_API_KEY is not set. The photo was stored but not read."
        else:
            try:
                s["extracted"], s["model"] = _read_photo(data, kind)
            except Exception as e:  # honest failure, no invented reading
                s["detail"] = f"Reading the photo failed ({type(e).__name__}). {e}. The photo was stored, nothing was priced."
        if s["extracted"] is not None:
            ex = s["extracted"]
            if not any(ex[k] for k in ("customer_name", "customer_ref", "date", "work_done", "parts", "equipment")):
                s["match"] = _match(store, ex)
                s["detail"] = "Nothing readable was found on the photo. Is it a job sheet? Retake the photo."
                s["warnings"] = ["Nothing could be read from the photo"]
            else:
                self._settle(store, s, _match(store, ex))
        with self.lock:
            s["id"] = self.next_id
            self.next_id += 1
            s["photo_url"] = f"/api/jobsheets/{s['id']}/photo"
            self.sheets[s["id"]] = s
            self.photos[s["id"]] = (data, kind)
            for old in sorted(self.sheets)[:-MAX_SHEETS]:
                self.sheets.pop(old, None)
                self.photos.pop(old, None)
        return s

    def list(self) -> list[dict]:
        with self.lock:
            return [self.sheets[i] for i in sorted(self.sheets, reverse=True)]

    def get(self, sid: int) -> dict:
        with self.lock:
            return self._get(sid)

    def photo(self, sid: int) -> tuple[bytes, str]:
        with self.lock:
            self._get(sid)
            return self.photos[sid]

    def approve(self, sid: int) -> dict:
        with self.lock:
            s = self._get(sid)
            if s["status"] != "draft":
                raise SheetError(409, f"Only a draft can be approved (this sheet is {s['status']}).")
            if not s["invoice"]:
                raise SheetError(409, "There is no draft invoice yet. Pick the customer first.")
            branch = s["invoice"]["branch"]
            self.counters[branch] += 1
            year = (s["extracted"] or {}).get("date", "")[:4] if (s["extracted"] or {}).get("date") else str(dt.date.today().year)
            s["invoice"]["number"] = f"BR-{'L' if branch == 'lyon' else 'P'}-{year}-{self.counters[branch]:04d}"
            s["status"] = "approved"
            s["approved_at"] = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            return s

    def reject(self, sid: int) -> dict:
        with self.lock:
            s = self._get(sid)
            if s["status"] != "draft":
                raise SheetError(409, f"Only a draft can be rejected (this sheet is {s['status']}).")
            s["status"] = "rejected"
            return s

    def set_customer(self, store: Store, sid: int, customer_id: str) -> dict:
        with self.lock:
            s = self._get(sid)
            if s["extracted"] is None or s["status"] not in ("draft", "error"):
                raise SheetError(409, "The customer can only be changed on a draft whose photo was read."
                                 if s["status"] in ("draft", "error") else
                                 f"The customer can no longer be changed (this sheet is {s['status']}).")
            cid = (customer_id or "").strip()
            r = store.cust.get(cid) or next((v for k, v in store.cust.items() if k.lower() == cid.lower()), None)
            if r is None:
                raise SheetError(404, f"Unknown customer {customer_id}")
            old = s["match"]
            alts = [c for c in ([{"id": old["customer_id"], "name": old["customer_name"],
                                  "city": nn(store.cust.get(old["customer_id"], {}).get("city"))}] if old.get("customer_id") else [])
                    + old.get("candidates", []) if c["id"] != r["id"]]
            self._settle(store, s, {"customer_id": r["id"], "customer_name": r["name"], "branch": r["branch"],
                                    "how": "chosen by the office", "candidates": alts[:5]})
            return s


SHEETS = JobSheets()


def reset():
    SHEETS.reset()
