from contextlib import asynccontextmanager
import os
from pathlib import Path
from typing import AsyncIterator

from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.auth import ApiError
from app.db import init_db
from app.routers.auth import router as auth_router
from app.routers.audit import router as audit_router
from app.routers.demo import router as demo_router
from app.routers.intent import router as intent_router
from app.routers.products import router as products_router
from app.routers.reports import router as reports_router
from app.routers.transactions import router as transactions_router
from app.schemas import HealthResponse

load_dotenv(Path(__file__).resolve().parents[2] / ".env")


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Initialize database tables on application startup."""
    init_db()
    yield


app = FastAPI(title="WebIntentOS API", version="0.1.0", lifespan=lifespan)

# Allow local frontend dev server and optional comma-separated CORS_ORIGINS
raw_origins = os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
allow_origins = [origin.strip() for origin in raw_origins.split(",") if origin.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allow_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(ApiError)
def api_error_handler(_request: Request, exc: ApiError) -> JSONResponse:
    """Return consistent machine-readable JSON bodies for API errors."""
    content = {"code": exc.code, "message": exc.message, **exc.extra}
    return JSONResponse(status_code=exc.status_code, content=content)


@app.exception_handler(RequestValidationError)
def validation_error_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
    """Return consistent 422 VALIDATION_ERROR bodies for request validation failures."""
    first_err = exc.errors()[0] if exc.errors() else {}
    loc = ".".join(str(part) for part in first_err.get("loc", []))
    msg = first_err.get("msg", "Invalid request parameters.")
    message = f"{loc}: {msg}" if loc else msg
    return JSONResponse(
        status_code=422,
        content={"code": "VALIDATION_ERROR", "message": message},
    )


app.include_router(auth_router)
app.include_router(audit_router)
app.include_router(demo_router)
app.include_router(intent_router)
app.include_router(transactions_router)
app.include_router(products_router)
app.include_router(reports_router)


@app.get("/health", response_model=HealthResponse, tags=["system"])
def health_check() -> HealthResponse:
    """Return service health status."""
    return HealthResponse(status="ok")
