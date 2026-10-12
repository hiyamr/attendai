from typing import Any

from fastapi import APIRouter

from attendai_vision import __version__
from attendai_vision.api.deps import AnyToken, KioskToken, RuntimeDep
from attendai_vision.api.schemas import ElevateBody, GrantBody, PairBody, UnlockBody, ok
from attendai_vision.errors import ApiError
from attendai_vision.runtime import Runtime
from attendai_vision.security.elevation import ElevationError
from attendai_vision.security.passwords import verify_secret
from attendai_vision.security.tokens import (
    BIOMETRIC_ADMIN,
    DEVICE_ADMIN,
    ELEVATED_TTL,
    KIOSK,
    KIOSK_TTL,
    RECOVERY,
    RECOVERY_TTL,
    STAFF,
    IssuedToken,
)
from attendai_vision.timeutil import iso

router = APIRouter()

UNLOCK_KEY = "unlock"


def _token_response(issued: IssuedToken, extra: dict[str, Any] | None = None) -> dict[str, Any]:
    body: dict[str, Any] = {
        "token": issued.token,
        "scopes": sorted(issued.info.scopes, key=lambda s: (s != KIOSK, s)),
        "expiresAt": iso(issued.info.expires_at),
    }
    body.update(extra or {})
    return ok(body)


def _locked(retry_after: int) -> ApiError:
    return ApiError(
        429,
        "locked",
        "Too many incorrect attempts. Try again later.",
        {"retryAfterSeconds": retry_after},
    )


@router.get("/health")
def health(runtime: RuntimeDep) -> dict[str, Any]:
    info = runtime.device.load()
    camera_status, _ = runtime.camera.status()
    assert runtime.models is not None
    return ok(
        {
            "status": "ok",
            "version": __version__,
            "paired": info.paired,
            "revoked": info.revoked,
            # Lets a signed-in dashboard on this computer ask the server for a grant bound to this
            # device. Only allowed origins can read it (see the origin guard).
            "deviceId": info.device_id if info.paired else None,
            "ready": {
                "camera": camera_status in ("ready", "in_use"),
                "models": runtime.models.ready,
                "keyring": runtime.keyring_available(),
            },
        }
    )


@router.post("/pair", status_code=201)
async def pair(body: PairBody, runtime: RuntimeDep) -> dict[str, Any]:
    info = await runtime.sync.pair(body.code, body.deviceName, body.adminPassphrase)
    return ok({"deviceId": info.device_id, "organizationName": info.organization_name})


@router.post("/kiosk/unlock")
def unlock(body: UnlockBody, runtime: RuntimeDep) -> dict[str, Any]:
    info = runtime.device.load()
    if not info.paired:
        raise ApiError(409, "not_paired", "This device has not been paired yet.")
    retry = runtime.lockouts.retry_after(UNLOCK_KEY)
    if retry is not None:
        raise _locked(retry)
    if not verify_secret(runtime.device.admin_hash(), body.adminPassphrase):
        locked_for = runtime.lockouts.record_failure(UNLOCK_KEY)
        if locked_for is not None:
            raise _locked(locked_for)
        raise ApiError(403, "invalid_passphrase", "That passphrase is not correct.")
    runtime.lockouts.record_success(UNLOCK_KEY)
    if info.revoked:
        issued = runtime.tokens.issue(frozenset({RECOVERY}), RECOVERY_TTL)
        runtime.audit.record("recovery_unlocked")
    else:
        issued = runtime.tokens.issue(frozenset({KIOSK}), KIOSK_TTL)
        runtime.audit.record("kiosk_unlocked")
    return _token_response(issued)


@router.post("/staff/unlock")
def staff_unlock(body: UnlockBody, runtime: RuntimeDep, _token: KioskToken) -> dict[str, Any]:
    """Open the staff tools with the device passphrase.

    The passphrase is the device admin credential chosen at pairing, so it grants every staff
    area for a few minutes. It shares the kiosk unlock lockout, so guessing it is rate limited.
    """
    info = runtime.device.load()
    if not info.paired or info.revoked:
        raise ApiError(409, "not_paired", "This device is not paired.")
    retry = runtime.lockouts.retry_after(UNLOCK_KEY)
    if retry is not None:
        raise _locked(retry)
    if not verify_secret(runtime.device.admin_hash(), body.adminPassphrase):
        locked_for = runtime.lockouts.record_failure(UNLOCK_KEY)
        if locked_for is not None:
            raise _locked(locked_for)
        raise ApiError(403, "invalid_passphrase", "That passphrase is not correct.")
    runtime.lockouts.record_success(UNLOCK_KEY)
    scopes = frozenset({KIOSK, STAFF, BIOMETRIC_ADMIN, DEVICE_ADMIN})
    issued = runtime.tokens.issue(scopes, ELEVATED_TTL, actor_name="Device passphrase")
    runtime.audit.record("staff_unlocked", None, {"method": "device_passphrase"})
    _clear_pin_lock(runtime, scopes, None)
    return _token_response(issued)


