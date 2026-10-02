from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, Header, Request

from attendai_vision.errors import forbidden_scope, unauthorized
from attendai_vision.runtime import Runtime
from attendai_vision.security.tokens import TokenInfo


def get_runtime(request: Request) -> Runtime:
    runtime: Runtime = request.app.state.runtime
    return runtime


RuntimeDep = Annotated[Runtime, Depends(get_runtime)]


def _bearer(authorization: str | None) -> str:
    if not authorization:
        raise unauthorized()
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise unauthorized()
    return token.strip()


def require(scope: str | None) -> Callable[..., TokenInfo]:
    """Dependency that resolves the bearer token and checks one scope (None: any scope)."""

    def dependency(
        runtime: RuntimeDep,
        authorization: Annotated[str | None, Header()] = None,
    ) -> TokenInfo:
        info = runtime.tokens.resolve(_bearer(authorization))
        if info is None:
            raise unauthorized()
        if scope is not None and scope not in info.scopes:
            raise forbidden_scope()
        return info

    return dependency


def require_any(*scopes: str) -> Callable[..., TokenInfo]:
    """Dependency that accepts a token holding at least one of the given scopes."""

    def dependency(
        runtime: RuntimeDep,
        authorization: Annotated[str | None, Header()] = None,
    ) -> TokenInfo:
        info = runtime.tokens.resolve(_bearer(authorization))
        if info is None:
            raise unauthorized()
        if not info.scopes.intersection(scopes):
            raise forbidden_scope()
        return info

    return dependency


AnyToken = Annotated[TokenInfo, Depends(require(None))]
KioskToken = Annotated[TokenInfo, Depends(require("kiosk"))]
StaffToken = Annotated[TokenInfo, Depends(require("staff"))]
BiometricAdminToken = Annotated[TokenInfo, Depends(require("biometric_admin"))]
DeviceAdminToken = Annotated[TokenInfo, Depends(require("device_admin"))]
RecoveryToken = Annotated[TokenInfo, Depends(require("recovery"))]
StaffOrBiometricToken = Annotated[TokenInfo, Depends(require_any("staff", "biometric_admin"))]
