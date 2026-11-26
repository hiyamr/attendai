"""Shared fixtures. Everything here is test-only: the in-memory secret store, fake clock,
fake camera, fake detector/provider and a fake central server signing key."""

import json
import threading
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from fastapi.testclient import TestClient

from attendai_vision.api.app import create_app
from attendai_vision.camera.base import CameraUnavailableError
from attendai_vision.config import Settings
from attendai_vision.detection.yunet import Face
from attendai_vision.errors import KeyringUnavailableError
from attendai_vision.recognition.provider import l2_normalise
from attendai_vision.runtime import Models, Runtime
from attendai_vision.security.jws import b64url_encode
from attendai_vision.security.keystore import DEVICE_CREDENTIAL
from attendai_vision.security.passwords import hash_secret
from attendai_vision.services import device as dev
from attendai_vision.storage import kv
from attendai_vision.timeutil import iso

SERVER = "http://server.test"
DEVICE_ID = "dev_1"
ORG_ID = "org_1"
KID = "k1"
ADMIN_PASSPHRASE = "correct horse battery"
STUDENT_PIN = "482913"
STAFF_PIN = "blue kettle river"  # a tutor's personal kiosk passphrase
T0 = datetime(2026, 11, 26, 9, 0, tzinfo=UTC)


class MemorySecretStore:
    """TEST-ONLY secret store. Production code never constructs this."""

    def __init__(self, *, available: bool = True) -> None:
        self.values: dict[str, str] = {}
        self.available = available

    @property
    def backend_name(self) -> str:
        return "tests.MemorySecretStore"

    def check(self) -> None:
        if not self.available:
            raise KeyringUnavailableError("test keyring unavailable")

    def get(self, name: str) -> str | None:
        return self.values.get(name)

    def set(self, name: str, value: str) -> None:
        self.values[name] = value

    def delete(self, name: str) -> None:
        self.values.pop(name, None)


class FakeClock:
    def __init__(self, wall: datetime = T0, mono: float = 1000.0) -> None:
        self._wall = wall
        self._mono = mono
        self._lock = threading.Lock()

    def wall(self) -> datetime:
        with self._lock:
            return self._wall

    def monotonic(self) -> float:
        with self._lock:
            return self._mono

    def advance(self, seconds: float, *, wall: bool = True) -> None:
        with self._lock:
            self._mono += seconds
            if wall:
                self._wall += timedelta(seconds=seconds)

    def set_wall(self, value: datetime) -> None:
        with self._lock:
            self._wall = value


