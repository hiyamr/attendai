"""Background synchronisation with the central server."""

import asyncio
import contextlib
import platform
import random
import sys
from collections.abc import Callable
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from pydantic import ValidationError
from sqlalchemy import delete

from attendai_vision import DETECTOR_MODEL_ID, RECOGNISER_MODEL_ID, __version__
from attendai_vision.camera.manager import CameraManager
from attendai_vision.errors import ApiError
from attendai_vision.log import get_logger
from attendai_vision.security.clock import ClockTrust, Grant
from attendai_vision.security.jws import JwsError, load_public_key, verify_compact
from attendai_vision.security.keystore import DEVICE_CREDENTIAL, SecretStore
from attendai_vision.security.passwords import hash_secret
from attendai_vision.security.tokens import TokenStore
from attendai_vision.services import device as dev
from attendai_vision.services.audit import AuditLog
from attendai_vision.services.consent_freshness import ConsentFreshness
from attendai_vision.services.device import DeviceInfo, DeviceStore
from attendai_vision.services.events import EventQueue
from attendai_vision.services.roster import RosterService
from attendai_vision.services.sharing import STATE_KEY as SHARING_STATE_KEY
from attendai_vision.services.sharing import FaceSharing
from attendai_vision.services.templates import TemplateStore
from attendai_vision.storage import kv
from attendai_vision.storage.db import Database
from attendai_vision.storage.models import BiometricTemplate
from attendai_vision.sync.client import (
    AmbiguousError,
    DeviceRevokedError,
    ServerClient,
    ServerError,
)
from attendai_vision.sync.schemas import GrantPayload, RosterPayload
from attendai_vision.timeutil import Clock, iso

log = get_logger(__name__)

HEARTBEAT_INTERVAL_S = 60.0
ROSTER_INTERVAL_S = 300.0
BACKOFF_BASE_S = 5.0
BACKOFF_CAP_S = 600.0
ONLINE_WINDOW = timedelta(seconds=150)
LOOP_INTERVAL_S = 2.0
# On-demand roster refreshes (an unknown code, opening a staff list) at most this often.
REFRESH_MIN_INTERVAL_S = 10.0


def device_platform() -> str:
    system = {"win32": "windows", "darwin": "macos"}.get(sys.platform, sys.platform)
    machine = platform.machine().lower()
    arch = {"amd64": "x64", "x86_64": "x64", "aarch64": "arm64"}.get(machine, machine or "unknown")
    return f"{system}-{arch}"


def backoff_delay(attempt: int, rng: Callable[[], float] = random.random) -> timedelta:
    """Exponential backoff with jitter in [50%, 100%] of the step, capped at 10 minutes."""
    step = min(BACKOFF_CAP_S, BACKOFF_BASE_S * (2 ** max(attempt - 1, 0)))
    return timedelta(seconds=step * (0.5 + rng() / 2))


@dataclass(frozen=True)
class SyncResult:
    pushed: int
    pulled: bool
    error: str | None


