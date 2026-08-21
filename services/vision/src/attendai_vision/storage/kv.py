import json
from typing import Any

from sqlalchemy import delete
from sqlalchemy.orm import Session

from attendai_vision.storage.models import DeviceConfig


def get(session: Session, key: str) -> str | None:
    row = session.get(DeviceConfig, key)
    return row.value if row is not None else None


def put(session: Session, key: str, value: str) -> None:
    row = session.get(DeviceConfig, key)
    if row is None:
        session.add(DeviceConfig(key=key, value=value))
    else:
        row.value = value


def remove(session: Session, *keys: str) -> None:
    session.execute(delete(DeviceConfig).where(DeviceConfig.key.in_(keys)))


def get_json(session: Session, key: str) -> Any:
    raw = get(session, key)
    return json.loads(raw) if raw is not None else None


def put_json(session: Session, key: str, value: Any) -> None:
    put(session, key, json.dumps(value, separators=(",", ":"), sort_keys=True))
