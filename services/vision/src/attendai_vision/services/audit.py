import uuid
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from attendai_vision.storage.db import Database
from attendai_vision.storage.models import AuditEntry
from attendai_vision.timeutil import Clock, iso

HEARTBEAT_AUDIT_LIMIT = 200


class AuditLog:
    """Local audit of privileged actions; details carry ids only, never names or secrets."""

    def __init__(self, db: Database, clock: Clock) -> None:
        self._db = db
        self._clock = clock

    def record(
        self,
        action: str,
        actor_member_id: str | None = None,
        detail: dict[str, Any] | None = None,
        *,
        session: Session | None = None,
    ) -> None:
        entry = AuditEntry(
            id=str(uuid.uuid4()),
            action=action,
            actor_member_id=actor_member_id,
            at=self._clock.wall(),
            detail=detail or {},
        )
        if session is not None:
            session.add(entry)
            return
        with self._db.session() as s:
            s.add(entry)

    def pending_upload(self, limit: int = HEARTBEAT_AUDIT_LIMIT) -> list[dict[str, Any]]:
        with self._db.session() as s:
            rows = s.scalars(
                select(AuditEntry)
                .where(AuditEntry.uploaded_at.is_(None))
                .order_by(AuditEntry.at)
                .limit(limit)
            ).all()
            return [
                {
                    "id": r.id,
                    "action": r.action,
                    "actorMemberId": r.actor_member_id,
                    "at": iso(r.at),
                    "detail": r.detail,
                }
                for r in rows
            ]

    def mark_uploaded(self, ids: list[str]) -> None:
        if not ids:
            return
        with self._db.session() as s:
            s.execute(
                update(AuditEntry)
                .where(AuditEntry.id.in_(ids))
                .values(uploaded_at=self._clock.wall())
            )

    def actions(self) -> list[str]:
        with self._db.session() as s:
            return list(s.scalars(select(AuditEntry.action).order_by(AuditEntry.at)).all())
