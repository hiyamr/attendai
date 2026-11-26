import json
import uuid
from dataclasses import dataclass, field
from datetime import datetime
from typing import Literal

from sqlalchemy import select

from attendai_vision.errors import ApiError
from attendai_vision.services.lockout import KIOSK_LOCKED_KEY
from attendai_vision.storage import kv
from attendai_vision.storage.db import Database
from attendai_vision.storage.models import DeviceConfig
from attendai_vision.timeutil import iso, parse_iso

INSTALL_ID = "install_id"
DEVICE_ID = "device_id"
ORGANIZATION_ID = "organization_id"
ORGANIZATION_NAME = "organization_name"
DEVICE_NAME = "device_name"
SIGNING_KEYS = "signing_keys"
ADMIN_HASH = "admin_passphrase_hash"
CAMERA_INDEX = "camera_index"
REVOKED = "revoked"
KEY_CHECK = "key_check"
LAST_SYNC_AT = "last_sync_at"
LAST_CONTACT_AT = "last_contact_at"
ROSTER_ETAG = "roster_etag"
CONSENT_CONFIRMED_AT = "consent_confirmed_at"

PAIRING_KEYS = (
    DEVICE_ID,
    ORGANIZATION_ID,
    ORGANIZATION_NAME,
    DEVICE_NAME,
    SIGNING_KEYS,
    ADMIN_HASH,
    REVOKED,
    KIOSK_LOCKED_KEY,
    LAST_SYNC_AT,
    LAST_CONTACT_AT,
    ROSTER_ETAG,
    CONSENT_CONFIRMED_AT,
)
_INFO_KEYS = (
    INSTALL_ID,
    DEVICE_ID,
    ORGANIZATION_ID,
    ORGANIZATION_NAME,
    DEVICE_NAME,
    SIGNING_KEYS,
    REVOKED,
    CAMERA_INDEX,
    LAST_SYNC_AT,
    LAST_CONTACT_AT,
    ROSTER_ETAG,
)


@dataclass(frozen=True)
class DeviceInfo:
    install_id: str
    device_id: str | None
    organization_id: str | None
    organization_name: str | None
    device_name: str | None
    signing_keys: dict[str, str] = field(repr=False)
    revoked: bool
    camera_index: int | None
    last_sync_at: datetime | None
    last_contact_at: datetime | None
    roster_etag: str | None

    @property
    def paired(self) -> bool:
        return self.device_id is not None


class DeviceStore:
    def __init__(self, db: Database) -> None:
        self._db = db
        with db.session() as s:
            if kv.get(s, INSTALL_ID) is None:
                kv.put(s, INSTALL_ID, uuid.uuid4().hex)

    def load(self) -> DeviceInfo:
        with self._db.session() as s:
            v: dict[str, str] = dict(
                s.execute(
                    select(DeviceConfig.key, DeviceConfig.value).where(
                        DeviceConfig.key.in_(_INFO_KEYS)
                    )
                ).all()
            )
        camera = v.get(CAMERA_INDEX)
        last_sync = v.get(LAST_SYNC_AT)
        last_contact = v.get(LAST_CONTACT_AT)
        return DeviceInfo(
            install_id=v.get(INSTALL_ID) or "",
            device_id=v.get(DEVICE_ID),
            organization_id=v.get(ORGANIZATION_ID),
            organization_name=v.get(ORGANIZATION_NAME),
            device_name=v.get(DEVICE_NAME),
            signing_keys=json.loads(v.get(SIGNING_KEYS, "null")) or {},
            revoked=v.get(REVOKED) == "1",
            camera_index=int(camera) if camera is not None else None,
            last_sync_at=parse_iso(last_sync) if last_sync else None,
            last_contact_at=parse_iso(last_contact) if last_contact else None,
            roster_etag=v.get(ROSTER_ETAG),
        )

    def require_paired(
        self, *, revoked: Literal["error", "unpaired", "ok"] = "error"
    ) -> DeviceInfo:
        """Raise unless the device is paired; ``revoked`` picks how a revoked device answers."""
        info = self.load()
        unpaired = not info.paired or info.organization_id is None
        if unpaired or (info.revoked and revoked == "unpaired"):
            raise ApiError(409, "not_paired", "This device is not paired.")
        if info.revoked and revoked == "error":
            raise ApiError(403, "device_revoked", "This device has been revoked.")
        return info

    def admin_hash(self) -> str | None:
        with self._db.session() as s:
            return kv.get(s, ADMIN_HASH)

    def set_value(self, key: str, value: str | None) -> None:
        with self._db.session() as s:
            if value is None:
                kv.remove(s, key)
            else:
                kv.put(s, key, value)

    def set_time(self, key: str, value: datetime) -> None:
        self.set_value(key, iso(value))

    def get_value(self, key: str) -> str | None:
        with self._db.session() as s:
            return kv.get(s, key)
