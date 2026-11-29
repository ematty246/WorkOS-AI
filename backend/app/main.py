from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from postgrest.exceptions import APIError
from starlette.middleware.trustedhost import TrustedHostMiddleware
from . import customer
from . import service_requests

from . import auth_routes, resources, finance, analytics
from .database import configuration, client

app = FastAPI(title="WorkOS AI API", version="2.0.0", description="WorkOS AI - Owner and Customer Business Operations Platform")
origins = [
    "http://localhost:5173", "http://127.0.0.1:5173",
    "http://localhost:8000", "http://127.0.0.1:8000", "https://workos-ai-fawn.vercel.app"
]
app.add_middleware(CORSMiddleware, allow_origins=origins,
                   allow_methods=["GET", "POST", "PATCH", "DELETE"],
                   allow_headers=["Content-Type", "Authorization"])
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "[::1]"])

@app.middleware("http")
async def local_browser(request: Request, call_next):
    origin = request.headers.get("origin")
    if origin and origin not in origins:
        return JSONResponse({"detail": "Local workspace requests only."}, status_code=403)
    return await call_next(request)

@app.exception_handler(RequestValidationError)
async def invalid_input(request, exc):
    return JSONResponse({"detail": [{"loc": list(e["loc"]), "msg": e["msg"]} for e in exc.errors()]}, status_code=422)

@app.exception_handler(APIError)
async def database_error(request, exc):
    code = exc.code or ""
    if code == "PGRST202":
        status, message = 503, "Required database function unavailable."
    elif code in ("23505", "23P01"):
        status, message = 409, "Duplicate or conflicting record."
    elif code == "P0001":
        status, message = 409, "Operation conflicts with the current record."
    elif code in ("23503", "P0002"):
        status, message = 404, "Related record unavailable."
    elif code.startswith(("22", "23")):
        status, message = 422, "Values violate a database constraint."
    else:
        status, message = 503, "Database request unavailable."
    return JSONResponse({"detail": message}, status_code=status)

@app.exception_handler(Exception)
async def unavailable(request, exc):
    return JSONResponse({"detail": "Workspace service unavailable."}, status_code=503)

@app.get("/", tags=["System"])
@app.get("/api/health", tags=["System"])
def health():
    return {"status": "ok", "application": "WorkOS AI", "version": "2.0.0"}

@app.get("/api/system/status", tags=["System"])
def status():
    config = configuration()
    if not any(config):
        return {"mode": "preview", "database_available": False, "ai_enabled": False}
    if not all(config):
        return JSONResponse({"mode": "configuration_error", "database_available": False, "ai_enabled": False}, status_code=503)
    try:
        client().table("organizations").select("id").limit(1).execute()
    except Exception:
        return JSONResponse({"mode": "configuration_error", "database_available": False, "ai_enabled": False}, status_code=503)
    return {"mode": "connected", "database_available": True, "ai_enabled": False}

app.include_router(auth_routes.router)
app.include_router(customer.router)
app.include_router(service_requests.router)
for module in (resources, finance, analytics):
    app.include_router(module.router)