class SyncEngine:
    def __init__(
        self,
        *,
        db: Database,
        clock: Clock,
        secrets: SecretStore,
        device: DeviceStore,
        roster: RosterService,
        events: EventQueue,
        audit: AuditLog,
        clock_trust: ClockTrust,
        tokens: TokenStore,
        camera: CameraManager,
        templates: TemplateStore,
        consent: ConsentFreshness,
        sharing: FaceSharing,
        server_url: str,
        on_revoked: Callable[[], None] = lambda: None,
        rng: Callable[[], float] = random.random,
    ) -> None:
        self._db = db
        self._clock = clock
        self._secrets = secrets
        self._device = device
        self._roster = roster
        self._templates = templates
        self._consent = consent
        self._sharing = sharing
        self._events = events
        self._audit = audit
        self._clock_trust = clock_trust
        self._tokens = tokens
        self._camera = camera
        self._server_url = server_url
        self._on_revoked = on_revoked
        self._rng = rng
        self._client: ServerClient | None = None
        self._lock = asyncio.Lock()
        self._next_heartbeat = 0.0
        self._next_roster = 0.0
        self._next_push = 0.0
        self._heartbeat_failures = 0
        self._roster_version_hint: str | None = None
        self._force_roster = False
        self._last_refresh: float | None = None
        self.last_error: str | None = None

    @property
    def client(self) -> ServerClient:
        if self._client is None:
            self._client = ServerClient(self._server_url)
        return self._client

    async def aclose(self) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    def online(self) -> bool:
        if self.last_error == "server_unreachable":
            return False
        info = self._device.load()
        if info.last_contact_at is None:
            return False
        return self._clock.wall() - info.last_contact_at <= ONLINE_WINDOW

    def _credential(self) -> str | None:
        return self._secrets.get(DEVICE_CREDENTIAL)

    def _contact(self) -> None:
        self._device.set_time(dev.LAST_CONTACT_AT, self._clock.wall())

    # ----------------------------------------------------------------- loop

    async def run(self, stop: asyncio.Event) -> None:
        while not stop.is_set():
            try:
                await self.tick()
            except Exception:
                log.exception("sync tick failed")
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(stop.wait(), LOOP_INTERVAL_S)

    async def tick(self) -> None:
        self._clock_trust.status()
        info = self._device.load()
        if not info.paired or info.revoked:
            return
        async with self._lock:
            now = self._clock.monotonic()
            # Purge only once the server has failed to answer: a working link confirms consent.
            if now >= self._next_heartbeat and not await self._heartbeat_step():
                self._purge_if_consent_stale()
            info = self._device.load()
            if info.revoked:
                return
            if now >= self._next_roster:
                force, self._force_roster = self._force_roster, False
                if not await self._roster_step(force=force):
                    self._purge_if_consent_stale()
            if now >= self._next_push and not self._device.load().revoked:
                await self._push_step(force=False)

    async def _heartbeat_step(self) -> bool:
        try:
            await self.heartbeat()
        except DeviceRevokedError:
            self.handle_revocation()
            return False
        except (AmbiguousError, ServerError) as exc:
            self._heartbeat_failures += 1
            delay = backoff_delay(self._heartbeat_failures, self._rng).total_seconds()
            if isinstance(exc, ServerError) and exc.retry_after:
                delay = max(delay, exc.retry_after)
            self._next_heartbeat = self._clock.monotonic() + delay
            self.last_error = "server_unreachable"
            log.warning("heartbeat failed", extra={"fields": {"retry_in_s": round(delay)}})
            return False
        self._heartbeat_failures = 0
        self._next_heartbeat = self._clock.monotonic() + HEARTBEAT_INTERVAL_S
        return True

    async def _roster_step(self, force: bool = False) -> bool:
        try:
            pulled = await self.pull_roster(force=force)
        except DeviceRevokedError:
            self.handle_revocation()
            return False
        except (AmbiguousError, ServerError, RosterRejectedError) as exc:
            self._next_roster = (
                self._clock.monotonic() + backoff_delay(2, self._rng).total_seconds()
            )
            self.last_error = (
                "roster_rejected"
                if isinstance(exc, RosterRejectedError)
                else ("server_unreachable")
            )
            log.warning("roster pull failed", extra={"fields": {"error": type(exc).__name__}})
            return False
        self._next_roster = self._clock.monotonic() + ROSTER_INTERVAL_S
        return pulled

    async def _push_step(self, *, force: bool) -> int:
        try:
            pushed = await self.push(force=force)
            await self.push_shared_templates()
        except DeviceRevokedError:
            self.handle_revocation()
            return 0
        self._next_push = self._clock.monotonic() + LOOP_INTERVAL_S
        return pushed

    # ------------------------------------------------------------ heartbeat

    async def heartbeat(self) -> None:
        info = self._device.load()
        credential = self._credential()
        if not info.paired or credential is None:
            raise ServerError(401, "unauthorized")
        counts = self._events.counts()
        camera_status, camera_name = self._camera.status()
        audit = self._audit.pending_upload()
        body = {
            "softwareVersion": __version__,
            "platform": device_platform(),
            "models": {"detector": DETECTOR_MODEL_ID, "recognizer": RECOGNISER_MODEL_ID},
            "pendingCount": counts["pending"],
            "quarantinedCount": counts["quarantined"],
            "camera": {"status": camera_status, "name": camera_name},
            "clockTrusted": self._clock_trust.status().trusted,
            "sharingPublicKey": self._sharing.public_key(),
            "audit": audit,
        }
        sent_at = self._clock.wall()
        response = await self.client.heartbeat(credential, body)
        received_at = self._clock.wall()
        self._contact()
        self._clock_trust.record_sync(response.serverTime, sent_at, received_at)
        self._device.set_time(dev.LAST_SYNC_AT, received_at)
        self._audit.mark_uploaded([entry["id"] for entry in audit])
        self._apply_grant(response.grant, info)
        meta = self._roster.meta()
        if meta is None or meta.roster_version != response.rosterVersion:
            # The server says our roster is out of date, so fetch it in full: a cached
            # "not modified" answer must not leave the kiosk on old names or settings.
            self._roster_version_hint = response.rosterVersion
            self._next_roster = 0.0
            self._force_roster = True
        else:
            self._consent.confirm(response.serverTime)
        self.last_error = None

    def _purge_if_consent_stale(self) -> None:
        """Offline for a week: drop all face data rather than rely on consent we can't check."""
        if not self._consent.purge_due() or self._templates.count() == 0:
            return
        deleted = self._templates.delete_all()
        self._sharing.clear()
        self._audit.record("templates_deleted_consent_unconfirmed", None, {"templates": deleted})
        log.warning("deleted face templates after a week without confirming consent")

    def _apply_grant(self, token: str, info: DeviceInfo) -> None:
        try:
            raw = verify_compact(
                token, info.signing_keys, payload_typ="attendai.grant", header_typ_required=False
            )
            grant = GrantPayload.model_validate(raw)
        except (JwsError, ValidationError):
            log.warning("ignored an invalid offline grant from heartbeat")
            return
        if grant.deviceId != info.device_id:
            log.warning("ignored an offline grant issued for another device")
            return
        if grant.grantId in self._roster.revoked_grant_ids():
            return
        self._clock_trust.set_grant(Grant(grant.grantId, grant.issuedAt, grant.expiresAt))

    # --------------------------------------------------------------- roster

    async def refresh_roster(self) -> None:
        """Fetch the roster now, for a student or staff member added on the server moments ago.

        Throttled, so typing unknown codes can't turn into a stream of downloads. Failures are
        ignored: the caller carries on with the roster it already has.
        """
        now = self._clock.monotonic()
        if self._last_refresh is not None and now - self._last_refresh < REFRESH_MIN_INTERVAL_S:
            return
        self._last_refresh = now
        with contextlib.suppress(Exception):
            await self.pull_roster(force=True)

    async def pull_roster(self, *, force: bool = False) -> bool:
        info = self._device.load()
        credential = self._credential()
        if not info.paired or credential is None:
            raise ServerError(401, "unauthorized")
        etag = None if force or self._roster.meta() is None else info.roster_etag
        bundle, new_etag = await self.client.roster(credential, etag)
        self._contact()
        if bundle is None:
            # Not modified: what we hold is still the server's current roster.
            self._consent.confirm(self._clock_trust.status().now)
            return False
        payload = self.verify_roster(bundle, info)
        change = self._roster.apply(payload)
        self._sharing.apply(payload, self._clock.wall())
        self._consent.confirm(payload.serverTime)
        # Renames in the dashboard reach the kiosk with the next roster.
        self._device.set_value(dev.ORGANIZATION_NAME, payload.organizationName)
        if payload.deviceName:
            self._device.set_value(dev.DEVICE_NAME, payload.deviceName)
        self._device.set_value(dev.ROSTER_ETAG, new_etag or f'"{payload.rosterVersion}"')
        if payload.grant.id not in payload.revokedGrantIds:
            self._clock_trust.set_grant(
                Grant(payload.grant.id, payload.grant.issuedAt, payload.grant.expiresAt)
            )
        current = self._clock_trust.status().grant
        if current is not None and current.grant_id in payload.revokedGrantIds:
            self._clock_trust.clear_grant()
        if change.withdrawn_student_ids and change.templates_deleted:
            self._audit.record(
                "templates_deleted_consent_withdrawn",
                None,
                {"studentIds": list(change.withdrawn_student_ids)},
            )
        log.info("roster applied", extra={"fields": {"students": len(payload.students)}})
        return True

    @staticmethod
    def verify_roster(bundle: str, info: DeviceInfo) -> RosterPayload:
        try:
            raw = verify_compact(
                bundle, info.signing_keys, payload_typ="attendai.roster", header_typ_required=True
            )
            payload = RosterPayload.model_validate(raw)
        except (JwsError, ValidationError) as exc:
            raise RosterRejectedError("roster signature or format is invalid") from exc
        if payload.deviceId != info.device_id or payload.organizationId != info.organization_id:
            raise RosterRejectedError("roster was issued for another device")
        return payload

    # ---------------------------------------------------------------- events

    async def push(self, *, force: bool) -> int:
        credential = self._credential()
        if credential is None:
            return 0
        total = 0
        while True:
            now = self._clock.wall()
            batch = self._events.due(now if not force else now + timedelta(days=3650))
            if not batch:
                return total
            ids = {str(e["eventId"]) for e in batch}
            try:
                response = await self.client.events(credential, batch)
            except DeviceRevokedError:
                raise
            except (AmbiguousError, ServerError) as exc:
                # Unknown outcome: keep pending and retry later with the same event ids.
                self._events.defer(ids, now, lambda n: backoff_delay(n, self._rng))
                self.last_error = "server_unreachable"
                log.warning(
                    "event push failed",
                    extra={"fields": {"events": len(ids), "error": type(exc).__name__}},
                )
                return total
            self._contact()
            acknowledged = self._events.acknowledge(response.results, ids, self._clock.wall())
            missing = ids - {r.eventId for r in response.results}
            if missing:
                self._events.defer(missing, now, lambda n: backoff_delay(n, self._rng))
            total += acknowledged
            if acknowledged == 0:
                return total

    async def push_shared_templates(self) -> int:
        credential = self._credential()
        if credential is None:
            return 0
        sent = await self._sharing.flush(self.client, credential)
        if sent:
            self._contact()
        return sent

    # ---------------------------------------------------------- manual sync

    async def sync_now(self) -> SyncResult:
        info = self._device.load()
        if not info.paired:
            raise ApiError(409, "not_paired", "This device has not been paired yet.")
        if info.revoked:
            raise ApiError(403, "device_revoked", "This device has been revoked.")
        async with self._lock:
            ok = await self._heartbeat_step()
            if self._device.load().revoked:
                return SyncResult(0, False, "device_revoked")
            if not ok:
                return SyncResult(0, False, self.last_error or "server_unreachable")
            pulled = await self._roster_step(force=True)
            pushed = await self._push_step(force=True)
            return SyncResult(pushed, pulled, self.last_error)

    # -------------------------------------------------------------- pairing

    async def pair(self, code: str, device_name: str, passphrase: str) -> DeviceInfo:
        info = self._device.load()
        if info.paired and not (info.revoked and self._events.counts()["quarantined"] == 0):
            raise ApiError(409, "already_paired", "This device is already paired.")
        body = {
            "code": code,
            "name": device_name,
            "platform": device_platform(),
            "softwareVersion": __version__,
            "models": {"detector": DETECTOR_MODEL_ID, "recognizer": RECOGNISER_MODEL_ID},
        }
        sent_at = self._clock.wall()
        try:
            response = await self.client.pair(body)
        except ServerError as exc:
            if exc.code == "invalid_code":
                raise ApiError(400, "invalid_code", "That pairing code is not valid.") from exc
            raise ApiError(502, "pairing_failed", "The server did not accept pairing.") from exc
        except AmbiguousError as exc:
            raise ApiError(
                502, "server_unreachable", "The AttendAI server is unreachable."
            ) from exc
        received_at = self._clock.wall()
        keys = {k.kid: k.publicKey for k in response.signingKeys}
        try:
            for key in keys.values():
                load_public_key(key)
        except JwsError as exc:
            raise ApiError(
                502, "pairing_failed", "The server sent an invalid signing key."
            ) from exc
        admin_hash = hash_secret(passphrase)
        self._secrets.set(DEVICE_CREDENTIAL, response.credential)
        with self._db.session() as s:
            kv.remove(s, *dev.PAIRING_KEYS)
            self._roster.clear(s)
            s.execute(delete(BiometricTemplate))
            kv.remove(s, SHARING_STATE_KEY)
            kv.put(s, dev.DEVICE_ID, response.deviceId)
            kv.put(s, dev.ORGANIZATION_ID, response.organizationId)
            kv.put(s, dev.ORGANIZATION_NAME, response.organizationName)
            kv.put(s, dev.DEVICE_NAME, device_name)
            kv.put_json(s, dev.SIGNING_KEYS, keys)
            kv.put(s, dev.ADMIN_HASH, admin_hash)
            kv.put(s, dev.LAST_CONTACT_AT, iso(received_at))
            self._audit.record("device_paired", None, {"deviceId": response.deviceId}, session=s)
        self._sharing.forget_key()
        self._clock_trust.clear_grant()
        self._clock_trust.record_sync(response.serverTime, sent_at, received_at)
        self._tokens.revoke_all()
        self._next_heartbeat = self._next_roster = self._next_push = 0.0
        return self._device.load()

    # ----------------------------------------------------------- revocation

    def handle_revocation(self) -> None:
        """Stop check-ins and remove biometric data, roster and credential; keep events."""
        with self._db.session() as s:
            s.execute(delete(BiometricTemplate))
            self._roster.clear(s)
            quarantined = EventQueue.quarantine_unsent(s)
            kv.put(s, dev.REVOKED, "1")
            kv.remove(s, dev.ROSTER_ETAG, SHARING_STATE_KEY)
            self._audit.record("device_revoked", None, {"quarantined": quarantined}, session=s)
        self._secrets.delete(DEVICE_CREDENTIAL)
        self._sharing.forget_key()
        self._clock_trust.clear_grant()
        self._tokens.revoke_all()
        self._on_revoked()
        self.last_error = "device_revoked"
        log.warning(
            "device revoked; unsent events quarantined", extra={"fields": {"count": quarantined}}
        )

    async def recover(self, recovery_code: str, actor_member_id: str | None = None) -> int:
        info = self._device.load()
        if not info.revoked or info.device_id is None:
            raise ApiError(409, "not_revoked", "Recovery is only needed after revocation.")
        payloads = self._events.quarantined_payloads()
        if not payloads:
            return 0
        body: dict[str, Any] = {
            "deviceId": info.device_id,
            "recoveryCode": recovery_code,
            "events": payloads,
        }
        try:
            response = await self.client.recovery(body)
        except ServerError as exc:
            if exc.code == "invalid_code":
                raise ApiError(400, "invalid_code", "That recovery code is not valid.") from exc
            raise ApiError(502, "recovery_failed", "The server did not accept the upload.") from exc
        except AmbiguousError as exc:
            # Not confirmed: the quarantine is kept intact.
            raise ApiError(
                502, "server_unreachable", "The AttendAI server is unreachable."
            ) from exc
        deleted = self._events.delete_quarantined([str(p["eventId"]) for p in payloads])
        self._audit.record(
            "recovery_uploaded",
            actor_member_id,
            {"uploaded": deleted, "accepted": response.accepted},
        )
        return deleted


class RosterRejectedError(Exception):
    pass
