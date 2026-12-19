"""Send a step notification through the n8n webhook. The recipient is ALWAYS the demo inbox."""
from __future__ import annotations

import os

import httpx

DEFAULT_DEMO_INBOX = "archaicgreece023@gmail.com"


class NotifyError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status = status
        self.detail = detail


def demo_inbox() -> str:
    return (os.getenv("DEMO_INBOX") or "").strip() or DEFAULT_DEMO_INBOX


def webhook_url() -> str:
    return (os.getenv("N8N_WEBHOOK_URL") or "").strip()


def n8n_configured() -> bool:
    return bool(webhook_url())


def send(job_id: str, step: dict, customer_name: str) -> dict:
    url = webhook_url()
    if not url:
        raise NotifyError(502, "N8N_WEBHOOK_URL n'est pas configuré : aucun e-mail ni SMS n'a été envoyé.")
    to = demo_inbox()  # forced server-side; dataset addresses are never used
    msg = step["message"]
    payload = {
        "job_id": job_id, "step": step["key"], "step_label": step["label_fr"], "customer_name": customer_name,
        "to": to, "subject": msg["subject"], "email_body": msg["email_body"], "sms": msg["sms"],
    }
    headers = {"X-Brevane-Secret": os.getenv("N8N_WEBHOOK_SECRET", "")}
    try:
        r = httpx.post(url, json=payload, headers=headers, timeout=30.0)
    except httpx.HTTPError as e:
        raise NotifyError(502, f"Appel n8n échoué ({type(e).__name__}): {e}") from e
    if not (200 <= r.status_code < 300):
        raise NotifyError(502, f"n8n a répondu HTTP {r.status_code}: {r.text[:300]}")
    try:
        data = r.json()
    except ValueError:
        raise NotifyError(502, f"Réponse n8n non JSON: {r.text[:300]}")
    if isinstance(data, list) and data:  # n8n sometimes wraps the response in a list
        data = data[0]
    if not isinstance(data, dict) or data.get("ok") is not True:
        raise NotifyError(502, f"n8n n'a pas confirmé l'envoi (ok != true): {str(data)[:300]}")
    email = data.get("email") or {}
    if email.get("sent") is not True:
        raise NotifyError(502, f"n8n n'a pas confirmé l'envoi de l'e-mail: {str(data)[:300]}")
    sms = data.get("sms") or {}
    sms_mock = bool(sms.get("mock", True))
    return {
        "ok": True,
        "email": {"sent": True, "to": email.get("to") or to, "gmail_message_id": email.get("gmail_message_id")},
        "sms": {"mock": sms_mock, "text": sms.get("text") or msg["sms"],
                "note": "SMS simulé — aucun SMS réel envoyé" if sms_mock else None},
        "n8n_execution": data.get("execution_id"),
    }
