from datetime import UTC, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.engine import Dialect
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.types import TypeDecorator


class UtcDateTime(TypeDecorator[datetime]):
    """Stores naive UTC in SQLite and always returns timezone-aware UTC datetimes."""

    impl = DateTime
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("naive datetimes are not accepted")
        return value.astimezone(UTC).replace(tzinfo=None)

    def process_result_value(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        return value.replace(tzinfo=UTC) if value is not None else None


class Base(DeclarativeBase):
    pass


class DeviceConfig(Base):
    """Key/value store for pairing state, pinned keys and local settings (no secrets)."""

    __tablename__ = "device_config"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str] = mapped_column(Text)


class RosterMeta(Base):
    __tablename__ = "roster_meta"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    roster_version: Mapped[str] = mapped_column(String(128))
    organization_id: Mapped[str] = mapped_column(String(128))
    timezone: Mapped[str] = mapped_column(String(64))
    issued_at: Mapped[datetime] = mapped_column(UtcDateTime)
    server_time: Mapped[datetime] = mapped_column(UtcDateTime)
    settings: Mapped[dict[str, object]] = mapped_column(JSON)
    revoked_grant_ids: Mapped[list[str]] = mapped_column(JSON)


class RosterSession(Base):
    __tablename__ = "roster_session"

    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    title: Mapped[str] = mapped_column(Text)
    group_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    starts_at: Mapped[datetime] = mapped_column(UtcDateTime)
    ends_at: Mapped[datetime] = mapped_column(UtcDateTime)
    window_opens_at: Mapped[datetime] = mapped_column(UtcDateTime)
    window_closes_at: Mapped[datetime] = mapped_column(UtcDateTime)
    late_after: Mapped[datetime] = mapped_column(UtcDateTime)
    status: Mapped[str] = mapped_column(String(16))
    expected_student_ids: Mapped[list[str]] = mapped_column(JSON)


class RosterStudent(Base):
    """Personal fields (code, names, PIN verifier) live only in the encrypted blob."""

    __tablename__ = "roster_student"

    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    code_lookup: Mapped[str] = mapped_column(String(64), unique=True)
    biometric_consent: Mapped[bool] = mapped_column(Boolean)
    consent_changed_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    pin_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    nonce: Mapped[bytes] = mapped_column(LargeBinary)
    ciphertext: Mapped[bytes] = mapped_column(LargeBinary)


class RosterStaff(Base):
    __tablename__ = "roster_staff"

    member_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    role: Mapped[str] = mapped_column(String(16))
    nonce: Mapped[bytes] = mapped_column(LargeBinary)
    ciphertext: Mapped[bytes] = mapped_column(LargeBinary)


class BiometricTemplate(Base):
    __tablename__ = "biometric_template"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    student_id: Mapped[str] = mapped_column(String(128), index=True)
    model_id: Mapped[str] = mapped_column(String(64))
    template_version: Mapped[int] = mapped_column(Integer)
    nonce: Mapped[bytes] = mapped_column(LargeBinary)
    ciphertext: Mapped[bytes] = mapped_column(LargeBinary)
    created_at: Mapped[datetime] = mapped_column(UtcDateTime)


class AttendanceEvent(Base):
    __tablename__ = "attendance_event"
    __table_args__ = (
        UniqueConstraint("session_id", "student_id", name="uq_attendance_event_session_student"),
        Index("ix_attendance_event_status_next", "status", "next_attempt_at"),
    )

    event_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    session_id: Mapped[str] = mapped_column(String(128))
    student_id: Mapped[str] = mapped_column(String(128))
    method: Mapped[str] = mapped_column(String(16))
    captured_at: Mapped[datetime] = mapped_column(UtcDateTime)
    provisional_status: Mapped[str] = mapped_column(String(16))
    # Canonical JSON of the server payload, AES-256-GCM encrypted with the event id as AAD.
    payload: Mapped[bytes] = mapped_column(LargeBinary)
    payload_nonce: Mapped[bytes] = mapped_column(LargeBinary)
    payload_hash: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(16))
    outcome: Mapped[str | None] = mapped_column(String(32), nullable=True)
    server_status: Mapped[str | None] = mapped_column(String(16), nullable=True)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    next_attempt_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UtcDateTime)
    sent_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)


class PinAttempt(Base):
    __tablename__ = "pin_attempt"

    key: Mapped[str] = mapped_column(String(96), primary_key=True)
    failures: Mapped[int] = mapped_column(Integer, default=0)
    lockout_level: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(UtcDateTime)


class DevicePinFailure(Base):
    __tablename__ = "device_pin_failure"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    at: Mapped[datetime] = mapped_column(UtcDateTime, index=True)


class AuditEntry(Base):
    __tablename__ = "audit_log"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    action: Mapped[str] = mapped_column(String(64))
    actor_member_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    at: Mapped[datetime] = mapped_column(UtcDateTime, index=True)
    detail: Mapped[dict[str, object]] = mapped_column(JSON)
    uploaded_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)


class UsedNonce(Base):
    __tablename__ = "used_grant_nonce"

    nonce: Mapped[str] = mapped_column(String(256), primary_key=True)
    expires_at: Mapped[datetime] = mapped_column(UtcDateTime, index=True)


class ClockState(Base):
    __tablename__ = "clock_state"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    last_sync_server_time: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    last_sync_wall_time: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    clock_offset_ms: Mapped[int] = mapped_column(Integer, default=0)
    wall_high_water: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    monotonic_elapsed_s: Mapped[float] = mapped_column(Float, default=0.0)
    untrusted: Mapped[bool] = mapped_column(Boolean, default=False)
    grant_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    grant_issued_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    grant_expires_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
