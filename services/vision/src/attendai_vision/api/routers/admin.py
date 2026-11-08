from typing import Any

from fastapi import APIRouter

from attendai_vision.api.deps import DeviceAdminToken, RecoveryToken, RuntimeDep
from attendai_vision.api.schemas import CameraBody, RecoveryBody, ok
from attendai_vision.camera.base import CameraBusyError
from attendai_vision.errors import ApiError
from attendai_vision.services import device as dev
from attendai_vision.timeutil import iso

router = APIRouter()


def _busy() -> ApiError:
    return ApiError(409, "camera_busy", "The camera is in use. Finish the current check-in first.")


@router.get("/cameras")
def cameras(runtime: RuntimeDep, _token: DeviceAdminToken) -> dict[str, Any]:
    if runtime.interactions.active:
        raise _busy()
    try:
        found = runtime.camera.discover()
    except CameraBusyError as exc:
        raise _busy() from exc
    return ok(
        {
            "cameras": [
                {"index": c.index, "name": c.name, "available": c.available} for c in found
            ],
            "selected": runtime.camera.selected,
        }
    )


@router.get("/sharing")
def sharing(runtime: RuntimeDep, _token: DeviceAdminToken) -> dict[str, Any]:
    """This kiosk's key fingerprint, to compare with the dashboard before approving it."""
    return ok({**runtime.sharing.status(), "fingerprint": runtime.sharing.fingerprint()})


@router.put("/camera")
def select_camera(body: CameraBody, runtime: RuntimeDep, token: DeviceAdminToken) -> dict[str, Any]:
    if runtime.interactions.active:
        raise _busy()
    try:
        runtime.camera.select(body.index)
    except CameraBusyError as exc:
        raise _busy() from exc
    runtime.device.set_value(dev.CAMERA_INDEX, str(body.index))
    runtime.audit.record("camera_changed", token.actor_member_id, {"index": body.index})
    return ok({"selected": body.index})


@router.post("/sync")
async def sync(runtime: RuntimeDep, token: DeviceAdminToken) -> dict[str, Any]:
    runtime.audit.record("manual_sync", token.actor_member_id)
    result = await runtime.sync.sync_now()
    return ok({"pushed": result.pushed, "pulled": result.pulled, "error": result.error})


@router.get("/events/local")
def local_events(runtime: RuntimeDep, _token: DeviceAdminToken) -> dict[str, Any]:
    events = runtime.events.recent()
    names = {
        s.id: s.display_name for s in runtime.roster.students(list({e.student_id for e in events}))
    }
    return ok(
        {
            "events": [
                {
                    "eventId": e.event_id,
                    "studentDisplayName": names.get(e.student_id),
                    "method": e.method,
                    "capturedAt": iso(e.captured_at),
                    "status": e.status,
                    "outcome": e.outcome,
                    "reason": e.reason,
                }
                for e in events
            ]
        }
    )


@router.post("/recovery")
async def recovery(body: RecoveryBody, runtime: RuntimeDep, token: RecoveryToken) -> dict[str, Any]:
    uploaded = await runtime.sync.recover(body.recoveryCode, token.actor_member_id)
    return ok({"uploaded": uploaded})
