from collections.abc import Mapping
from datetime import datetime, timedelta

from pydantic import ValidationError
from sqlalchemy import delete
from sqlalchemy.exc import IntegrityError

from attendai_vision.security.jws import JwsError, verify_compact
from attendai_vision.storage.db import Database
from attendai_vision.storage.models import UsedNonce
from attendai_vision.sync.schemas import ElevationPayload

MAX_GRANT_LIFETIME = timedelta(minutes=5)
CLOCK_SKEW = timedelta(seconds=60)
ROLE_SCOPES: Mapping[str, frozenset[str]] = {
    "owner": frozenset({"staff", "biometric_admin", "device_admin"}),
    "admin": frozenset({"staff", "biometric_admin", "device_admin"}),
    "tutor": frozenset({"staff", "biometric_admin"}),
}


class ElevationError(Exception):
    pass


class ElevationVerifier:
    def __init__(self, db: Database) -> None:
        self._db = db

    def verify(
        self,
        token: str,
        *,
        keys: Mapping[str, str],
        device_id: str,
        organization_id: str,
        now: datetime,
    ) -> ElevationPayload:
        try:
            raw = verify_compact(
                token, keys, payload_typ="attendai.elevation", header_typ_required=False
            )
            grant = ElevationPayload.model_validate(raw)
        except (JwsError, ValidationError) as exc:
            raise ElevationError("elevation grant is not valid") from exc
        if grant.deviceId != device_id:
            raise ElevationError("elevation grant was issued for another device")
        if grant.organizationId != organization_id:
            raise ElevationError("elevation grant was issued for another organisation")
        if grant.expiresAt - grant.issuedAt > MAX_GRANT_LIFETIME:
            raise ElevationError("elevation grant lifetime is too long")
        if grant.issuedAt > now + CLOCK_SKEW:
            raise ElevationError("elevation grant is not yet valid")
        if grant.expiresAt <= now:
            raise ElevationError("elevation grant has expired")
        if not set(grant.scopes) <= ROLE_SCOPES[grant.role]:
            raise ElevationError("member role does not allow the requested scope")
        self._consume_nonce(grant.nonce, grant.expiresAt, now)
        return grant

    def _consume_nonce(self, nonce: str, expires_at: datetime, now: datetime) -> None:
        try:
            with self._db.session() as s:
                s.execute(delete(UsedNonce).where(UsedNonce.expires_at < now - CLOCK_SKEW))
                s.add(UsedNonce(nonce=nonce, expires_at=expires_at + CLOCK_SKEW))
        except IntegrityError as exc:
            raise ElevationError("elevation grant has already been used") from exc
