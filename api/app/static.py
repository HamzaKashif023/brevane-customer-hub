"""Serve the built React app from FastAPI in production (one URL for judges).

In dev, Vite serves the UI on :5173 and proxies /api, so this is a no-op when
WEB_DIST_DIR is unset or missing.
"""
import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles


def mount_frontend(app: FastAPI) -> None:
    dist = Path(os.getenv("WEB_DIST_DIR", "")).resolve() if os.getenv("WEB_DIST_DIR") else None
    if not dist or not (dist / "index.html").exists():
        return
    app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        candidate = dist / full_path
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(dist / "index.html")  # client-side views
