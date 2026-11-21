"""Scoped opaque local tokens. Only SHA-256 digests are kept, and only in memory."""

import hashlib
import secrets
import threading
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from attendai_vision.timeutil import Clock

KIOSK = "kiosk"
STAFF = "staff"
BIOMETRIC_ADMIN = "biometric_admin"
DEVICE_ADMIN = "device_admin"
RECOVERY = "recovery"
ELEVATED_SCOPES = frozenset({STAFF, BIOMETRIC_ADMIN, DEVICE_ADMIN})

KIOSK_TTL = timedelta(hours=12)
ELEVATED_TTL = timedelta(minutes=5)
RECOVERY_TTL = timedelta(minutes=5)


def digest(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class TokenInfo:
    digest: str
    scopes: frozenset[str]
    expires_at: datetime
    expires_monotonic: float
    actor_member_id: str | None = None
    actor_name: str | None = field(default=None, repr=False)

    @property
    def elevated(self) -> bool:
        return bool(self.scopes & ELEVATED_SCOPES)


@dataclass(frozen=True)
class IssuedToken:
    token: str = field(repr=False)
    info: TokenInfo


class TokenStore:
    def __init__(self, clock: Clock) -> None:
        self._clock = clock
        self._tokens: dict[str, TokenInfo] = {}
        self._lock = threading.Lock()

    def issue(
        self,
        scopes: frozenset[str],
        ttl: timedelta,
        *,
        actor_member_id: str | None = None,
        actor_name: str | None = None,
    ) -> IssuedToken:
        token = secrets.token_urlsafe(32)
        info = TokenInfo(
            digest=digest(token),
            scopes=scopes,
            # Expiry is enforced on the monotonic clock so wall-clock changes cannot extend it.
            expires_at=self._clock.wall() + ttl,
            expires_monotonic=self._clock.monotonic() + ttl.total_seconds(),
            actor_member_id=actor_member_id,
            actor_name=actor_name,
        )
        with self._lock:
            self._purge()
            self._tokens[info.digest] = info
        return IssuedToken(token=token, info=info)

    def resolve(self, token: str) -> TokenInfo | None:
        key = digest(token)
        with self._lock:
            info = self._tokens.get(key)
            if info is None:
                return None
            if info.expires_monotonic <= self._clock.monotonic():
                del self._tokens[key]
                return None
            return info

    def revoke(self, token_digest: str) -> None:
        with self._lock:
            self._tokens.pop(token_digest, None)

    def revoke_elevated(self) -> list[str]:
        with self._lock:
            keys = [k for k, v in self._tokens.items() if v.elevated]
            for key in keys:
                del self._tokens[key]
            return keys

    def revoke_all(self) -> None:
        with self._lock:
            self._tokens.clear()

    def _purge(self) -> None:
        now = self._clock.monotonic()
        for key in [k for k, v in self._tokens.items() if v.expires_monotonic <= now]:
            del self._tokens[key]
