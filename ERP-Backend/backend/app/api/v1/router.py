from fastapi import APIRouter

from app.api.v1 import admin, auth, health, registrations, tenants, users

api_v1_router = APIRouter(prefix="/api/v1")

api_v1_router.include_router(health.router, tags=["Health"])
api_v1_router.include_router(auth.router, prefix="/auth", tags=["Auth"])
api_v1_router.include_router(admin.router, prefix="/admin", tags=["Admin"])
api_v1_router.include_router(registrations.router, prefix="/registrations", tags=["Registrations"])
api_v1_router.include_router(tenants.router, prefix="/tenants", tags=["Tenants"])
api_v1_router.include_router(users.router, prefix="/users", tags=["Users"])
