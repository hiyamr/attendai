"""Durable attendance event queue (authoritative while offline)."""

import hashlib
import json
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.orm import Session

from attendai_vision.security.crypto import FieldCipher
from attendai_vision.storage.db import Database
from attendai_vision.storage.models import AttendanceEvent
from attendai_vision.sync.schemas import EventResult

PENDING = "pending"
SENT = "sent"
FAILED = "failed"
QUARANTINED = "quarantined"
FINAL_FAILURE_OUTCOMES = frozenset({"rejected", "conflict"})
MAX_BATCH = 200


def canonical_json(payload: dict[str, Any]) -> bytes:
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode(
        "utf-8"
    )


def _aad(event_id: str) -> str:
    return f"attendance_event:{event_id}"


@dataclass(frozen=True)
class LocalEvent:
    event_id: str
    session_id: str
    student_id: str
    method: str
    captured_at: datetime
    provisional_status: str
    status: str
    outcome: str | None
    reason: str | None


class EventQueue:
    def __init__(self, db: Database, cipher: FieldCipher) -> None:
        self._db = db
        self._cipher = cipher

    def add(
        self,
        s: Session,
        *,
        payload: dict[str, Any],
        provisional_status: str,
        captured_at: datetime,
        now: datetime,
    ) -> AttendanceEvent:
        event_id = str(payload["eventId"])
        body = canonical_json(payload)
        nonce, ct = self._cipher.encrypt(body, _aad(event_id))
        row = AttendanceEvent(
            event_id=event_id,
            session_id=str(payload["sessionId"]),
            student_id=str(payload["studentId"]),
            method=str(payload["method"]),
            captured_at=captured_at,
            provisional_status=provisional_status,
            payload=ct,
            payload_nonce=nonce,
            payload_hash=hashlib.sha256(body).hexdigest(),
            status=PENDING,
            attempts=0,
            next_attempt_at=None,
            created_at=now,
        )
        s.add(row)
        s.flush()
        return row

    @staticmethod
    def find(s: Session, session_id: str, student_id: str) -> AttendanceEvent | None:
        return s.scalar(
            select(AttendanceEvent).where(
                AttendanceEvent.session_id == session_id,
                AttendanceEvent.student_id == student_id,
            )
        )

    def _payload(self, row: AttendanceEvent) -> dict[str, Any]:
        body = self._cipher.decrypt(row.payload_nonce, row.payload, _aad(row.event_id))
        if hashlib.sha256(body).hexdigest() != row.payload_hash:
            raise ValueError("event payload hash mismatch")
        result: dict[str, Any] = json.loads(body)
        return result

    def due(self, now: datetime, limit: int = MAX_BATCH) -> list[dict[str, Any]]:
        with self._db.session() as s:
            rows = s.scalars(
                select(AttendanceEvent)
                .where(
                    AttendanceEvent.status == PENDING,
                    or_(
                        AttendanceEvent.next_attempt_at.is_(None),
                        AttendanceEvent.next_attempt_at <= now,
                    ),
                )
                .order_by(AttendanceEvent.created_at)
                .limit(min(limit, MAX_BATCH))
            ).all()
            return [self._payload(r) for r in rows]

    def acknowledge(self, results: Iterable[EventResult], sent_ids: set[str], now: datetime) -> int:
        """Mark acknowledged events final in one transaction. Unknown ids are ignored."""
        count = 0
        with self._db.session() as s:
            for result in results:
                if result.eventId not in sent_ids:
                    continue
                row = s.get(AttendanceEvent, result.eventId)
                if row is None or row.status != PENDING:
                    continue
                row.status = FAILED if result.outcome in FINAL_FAILURE_OUTCOMES else SENT
                row.outcome = result.outcome
                row.server_status = result.status
                row.reason = result.reason
                row.sent_at = now
                row.next_attempt_at = None
                count += 1
        return count

    def defer(
        self, event_ids: Iterable[str], now: datetime, delay: Callable[[int], timedelta]
    ) -> None:
        with self._db.session() as s:
            for event_id in event_ids:
                row = s.get(AttendanceEvent, event_id)
                if row is None or row.status != PENDING:
                    continue
                row.attempts += 1
                row.next_attempt_at = now + delay(row.attempts)

    @staticmethod
    def quarantine_unsent(s: Session) -> int:
        result = s.execute(
            update(AttendanceEvent)
            .where(AttendanceEvent.status == PENDING)
            .values(status=QUARANTINED, next_attempt_at=None)
        )
        return int(getattr(result, "rowcount", 0) or 0)

    def quarantined_payloads(self) -> list[dict[str, Any]]:
        with self._db.session() as s:
            rows = s.scalars(
                select(AttendanceEvent)
                .where(AttendanceEvent.status == QUARANTINED)
                .order_by(AttendanceEvent.created_at)
            ).all()
            return [self._payload(r) for r in rows]

    def delete_quarantined(self, event_ids: list[str]) -> int:
        with self._db.session() as s:
            result = s.execute(
                delete(AttendanceEvent).where(
                    AttendanceEvent.event_id.in_(event_ids),
                    AttendanceEvent.status == QUARANTINED,
                )
            )
            return int(getattr(result, "rowcount", 0) or 0)

    def counts(self) -> dict[str, int]:
        with self._db.session() as s:
            rows = s.execute(
                select(AttendanceEvent.status, func.count()).group_by(AttendanceEvent.status)
            ).all()
            counts = {PENDING: 0, SENT: 0, FAILED: 0, QUARANTINED: 0}
            counts.update({status: int(n) for status, n in rows})
            return counts

    def checked_in_student_ids(self, session_id: str) -> set[str]:
        with self._db.session() as s:
            return set(
                s.scalars(
                    select(AttendanceEvent.student_id).where(
                        AttendanceEvent.session_id == session_id
                    )
                ).all()
            )

    def recent(self, limit: int = 500) -> list[LocalEvent]:
        with self._db.session() as s:
            rows = s.scalars(
                select(AttendanceEvent).order_by(AttendanceEvent.created_at.desc()).limit(limit)
            ).all()
            return [
                LocalEvent(
                    event_id=r.event_id,
                    session_id=r.session_id,
                    student_id=r.student_id,
                    method=r.method,
                    captured_at=r.captured_at,
                    provisional_status=r.provisional_status,
                    status=r.status,
                    outcome=r.outcome,
                    reason=r.reason,
                )
                for r in rows
            ]
