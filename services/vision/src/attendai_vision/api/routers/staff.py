from typing import Any

from fastapi import APIRouter, Query

from attendai_vision.api.deps import BiometricAdminToken, RuntimeDep, StaffToken
from attendai_vision.api.schemas import EnrolStartBody, ManualCheckinBody, ok

router = APIRouter()


@router.post("/checkin/manual")
def manual_checkin(
    body: ManualCheckinBody, runtime: RuntimeDep, token: StaffToken
) -> dict[str, Any]:
    return ok(runtime.checkin.manual_checkin(body.studentId, token.actor_member_id))


@router.get("/students")
def students(
    runtime: RuntimeDep,
    _token: StaffToken,
    q: str | None = Query(default=None, max_length=64),
) -> dict[str, Any]:
    now = runtime.clock_trust.status().now
    current, upcoming = runtime.roster.current_and_next(now)
    session = current or upcoming
    if session is None:
        return ok({"students": []})
    assert runtime.models is not None
    provider = runtime.models.provider
    enrolled = (
        runtime.templates.enrolled_student_ids(provider.model_id, provider.template_version)
        if provider is not None
        else set()
    )
    checked_in = runtime.events.checked_in_student_ids(session.id)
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
        for s in runtime.roster.students(session.expected_student_ids)
        if not needle or needle in s.full_name.casefold() or needle in s.code.casefold()
    ]
    rows.sort(key=lambda r: str(r["fullName"]).casefold())
    return ok({"students": rows})


@router.post("/enrol/start")
def enrol_start(
    body: EnrolStartBody, runtime: RuntimeDep, token: BiometricAdminToken
) -> dict[str, Any]:
    return ok(
        runtime.interactions.start_enrolment(body.studentId, token.digest, token.actor_member_id)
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
    runtime.audit.record(
        "template_deleted", token.actor_member_id, {"studentId": student_id, "count": deleted}
    )
    return ok({"deleted": deleted > 0})
