"""FastAPI entry point: HTTP routes only. Integrations live in ai.py, demo data in data/."""
import os
from pathlib import Path
from typing import Literal

from dotenv import load_dotenv

# Load api/.env, then drop blank keys so SDKs don't treat "" as a real credential.
load_dotenv(Path(__file__).resolve().parent.parent / ".env")
for _k in ("ANTHROPIC_API_KEY", "OPENAI_API_KEY"):
    if not os.environ.get(_k, "").strip():
        os.environ.pop(_k, None)

import pandas as pd  # noqa: E402
from fastapi import FastAPI  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from pydantic import BaseModel  # noqa: E402

from app import ai  # noqa: E402

DATA_DIR = Path(__file__).resolve().parent / "data"

app = FastAPI(title="Hackathon API")
app.add_middleware(  # the Vite proxy makes this unnecessary in dev; kept for direct calls
    CORSMiddleware, allow_origins=["http://localhost:5173"], allow_methods=["*"], allow_headers=["*"]
)


class ChatIn(BaseModel):
    prompt: str
    provider: Literal["anthropic", "openai"] = "openai"
    system: str | None = None


@app.get("/api/health")
def health():
    return {"status": "ok", "anthropic_key": ai.has_anthropic(), "openai_key": ai.has_openai()}


@app.post("/api/ai/chat")
def chat(body: ChatIn):
    fn = ai.ask_claude if body.provider == "anthropic" else ai.ask_openai
    return fn(body.prompt, body.system)


@app.get("/api/sample")
def sample():
    """SAMPLE DATA (made up) loaded with pandas - swap in the real dataset later."""
    df = pd.read_csv(DATA_DIR / "sample.csv")
    return {"sample": True, "rows": df.to_dict(orient="records"), "summary": df.describe().to_dict()}
