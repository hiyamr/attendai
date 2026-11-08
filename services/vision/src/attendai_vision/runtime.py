"""Wires the service together. Production uses ``build_runtime``; tests construct
``Runtime`` directly with in-memory secrets and fakes."""

import base64
import os
from dataclasses import dataclass, field

from attendai_vision.camera.base import CameraFactory
from attendai_vision.camera.manager import CameraManager
from attendai_vision.camera.opencv import OpenCVCamera, windows_camera_names
from attendai_vision.camera.synthetic import SyntheticCamera
from attendai_vision.config import Settings
from attendai_vision.detection.yunet import FaceDetector, YuNetDetector
from attendai_vision.errors import KeyringUnavailableError, ModelError
from attendai_vision.log import get_logger
from attendai_vision.model_files import verify_models
from attendai_vision.recognition.provider import BiometricProvider
from attendai_vision.recognition.sface import SFaceProvider
from attendai_vision.security.clock import ClockTrust
from attendai_vision.security.crypto import DecryptionError, FieldCipher
from attendai_vision.security.elevation import ElevationVerifier
from attendai_vision.security.keystore import (
    KeyringSecretStore,
    SecretStore,
    load_or_create_data_key,
)
from attendai_vision.security.tokens import TokenStore
from attendai_vision.services import device as dev
from attendai_vision.services.audit import AuditLog
from attendai_vision.services.checkin import CheckinService
from attendai_vision.services.consent_freshness import ConsentFreshness
from attendai_vision.services.device import DeviceStore
from attendai_vision.services.events import EventQueue
from attendai_vision.services.interactions import InteractionManager
from attendai_vision.services.lockout import LockoutService
from attendai_vision.services.roster import RosterService
from attendai_vision.services.sharing import FaceSharing
from attendai_vision.services.templates import TemplateStore
from attendai_vision.storage import kv
from attendai_vision.storage.db import Database
from attendai_vision.sync.engine import SyncEngine
from attendai_vision.timeutil import Clock, SystemClock

log = get_logger(__name__)

_KEY_CHECK_PLAINTEXT = b"attendai-vision key check v1"


@dataclass
class Models:
    detector: FaceDetector | None = None
    provider: BiometricProvider | None = None
    error: str | None = None

    @property
    def ready(self) -> bool:
        return self.detector is not None and self.provider is not None


def load_models(settings: Settings) -> Models:
    try:
        verify_models(settings.models_dir)
        return Models(
            YuNetDetector(settings.models_dir / "face_detection_yunet_2023mar.onnx"),
            SFaceProvider(settings.models_dir / "face_recognition_sface_2021dec.onnx"),
        )
    except ModelError as exc:
        log.warning("face models unavailable", extra={"fields": {"reason": str(exc)}})
        return Models(error=str(exc))


def camera_factory_for(settings: Settings) -> CameraFactory:
    if settings.synthetic_camera:
        log.warning("TEST-ONLY synthetic camera selected via ATTENDAI_CAMERA=synthetic")
        return lambda index: SyntheticCamera(index)
    return lambda index: OpenCVCamera(index)


def _verify_key(db: Database, cipher: FieldCipher) -> None:
    with db.session() as s:
        stored = kv.get(s, dev.KEY_CHECK)
        if stored is None:
            nonce, ct = cipher.encrypt(_KEY_CHECK_PLAINTEXT, "key_check")
            encoded = f"{base64.b64encode(nonce).decode()}:{base64.b64encode(ct).decode()}"
            kv.put(s, dev.KEY_CHECK, encoded)
            return
    nonce_b64, ct_b64 = stored.split(":", 1)
    try:
        cipher.decrypt(base64.b64decode(nonce_b64), base64.b64decode(ct_b64), "key_check")
    except DecryptionError as exc:
        raise KeyringUnavailableError(
            "The encryption key in the OS credential store does not match this database. "
            "Restore the original key or run 'attendai-vision reset-device'."
        ) from exc


