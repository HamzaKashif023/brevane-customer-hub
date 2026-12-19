# Hackathon starter

| Part | Where | Runs on |
|---|---|---|
| Web (React + Vite + TS + Tailwind v4 + shadcn/ui) | `web/` | http://localhost:5173 |
| API (FastAPI + uvicorn, Python 3.13 venv) | `api/` | http://localhost:8000 (docs at /docs) |

## Start (two terminals)
```powershell
.\start-api.ps1     # or: cd api; .\.venv\Scripts\python -m uvicorn app.main:app --reload --port 8000
.\start-web.ps1     # or: cd web; npm run dev
```
The web app calls `/api/...`; Vite proxies that to port 8000, so no CORS setup is needed.

## Keys
Fill in `api/.env` (template: `api/.env.example`). Blank keys give **labelled mock replies**, so the demo still runs.

## Layout (keep it split)
- **Interface:** `web/src/App.tsx`, `web/src/components/ui/*` (shadcn; add more with `npx shadcn@latest add <name>`)
- **Logic/integrations:** `web/src/lib/api.ts` (all fetch calls), `api/app/main.py` (routes), `api/app/ai.py` (Claude/OpenAI)
- **Demo data (SAMPLE, made up):** `web/src/data/sample.ts`, `api/app/data/sample.csv`

## Rules for the day
- One must-work demo path; protect it before adding extras.
- Every risky call has a fallback (`ai.py` returns a labelled mock on missing key or error).
- Label mock/sample data in the UI. No login/sign-up screens.

## Adding packages
- Python: `api\.venv\Scripts\python -m pip install <pkg>` then `pip freeze > requirements.txt`
- JS: `cd web; npm install <pkg>`
