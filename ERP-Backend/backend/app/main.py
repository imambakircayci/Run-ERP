from contextlib import asynccontextmanager
from collections.abc import AsyncIterator

import asyncpg
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DataError, DBAPIError

from app.api.v1.router import api_v1_router
from app.core.config import get_settings
from app.core.exceptions import ERPException
from app.db.base import Base
from app.db.session import engine
from app.services.tenant_schema_sync_service import TenantSchemaSyncService
from app.db.redis import init_redis_pool, close_redis_pool
from app.core.exceptions import AccountLockedError, RateLimitExceededError
# Modellerin metadata'ya kaydolması için import
import app.models  # noqa: F401

_settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Uygulama başlatılırken public şemasındaki tabloları oluşturur ve Redis'i başlatır."""
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await TenantSchemaSyncService.sync_existing_schemas(conn)
    await init_redis_pool()
    yield
    await close_redis_pool()
    await engine.dispose()


app = FastAPI(
    title=_settings.PROJECT_NAME,
    version=_settings.VERSION,
    docs_url="/docs" if _settings.DEBUG else None,
    redoc_url="/redoc" if _settings.DEBUG else None,
    openapi_url="/openapi.json" if _settings.DEBUG else None,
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


@app.middleware("http")
async def add_no_store_cache_control(request: Request, call_next):  # noqa: ANN001, ANN201
    """Hassas API yanıtları ara katman/tarayıcı tarafından önbelleğe alınmasın (#8).

    Yalnız API yolları etkilenir. Endpoint kendi Cache-Control'ünü belirlediyse
    (ör. bilinçli önbelleklenebilir bir kaynak) `setdefault` ile ona dokunulmaz.
    """
    response = await call_next(request)
    if request.url.path.startswith(_settings.API_V1_PREFIX):
        response.headers.setdefault("Cache-Control", "no-store")
    return response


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


@app.exception_handler(AccountLockedError)
async def account_locked_handler(_request: Request, exc: AccountLockedError) -> JSONResponse:
    headers = {}
    if exc.retry_after is not None:
        headers["Retry-After"] = str(exc.retry_after)
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "success": False,
            "message": exc.detail,
            "error_code": exc.error_code,
            "data": {"retry_after": exc.retry_after},
        },
        headers=headers,
    )


@app.exception_handler(RateLimitExceededError)
async def rate_limit_handler(_request: Request, exc: RateLimitExceededError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "success": False,
            "message": exc.detail,
            "error_code": exc.error_code,
            "data": {"retry_after": exc.retry_after},
        },
        headers={"Retry-After": str(exc.retry_after)},
    )


# ── DB veri/aralık hatası kalkanı ─────────────────────────────────
# Geçersiz girdi (aşırı büyük sayı, aralık dışı, metinde null bayt vb.) Pydantic'i geçip
# Postgres'te asyncpg veri hatası (DataError ailesi: NumericValueOutOfRange,
# CharacterNotInRepertoire, …) fırlatır; işlenmezse 500'e dönüşür (bkz. QA monkey MONKEY-1).
# Burada 400'e çevirerek zarifçe reddederiz. SQLAlchemy bu hataları bazen DataError, bazen
# generic DBAPIError olarak sardığından alt asyncpg hatasını inceleriz.
def _is_asyncpg_data_error(exc: BaseException) -> bool:
    seen: set[int] = set()
    cur: BaseException | None = getattr(exc, "orig", exc)
    while cur is not None and id(cur) not in seen:
        seen.add(id(cur))
        if isinstance(cur, asyncpg.exceptions.DataError):
            return True
        cur = getattr(cur, "__cause__", None) or getattr(cur, "__context__", None)
    return False


def _data_error_response() -> JSONResponse:
    return JSONResponse(
        status_code=400,
        content={
            "success": False,
            "message": "Geçersiz veya aralık dışı veri (sayı aralığı, metin kodlaması vb.); "
                       "lütfen girdiğiniz alanları kontrol edin.",
            "error_code": "INVALID_INPUT_DATA",
            "data": None,
        },
    )


@app.exception_handler(DataError)
async def data_error_handler(_request: Request, _exc: DataError) -> JSONResponse:
    return _data_error_response()


@app.exception_handler(DBAPIError)
async def dbapi_error_handler(_request: Request, exc: DBAPIError) -> JSONResponse:
    # Yalnız GİRDİ kaynaklı veri hatalarını 400'e çevir; operasyonel/bağlantı hatalarını değil.
    if _is_asyncpg_data_error(exc):
        return _data_error_response()
    return JSONResponse(
        status_code=500,
        content={"success": False, "message": "Sunucu hatası.", "error_code": None, "data": None},
    )


# ── Router ────────────────────────────────────────────────────────
app.include_router(api_v1_router)
