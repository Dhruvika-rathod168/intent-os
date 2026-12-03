# intent-os
Intent-native web app: state a goal like "find why this payment failed" and the platform builds a permission-checked workflow, drives the real UI state, verifies each step, recovers from failures, and logs an auditable trail.

## Run Instructions

### Prerequisites
- Python 3.10+ (with virtual environment at `backend/venv`)
- Node.js 18+ and npm

### 1. Environment Setup
Copy `.env.example` to `.env` in the repository root and set `LLM_API_KEY` and `JWT_SECRET`:
```powershell
Copy-Item .env.example .env
```

### 2. Backend (FastAPI + SQLite)
Install dependencies into `backend/venv` (if not already installed) and start the API server:
```powershell
cd backend
.\venv\Scripts\python.exe -m pip install -r requirements.txt
.\venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```
Verify the health endpoint:
```powershell
Invoke-RestMethod http://127.0.0.1:8000/health
```
Expected response: `{"status": "ok"}`.

Intent plans are created with authenticated `POST /intent/parse`, providing an
`utterance`, `currentAppState`, and `userRole`. Set `LLM_API_KEY` (and optionally
`LLM_MODEL`) in `.env` to use Gemini; parsing falls back to local rules when the
LLM is unavailable or returns an invalid plan. Authenticated `POST /intent/plan`
accepts parsed steps and current app state, then resolves prerequisites,
redundancies, and role permissions without executing actions.

### 3. Frontend (React + Vite + Tailwind)
In a second terminal, install dependencies and start the Vite dev server:
```powershell
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173` in your browser.

After signing in, open the intent bar with `Ctrl+K` (`Cmd+K` on macOS), enter
a goal, and review the permission-checked workflow before running it. Blocked
plans offer a safe-prefix run; completed workflows link to their filtered audit
history.

Run the frontend tests and production build from `frontend/`:
```powershell
npm test
npm run build
```

