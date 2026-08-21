"""Host (DNS-rebinding guard), Origin allow-list and CORS / Private Network Access.

CORS headers only tell browsers which origins may read responses; every protected route
still requires a bearer token.
"""

import json
import time
from collections.abc import Iterable

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from attendai_vision.log import get_logger

log = get_logger("attendai_vision.access")

ALLOW_METHODS = "GET, POST, PUT, DELETE, OPTIONS"
ALLOW_HEADERS = "Authorization, Content-Type"
SECURITY_HEADERS: list[tuple[bytes, bytes]] = [
    (b"cache-control", b"no-store"),
    (b"x-content-type-options", b"nosniff"),
    (b"referrer-policy", b"no-referrer"),
]


def _header(scope: Scope, name: bytes) -> str | None:
    for key, value in scope.get("headers", []):
        if key == name:
            return str(value.decode("latin-1"))
    return None


async def _reject(send: Send, status: int, code: str, message: str) -> None:
    body = json.dumps({"error": {"code": code, "message": message}}).encode()
    await send(
        {
            "type": "http.response.start",
            "status": status,
            "headers": [
                (b"content-type", b"application/json"),
                (b"content-length", str(len(body)).encode()),
                *SECURITY_HEADERS,
            ],
        }
    )
    await send({"type": "http.response.body", "body": body})


class LocalGuardMiddleware:
    def __init__(
        self, app: ASGIApp, *, allowed_hosts: Iterable[str], origins: Iterable[str]
    ) -> None:
        self.app = app
        self.allowed_hosts = frozenset(h.lower() for h in allowed_hosts)
        self.origins = frozenset(origins)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = time.perf_counter()
        method = scope["method"]
        path = scope["path"]
        host = (_header(scope, b"host") or "").lower()
        if host not in self.allowed_hosts:
            await _reject(send, 403, "host_not_allowed", "Requests must use the loopback address.")
            self._log(method, path, 403, started)
            return
        origin = _header(scope, b"origin")
        if origin is not None and origin.rstrip("/") not in self.origins:
            await _reject(send, 403, "origin_not_allowed", "This website may not use the service.")
            self._log(method, path, 403, started)
            return

        if method == "OPTIONS" and origin is not None:
            headers: list[tuple[bytes, bytes]] = [
                (b"access-control-allow-origin", origin.encode("latin-1")),
                (b"access-control-allow-methods", ALLOW_METHODS.encode()),
                (b"access-control-allow-headers", ALLOW_HEADERS.encode()),
                (b"access-control-max-age", b"600"),
                (b"vary", b"Origin, Access-Control-Request-Private-Network"),
                (b"content-length", b"0"),
                *SECURITY_HEADERS,
            ]
            if (_header(scope, b"access-control-request-private-network") or "").lower() == "true":
                headers.append((b"access-control-allow-private-network", b"true"))
            await send({"type": "http.response.start", "status": 204, "headers": headers})
            await send({"type": "http.response.body", "body": b""})
            self._log(method, path, 204, started)
            return

        status_holder = [0]

        async def send_wrapper(message: Message) -> None:
            if message["type"] == "http.response.start":
                status_holder[0] = int(message["status"])
                headers = list(message.get("headers", []))
                if origin is not None:
                    headers.append((b"access-control-allow-origin", origin.encode("latin-1")))
                    headers.append((b"vary", b"Origin"))
                existing = {k.lower() for k, _ in headers}
                headers.extend(h for h in SECURITY_HEADERS if h[0] not in existing)
                message["headers"] = headers
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        finally:
            self._log(method, path, status_holder[0], started)

    @staticmethod
    def _log(method: str, path: str, status: int, started: float) -> None:
        # Path only: query strings can carry stream tickets.
        log.info(
            "request",
            extra={
                "fields": {
                    "method": method,
                    "path": path,
                    "status": status,
                    "ms": round((time.perf_counter() - started) * 1000, 1),
                }
            },
        )
