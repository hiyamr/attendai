import asyncio
import contextlib
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from attendai_vision import __version__
from attendai_vision.api.middleware import LocalGuardMiddleware
from attendai_vision.api.routers import admin, kiosk, public, staff
from attendai_vision.errors import ApiError, KeyringUnavailableError, keyring_unavailable
from attendai_vision.log import get_logger
from attendai_vision.runtime import Runtime
from attendai_vision.security.crypto import DecryptionError

log = get_logger(__name__)


def create_app(runtime: Runtime, *, background: bool = True) -> FastAPI:
    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        stop = asyncio.Event()
        task = asyncio.create_task(runtime.sync.run(stop)) if background else None
        try:
            yield
        finally:
            stop.set()
            if task is not None:
                task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await task
            await runtime.sync.aclose()
            if background:
                runtime.close()

    app = FastAPI(
        title="AttendAI Vision",
        version=__version__,
        lifespan=lifespan,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    app.state.runtime = runtime

    @app.exception_handler(ApiError)
    async def _api_error(_request: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse(exc.envelope(), status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def _validation(_request: Request, exc: RequestValidationError) -> JSONResponse:
        fields = [".".join(str(p) for p in e.get("loc", ())[1:]) for e in exc.errors()]
        error = ApiError(400, "invalid_request", "The request is not valid.", {"fields": fields})
        return JSONResponse(error.envelope(), status_code=400)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_request: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = {404: "not_found", 405: "method_not_allowed"}.get(exc.status_code, "error")
        error = ApiError(exc.status_code, code, "Not found." if exc.status_code == 404 else code)
        return JSONResponse(error.envelope(), status_code=exc.status_code)

    @app.exception_handler(KeyringUnavailableError)
    async def _keyring(_request: Request, _exc: KeyringUnavailableError) -> JSONResponse:
        error = keyring_unavailable()
        return JSONResponse(error.envelope(), status_code=error.status)

    @app.exception_handler(DecryptionError)
    async def _decrypt(_request: Request, _exc: DecryptionError) -> JSONResponse:
        log.error("stored data failed authentication")
        error = ApiError(500, "storage_integrity", "Local data failed an integrity check.")
        return JSONResponse(error.envelope(), status_code=500)

    @app.exception_handler(Exception)
    async def _unexpected(_request: Request, exc: Exception) -> JSONResponse:
        log.error("unhandled error", extra={"fields": {"error": type(exc).__name__}})
        error = ApiError(500, "internal_error", "Something went wrong.")
        return JSONResponse(error.envelope(), status_code=500)

    for module in (public, kiosk, staff, admin):
        app.include_router(module.router)

    app.add_middleware(
        LocalGuardMiddleware,
        allowed_hosts=runtime.settings.allowed_hosts,
        origins=runtime.settings.origins,
    )
    return app
