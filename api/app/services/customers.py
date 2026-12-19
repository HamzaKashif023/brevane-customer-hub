"""Customer search + customer 360 assembly (Paris Sellsy + Lyon EBP merged)."""
from __future__ import annotations

from app.services.data import Store, digits, nn, norm_text
from app.services.timeline import job_item


def _open_jobs_count(store: Store, cid: str) -> int:
    return len(store.jobs_by_client.get(cid, []))


def search(store: Store, q: str, limit: int = 20) -> dict:
    c = store.customers
    qn = norm_text(q)
    qd = digits(q)
    if not qn and not qd:
        return {"results": [], "total": 0}
    mask = None
    if qn:
        mask = c["search_blob"].str.contains(qn, regex=False)
    # SIRET / phone: compare digits only, so "527 470 735 09369" or "06 39 98 24 95" both work.
    if len(qd) >= 4 and len(qd) >= len(q.replace(" ", "")) - 2:
        dm = c["digits_blob"].str.contains(qd, regex=False)
        mask = dm if mask is None else (mask | dm)
    hits = c[mask]
    if hits.empty:
        return {"results": [], "total": 0}
    # rank: exact id > name starts with query > name contains > other field matches; active first
    qlow = q.strip().lower()
    score = (
        (hits["id"].str.lower() == qlow).astype(int) * 100
        + hits["name_norm"].str.startswith(qn if qn else "\0").astype(int) * 10
        + hits["name_norm"].str.contains(qn if qn else "\0", regex=False).astype(int) * 5
        + hits["active"].astype(int)
    )
    hits = hits.assign(_score=score).sort_values(["_score", "name"], ascending=[False, True])
    results = [{
        "id": r["id"], "name": r["name"], "branch": r["branch"], "city": r["city"], "postal_code": r["postal_code"],
        "segment": nn(r["segment"]), "active": bool(r["active"]), "open_jobs": _open_jobs_count(store, r["id"]),
    } for r in hits.head(max(1, min(limit, 200))).to_dict(orient="records")]
    return {"results": results, "total": int(len(hits))}


def _clean(rec: dict, keys: list[str]) -> dict:
    out = {}
    for k in keys:
        v = rec.get(k)
        if hasattr(v, "item"):  # numpy scalar -> python
            v = v.item()
        out[k] = nn(v)
    return out


def detail(store: Store, cid: str) -> dict | None:
    r = store.cust.get(cid)
    if r is None:
        return None
    customer = _clean(r, ["id", "name", "branch", "group", "segment", "address", "postal_code", "city", "siret",
                          "contact", "phone", "email", "created", "credit_limit", "source"])
    customer["active"] = bool(r["active"])

    contracts = [_clean(k, ["id", "tier", "status", "start", "end", "annual_price_ht", "machines", "renewal", "source"])
                 for k in sorted(store.contracts_by.get(cid, []), key=lambda k: k["start"], reverse=True)]
    for k in contracts:
        if k["machines"] is not None:
            k["machines"] = int(k["machines"])

    open_jobs = []
    for j in sorted(store.jobs_by_client.get(cid, []), key=lambda j: (j["date_prevue"], j["creneau_prevu"])):
        it = job_item(store, j)
        open_jobs.append({k: it[k] for k in ("id", "date", "slot", "type", "priority", "status", "status_label_fr",
                                             "equipment_id", "technician", "part_expected")} | {"source": store.jobs_src})

    inv_all = store.invoices_by.get(cid, [])
    unpaid = [i for i in inv_all if i["status"] != "payée"]
    invoices = {
        "unpaid_count": len(unpaid),
        "unpaid_total_ttc": round(float(sum(i["total_ttc"] or 0 for i in unpaid)), 2),
        "overdue_count": sum(1 for i in inv_all if i["status"] == "en retard"),
        "items": [_clean(i, ["id", "date", "nature", "total_ht", "total_ttc", "due", "paid_on", "reminders", "status", "source"])
                  for i in inv_all[:20]],
    }

    calls = []
    for a in store.calls_by.get(cid, [])[:10]:
        item = _clean(a, ["datetime", "queue", "wait_s", "duration_s", "agent", "reason", "note", "source"])
        item["answered"] = bool(a["answered"])
        if item["agent"]:
            name = store.staff_name(item["agent"])
            item["agent"] = f"{name} ({item['agent']})" if name else item["agent"]
        for k in ("wait_s", "duration_s"):
            if item[k] is not None:
                item[k] = int(item[k])
        calls.append(item)

    return {
        "customer": customer,
        "related_ids": store.related.get(cid, []),
        "contracts": contracts,
        "open_jobs": open_jobs,
        "invoices": invoices,
        "calls": calls,
        "emails": store.emails_by.get(cid, [])[:10],
    }
