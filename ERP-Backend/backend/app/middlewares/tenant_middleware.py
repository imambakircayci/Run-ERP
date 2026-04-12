"""Tenant bağlamını request.state üzerinden erişilebilir kılan middleware.

Asıl search_path geçişi `api.deps.get_tenant_session` dependency'sinde yapılır.
Bu middleware yalnızca erken doğrulama (header mevcut mu?) ve
request.state'e tenant_id ekleme amacı taşır.
"""

from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

_PUBLIC_PATHS: set[str] = {
    "/api/v1/health",
    "/api/v1/tenants",
    "/api/v1/auth",
    "/docs",
    "/openapi.json",
    "/redoc",
}


class TenantMiddleware(BaseHTTPMiddleware):
    async def dispatch(
        self, request: Request, call_next: RequestResponseEndpoint,
    ) -> Response:
        path = request.url.path

        if any(path.startswith(p) for p in _PUBLIC_PATHS) or request.method == "OPTIONS":
            return await call_next(request)

        tenant_id = request.headers.get("X-Tenant-ID")
        if not tenant_id:
            return JSONResponse(
                status_code=400,
                content={
                    "success": False,
                    "message": "X-Tenant-ID header zorunludur.",
                    "data": None,
                },
            )

        request.state.tenant_id = tenant_id
        return await call_next(request)
