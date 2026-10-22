import contextlib
from typing import Any

from fastapi import APIRouter, Query
from fastapi.responses import StreamingResponse

from attendai_vision import DETECTOR_MODEL_ID, RECOGNISER_MODEL_ID
from attendai_vision.api.deps import KioskToken, RuntimeDep
from attendai_vision.api.schemas import FaceStartBody, PinCheckinBody, ok
from attendai_vision.runtime import Runtime
from attendai_vision.services.roster import SessionRecord
from attendai_vision.timeutil import iso

router = APIRouter()


def _session_view(runtime: RuntimeDep, session: SessionRecord | None) -> dict[str, Any] | None:
    if session is None:
        return None
    checked_in = runtime.events.checked_in_student_ids(session.id)
    expected = set(session.expected_student_ids)
    return {
        "id": session.id,
        "title": session.title,
        "groupName": session.group_name,
        "startsAt": iso(session.starts_at),
        "endsAt": iso(session.ends_at),
        "lateAfter": iso(session.late_after),
        "expectedCount": len(expected),
        "checkedInCount": len(checked_in & expected),
    }


@router.get("/status")
def status(runtime: RuntimeDep, _token: KioskToken) -> dict[str, Any]:
    info = runtime.device.load()
    clock = runtime.clock_trust.status()
    counts = runtime.events.counts()
    camera_status, camera_name = runtime.camera.status()
    settings = runtime.roster.settings()
    assert runtime.models is not None
    grant = clock.grant
    grant_valid = (
        grant is not None
        and clock.grant_valid
        and grant.grant_id not in runtime.roster.revoked_grant_ids()
        and not info.revoked
    )
    models_ready = runtime.models.ready
    return ok(
        {
            "deviceId": info.device_id,
            "deviceName": info.device_name,
            "organizationName": info.organization_name,
            "paired": info.paired,
            "revoked": info.revoked,
            "online": runtime.sync.online(),
            "lastSyncAt": iso(info.last_sync_at) if info.last_sync_at else None,
            "pendingCount": counts["pending"],
            "quarantinedCount": counts["quarantined"],
            "rejectedCount": counts["failed"],
            "grant": {
                "valid": grant_valid,
                "expiresAt": iso(grant.expires_at) if grant else None,
            },
            "clockTrusted": clock.trusted,
            "camera": {"status": camera_status, "name": camera_name},
            "models": {
                "ready": models_ready,
                "detector": DETECTOR_MODEL_ID,
                "recognizer": RECOGNISER_MODEL_ID,
            },
            "biometricStorage": {"available": runtime.keyring_available()},
            "features": {
                "face": settings.faceEnabled
                and models_ready
                and camera_status != "not_configured"
                and runtime.consent.face_allowed(),
                "pin": settings.pinEnabled,
                "manual": settings.manualEnabled,
            },
            "liveness": settings.livenessEnabled,
            "branding": settings.branding.model_dump(),
            "kioskLocked": runtime.lockouts.device_locked(),
        }
    )


@router.get("/sessions/current")
def current_session(runtime: RuntimeDep, _token: KioskToken) -> dict[str, Any]:
    now = runtime.clock_trust.status().now
    current, upcoming = runtime.roster.current_and_next(now)
    return ok(
        {"current": _session_view(runtime, current), "next": _session_view(runtime, upcoming)}
    )


@router.post("/checkin/face/start")
def face_start(body: FaceStartBody, runtime: RuntimeDep, token: KioskToken) -> dict[str, Any]:
    return ok(runtime.interactions.start_checkin(body.studentCode, token.digest))


@router.post("/checkin/face/identify")
def face_identify(runtime: RuntimeDep, token: KioskToken) -> dict[str, Any]:
    """Start a face check-in without a code. The camera opens only because someone tapped."""
    return ok(runtime.interactions.start_identify(token.digest))


@router.get("/interactions/{interaction_id}/feedback")
def feedback(interaction_id: str, runtime: RuntimeDep, token: KioskToken) -> dict[str, Any]:
    return ok(runtime.interactions.feedback(interaction_id, token.digest))


@router.post("/checkin/face/{interaction_id}/verify")
async def face_verify(
    interaction_id: str, runtime: RuntimeDep, token: KioskToken
) -> dict[str, Any]:
    return ok(await runtime.interactions.verify(interaction_id, token.digest))


@router.post("/interactions/{interaction_id}/cancel")
def cancel(interaction_id: str, runtime: RuntimeDep, token: KioskToken) -> dict[str, Any]:
    runtime.interactions.cancel(interaction_id, token.digest)
    return ok({"cancelled": True})


@router.get("/stream")
def stream(
    runtime: RuntimeDep, ticket: str = Query(min_length=16, max_length=128)
) -> StreamingResponse:
    interaction = runtime.interactions.consume_ticket(ticket)
    return StreamingResponse(
        runtime.interactions.stream(interaction),
        media_type="multipart/x-mixed-replace; boundary=frame",
        headers={"Cache-Control": "no-store", "Pragma": "no-cache"},
    )


def _staff_with_passphrase(runtime: Runtime) -> list[dict[str, str]]:
    return [
        {"memberId": m.member_id, "name": m.name, "role": m.role}
        for m in runtime.roster.all_staff()
        if m.pin_verifier
    ]


@router.get("/staff")
async def staff(runtime: RuntimeDep, _token: KioskToken) -> dict[str, Any]:
    """Staff who have set a personal kiosk passphrase. Names and roles only."""
    members = _staff_with_passphrase(runtime)
    if not members:
        # Someone may have just set the first passphrase: fetch the roster once.
        with contextlib.suppress(Exception):
            await runtime.sync.pull_roster(force=True)
        members = _staff_with_passphrase(runtime)
    members.sort(key=lambda m: m["name"].casefold())
    return ok({"staff": members})


@router.post("/checkin/pin")
def pin_checkin(body: PinCheckinBody, runtime: RuntimeDep, _token: KioskToken) -> dict[str, Any]:
    return ok(runtime.checkin.pin_checkin(body.studentCode, body.pin))
