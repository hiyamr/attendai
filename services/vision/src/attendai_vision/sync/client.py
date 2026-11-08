"""HTTP client for the central server device API (contract section A)."""

from typing import Any

import httpx
from pydantic import BaseModel, ValidationError

from attendai_vision.sync.schemas import (
    EventsResponse,
    HeartbeatResponse,
    PairResponse,
    RecoveryResponse,
)


class ServerError(Exception):
    """A definite answer from the server that the request was not accepted."""

    def __init__(self, status: int, code: str, retry_after: float | None = None) -> None:
        super().__init__(f"{status} {code}")
        self.status = status
        self.code = code
        self.retry_after = retry_after


class DeviceRevokedError(ServerError):
    pass


class AmbiguousError(Exception):
    """Network failure, timeout or malformed response: the outcome is unknown."""


def _retry_after(response: httpx.Response) -> float | None:
    value = response.headers.get("Retry-After")
    if value is None:
        return None
    try:
        return max(0.0, float(value))
    except ValueError:
        return None


def _unwrap[M: BaseModel](response: httpx.Response, model: type[M]) -> M:
    try:
        body = response.json()
        return model.model_validate(body["data"])
    except (ValueError, KeyError, TypeError, ValidationError) as exc:
        raise AmbiguousError("malformed server response") from exc


def _raise_for_error(response: httpx.Response) -> None:
    if response.status_code < 400:
        return
    code = "error"
    try:
        body = response.json()
        code = str(body.get("error", {}).get("code", code))
    except (ValueError, AttributeError):
        pass
    if response.status_code == 401 and code == "device_revoked":
        raise DeviceRevokedError(401, code)
    if response.status_code >= 500:
        raise AmbiguousError(f"server error {response.status_code}")
    raise ServerError(response.status_code, code, _retry_after(response))


class ServerClient:
    def __init__(self, server_url: str, *, timeout: float = 15.0) -> None:
        self._client = httpx.AsyncClient(
            base_url=f"{server_url}/api/v1/device",
            timeout=httpx.Timeout(timeout),
            headers={"Accept": "application/json"},
        )

    async def aclose(self) -> None:
        await self._client.aclose()

    async def _request(
        self,
        method: str,
        path: str,
        *,
        credential: str | None = None,
        json: Any = None,
        headers: dict[str, str] | None = None,
    ) -> httpx.Response:
        merged = dict(headers or {})
        if credential is not None:
            merged["Authorization"] = f"Bearer {credential}"
        try:
            response = await self._client.request(method, path, json=json, headers=merged)
        except httpx.HTTPError as exc:
            raise AmbiguousError(type(exc).__name__) from exc
        _raise_for_error(response)
        return response

    async def pair(self, body: dict[str, Any]) -> PairResponse:
        response = await self._request("POST", "/pair", json=body)
        return _unwrap(response, PairResponse)

    async def roster(self, credential: str, etag: str | None) -> tuple[str | None, str | None]:
        headers = {"If-None-Match": etag} if etag else None
        response = await self._request("GET", "/roster", credential=credential, headers=headers)
        if response.status_code == 304:
            return None, etag
        try:
            bundle = response.json()["data"]["bundle"]
        except (ValueError, KeyError, TypeError) as exc:
            raise AmbiguousError("malformed roster response") from exc
        if not isinstance(bundle, str):
            raise AmbiguousError("malformed roster response")
        return bundle, response.headers.get("ETag")

    async def events(self, credential: str, events: list[dict[str, Any]]) -> EventsResponse:
        response = await self._request(
            "POST", "/events", credential=credential, json={"events": events}
        )
        return _unwrap(response, EventsResponse)

    async def heartbeat(self, credential: str, body: dict[str, Any]) -> HeartbeatResponse:
        response = await self._request("POST", "/heartbeat", credential=credential, json=body)
        return _unwrap(response, HeartbeatResponse)

    async def upload_face_templates(self, credential: str, body: dict[str, Any]) -> None:
        await self._request("POST", "/face-templates", credential=credential, json=body)

    async def upload_face_wraps(self, credential: str, body: dict[str, Any]) -> None:
        await self._request("POST", "/face-templates/wraps", credential=credential, json=body)

    async def delete_face_templates(self, credential: str, body: dict[str, Any]) -> None:
        await self._request("POST", "/face-templates/delete", credential=credential, json=body)

    async def recovery(self, body: dict[str, Any]) -> RecoveryResponse:
        response = await self._request("POST", "/recovery", json=body)
        return _unwrap(response, RecoveryResponse)
