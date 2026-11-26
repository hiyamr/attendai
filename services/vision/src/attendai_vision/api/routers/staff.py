import asyncio
from typing import Any, Literal

from fastapi import APIRouter, Query

from attendai_vision.api.deps import (
    BiometricAdminToken,
    RuntimeDep,
    StaffOrBiometricToken,
    StaffToken,
)
from attendai_vision.api.schemas import EnrolStartBody, ManualCheckinBody, ok
from attendai_vision.errors import forbidden_scope

router = APIRouter()


@router.post("/checkin/manual")
def manual_checkin(
    body: ManualCheckinBody, runtime: RuntimeDep, token: StaffToken
) -> dict[str, Any]:
    return ok(runtime.checkin.manual_checkin(body.studentId, token.actor_member_id))


@router.get("/students")
async def students(
    runtime: RuntimeDep,
    token: StaffOrBiometricToken,
    q: str | None = Query(default=None, max_length=64),
    purpose: Literal["checkin", "enrolment"] = "checkin",
) -> dict[str, Any]:
    """Students for staff tools. Check-in lists the open sessions' (or the next session's)
    students; enrolment lists everyone this device holds, since it isn't tied to a session."""
    scope = "biometric_admin" if purpose == "enrolment" else "staff"
    if scope not in token.scopes:
        raise forbidden_scope()
    # Students added on the server moments ago should be there to pick.
    await runtime.sync.refresh_roster()
    now = runtime.clock_trust.status().now
    _, upcoming = runtime.roster.current_and_next(now)
    sessions = runtime.roster.open_sessions(now) or ([upcoming] if upcoming else [])
    if purpose == "checkin" and not sessions:
        return ok({"students": []})
    assert runtime.models is not None
    provider = runtime.models.provider
    enrolled = (
        runtime.templates.enrolled_student_ids(provider.model_id, provider.template_version)
        if provider is not None
        else set()
    )
    checked_in = {sid for x in sessions for sid in runtime.events.checked_in_student_ids(x.id)}
    roster = (
        runtime.roster.all_students()
        if purpose == "enrolment"
        else runtime.roster.students([sid for x in sessions for sid in x.expected_student_ids])
    )
    needle = (q or "").strip().casefold()
    rows = [
        {
            "id": s.id,
            "code": s.code,
            "fullName": s.full_name,
            "enrolled": s.id in enrolled,
            "biometricConsent": s.biometric_consent,
            "checkedIn": s.id in checked_in,
        }
        for s in roster
        if not needle or needle in s.full_name.casefold() or needle in s.code.casefold()
    ]
    rows.sort(key=lambda r: str(r["fullName"]).casefold())
    return ok({"students": rows})


@router.post("/enrol/start")
async def enrol_start(
    body: EnrolStartBody, runtime: RuntimeDep, token: BiometricAdminToken
) -> dict[str, Any]:
    known = runtime.roster.student(body.studentId)
    if known is None or not known.biometric_consent:
        # The student, their session or their consent may have changed on the server moments ago.
        await runtime.sync.refresh_roster()
    # Opening the camera blocks, so keep it off the event loop.
    return ok(
        await asyncio.to_thread(
            runtime.interactions.start_enrolment,
            body.studentId,
            token.digest,
            token.actor_member_id,
        )
    )


@router.post("/enrol/{interaction_id}/capture")
async def enrol_capture(
    interaction_id: str, runtime: RuntimeDep, token: BiometricAdminToken
) -> dict[str, Any]:
    return ok(await runtime.interactions.capture(interaction_id, token.digest))


@router.delete("/enrol/{student_id}")
def enrol_delete(
    student_id: str, runtime: RuntimeDep, token: BiometricAdminToken
) -> dict[str, Any]:
    deleted = runtime.templates.delete(student_id)
    runtime.sharing.deleted(student_id)
    runtime.audit.record(
        "template_deleted", token.actor_member_id, {"studentId": student_id, "count": deleted}
    )
    return ok({"deleted": deleted > 0})
