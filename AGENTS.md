You are helping me build "WebIntentOS", a hackathon project: an intent-native web app where the user states a goal (e.g. "Find why this payment failed") and the platform builds and executes the shortest valid workflow by manipulating REAL application state (navigation, filters, selections, opened records), not by chatting.

Required capabilities: understand intent; convert it into executable app actions; validate permissions; construct a workflow; execute permitted actions; detect failures; recover or ask for clarification; keep an auditable action trail.

Stack: React + Vite + Zustand + React Router (frontend), FastAPI + SQLite + SQLAlchemy (backend), JWT auth, LLM tool-calling for intent parsing with a rule-based fallback if the LLM fails.

Rules:
- The intent bar must NEVER just print text. Every plan step must change real UI state or call a real API.
- All actions come from a single Action Registry. The LLM can only choose from registered actions.
- Every plan is permission-validated BEFORE execution, and every step is state-verified AFTER execution.
- Every step is written to an audit log.
- Keep code simple, typed where possible, with short comments. No unnecessary libraries.
- After each task, tell me exactly how to run and test it.