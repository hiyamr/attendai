"""Persistent PIN attempt counters.

Per key (student code, staff member or the admin passphrase): 5 failures lock the key for
15 minutes, doubling on each repeat lockout. Device-wide: 20 PIN failures within 10
minutes lock the kiosk until a staff or device admin elevation clears it.
"""

import math
from collections.abc import Callable
from datetime import datetime, timedelta

from sqlalchemy import delete, func, select

from attendai_vision.storage import kv
from attendai_vision.storage.db import Database
from attendai_vision.storage.models import DevicePinFailure, PinAttempt

KEY_FAILURE_LIMIT = 5
BASE_LOCKOUT = timedelta(minutes=15)
MAX_LOCKOUT = timedelta(hours=24)
DEVICE_FAILURE_LIMIT = 20
DEVICE_WINDOW = timedelta(minutes=10)
KIOSK_LOCKED_KEY = "kiosk_locked"


class LockoutService:
    def __init__(self, db: Database, now: Callable[[], datetime]) -> None:
        self._db = db
        self._now = now

    def retry_after(self, key: str) -> int | None:
        now = self._now()
        with self._db.session() as s:
            row = s.get(PinAttempt, key)
            if row is None or row.locked_until is None or row.locked_until <= now:
                return None
            return max(1, math.ceil((row.locked_until - now).total_seconds()))

    def record_failure(self, key: str) -> int | None:
        """Count a failure; returns seconds until retry if the key is now locked."""
        now = self._now()
        with self._db.session() as s:
            row = s.get(PinAttempt, key)
            if row is None:
                row = PinAttempt(key=key, failures=0, lockout_level=0, updated_at=now)
                s.add(row)
            if row.locked_until is not None and row.locked_until <= now:
                row.locked_until = None
            row.failures += 1
            row.updated_at = now
            if row.failures >= KEY_FAILURE_LIMIT:
                duration = min(BASE_LOCKOUT * (1 << min(row.lockout_level, 8)), MAX_LOCKOUT)
                row.lockout_level += 1
                row.failures = 0
                row.locked_until = now + duration
                return math.ceil(duration.total_seconds())
            return None

    def record_success(self, key: str) -> None:
        with self._db.session() as s:
            s.execute(delete(PinAttempt).where(PinAttempt.key == key))

    def device_locked(self) -> bool:
        with self._db.session() as s:
            return kv.get(s, KIOSK_LOCKED_KEY) == "1"

    def record_device_failure(self) -> bool:
        """Returns True if this failure locked the kiosk."""
        now = self._now()
        with self._db.session() as s:
            s.add(DevicePinFailure(at=now))
            s.execute(delete(DevicePinFailure).where(DevicePinFailure.at < now - DEVICE_WINDOW))
            s.flush()
            recent = int(
                s.scalar(
                    select(func.count())
                    .select_from(DevicePinFailure)
                    .where(DevicePinFailure.at >= now - DEVICE_WINDOW)
                )
                or 0
            )
            if recent >= DEVICE_FAILURE_LIMIT and kv.get(s, KIOSK_LOCKED_KEY) != "1":
                kv.put(s, KIOSK_LOCKED_KEY, "1")
                return True
            return False

    def clear_device_lock(self) -> bool:
        with self._db.session() as s:
            was_locked = kv.get(s, KIOSK_LOCKED_KEY) == "1"
            kv.remove(s, KIOSK_LOCKED_KEY)
            s.execute(delete(DevicePinFailure))
            return was_locked
