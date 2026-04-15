from contextlib import asynccontextmanager
from collections.abc import AsyncIterator

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.v1.router import api_v1_router
from app.core.config import get_settings
from app.core.exceptions import ERPException
from app.db.base import Base
from app.db.session import engine
from app.services.tenant_schema_sync_service import TenantSchemaSyncService
# Modellerin metadata'ya kaydolması için import
import app.models  # noqa: F401

_settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Uygulama başlatılırken public şemasındaki tabloları oluşturur."""
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await TenantSchemaSyncService.sync_existing_schemas(conn)
    yield
    await engine.dispose()


app = FastAPI(
    title=_settings.PROJECT_NAME,
    version=_settings.VERSION,
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

# ── Middleware ─────────────────────────────────────────────────────
app.add_middleware(
    CORSMiddleware,
    allow_origins=_settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ── Global exception handler ─────────────────────────────────────
@app.exception_handler(ERPException)
async def erp_exception_handler(_request: Request, exc: ERPException) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "success": False,
            "message": exc.detail,
            "error_code": getattr(exc, "error_code", None),
            "data": None,
        },
    )


# ── Router ────────────────────────────────────────────────────────
app.include_router(api_v1_router)
