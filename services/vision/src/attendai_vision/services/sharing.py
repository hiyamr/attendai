"""Enrol once, check in at any of the organisation's approved kiosks.

When a student whose consent covers sharing is enrolled here, their templates are encrypted
under a fresh key and that key is sealed to every approved kiosk (see ``security.sealing``).
Other kiosks import them from the signed roster, which only carries templates for students
expected at that kiosk, and delete them as soon as the roster stops carrying them.

Everything this needs to remember (template keys, versions and the upload outbox) is kept in
one record encrypted with the device data key, like the rest of the kiosk's personal data.
"""

import base64
import json
import threading
import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Any

import numpy as np

from attendai_vision.log import get_logger
from attendai_vision.recognition.provider import Template
from attendai_vision.security import sealing
from attendai_vision.security.crypto import DecryptionError, FieldCipher
from attendai_vision.security.keystore import SecretStore
from attendai_vision.services.audit import AuditLog
from attendai_vision.services.device import DeviceStore
from attendai_vision.services.templates import TemplateStore
from attendai_vision.storage import kv
from attendai_vision.storage.db import Database
from attendai_vision.sync.client import (
    AmbiguousError,
    DeviceRevokedError,
    ServerClient,
    ServerError,
)
from attendai_vision.sync.schemas import RosterPayload
from attendai_vision.timeutil import Clock

log = get_logger(__name__)

SHARING_KEY = "face-sharing-key"
STATE_KEY = "face_sharing_state"
_STATE_AAD = "face_sharing_state"
MAX_TEMPLATES = 20


def encode_templates(templates: tuple[Template, ...] | list[Template]) -> bytes:
    items = [
        {
            "m": t.model_id,
            "v": t.template_version,
            "x": base64.b64encode(np.asarray(t.vector, dtype="<f4").tobytes()).decode("ascii"),
        }
        for t in templates
    ]
    return json.dumps({"t": items}, separators=(",", ":")).encode("utf-8")


def decode_templates(raw: bytes) -> list[Template]:
    data = json.loads(raw)
    items = data["t"]
    if not isinstance(items, list) or not 0 < len(items) <= MAX_TEMPLATES:
        raise ValueError("unexpected template count")
    templates: list[Template] = []
    for item in items:
        vector = np.frombuffer(base64.b64decode(item["x"], validate=True), dtype="<f4")
        if vector.size == 0 or vector.size > 4096 or not np.all(np.isfinite(vector)):
            raise ValueError("unexpected template vector")
        templates.append(Template(str(item["m"]), int(item["v"]), vector.astype(np.float32)))
    return templates


@dataclass
class _State:
    enabled: bool
    recipients: list[dict[str, str]]
    shareable: set[str]
    # studentId -> {"v": version, "origin": bool, "key": base64 template key, "synced": bool}
    students: dict[str, dict[str, Any]]
    outbox: list[dict[str, Any]]

    @classmethod
    def empty(cls) -> "_State":
        return cls(False, [], set(), {}, [])

    def to_json(self) -> dict[str, Any]:
        return {
            "enabled": self.enabled,
            "recipients": self.recipients,
            "shareable": sorted(self.shareable),
            "students": self.students,
            "outbox": self.outbox,
        }

    @classmethod
    def from_json(cls, data: dict[str, Any]) -> "_State":
        return cls(
            bool(data.get("enabled")),
            list(data.get("recipients", [])),
            set(data.get("shareable", [])),
            dict(data.get("students", {})),
            list(data.get("outbox", [])),
        )

    def pending_upload(self, student_id: str) -> bool:
        return any(op["op"] == "upload" and op["studentId"] == student_id for op in self.outbox)

    def drop_ops(self, student_id: str) -> None:
        self.outbox = [
            op for op in self.outbox if op.get("studentId") != student_id or op["op"] == "wraps"
        ]


@dataclass(frozen=True)
class ApplyResult:
    imported: int
    removed: int
    wraps: int


