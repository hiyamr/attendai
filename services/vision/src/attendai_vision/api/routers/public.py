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
    if not info.revoked:
        # Pairing was the setup step: the kiosk token can only check people in, so it opens without
        # a passphrase. Staff tools still need each person's own staff ID and passphrase.
        issued = runtime.tokens.issue(frozenset({KIOSK}), KIOSK_TTL)
        runtime.audit.record("kiosk_opened")
        return _token_response(issued)
    retry = runtime.lockouts.retry_after(UNLOCK_KEY)
    if retry is not None:
        raise _locked(retry)
    if body.adminPassphrase is None or not verify_secret(
        runtime.device.admin_hash(), body.adminPassphrase
    ):
        locked_for = runtime.lockouts.record_failure(UNLOCK_KEY)
        if locked_for is not None:
            raise _locked(locked_for)
        raise ApiError(403, "invalid_passphrase", "That passphrase is not correct.")
    runtime.lockouts.record_success(UNLOCK_KEY)
    issued = runtime.tokens.issue(frozenset({RECOVERY}), RECOVERY_TTL)
    runtime.audit.record("recovery_unlocked")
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


# What each role can open with their personal kiosk passphrase, matching the server's permissions.
ROLE_SCOPES: dict[str, frozenset[str]] = {
    "tutor": frozenset({STAFF, BIOMETRIC_ADMIN}),
    "admin": frozenset({STAFF, BIOMETRIC_ADMIN, DEVICE_ADMIN}),
    "owner": frozenset({STAFF, BIOMETRIC_ADMIN, DEVICE_ADMIN}),
}


@router.post("/elevate")
async def elevate(body: ElevateBody, runtime: RuntimeDep, _token: KioskToken) -> dict[str, Any]:
    if body.grant is not None:
        return _grant_token(runtime, body.grant)
    info = runtime.device.load()
    if not info.paired or info.revoked or info.organization_id is None:
        raise ApiError(409, "not_paired", "This device is not paired.")
    assert body.staffCode is not None
    assert body.passphrase is not None
    key = f"staff:{runtime.roster.code_lookup(body.staffCode)}"
    retry = runtime.lockouts.retry_after(key)
    if retry is not None:
        raise _locked(retry)
    staff = runtime.roster.staff_by_code(body.staffCode)
    if staff is None or not staff.pin_verifier:
        # They may have set or changed their passphrase moments ago.
        await runtime.sync.refresh_roster()
        staff = runtime.roster.staff_by_code(body.staffCode)
    verifier = staff.pin_verifier if staff is not None else None
    if staff is None or not verify_secret(verifier, body.passphrase):
        locked_for = runtime.lockouts.record_failure(key)
        if runtime.lockouts.record_device_failure():
            runtime.audit.record("kiosk_locked", None, {"reason": "staff_passphrase_failures"})
        if locked_for is not None:
            raise _locked(locked_for)
        raise ApiError(403, "invalid_passphrase", "That staff ID and passphrase don't match.")
    runtime.lockouts.record_success(key)
    granted = ROLE_SCOPES.get(staff.role, frozenset({STAFF}))
    scopes = frozenset({KIOSK, *granted})
    issued = runtime.tokens.issue(
        scopes, ELEVATED_TTL, actor_member_id=staff.member_id, actor_name=staff.name
    )
    runtime.audit.record(
        "elevation", staff.member_id, {"scopes": sorted(granted), "method": "personal_passphrase"}
    )
    _clear_pin_lock(runtime, scopes, staff.member_id)
    return _token_response(issued, {"memberName": staff.name})


@router.post("/lock")
def lock(runtime: RuntimeDep, token: AnyToken) -> dict[str, Any]:
    runtime.tokens.revoke(token.digest)
    revoked = runtime.tokens.revoke_elevated()
    runtime.interactions.cancel_owned_by({token.digest, *revoked})
    return ok({"locked": True})
