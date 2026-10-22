import uuid
from dataclasses import dataclass, field
from datetime import datetime

from sqlalchemy.orm import Session

from attendai_vision.storage import kv
from attendai_vision.storage.db import Database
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
KIOSK_LOCKED = "kiosk_locked"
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
    KIOSK_LOCKED,
    LAST_SYNC_AT,
    LAST_CONTACT_AT,
    ROSTER_ETAG,
    CONSENT_CONFIRMED_AT,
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
    kiosk_locked: bool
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
            return self.load_in(s)

    @staticmethod
    def load_in(s: Session) -> DeviceInfo:
        camera = kv.get(s, CAMERA_INDEX)
        last_sync = kv.get(s, LAST_SYNC_AT)
        last_contact = kv.get(s, LAST_CONTACT_AT)
        return DeviceInfo(
            install_id=kv.get(s, INSTALL_ID) or "",
            device_id=kv.get(s, DEVICE_ID),
            organization_id=kv.get(s, ORGANIZATION_ID),
            organization_name=kv.get(s, ORGANIZATION_NAME),
            device_name=kv.get(s, DEVICE_NAME),
            signing_keys=kv.get_json(s, SIGNING_KEYS) or {},
            revoked=kv.get(s, REVOKED) == "1",
            camera_index=int(camera) if camera is not None else None,
            kiosk_locked=kv.get(s, KIOSK_LOCKED) == "1",
            last_sync_at=parse_iso(last_sync) if last_sync else None,
            last_contact_at=parse_iso(last_contact) if last_contact else None,
            roster_etag=kv.get(s, ROSTER_ETAG),
        )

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
