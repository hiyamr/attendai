"""Clock trust and offline grant accounting.

Offline elapsed time is the larger of wall-clock elapsed and accumulated monotonic uptime
since the last successful sync. Monotonic uptime is checkpointed to SQLite so a restart
cannot reset it, and a wall clock that moves backwards past its high-water mark by more
than five minutes marks the clock untrusted until the next successful sync.
"""

import threading
from dataclasses import dataclass
from datetime import datetime, timedelta

from attendai_vision.log import get_logger
from attendai_vision.storage.db import Database
from attendai_vision.storage.models import ClockState
from attendai_vision.timeutil import Clock, as_utc

ROLLBACK_TOLERANCE = timedelta(minutes=5)
CHECKPOINT_INTERVAL_S = 60.0

log = get_logger(__name__)


@dataclass(frozen=True)
class Grant:
    grant_id: str
    issued_at: datetime
    expires_at: datetime


@dataclass(frozen=True)
class ClockStatus:
    trusted: bool
    synced: bool
    now: datetime
    offset_ms: int
    offline_elapsed: timedelta | None
    last_sync_at: datetime | None
    grant: Grant | None

    @property
    def grant_valid(self) -> bool:
        return self.trusted and self.grant is not None and self.now < self.grant.expires_at


class ClockTrust:
    def __init__(self, db: Database, clock: Clock) -> None:
        self._db = db
        self._clock = clock
        self._lock = threading.Lock()
        with db.session() as s:
            state = s.get(ClockState, 1)
            if state is None:
                state = ClockState(
                    id=1, clock_offset_ms=0, monotonic_elapsed_s=0.0, untrusted=False
                )
                s.add(state)
                s.flush()
            self._last_server = _opt(state.last_sync_server_time)
            self._last_wall = _opt(state.last_sync_wall_time)
            self._offset_ms = state.clock_offset_ms
            self._high_water = _opt(state.wall_high_water)
            self._untrusted = state.untrusted
            self._grant = (
                Grant(state.grant_id, as_utc(state.grant_issued_at), as_utc(state.grant_expires_at))
                if state.grant_id and state.grant_issued_at and state.grant_expires_at
                else None
            )
            elapsed_at_start = state.monotonic_elapsed_s
        self._elapsed_base = elapsed_at_start
        self._mono_base = clock.monotonic()
        self._last_checkpoint = self._mono_base
        self.checkpoint()

    def _monotonic_elapsed(self) -> float:
        return self._elapsed_base + max(0.0, self._clock.monotonic() - self._mono_base)

    def _observe_wall(self, wall: datetime) -> bool:
        """Returns True when the trust state changed and must be persisted now."""
        changed = False
        rolled_back = self._high_water is not None and wall < self._high_water - ROLLBACK_TOLERANCE
        if rolled_back and not self._untrusted:
            log.warning("wall clock moved backwards; check-ins paused until next sync")
            self._untrusted = True
            changed = True
        if self._high_water is None or wall > self._high_water:
            self._high_water = wall
        return changed

    def status(self) -> ClockStatus:
        with self._lock:
            wall = self._clock.wall()
            if self._observe_wall(wall):
                self._persist(wall)
            elapsed: timedelta | None = None
            now = wall
            if self._last_server is not None and self._last_wall is not None:
                wall_elapsed = wall - self._last_wall
                mono_elapsed = timedelta(seconds=self._monotonic_elapsed())
                elapsed = max(wall_elapsed, mono_elapsed)
                now = self._last_server + elapsed
            if self._clock.monotonic() - self._last_checkpoint >= CHECKPOINT_INTERVAL_S:
                self._persist(wall)
            return ClockStatus(
                trusted=not self._untrusted,
                synced=self._last_server is not None,
                now=now,
                offset_ms=self._offset_ms,
                offline_elapsed=elapsed,
                last_sync_at=self._last_server,
                grant=self._grant,
            )

    def checkpoint(self) -> None:
        with self._lock:
            wall = self._clock.wall()
            self._observe_wall(wall)
            self._persist(wall)

    def _persist(self, wall: datetime) -> None:
        elapsed = self._monotonic_elapsed()
        mono = self._clock.monotonic()
        self._elapsed_base = elapsed
        self._mono_base = mono
        self._last_checkpoint = mono
        with self._db.session() as s:
            state = s.get(ClockState, 1)
            assert state is not None
            state.wall_high_water = self._high_water
            state.monotonic_elapsed_s = elapsed
            state.untrusted = self._untrusted

    def record_sync(self, server_time: datetime, sent_at: datetime, received_at: datetime) -> None:
        with self._lock:
            midpoint = sent_at + (received_at - sent_at) / 2
            self._offset_ms = int((server_time - midpoint).total_seconds() * 1000)
            self._last_server = server_time + (received_at - midpoint)
            self._last_wall = received_at
            self._untrusted = False
            self._high_water = received_at
            self._elapsed_base = 0.0
            self._mono_base = self._clock.monotonic()
            self._last_checkpoint = self._mono_base
            with self._db.session() as s:
                state = s.get(ClockState, 1)
                assert state is not None
                state.last_sync_server_time = self._last_server
                state.last_sync_wall_time = self._last_wall
                state.clock_offset_ms = self._offset_ms
                state.wall_high_water = self._high_water
                state.monotonic_elapsed_s = 0.0
                state.untrusted = False

    def set_grant(self, grant: Grant) -> bool:
        with self._lock:
            if self._grant is not None and grant.issued_at < self._grant.issued_at:
                return False
            self._grant = grant
            with self._db.session() as s:
                state = s.get(ClockState, 1)
                assert state is not None
                state.grant_id = grant.grant_id
                state.grant_issued_at = grant.issued_at
                state.grant_expires_at = grant.expires_at
            return True

    def clear_grant(self) -> None:
        with self._lock:
            self._grant = None
            with self._db.session() as s:
                state = s.get(ClockState, 1)
                assert state is not None
                state.grant_id = None
                state.grant_issued_at = None
                state.grant_expires_at = None


def _opt(value: datetime | None) -> datetime | None:
    return as_utc(value) if value is not None else None
