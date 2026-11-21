import json
from dataclasses import dataclass, field
from datetime import datetime

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from attendai_vision.security.crypto import FieldCipher
from attendai_vision.storage.db import Database
from attendai_vision.storage.models import (
    BiometricTemplate,
    RosterMeta,
    RosterSession,
    RosterStaff,
    RosterStudent,
)
from attendai_vision.sync.schemas import RosterPayload, RosterSettings


def normalise_code(code: str) -> str:
    return code.strip().upper()


@dataclass(frozen=True)
class StudentRecord:
    id: str
    code: str = field(repr=False)
    display_name: str = field(repr=False)
    full_name: str = field(repr=False)
    biometric_consent: bool
    consent_changed_at: datetime | None
    pin_verifier: str | None = field(repr=False)
    pin_version: int | None


@dataclass(frozen=True)
class StaffRecord:
    member_id: str
    role: str
    name: str = field(repr=False)
    pin_verifier: str | None = field(repr=False)
    staff_code: str | None = field(default=None, repr=False)


@dataclass(frozen=True)
class SessionRecord:
    id: str
    title: str
    group_name: str | None
    starts_at: datetime
    ends_at: datetime
    window_opens_at: datetime
    window_closes_at: datetime
    late_after: datetime
    status: str
    expected_student_ids: tuple[str, ...]


@dataclass(frozen=True)
class RosterChange:
    version: str
    withdrawn_student_ids: tuple[str, ...]
    templates_deleted: int


def _student_aad(student_id: str) -> str:
    return f"roster_student:{student_id}"


def _staff_aad(member_id: str) -> str:
    return f"roster_staff:{member_id}"


