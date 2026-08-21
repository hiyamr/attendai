"""Structured JSON logging.

Callers pass context through ``extra={"fields": {...}}``. Field names that could carry
secrets or personal data are redacted as a second line of defence; the primary rule is
that frames, embeddings, tokens, PINs, passphrases, credentials and names are never
passed to a logger at all.
"""

import json
import logging
import sys
from datetime import UTC, datetime
from typing import Any

_SENSITIVE_KEY_PARTS = (
    "token",
    "ticket",
    "pin",
    "passphrase",
    "password",
    "credential",
    "secret",
    "embedding",
    "template",
    "frame",
    "name",
    "verifier",
    "authorization",
    "student_code",
    "recovery_code",
    "pairing_code",
)

_STANDARD_ATTRS = frozenset(logging.makeLogRecord({}).__dict__) | {
    "message",
    "asctime",
    "color_message",
}


def _redact(fields: dict[str, Any]) -> dict[str, Any]:
    clean: dict[str, Any] = {}
    for key, value in fields.items():
        lowered = key.lower()
        if any(part in lowered for part in _SENSITIVE_KEY_PARTS):
            clean[key] = "[redacted]"
        elif isinstance(value, str | int | float | bool) or value is None:
            clean[key] = value
        else:
            clean[key] = str(value)
    return clean


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        entry: dict[str, Any] = {
            "ts": datetime.fromtimestamp(record.created, UTC).isoformat(timespec="milliseconds"),
            "level": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
        }
        fields = getattr(record, "fields", None)
        if isinstance(fields, dict):
            entry.update(_redact(fields))
        extras = {
            k: v for k, v in record.__dict__.items() if k not in _STANDARD_ATTRS and k != "fields"
        }
        if extras:
            entry.update(_redact(extras))
        if record.exc_info and record.exc_info[0] is not None:
            # Exception type only: messages and tracebacks can embed request data.
            entry["exc_type"] = record.exc_info[0].__name__
        return json.dumps(entry, ensure_ascii=False)


def configure_logging(level: str = "INFO") -> None:
    handler = logging.StreamHandler(sys.stderr)
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers[:] = [handler]
    root.setLevel(level)
    for name in ("uvicorn", "uvicorn.error"):
        logger = logging.getLogger(name)
        logger.handlers[:] = []
        logger.propagate = True
    # Access logs would contain query strings (stream tickets); the app logs requests itself.
    logging.getLogger("uvicorn.access").disabled = True
    logging.getLogger("alembic").setLevel(logging.WARNING)
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)


def get_logger(name: str) -> logging.Logger:
    return logging.getLogger(name)
