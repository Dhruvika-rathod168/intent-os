# intent-os
Intent-native web app: state a goal like "find why this payment failed" and the platform builds a permission-checked workflow, drives the real UI state, verifies each step, recovers from failures, and logs an auditable trail.

## Problem statement

Business applications often make users translate a goal into a sequence of pages, filters, records, and actions. WebIntentOS lets users express the outcome they want, then constructs and runs the shortest valid workflow against real application state, while enforcing role permissions and recording each decision.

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
