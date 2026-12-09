import os
from contextlib import asynccontextmanager
from urllib.parse import urlparse

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.core.config import settings
from app.modules.academic.router import router as academic_router
from app.modules.admin.router import router as admin_router
from app.modules.auth.router import router as auth_router
from app.modules.chat.router import router as chat_router
from app.modules.class_swap.router import router as class_swap_router
from app.modules.matching.router import router as matching_router
from app.modules.notifications.router import router as notifications_router
from app.modules.realtime.hub import realtime_hub
from app.modules.realtime.router import router as realtime_router
from app.modules.reports.router import router as reports_router
from app.modules.students.router import router as students_router


@asynccontextmanager
async def lifespan(_: FastAPI):
    await realtime_hub.start()
    try:
        yield
    finally:
        await realtime_hub.stop()


_IS_DEV = settings.ENVIRONMENT.lower() in ("development", "test", "testing")

app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    openapi_url=f"{settings.API_V1_PREFIX}/openapi.json" if _IS_DEV else None,
    docs_url=f"{settings.API_V1_PREFIX}/docs" if _IS_DEV else None,
    redoc_url=f"{settings.API_V1_PREFIX}/redoc" if _IS_DEV else None,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


_STATE_CHANGING_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
_ALLOWED_ORIGINS = {o.rstrip("/").lower() for o in settings.CORS_ORIGINS}
for _vercel_host_var in (
    "VERCEL_URL",
    "VERCEL_BRANCH_URL",
    "VERCEL_PROJECT_PRODUCTION_URL",
):
    _vercel_host = (os.getenv(_vercel_host_var) or "").strip().lower()
    if _vercel_host:
        _ALLOWED_ORIGINS.add(f"https://{_vercel_host.removeprefix('https://').removeprefix('http://').rstrip('/')}")


@app.middleware("http")
async def csrf_origin_check(request: Request, call_next):
    if request.method in _STATE_CHANGING_METHODS:
        has_auth_cookie = bool(
            request.cookies.get("access_token") or request.cookies.get("refresh_token")
        )
        origin = request.headers.get("origin")
        if has_auth_cookie and origin:
            normalized = origin.rstrip("/").lower()
            req_hosts = {
                h.split(",")[0].strip().lower()
                for h in (
                    request.headers.get("host"),
                    request.headers.get("x-forwarded-host"),
                )
                if h and h.strip()
            }
            origin_netloc = urlparse(normalized).netloc.lower()
            if normalized not in _ALLOWED_ORIGINS and (not origin_netloc or origin_netloc not in req_hosts):
                return JSONResponse(
                    status_code=403,
                    content={"detail": "CSRF origin validation failed."},
                )
    return await call_next(request)

# --- v1 routers ---
v1_prefix = settings.API_V1_PREFIX
app.include_router(auth_router, prefix=v1_prefix)
app.include_router(students_router, prefix=v1_prefix)
app.include_router(academic_router, prefix=v1_prefix)
app.include_router(class_swap_router, prefix=v1_prefix)
app.include_router(matching_router, prefix=v1_prefix)
app.include_router(chat_router, prefix=v1_prefix)
app.include_router(notifications_router, prefix=v1_prefix)
app.include_router(realtime_router, prefix=v1_prefix)
app.include_router(reports_router, prefix=v1_prefix)
app.include_router(admin_router, prefix=v1_prefix)


@app.get("/health", tags=["Health"])
def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "fswapper-backend"}


@app.get(f"{v1_prefix}/health", tags=["Health"])
def api_v1_health_check() -> dict[str, str]:
    return {"status": "ok", "version": settings.VERSION}