def _clear_pin_lock(runtime: Runtime, scopes: frozenset[str], actor: str | None) -> None:
    if scopes & {STAFF, DEVICE_ADMIN} and runtime.lockouts.clear_device_lock():
        runtime.audit.record("kiosk_pin_lock_cleared", actor)


@router.post("/elevate/grant")
def elevate_with_grant(body: GrantBody, runtime: RuntimeDep) -> dict[str, Any]:
    """Swap a server-signed staff grant for a local token without unlocking the kiosk first.

    Used by the dashboard on the device's own computer. The grant is signed by the server for
    this device and a signed-in member, expires within minutes and can be used once, so it is a
    stronger credential than the kiosk token the other route also asks for.
    """
    return _grant_token(runtime, body.grant)


def _grant_token(runtime: Runtime, grant_jws: str) -> dict[str, Any]:
    info = runtime.device.load()
    if not info.paired or info.revoked or info.organization_id is None:
        raise ApiError(409, "not_paired", "This device is not paired.")
    try:
        grant = runtime.elevation.verify(
            grant_jws,
            keys=info.signing_keys,
            device_id=info.device_id or "",
            organization_id=info.organization_id,
            now=runtime.clock_trust.status().now,
        )
    except ElevationError as exc:
        raise ApiError(403, "invalid_grant", "This staff authorisation is not valid.") from exc
    scopes = frozenset({KIOSK, *grant.scopes})
    issued = runtime.tokens.issue(
        scopes, ELEVATED_TTL, actor_member_id=grant.memberId, actor_name=grant.memberName
    )
    runtime.audit.record(
        "elevation", grant.memberId, {"scopes": sorted(grant.scopes), "method": "grant"}
    )
    _clear_pin_lock(runtime, scopes, grant.memberId)
    return _token_response(issued, {"memberName": grant.memberName})


@router.post("/elevate")
def elevate(body: ElevateBody, runtime: RuntimeDep, _token: KioskToken) -> dict[str, Any]:
    if body.grant is not None:
        return _grant_token(runtime, body.grant)
    info = runtime.device.load()
    if not info.paired or info.revoked or info.organization_id is None:
        raise ApiError(409, "not_paired", "This device is not paired.")
    assert body.memberId is not None
    assert body.pin is not None
    key = f"staff:{runtime.roster.code_lookup(body.memberId)}"
    retry = runtime.lockouts.retry_after(key)
    if retry is not None:
        raise _locked(retry)
    staff = runtime.roster.staff(body.memberId)
    verifier = staff.pin_verifier if staff is not None else None
    if staff is None or not verify_secret(verifier, body.pin):
        locked_for = runtime.lockouts.record_failure(key)
        if runtime.lockouts.record_device_failure():
            runtime.audit.record("kiosk_locked", None, {"reason": "staff_pin_failures"})
        if locked_for is not None:
            raise _locked(locked_for)
        raise ApiError(403, "invalid_pin", "That staff PIN is not correct.")
    runtime.lockouts.record_success(key)
    # Offline PIN elevation is limited to staff scope by design.
    scopes = frozenset({KIOSK, STAFF})
    issued = runtime.tokens.issue(
        scopes, ELEVATED_TTL, actor_member_id=staff.member_id, actor_name=staff.name
    )
    runtime.audit.record("elevation", staff.member_id, {"scopes": [STAFF], "method": "offline_pin"})
    _clear_pin_lock(runtime, scopes, staff.member_id)
    return _token_response(issued, {"memberName": staff.name})


@router.post("/lock")
def lock(runtime: RuntimeDep, token: AnyToken) -> dict[str, Any]:
    runtime.tokens.revoke(token.digest)
    runtime.tokens.revoke_elevated()
    return ok({"locked": True})
