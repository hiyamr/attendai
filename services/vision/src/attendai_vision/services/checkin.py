import uuid
from typing import Any

from sqlalchemy.exc import IntegrityError

from attendai_vision.errors import ApiError
from attendai_vision.security.clock import ClockStatus, ClockTrust
from attendai_vision.security.passwords import verify_secret
from attendai_vision.services.audit import AuditLog
from attendai_vision.services.device import DeviceStore
from attendai_vision.services.events import EventQueue
from attendai_vision.services.lockout import LockoutService
from attendai_vision.services.roster import RosterService, SessionRecord, StudentRecord
from attendai_vision.storage.db import Database
from attendai_vision.timeutil import Clock, iso

MAX_CLOCK_OFFSET_MS = 7 * 24 * 3600 * 1000


def rejected(reason: str, retry_after: int | None = None) -> dict[str, Any]:
    result: dict[str, Any] = {"result": "rejected", "reason": reason}
    if retry_after is not None:
        result["retryAfterSeconds"] = retry_after
    return result


def kiosk_locked() -> ApiError:
    return ApiError(
        423,
        "kiosk_locked",
        "Too many incorrect PINs. Ask a member of staff to unlock this kiosk.",
    )


class CheckinService:
    def __init__(
        self,
        *,
        db: Database,
        clock: Clock,
        clock_trust: ClockTrust,
        device: DeviceStore,
        roster: RosterService,
        events: EventQueue,
        audit: AuditLog,
        lockouts: LockoutService,
    ) -> None:
        self._db = db
        self._clock = clock
        self._clock_trust = clock_trust
        self._device = device
        self._roster = roster
        self._events = events
        self._audit = audit
        self._lockouts = lockouts

    def guard(self) -> ClockStatus:
        """Raise unless the device may record check-ins right now."""
        info = self._device.load()
        if not info.paired:
            raise ApiError(409, "not_paired", "This device has not been paired yet.")
        if info.revoked:
            raise ApiError(403, "device_revoked", "This device has been revoked.")
        status = self._clock_trust.status()
        if not status.trusted:
            raise ApiError(
                409,
                "clock_untrusted",
                "The computer clock changed unexpectedly. Reconnect to the internet to resume.",
            )
        # The server rejects events whose clockOffsetMs is beyond seven days, so don't record them.
        if abs(status.offset_ms) > MAX_CLOCK_OFFSET_MS:
            raise ApiError(
                409,
                "clock_untrusted",
                "This computer's date and time are more than a week out. "
                "Correct them in the system settings to resume check-ins.",
            )
        grant = status.grant
        if (
            grant is None
            or not status.grant_valid
            or grant.grant_id in self._roster.revoked_grant_ids()
        ):
            raise ApiError(
                409,
                "offline_authorisation_expired",
                "Offline check-in authorisation has expired. Reconnect to the internet.",
            )
        return status

    def open_sessions(self, status: ClockStatus) -> list[SessionRecord]:
        sessions = self._roster.open_sessions(status.now)
        if not sessions:
            raise ApiError(409, "no_active_session", "There is no session open for check-in.")
        return sessions

    @staticmethod
    def session_for(sessions: list[SessionRecord], student_id: str) -> SessionRecord | None:
        """The open session expecting this student; groups can share a time slot."""
        return next((x for x in sessions if student_id in x.expected_student_ids), None)

    def record(
        self,
        student: StudentRecord,
        session: SessionRecord,
        method: str,
        status: ClockStatus,
        actor_member_id: str | None = None,
    ) -> dict[str, Any]:
        """Persist the event (pending) before returning success; idempotent per student."""
        assert status.grant is not None
        captured_at = self._clock.wall()
        provisional = "late" if status.now > session.late_after else "present"
        payload = {
            "eventId": str(uuid.uuid4()),
            "sessionId": session.id,
            "studentId": student.id,
            "method": method,
            "capturedAt": iso(captured_at),
            "clockOffsetMs": status.offset_ms,
            "grantId": status.grant.grant_id,
            "actorMemberId": actor_member_id,
        }
        try:
            with self._db.session() as s:
                existing = EventQueue.find(s, session.id, student.id)
                if existing is None:
                    self._events.add(
                        s,
                        payload=payload,
                        provisional_status=provisional,
                        captured_at=captured_at,
                        now=captured_at,
                    )
                    if method == "manual":
                        self._audit.record(
                            "manual_checkin",
                            actor_member_id,
                            {"studentId": student.id, "sessionId": session.id},
                            session=s,
                        )
                    return self._success(student, provisional, iso(captured_at), already=False)
                return self._success(
                    student, existing.provisional_status, iso(existing.captured_at), already=True
                )
        except IntegrityError:
            with self._db.session() as s:
                existing = EventQueue.find(s, session.id, student.id)
                if existing is None:
                    raise
                return self._success(
                    student, existing.provisional_status, iso(existing.captured_at), already=True
                )

    @staticmethod
    def _success(
        student: StudentRecord, status: str, checked_in_at: str, *, already: bool
    ) -> dict[str, Any]:
        return {
            "result": "checked_in",
            "student": {"displayName": student.display_name},
            "status": status,
            "checkedInAt": checked_in_at,
            "alreadyCheckedIn": already,
        }

    def pin_checkin(self, code: str, pin: str) -> dict[str, Any]:
        status = self.guard()
        if not self._roster.settings().pinEnabled:
            raise ApiError(409, "pin_unavailable", "PIN check-in is turned off for this kiosk.")
        if self._lockouts.device_locked():
            raise kiosk_locked()
        sessions = self.open_sessions(status)
        key = f"student:{self._roster.code_lookup(code)}"
        retry = self._lockouts.retry_after(key)
        if retry is not None:
            return rejected("locked", retry)
        student = self._roster.student_by_code(code)
        verifier = student.pin_verifier if student is not None else None
        if student is None or not verify_secret(verifier, pin):
            locked_for = self._lockouts.record_failure(key)
            if self._lockouts.record_device_failure():
                self._audit.record("kiosk_locked", None, {"reason": "pin_failures"})
            if locked_for is not None:
                return rejected("locked", locked_for)
            return rejected("invalid_pin")
        self._lockouts.record_success(key)
        session = self.session_for(sessions, student.id)
        if session is None:
            return rejected("not_expected")
        return self.record(student, session, "pin", status)

    def manual_checkin(self, student_id: str, actor_member_id: str | None) -> dict[str, Any]:
        status = self.guard()
        if not self._roster.settings().manualEnabled:
            raise ApiError(
                409, "manual_unavailable", "Manual check-in is turned off for this kiosk."
            )
        sessions = self.open_sessions(status)
        student = self._roster.student(student_id)
        session = self.session_for(sessions, student_id)
        if student is None or session is None:
            return rejected("not_expected")
        return self.record(student, session, "manual", status, actor_member_id)