def textured_frame(brightness: int = 128, size: tuple[int, int] = (480, 640)) -> np.ndarray:
    """A sharp checkerboard frame with the given mean brightness."""
    h, w = size
    yy, xx = np.mgrid[0:h, 0:w]
    board = (((yy // 4) + (xx // 4)) % 2).astype(np.float32)
    amplitude = min(brightness, 255 - brightness, 60)
    img = brightness + (board * 2 - 1) * amplitude
    return np.repeat(np.clip(img, 0, 255).astype(np.uint8)[:, :, None], 3, axis=2)


def make_face(
    x: float = 220,
    y: float = 140,
    w: float = 200,
    h: float = 220,
    *,
    yaw: float = 0.0,
    score: float = 0.95,
) -> Face:
    """A frontal face with plausible landmarks; ``yaw`` shifts the nose sideways."""
    eye_y = y + h * 0.38
    eye_l, eye_r = x + w * 0.66, x + w * 0.34
    inter = eye_l - eye_r
    nose = ((eye_l + eye_r) / 2 + yaw * inter, eye_y + h * 0.18)
    mouth_y = eye_y + h * 0.33
    row = np.array(
        [
            x, y, w, h,
            eye_r, eye_y, eye_l, eye_y,
            nose[0], nose[1],
            x + w * 0.38, mouth_y, x + w * 0.62, mouth_y,
            score,
        ],
        dtype=np.float32,
    )  # fmt: skip
    return Face.from_row(row)


class FakeCamera:
    def __init__(
        self, index: int, *, frames: Callable[[], np.ndarray] | None = None, fail: bool = False
    ) -> None:
        self._index = index
        self._open = False
        self._fail = fail
        self._frames = frames or (lambda: textured_frame())
        self.opened = 0
        self.closed = 0

    @property
    def index(self) -> int:
        return self._index

    @property
    def name(self) -> str:
        return f"Camera {self._index}"

    @property
    def is_open(self) -> bool:
        return self._open

    def open(self) -> None:
        if self._fail:
            raise CameraUnavailableError("fake failure")
        self._open = True
        self.opened += 1

    def read(self) -> np.ndarray | None:
        return self._frames() if self._open else None

    def close(self) -> None:
        if self._open:
            self.closed += 1
        self._open = False


@dataclass
class FakeDetector:
    """Returns ``faces`` for every frame; tests mutate it to change the scene."""

    faces: list[Face] = field(default_factory=lambda: [make_face()])

    @property
    def model_id(self) -> str:
        return "yunet-2023mar"

    def detect(self, frame: np.ndarray) -> list[Face]:
        return list(self.faces)


def person_vector(seed: int) -> np.ndarray:
    return l2_normalise(np.random.default_rng(seed).normal(size=128))


@dataclass
class FakeProvider:
    """Embeds every face as the current ``person`` (plus small noise)."""

    person: int = 1
    noise: float = 0.05
    model: str = "sface-2021dec"
    version: int = 1
    _rng: np.random.Generator = field(default_factory=lambda: np.random.default_rng(7))

    @property
    def model_id(self) -> str:
        return self.model

    @property
    def template_version(self) -> int:
        return self.version

    def extract(self, frame: np.ndarray, face: Face) -> np.ndarray:
        base = person_vector(self.person)
        return l2_normalise(base + self._rng.normal(scale=self.noise, size=128))

    def compare(self, a: np.ndarray, b: np.ndarray) -> float:
        return float(np.dot(l2_normalise(a), l2_normalise(b)))


class ServerKeys:
    def __init__(self) -> None:
        self.private = Ed25519PrivateKey.generate()
        raw = self.private.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
        self.public_b64 = b64url_encode(raw)

    def sign(
        self,
        payload: dict[str, Any],
        typ: str | None,
        *,
        kid: str = KID,
        key: Ed25519PrivateKey | None = None,
    ) -> str:
        header: dict[str, Any] = {"alg": "EdDSA", "kid": kid}
        if typ is not None:
            header["typ"] = typ
        h = b64url_encode(json.dumps(header).encode())
        p = b64url_encode(json.dumps(payload).encode())
        sig = (key or self.private).sign(f"{h}.{p}".encode("ascii"))
        return f"{h}.{p}.{b64url_encode(sig)}"


@pytest.fixture(scope="session")
def pin_hash() -> str:
    return hash_secret(STUDENT_PIN)


@pytest.fixture(scope="session")
def staff_pin_hash() -> str:
    return hash_secret(STAFF_PIN)


@pytest.fixture(scope="session")
def admin_hash() -> str:
    return hash_secret(ADMIN_PASSPHRASE)


@pytest.fixture
def keys() -> ServerKeys:
    return ServerKeys()


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock()


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(
        _env_file=None,  # type: ignore[call-arg]
        server_url=SERVER,
        data_dir=tmp_path / "data",
        models_dir=tmp_path / "models",
        camera="0",
        camera_idle_seconds=30,
    )


@dataclass
class Harness:
    settings: Settings
    clock: FakeClock
    secrets: MemorySecretStore
    detector: FakeDetector
    provider: FakeProvider
    cameras: list[FakeCamera]
    runtime: Runtime
    keys: ServerKeys

    def restart(self) -> "Harness":
        """Simulate a process restart: new runtime on the same data dir and key."""
        self.runtime.close()
        clock = FakeClock(self.clock.wall(), mono=50.0)
        return build_harness(
            self.settings, clock, self.keys, self.secrets, self.detector, self.provider
        )

    def client(self) -> TestClient:
        return TestClient(
            create_app(self.runtime, background=False), base_url="http://127.0.0.1:8765"
        )


def build_harness(
    settings: Settings,
    clock: FakeClock,
    keys: ServerKeys,
    secrets: MemorySecretStore | None = None,
    detector: FakeDetector | None = None,
    provider: FakeProvider | None = None,
    camera_fail: bool = False,
) -> Harness:
    secrets = secrets or MemorySecretStore()
    detector = detector or FakeDetector()
    provider = provider or FakeProvider()
    cameras: list[FakeCamera] = []

    def factory(index: int) -> FakeCamera:
        cam = FakeCamera(index, fail=camera_fail)
        cameras.append(cam)
        return cam

    runtime = Runtime(
        settings=settings,
        secrets=secrets,
        clock=clock,
        camera_factory=factory,
        models=Models(detector=detector, provider=provider),
    )
    return Harness(settings, clock, secrets, detector, provider, cameras, runtime, keys)


@pytest.fixture
def harness(settings: Settings, clock: FakeClock, keys: ServerKeys) -> Iterator[Harness]:
    h = build_harness(settings, clock, keys)
    yield h
    h.runtime.close()


def pair(h: Harness, admin_hash: str, device_id: str = DEVICE_ID) -> None:
    with h.runtime.db.session() as s:
        kv.put(s, dev.DEVICE_ID, device_id)
        kv.put(s, dev.ORGANIZATION_ID, ORG_ID)
        kv.put(s, dev.ORGANIZATION_NAME, "Test Org")
        kv.put(s, dev.DEVICE_NAME, "Front desk")
        kv.put_json(s, dev.SIGNING_KEYS, {KID: h.keys.public_b64})
        kv.put(s, dev.ADMIN_HASH, admin_hash)
    h.secrets.set(DEVICE_CREDENTIAL, f"adc_{device_id}_secret")
    h.runtime.clock_trust.record_sync(h.clock.wall(), h.clock.wall(), h.clock.wall())


def roster_payload(
    now: datetime,
    *,
    pin_hash: str | None,
    staff_pin_hash: str | None = None,
    admin_pin_hash: str | None = None,
    consent: dict[str, bool] | None = None,
    version: str = "v1",
    grant_id: str = "g1",
    grant_hours: float = 72,
    device_id: str = DEVICE_ID,
    settings: dict[str, Any] | None = None,
    revoked: list[str] | None = None,
) -> dict[str, Any]:
    consent = consent if consent is not None else {"s1": True, "s2": True, "s3": False}
    start = now - timedelta(minutes=5)
    session = {
        "id": "sess1",
        "title": "Maths",
        "groupName": "Year 1",
        "startsAt": iso(start),
        "endsAt": iso(start + timedelta(hours=1)),
        "windowOpensAt": iso(start - timedelta(minutes=15)),
        "windowClosesAt": iso(start + timedelta(minutes=45)),
        "lateAfter": iso(start + timedelta(minutes=10)),
        "status": "active",
        "expectedStudentIds": ["s1", "s2", "s3"],
    }
    students = [
        {
            "id": sid,
            "code": f"C{sid[1:]}00",
            "displayName": f"Student {sid}",
            "fullName": f"Student Full {sid}",
            "biometricConsent": consent.get(sid, False),
            "consentChangedAt": None,
            "pin": {"verifier": pin_hash, "version": 1} if pin_hash else None,
        }
        for sid in ("s1", "s2", "s3", "s4")
    ]
    return {
        "typ": "attendai.roster",
        "deviceId": device_id,
        "organizationId": ORG_ID,
        "organizationName": "Test Org",
        "rosterVersion": version,
        "issuedAt": iso(now),
        "serverTime": iso(now),
        "timezone": "Europe/London",
        "grant": {
            "id": grant_id,
            "issuedAt": iso(now),
            "expiresAt": iso(now + timedelta(hours=grant_hours)),
        },
        "settings": {
            "faceEnabled": True,
            "pinEnabled": True,
            "manualEnabled": True,
            "livenessEnabled": False,
            "faceThreshold": None,
            **(settings or {}),
        },
        "sessions": [session],
        "students": students,
        "staff": [
            {
                "memberId": "m_tutor",
                "name": "Tess Tutor",
                "role": "tutor",
                "pinVerifier": staff_pin_hash,
                "staffCode": "T100",
            },
            {
                "memberId": "m_admin",
                "name": "Ada Admin",
                "role": "admin",
                "pinVerifier": admin_pin_hash,
                "staffCode": "A100",
            },
        ],
        "revokedGrantIds": revoked or [],
    }


def install_roster(h: Harness, payload: dict[str, Any]) -> None:
    from attendai_vision.security.clock import Grant
    from attendai_vision.timeutil import parse_iso

    bundle = h.keys.sign(payload, "attendai.roster+jws")
    verified = h.runtime.sync.verify_roster(bundle, h.runtime.device.load())
    h.runtime.roster.apply(verified)
    g = payload["grant"]
    h.runtime.clock_trust.set_grant(
        Grant(g["id"], parse_iso(g["issuedAt"]), parse_iso(g["expiresAt"]))
    )


@pytest.fixture
def ready(harness: Harness, admin_hash: str, pin_hash: str, staff_pin_hash: str) -> Harness:
    """A paired device with a signed roster and a valid grant."""
    pair(harness, admin_hash)
    install_roster(
        harness,
        roster_payload(harness.clock.wall(), pin_hash=pin_hash, staff_pin_hash=staff_pin_hash),
    )
    return harness


def kiosk_token(client: TestClient) -> str:
    r = client.post("/kiosk/unlock", json={"adminPassphrase": ADMIN_PASSPHRASE})
    assert r.status_code == 200, r.text
    return str(r.json()["data"]["token"])


def elevation_grant(
    keys: ServerKeys,
    now: datetime,
    scopes: list[str],
    *,
    role: str = "admin",
    nonce: str = "nonce-0123456789abcdef",
    device_id: str = DEVICE_ID,
    org_id: str = ORG_ID,
    lifetime: timedelta = timedelta(minutes=5),
    member_id: str = "m_admin",
) -> str:
    return keys.sign(
        {
            "typ": "attendai.elevation",
            "deviceId": device_id,
            "organizationId": org_id,
            "memberId": member_id,
            "memberName": "Ada Admin",
            "role": role,
            "scopes": scopes,
            "nonce": nonce,
            "issuedAt": iso(now),
            "expiresAt": iso(now + lifetime),
        },
        None,
    )


def elevated_token(client: TestClient, h: Harness, kiosk: str, scope: str, nonce: str) -> str:
    grant = elevation_grant(h.keys, h.clock.wall(), [scope], nonce=nonce)
    r = client.post("/elevate/grant", json={"grant": grant}, headers=auth(kiosk))
    assert r.status_code == 200, r.text
    return str(r.json()["data"]["token"])


def pin_checkin(client: TestClient, token: str, code: str = "C100", pin: str = STUDENT_PIN) -> Any:
    return client.post("/checkin/pin", json={"studentCode": code, "pin": pin}, headers=auth(token))


def auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}
