# intent-os
Intent-native web app: state a goal like "find why this payment failed" and the platform builds a permission-checked workflow, drives the real UI state, verifies each step, recovers from failures, and logs an auditable trail.

## Problem statement

Business applications often make users translate a goal into a sequence of pages, filters, records, and actions. WebIntentOS lets users express the outcome they want, then constructs and runs the shortest valid workflow against real application state, while enforcing role permissions and recording each decision.

## Live demo

- **App:** [intent-os-mu.vercel.app](https://intent-os-mu.vercel.app)
- **API docs:** [intent-os-7ctb.onrender.com/docs](https://intent-os-7ctb.onrender.com/docs)
- **API health:** [intent-os-7ctb.onrender.com/health](https://intent-os-7ctb.onrender.com/health)

## Demo preview

_GIF or screenshot placeholder: add a short capture of an intent running through the application._

## Features

- Natural-language intent parsing with an LLM and a selectable rule-based fallback.
- One shared Action Registry for workflow actions and their permission metadata.
- Permission-checked plans, live execution, state verification, recovery, and audited history.
- Real navigation, transaction filters, opened payment records, product comparisons, and reports.
- Viewer, analyst, and admin roles, plus a collapsible Demo Mode panel for failure simulation and reseeding.
- Keyboard-accessible intent bar (`Ctrl+K`) and responsive application pages.

## Architecture

```mermaid
flowchart LR
    I[Intent] --> P[Parse]
    P --> PL[Plan]
    PL --> PC[Permission check]
    PC --> E[Execute]
    E --> V[Verify]
    V --> R[Recover]
    R --> A[Audit]
```

## Tech stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, Zustand, React Router.
- **Backend:** FastAPI, SQLAlchemy, SQLite, JWT authentication.
- **Intent parsing:** LLM tool-calling with a registry-validated rule-based fallback.
- **Testing:** Vitest, React Testing Library, pytest, and Playwright.

## Setup on Windows

### Prerequisites

- Python 3.10 or newer
- Node.js 18 or newer and npm

### Configure environment

From the repository root, copy the example environment file and edit `.env`:

```powershell
Copy-Item .env.example .env
```

Set the backend and frontend values:

```dotenv
LLM_API_KEY=your-llm-api-key-here
LLM_MODEL=gemini-2.0-flash
LLM_MODE=llm
JWT_SECRET=replace-with-a-long-random-secret
DATABASE_URL=sqlite:///./intent_os.db
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
DEMO_MODE=true
VITE_API_URL=http://localhost:8000
```

`LLM_API_KEY` is optional when using the fallback parser. To force the backend to use fallback parsing for all requests, set `LLM_MODE=fallback`. `POST /demo/reset` is available only when `DEMO_MODE=true`, and only to an admin.

### Create the virtual environment, install backend dependencies, and seed data

In PowerShell:

```powershell
cd backend
py -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m pip install pytest
python -m app.seed
```

### Install frontend dependencies

In a second PowerShell terminal from the repository root:

```powershell
cd frontend
npm install
```

### Run both servers

Start the backend in a PowerShell terminal:

```powershell
cd backend
.\venv\Scripts\Activate.ps1
python -m uvicorn app.main:app --reload --port 8000
```

Start the frontend in another PowerShell terminal:

```powershell
cd frontend
npm run dev
```

Open `http://localhost:5173`, sign in with a demo account below, and open the intent bar with `Ctrl+K`. Use the bottom-left **Demo Mode** button to switch roles, test recoverable failures, adjust step delay, or reset the seeded data.

## Deploy to Render and Vercel

The backend is a FastAPI web service and the frontend is a static Vite site. Deploy them as separate services.

### Deploy the backend to Render

Create a **Web Service** from the GitHub repository with these settings:

- **Root Directory:** `backend`
- **Build Command:** `pip install -r requirements.txt`
- **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT`

Add these environment variables to the Render service:

| Key | Value |
| --- | --- |
| `JWT_SECRET` | A unique, long random secret |
| `CORS_ORIGINS` | Your exact Vercel site origin, for example `https://your-app.vercel.app` (no trailing slash) |
| `DEMO_MODE` | `true` for a public demo; set to `false` otherwise |
| `LLM_MODE` | `fallback`, or `llm` if you also configure `LLM_API_KEY` and `LLM_MODEL` |

For persistent SQLite data, attach a persistent disk mounted at `/var/data` and set `DATABASE_URL` to `sqlite:////var/data/intent_os.db`. Without persistent storage, SQLite data may be lost when the service restarts or redeploys.

### Deploy the frontend to Vercel

Import the same GitHub repository as a Vercel project and set:

- **Root Directory:** `frontend`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`

Add this environment variable in Vercel:

| Key | Value |
| --- | --- |
| `VITE_API_URL` | The Render backend URL, for example `https://your-api.onrender.com` (no trailing slash) |

After deploying, ensure the backend's `CORS_ORIGINS` matches the Vercel origin exactly, then redeploy the backend if you changed it. Check `https://your-api.onrender.com/health` for `{"status":"ok"}`.

### Seed demo data

The backend creates database tables on startup but does not automatically add demo users. To add the demo accounts, run `python -m app.seed` once from the backend service's shell.

**Seeding drops and recreates all tables, deleting existing data.** If the Render plan does not provide a shell, a disposable demo can use this Start Command instead:

```bash
python -m app.seed && uvicorn app.main:app --host 0.0.0.0 --port $PORT
```

This seeds the database on every service start and resets all data each time. Do not use this workaround if you need data to persist or for a production deployment. With a persistent disk, you can use the seed-prefixed command for the initial deployment, then restore the normal Start Command above and redeploy.

The seeded demo accounts all use `demo123`. Do not expose these accounts in a production deployment. Set `DEMO_MODE=false` outside of a demo deployment.

## Demo logins

All demo accounts use password `demo123`.

| Role | Email |
| --- | --- |
| Viewer | `viewer@webintentos.dev` |
| Analyst | `analyst@webintentos.dev` |
| Admin | `admin@webintentos.dev` |

## Run tests

From `backend/` with its virtual environment active:

```powershell
python -m pytest
```

From `frontend/`:

```powershell
npm test
npm run build
npm run test:e2e
```
