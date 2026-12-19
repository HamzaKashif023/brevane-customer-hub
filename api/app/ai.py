"""AI integrations. Routes call these functions; nothing else talks to a provider SDK.

Fallback plan: if a key is missing or a call fails, return a clearly labelled MOCK
reply so the demo path never dead-ends on stage.
"""
import os

ANTHROPIC_MODEL = os.getenv("ANTHROPIC_MODEL") or "claude-opus-5-5"
OPENAI_MODEL = os.getenv("OPENAI_MODEL") or "gpt-6.3-astra"


def has_anthropic() -> bool:
    return bool(os.getenv("ANTHROPIC_API_KEY"))


def has_openai() -> bool:
    return bool(os.getenv("OPENAI_API_KEY"))


def mock_reply(prompt: str, provider: str, error: str | None = None) -> dict:
    return {
        "text": f"[MOCK {provider} reply - no live API call was made]\nYou asked: {prompt[:200]}",
        "provider": provider,
        "mock": True,
        "error": error,
    }


def ask_claude(prompt: str, system: str | None = None) -> dict:
    if not has_anthropic():
        return mock_reply(prompt, "anthropic", "ANTHROPIC_API_KEY not set")
    try:
        import anthropic

        client = anthropic.Anthropic()  # reads ANTHROPIC_API_KEY from env
        resp = client.beta.messages.create(
            model=ANTHROPIC_MODEL,
            max_tokens=16000,
            system=system or "You are a helpful assistant. Be concise.",
            output_config={"effort": "medium"},
            # If a request is declined by a safety classifier, the API retries on a fallback model.
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            messages=[{"role": "user", "content": prompt}],
        )
        if resp.stop_reason == "refusal":
            return mock_reply(prompt, "anthropic", "request was declined (refusal)")
        text = "".join(b.text for b in resp.content if b.type == "text")
        return {"text": text, "provider": f"anthropic:{resp.model}", "mock": False, "error": None}
    except Exception as e:  # keep the demo alive; surface the error in the UI
        return mock_reply(prompt, "anthropic", f"{type(e).__name__}: {e}")


def ask_openai(prompt: str, system: str | None = None) -> dict:
    if not has_openai():
        return mock_reply(prompt, "openai", "OPENAI_API_KEY not set")
    try:
        from openai import OpenAI

        client = OpenAI()  # reads OPENAI_API_KEY from env
        resp = client.responses.create(
            model=OPENAI_MODEL,
            instructions=system or "You are a helpful assistant. Be concise.",
            input=prompt,
        )
        return {"text": resp.output_text, "provider": f"openai:{OPENAI_MODEL}", "mock": False, "error": None}
    except Exception as e:
        return mock_reply(prompt, "openai", f"{type(e).__name__}: {e}")