class FaceSharing:
    def __init__(
        self,
        *,
        db: Database,
        cipher: FieldCipher,
        secrets: SecretStore,
        device: DeviceStore,
        templates: TemplateStore,
        audit: AuditLog,
        clock: Clock,
    ) -> None:
        self._db = db
        self._cipher = cipher
        self._secrets = secrets
        self._device = device
        self._templates = templates
        self._audit = audit
        self._clock = clock
        # enrolled() and deleted() run off the event loop while apply() and flush() run on it.
        self._lock = threading.Lock()

    # ------------------------------------------------------------------ keys

    def _private_key(self) -> Any:
        stored = self._secrets.get(SHARING_KEY)
        if stored is not None:
            try:
                return sealing.private_from_b64(stored)
            except (sealing.SealingError, ValueError):
                log.warning("replacing an unreadable face sharing key")
        key = sealing.new_private_key()
        self._secrets.set(SHARING_KEY, sealing.private_to_b64(key))
        return key

    def public_key(self) -> str:
        return sealing.public_b64(self._private_key())

    def fingerprint(self) -> str:
        return sealing.fingerprint(self.public_key())

    def forget_key(self) -> None:
        """A new key pair means a new approval in the dashboard."""
        self._secrets.delete(SHARING_KEY)

    # ----------------------------------------------------------------- state

    def _load(self) -> _State:
        with self._db.session() as s:
            raw = kv.get(s, STATE_KEY)
        if raw is None:
            return _State.empty()
        try:
            nonce_b64, ct_b64 = raw.split(":", 1)
            plain = self._cipher.decrypt(
                base64.b64decode(nonce_b64), base64.b64decode(ct_b64), _STATE_AAD
            )
            return _State.from_json(json.loads(plain))
        except (ValueError, DecryptionError):
            log.warning("face sharing state was unreadable and has been reset")
            return _State.empty()

    def _save(self, state: _State) -> None:
        plain = json.dumps(state.to_json(), separators=(",", ":")).encode("utf-8")
        nonce, ct = self._cipher.encrypt(plain, _STATE_AAD)
        encoded = f"{base64.b64encode(nonce).decode()}:{base64.b64encode(ct).decode()}"
        with self._db.session() as s:
            kv.put(s, STATE_KEY, encoded)

    def clear(self) -> None:
        with self._db.session() as s:
            kv.remove(s, STATE_KEY)

    def status(self) -> dict[str, Any]:
        state = self._load()
        return {
            "enabled": state.enabled,
            "shared": sum(1 for e in state.students.values() if e.get("synced")),
            "pending": len(state.outbox),
        }

    def _ids(self) -> tuple[str, str] | None:
        info = self._device.load()
        if info.device_id is None or info.organization_id is None:
            return None
        return info.device_id, info.organization_id

    # ------------------------------------------------------------- enrolment

    def enrolled(self, student_id: str, templates: tuple[Template, ...]) -> bool:
        """Queue freshly enrolled templates for the other kiosks, if this student agreed."""
        with self._lock:
            return self._enrolled(student_id, templates)

    def _enrolled(self, student_id: str, templates: tuple[Template, ...]) -> bool:
        ids = self._ids()
        state = self._load()
        if ids is None or not state.enabled or student_id not in state.shareable:
            return False
        if not state.recipients or not templates:
            return False
        _, organization_id = ids
        key = sealing.generate_key()
        version = str(uuid.uuid4())
        nonce, ciphertext = sealing.encrypt_blob(
            key, encode_templates(templates), sealing.templates_aad(organization_id, student_id)
        )
        wraps = []
        for recipient in state.recipients:
            try:
                ephemeral, sealed = sealing.seal(
                    key,
                    recipient["publicKey"],
                    sealing.key_aad(organization_id, student_id, recipient["deviceId"]),
                )
            except sealing.SealingError:
                continue
            wraps.append(
                {"deviceId": recipient["deviceId"], "ephemeral": ephemeral, "sealed": sealed}
            )
        if not wraps:
            return False
        state.drop_ops(student_id)
        state.outbox.append(
            {
                "op": "upload",
                "studentId": student_id,
                "version": version,
                "nonce": nonce,
                "ciphertext": ciphertext,
                "wraps": wraps,
            }
        )
        state.students[student_id] = {
            "v": version,
            "origin": True,
            "key": sealing.b64(key),
            "synced": False,
        }
        self._save(state)
        return True

    def deleted(self, student_id: str) -> None:
        """Staff removed this student's face here: remove the shared copy as well."""
        with self._lock:
            state = self._load()
            if not state.enabled and student_id not in state.students:
                return
            state.drop_ops(student_id)
            state.students.pop(student_id, None)
            state.outbox.append({"op": "delete", "studentId": student_id})
            self._save(state)

    # ---------------------------------------------------------------- roster

    def apply(self, payload: RosterPayload, now: datetime) -> ApplyResult:
        """Import, replace or remove shared templates to match the signed roster."""
        with self._lock:
            return self._apply(payload, now)

    def _apply(self, payload: RosterPayload, now: datetime) -> ApplyResult:
        sharing = payload.faceSharing
        state = self._load()
        consenting = {s.id for s in payload.students if s.biometricConsent}
        state.enabled = sharing.enabled
        state.recipients = [
            {"deviceId": r.deviceId, "publicKey": r.publicKey} for r in sharing.recipients
        ]
        state.shareable = {s.id for s in payload.students if s.shareFace and s.biometricConsent}
        for student_id in payload.removedStudentIds:
            state.students.pop(student_id, None)

        removed = 0
        if not sharing.enabled:
            for student_id, entry in state.students.items():
                if not entry.get("origin"):
                    removed += self._templates.delete(student_id) > 0
            state.students = {}
            state.outbox = [op for op in state.outbox if op["op"] == "delete"]
            self._save(state)
            return ApplyResult(0, removed, 0)

        # Uploads for students who no longer agree to sharing are dropped before they leave.
        state.outbox = [
            op for op in state.outbox if op["op"] != "upload" or op["studentId"] in state.shareable
        ]
        device_id, organization_id = payload.deviceId, payload.organizationId
        private_key = self._private_key()
        delivered = {t.studentId for t in sharing.templates}
        imported = 0
        for item in sharing.templates:
            held = state.students.get(item.studentId)
            if held is not None and held.get("v") == item.version:
                held["synced"] = True
                continue
            if state.pending_upload(item.studentId) or item.studentId not in consenting:
                continue
            try:
                key = sealing.open_sealed(
                    private_key,
                    item.ephemeral,
                    item.sealed,
                    sealing.key_aad(organization_id, item.studentId, device_id),
                )
                plain = sealing.decrypt_blob(
                    key,
                    item.nonce,
                    item.ciphertext,
                    sealing.templates_aad(organization_id, item.studentId),
                )
                templates = decode_templates(plain)
            except (sealing.SealingError, ValueError, KeyError, TypeError):
                log.warning("skipped a shared face template that could not be opened")
                continue
            self._templates.replace(item.studentId, tuple(templates), now)
            state.students[item.studentId] = {
                "v": item.version,
                "origin": False,
                "key": sealing.b64(key),
                "synced": True,
            }
            imported += 1

        for student_id, entry in list(state.students.items()):
            if student_id in delivered or not entry.get("synced"):
                continue
            if state.pending_upload(student_id):
                continue
            # No longer shared with this kiosk. Templates it enrolled itself stay.
            if not entry.get("origin"):
                removed += self._templates.delete(student_id) > 0
            del state.students[student_id]

        wraps = []
        for request in sharing.wrapRequests:
            held = state.students.get(request.studentId)
            if held is None or held.get("v") != request.version or not held.get("key"):
                continue
            try:
                ephemeral, sealed = sealing.seal(
                    sealing.unb64(held["key"]),
                    request.publicKey,
                    sealing.key_aad(organization_id, request.studentId, request.deviceId),
                )
            except sealing.SealingError:
                continue
            wraps.append(
                {
                    "studentId": request.studentId,
                    "version": request.version,
                    "deviceId": request.deviceId,
                    "ephemeral": ephemeral,
                    "sealed": sealed,
                }
            )
        state.outbox = [op for op in state.outbox if op["op"] != "wraps"]
        if wraps:
            state.outbox.append({"op": "wraps", "wraps": wraps})
        self._save(state)
        if imported or removed:
            self._audit.record(
                "shared_templates_updated", None, {"imported": imported, "removed": removed}
            )
        return ApplyResult(imported, removed, len(wraps))

    # ---------------------------------------------------------------- upload

    async def flush(self, client: ServerClient, credential: str) -> int:
        """Send queued uploads in order. Stops at the first unclear failure and retries later."""
        sent = 0
        while True:
            with self._lock:
                outbox = self._load().outbox
            if not outbox:
                return sent
            op = outbox[0]
            refused = False
            try:
                if op["op"] == "upload":
                    body = {
                        k: op[k] for k in ("studentId", "version", "nonce", "ciphertext", "wraps")
                    }
                    await client.upload_face_templates(credential, body)
                    self._audit.record(
                        "template_shared",
                        None,
                        {"studentId": op["studentId"], "kiosks": len(op["wraps"])},
                    )
                elif op["op"] == "wraps":
                    await client.upload_face_wraps(credential, {"wraps": op["wraps"]})
                elif op["op"] == "delete":
                    await client.delete_face_templates(credential, {"studentId": op["studentId"]})
            except DeviceRevokedError:
                raise
            except AmbiguousError:
                return sent
            except ServerError as exc:
                if exc.status == 429:
                    return sent
                # A definite no (sharing turned off, consent changed, kiosk not approved).
                log.warning(
                    "face sharing upload refused",
                    extra={"fields": {"op": op["op"], "code": exc.code}},
                )
                refused = True
            # The state may have changed during the request, so update a fresh copy.
            with self._lock:
                state = self._load()
                if op in state.outbox:
                    state.outbox.remove(op)
                if op["op"] == "upload":
                    entry = state.students.get(op["studentId"])
                    if entry is not None and entry.get("v") == op["version"]:
                        if refused:
                            del state.students[op["studentId"]]
                        else:
                            entry["synced"] = True
                self._save(state)
            sent += 1
