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


def require(*scopes: str) -> Callable[..., TokenInfo]:
    """Dependency that resolves the bearer token and accepts it if it holds at least one of
    ``scopes`` (none given: any valid token)."""

    def dependency(
        runtime: RuntimeDep,
        authorization: Annotated[str | None, Header()] = None,
    ) -> TokenInfo:
        info = runtime.tokens.resolve(_bearer(authorization))
        if info is None:
            raise unauthorized()
        if scopes and not info.scopes.intersection(scopes):
            raise forbidden_scope()
        return info

    return dependency


AnyToken = Annotated[TokenInfo, Depends(require())]
KioskToken = Annotated[TokenInfo, Depends(require("kiosk"))]
StaffToken = Annotated[TokenInfo, Depends(require("staff"))]
BiometricAdminToken = Annotated[TokenInfo, Depends(require("biometric_admin"))]
DeviceAdminToken = Annotated[TokenInfo, Depends(require("device_admin"))]
RecoveryToken = Annotated[TokenInfo, Depends(require("recovery"))]
StaffOrBiometricToken = Annotated[TokenInfo, Depends(require("staff", "biometric_admin"))]