@dataclass
class Runtime:
    settings: Settings
    secrets: SecretStore
    clock: Clock = field(default_factory=SystemClock)
    camera_factory: CameraFactory | None = None
    models: Models | None = None
    camera_names: bool = False

    def __post_init__(self) -> None:
        self.secrets.check()
        self.db = Database(self.settings.database_path)
        self.device = DeviceStore(self.db)
        info = self.device.load()
        key = load_or_create_data_key(self.secrets, create=True)
        assert key is not None
        self.cipher = FieldCipher(key)
        _verify_key(self.db, self.cipher)
        if self.models is None:
            self.models = load_models(self.settings)
        self.clock_trust = ClockTrust(self.db, self.clock)
        self.tokens = TokenStore(self.clock)
        self.audit = AuditLog(self.db, self.clock)
        self.roster = RosterService(self.db, self.cipher)
        self.templates = TemplateStore(self.db, self.cipher)
        self.events = EventQueue(self.db, self.cipher)
        self.lockouts = LockoutService(self.db, lambda: self.clock_trust.status().now)
        self.elevation = ElevationVerifier(self.db)
        selected = self.settings.camera_index_override
        if selected is None:
            selected = info.camera_index
        if selected is None and self.settings.synthetic_camera:
            selected = 0
        self.camera = CameraManager(
            self.camera_factory or camera_factory_for(self.settings),
            selected=selected,
            idle_seconds=self.settings.camera_idle_seconds,
            name_provider=windows_camera_names if self.camera_names else None,
        )
        self.checkin = CheckinService(
            db=self.db,
            clock=self.clock,
            clock_trust=self.clock_trust,
            device=self.device,
            roster=self.roster,
            events=self.events,
            audit=self.audit,
            lockouts=self.lockouts,
        )
        models = self.models
        self.consent = ConsentFreshness(self.device, self.roster, self.clock_trust)
        self.sharing = FaceSharing(
            db=self.db,
            cipher=self.cipher,
            secrets=self.secrets,
            device=self.device,
            templates=self.templates,
            audit=self.audit,
            clock=self.clock,
        )
        self.interactions = InteractionManager(
            clock=self.clock,
            camera=self.camera,
            detector=lambda: models.detector,
            provider=lambda: models.provider,
            roster=self.roster,
            templates=self.templates,
            checkin=self.checkin,
            lockouts=self.lockouts,
            audit=self.audit,
            face_threshold=self.settings.face_threshold,
            consent=self.consent,
            sharing=self.sharing,
        )
        self.sync = SyncEngine(
            db=self.db,
            clock=self.clock,
            secrets=self.secrets,
            device=self.device,
            roster=self.roster,
            events=self.events,
            audit=self.audit,
            clock_trust=self.clock_trust,
            tokens=self.tokens,
            camera=self.camera,
            templates=self.templates,
            consent=self.consent,
            sharing=self.sharing,
            server_url=self.settings.server_url,
            on_revoked=self.interactions.shutdown,
        )

    def keyring_available(self) -> bool:
        try:
            self.secrets.check()
        except KeyringUnavailableError:
            return False
        return True

    def close(self) -> None:
        self.interactions.shutdown()
        self.camera.shutdown()
        self.clock_trust.checkpoint()
        self.db.dispose()


def build_runtime(settings: Settings) -> Runtime:
    """Production entry point: always uses the OS keyring, with no fallback."""
    KeyringSecretStore("").check()
    namespace = _install_namespace(settings)
    return Runtime(
        settings=settings,
        secrets=KeyringSecretStore(namespace),
        camera_names=os.name == "nt",
    )


def _install_namespace(settings: Settings) -> str:
    """Keyring entries are namespaced per database so separate data dirs never share keys."""
    db = Database(settings.database_path)
    try:
        return DeviceStore(db).load().install_id
    finally:
        db.dispose()