class RosterService:
    def __init__(self, db: Database, cipher: FieldCipher) -> None:
        self._db = db
        self._cipher = cipher

    def code_lookup(self, code: str) -> str:
        return self._cipher.lookup(normalise_code(code))

    def apply(self, payload: RosterPayload) -> RosterChange:
        """Replace the roster atomically and delete templates of students without consent
        or no longer on the roster."""
        withdrawn = [s.id for s in payload.students if not s.biometricConsent]
        withdrawn += payload.removedStudentIds
        with self._db.session() as s:
            s.execute(delete(RosterSession))
            s.execute(delete(RosterStudent))
            s.execute(delete(RosterStaff))
            s.execute(delete(RosterMeta))
            s.add(
                RosterMeta(
                    id=1,
                    roster_version=payload.rosterVersion,
                    organization_id=payload.organizationId,
                    timezone=payload.timezone,
                    issued_at=payload.issuedAt,
                    server_time=payload.serverTime,
                    settings=payload.settings.model_dump(),
                    revoked_grant_ids=list(payload.revokedGrantIds),
                )
            )
            for sess in payload.sessions:
                s.add(
                    RosterSession(
                        id=sess.id,
                        title=sess.title,
                        group_name=sess.groupName,
                        starts_at=sess.startsAt,
                        ends_at=sess.endsAt,
                        window_opens_at=sess.windowOpensAt,
                        window_closes_at=sess.windowClosesAt,
                        late_after=sess.lateAfter,
                        status=sess.status,
                        expected_student_ids=list(sess.expectedStudentIds),
                    )
                )
            seen_codes: set[str] = set()
            for student in payload.students:
                lookup = self.code_lookup(student.code)
                if lookup in seen_codes:
                    continue
                seen_codes.add(lookup)
                secret = {
                    "code": student.code,
                    "displayName": student.displayName,
                    "fullName": student.fullName,
                    "pinVerifier": student.pin.verifier if student.pin else None,
                }
                nonce, ct = self._cipher.encrypt(
                    json.dumps(secret).encode("utf-8"), _student_aad(student.id)
                )
                s.add(
                    RosterStudent(
                        id=student.id,
                        code_lookup=lookup,
                        biometric_consent=student.biometricConsent,
                        consent_changed_at=student.consentChangedAt,
                        pin_version=student.pin.version if student.pin else None,
                        nonce=nonce,
                        ciphertext=ct,
                    )
                )
            for staff in payload.staff:
                secret = {
                    "name": staff.name,
                    "pinVerifier": staff.pinVerifier,
                    "staffCode": staff.staffCode,
                }
                nonce, ct = self._cipher.encrypt(
                    json.dumps(secret).encode("utf-8"), _staff_aad(staff.memberId)
                )
                s.add(
                    RosterStaff(
                        member_id=staff.memberId, role=staff.role, nonce=nonce, ciphertext=ct
                    )
                )
            deleted = 0
            if withdrawn:
                result = s.execute(
                    delete(BiometricTemplate).where(BiometricTemplate.student_id.in_(withdrawn))
                )
                deleted = int(getattr(result, "rowcount", 0) or 0)
        return RosterChange(payload.rosterVersion, tuple(withdrawn), deleted)

    def clear(self, s: Session) -> None:
        s.execute(delete(RosterSession))
        s.execute(delete(RosterStudent))
        s.execute(delete(RosterStaff))
        s.execute(delete(RosterMeta))

    def _decode_student(self, row: RosterStudent) -> StudentRecord:
        data = json.loads(self._cipher.decrypt(row.nonce, row.ciphertext, _student_aad(row.id)))
        return StudentRecord(
            id=row.id,
            code=data["code"],
            display_name=data["displayName"],
            full_name=data["fullName"],
            biometric_consent=row.biometric_consent,
            consent_changed_at=row.consent_changed_at,
            pin_verifier=data.get("pinVerifier"),
            pin_version=row.pin_version,
        )

    def student_by_code(self, code: str) -> StudentRecord | None:
        lookup = self.code_lookup(code)
        with self._db.session() as s:
            row = s.scalar(select(RosterStudent).where(RosterStudent.code_lookup == lookup))
            return self._decode_student(row) if row is not None else None

    def student(self, student_id: str) -> StudentRecord | None:
        with self._db.session() as s:
            row = s.get(RosterStudent, student_id)
            return self._decode_student(row) if row is not None else None

    def students(self, ids: list[str] | tuple[str, ...]) -> list[StudentRecord]:
        with self._db.session() as s:
            rows = s.scalars(select(RosterStudent).where(RosterStudent.id.in_(ids))).all()
            return [self._decode_student(r) for r in rows]

    def all_students(self) -> list[StudentRecord]:
        with self._db.session() as s:
            return [self._decode_student(r) for r in s.scalars(select(RosterStudent)).all()]

    def _decode_staff(self, row: RosterStaff) -> StaffRecord:
        data = json.loads(
            self._cipher.decrypt(row.nonce, row.ciphertext, _staff_aad(row.member_id))
        )
        return StaffRecord(
            row.member_id,
            row.role,
            data["name"],
            data.get("pinVerifier"),
            data.get("staffCode"),
        )

    def staff(self, member_id: str) -> StaffRecord | None:
        with self._db.session() as s:
            row = s.get(RosterStaff, member_id)
            return self._decode_staff(row) if row is not None else None

    def staff_by_code(self, code: str) -> StaffRecord | None:
        """Staff member with this staff ID. Codes are compared without case or spaces."""
        wanted = normalise_code(code)
        if not wanted:
            return None
        for member in self.all_staff():
            if member.staff_code and normalise_code(member.staff_code) == wanted:
                return member
        return None

    def all_staff(self) -> list[StaffRecord]:
        with self._db.session() as s:
            return [self._decode_staff(r) for r in s.scalars(select(RosterStaff)).all()]

    def sessions(self) -> list[SessionRecord]:
        with self._db.session() as s:
            rows = s.scalars(select(RosterSession).order_by(RosterSession.starts_at)).all()
            return [
                SessionRecord(
                    id=r.id,
                    title=r.title,
                    group_name=r.group_name,
                    starts_at=r.starts_at,
                    ends_at=r.ends_at,
                    window_opens_at=r.window_opens_at,
                    window_closes_at=r.window_closes_at,
                    late_after=r.late_after,
                    status=r.status,
                    expected_student_ids=tuple(r.expected_student_ids),
                )
                for r in rows
            ]

    def open_sessions(self, now: datetime) -> list[SessionRecord]:
        return [x for x in self.sessions() if x.window_opens_at <= now < x.window_closes_at]

    def current_and_next(self, now: datetime) -> tuple[SessionRecord | None, SessionRecord | None]:
        sessions = self.sessions()
        current = next((x for x in sessions if x.window_opens_at <= now < x.window_closes_at), None)
        upcoming = next((x for x in sessions if x.window_opens_at > now and x is not current), None)
        return current, upcoming

    def meta(self) -> RosterMeta | None:
        with self._db.session() as s:
            return s.get(RosterMeta, 1)

    def settings(self) -> RosterSettings:
        meta = self.meta()
        if meta is None:
            return RosterSettings()
        return RosterSettings.model_validate(meta.settings)

    def revoked_grant_ids(self) -> frozenset[str]:
        meta = self.meta()
        return frozenset(meta.revoked_grant_ids) if meta is not None else frozenset()
