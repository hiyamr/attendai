"""Enrol once, check in on any approved kiosk: sealing, import, removal and re-wrapping."""

import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx
import numpy as np
import pytest
import respx

from attendai_vision.config import Settings
from attendai_vision.recognition.provider import Template
from attendai_vision.security import sealing
from attendai_vision.security.keystore import DEVICE_CREDENTIAL
from attendai_vision.services import device as dev
from attendai_vision.services.sharing import SHARING_KEY, decode_templates, encode_templates
from attendai_vision.storage import kv
from tests.conftest import (
    KID,
    ORG_ID,
    SERVER,
    FakeClock,
    Harness,
    ServerKeys,
    build_harness,
    install_roster,
    roster_payload,
)

API = f"{SERVER}/api/v1/device"
MODEL = "sface-2021dec"


def templates(seed: int, n: int = 3) -> tuple[Template, ...]:
    rng = np.random.default_rng(seed)
    return tuple(Template(MODEL, 1, rng.normal(size=128).astype(np.float32)) for _ in range(n))


def pair_as(h: Harness, device_id: str, admin_hash: str) -> None:
    with h.runtime.db.session() as s:
        kv.put(s, dev.DEVICE_ID, device_id)
        kv.put(s, dev.ORGANIZATION_ID, ORG_ID)
        kv.put(s, dev.ORGANIZATION_NAME, "Test Org")
        kv.put(s, dev.DEVICE_NAME, device_id)
        kv.put_json(s, dev.SIGNING_KEYS, {KID: h.keys.public_b64})
        kv.put(s, dev.ADMIN_HASH, admin_hash)
    h.secrets.set(DEVICE_CREDENTIAL, f"adc_{device_id}_secret")
    h.runtime.clock_trust.record_sync(h.clock.wall(), h.clock.wall(), h.clock.wall())


def sharing_roster(
    h: Harness,
    device_id: str,
    *,
    recipients: list[tuple[str, str]],
    shared: list[dict[str, Any]] | None = None,
    wrap_requests: list[dict[str, Any]] | None = None,
    enabled: bool = True,
    share_face: frozenset[str] = frozenset({"s1", "s2"}),
    version: str = "v1",
    pin_hash: str | None = None,
) -> dict[str, Any]:
    payload = roster_payload(
        h.clock.wall(), pin_hash=pin_hash, device_id=device_id, version=version
    )
    for student in payload["students"]:
        student["shareFace"] = student["id"] in share_face
    payload["faceSharing"] = {
        "enabled": enabled,
        "recipients": [{"deviceId": d, "publicKey": k} for d, k in recipients],
        "templates": shared or [],
        "wrapRequests": wrap_requests or [],
    }
    return payload


def apply(h: Harness, payload: dict[str, Any]) -> Any:
    install_roster(h, payload)
    verified = h.runtime.sync.verify_roster(
        h.keys.sign(payload, "attendai.roster+jws"), h.runtime.device.load()
    )
    return h.runtime.sharing.apply(verified, h.clock.wall())


def outbox(h: Harness) -> list[dict[str, Any]]:
    return h.runtime.sharing._load().outbox


def delivered(upload: dict[str, Any], device_id: str) -> dict[str, Any]:
    """What the server hands a kiosk: the blob plus that kiosk's own sealed key."""
    wrap = next(w for w in upload["wraps"] if w["deviceId"] == device_id)
    return {
        "studentId": upload["studentId"],
        "version": upload["version"],
        "nonce": upload["nonce"],
        "ciphertext": upload["ciphertext"],
        "ephemeral": wrap["ephemeral"],
        "sealed": wrap["sealed"],
    }


@pytest.fixture
def kiosks(
    tmp_path: Path, clock: FakeClock, keys: ServerKeys, admin_hash: str
) -> Iterator[tuple[Harness, Harness]]:
    def settings(name: str) -> Settings:
        return Settings(
            _env_file=None,  # type: ignore[call-arg]
            server_url=SERVER,
            data_dir=tmp_path / name,
            models_dir=tmp_path / "models",
            camera="0",
        )

    a = build_harness(settings("a"), clock, keys)
    b = build_harness(settings("b"), clock, keys)
    pair_as(a, "dev_a", admin_hash)
    pair_as(b, "dev_b", admin_hash)
    yield a, b
    a.runtime.close()
    b.runtime.close()


# ------------------------------------------------------------------ sealing


def test_sealed_key_opens_only_for_its_kiosk_and_context() -> None:
    kiosk = sealing.new_private_key()
    other = sealing.new_private_key()
    key = sealing.generate_key()
    aad = sealing.key_aad("org", "s1", "dev_a")
    ephemeral, sealed = sealing.seal(key, sealing.public_b64(kiosk), aad)

    assert sealing.open_sealed(kiosk, ephemeral, sealed, aad) == key
    with pytest.raises(sealing.SealingError):
        sealing.open_sealed(other, ephemeral, sealed, aad)
    with pytest.raises(sealing.SealingError):
        sealing.open_sealed(kiosk, ephemeral, sealed, sealing.key_aad("org", "s2", "dev_a"))
    tampered = sealing.b64(bytes([sealing.unb64(sealed)[0] ^ 1]) + sealing.unb64(sealed)[1:])
    with pytest.raises(sealing.SealingError):
        sealing.open_sealed(kiosk, ephemeral, tampered, aad)


def test_low_order_keys_raise_sealing_error() -> None:
    zero = sealing.b64(bytes(32))
    aad = sealing.key_aad("org", "s1", "dev_a")
    with pytest.raises(sealing.SealingError):
        sealing.seal(sealing.generate_key(), zero, aad)
    with pytest.raises(sealing.SealingError):
        sealing.open_sealed(sealing.new_private_key(), zero, sealing.b64(bytes(60)), aad)


def test_template_blob_is_bound_to_student() -> None:
    key = sealing.generate_key()
    nonce, ct = sealing.encrypt_blob(key, b"vectors", sealing.templates_aad("org", "s1"))
    assert sealing.decrypt_blob(key, nonce, ct, sealing.templates_aad("org", "s1")) == b"vectors"
    with pytest.raises(sealing.SealingError):
        sealing.decrypt_blob(key, nonce, ct, sealing.templates_aad("org", "s2"))


def test_fingerprint_is_short_and_stable() -> None:
    public = sealing.public_b64(sealing.new_private_key())
    fp = sealing.fingerprint(public)
    assert fp == sealing.fingerprint(public)
    assert len(fp.split(" ")) == 4 and all(len(part) == 4 for part in fp.split(" "))


def test_templates_round_trip_and_reject_junk() -> None:
    original = templates(1)
    decoded = decode_templates(encode_templates(original))
    assert [t.model_id for t in decoded] == [MODEL] * 3
    assert np.allclose(decoded[0].vector, original[0].vector)
    with pytest.raises(ValueError):
        decode_templates(json.dumps({"t": []}).encode())


# ------------------------------------------------------------- two kiosks


def test_key_pair_lives_in_the_credential_store(kiosks: tuple[Harness, Harness]) -> None:
    a, _ = kiosks
    public = a.runtime.sharing.public_key()
    assert a.secrets.get(SHARING_KEY) is not None
    assert a.runtime.sharing.public_key() == public
    a.runtime.sharing.forget_key()
    assert a.runtime.sharing.public_key() != public


@respx.mock
async def test_enrol_on_one_kiosk_check_in_on_another(kiosks: tuple[Harness, Harness]) -> None:
    a, b = kiosks
    recipients = [
        ("dev_a", a.runtime.sharing.public_key()),
        ("dev_b", b.runtime.sharing.public_key()),
    ]
    apply(a, sharing_roster(a, "dev_a", recipients=recipients))

    enrolled = templates(7)
    a.runtime.templates.replace("s1", enrolled, a.clock.wall())
    assert a.runtime.sharing.enrolled("s1", enrolled)

    uploads: list[dict[str, Any]] = []

    def receive(request: httpx.Request) -> httpx.Response:
        uploads.append(json.loads(request.content))
        return httpx.Response(200, json={"data": {}})

    route = respx.post(f"{API}/face-templates").mock(side_effect=receive)
    assert await a.runtime.sync.push_shared_templates() == 1
    assert route.called and outbox(a) == []
    upload = uploads[0]
    assert {w["deviceId"] for w in upload["wraps"]} == {"dev_a", "dev_b"}
    # Nothing readable leaves the kiosk.
    assert "vectors" not in upload["ciphertext"] and MODEL not in json.dumps(upload)

    result = apply(
        b, sharing_roster(b, "dev_b", recipients=recipients, shared=[delivered(upload, "dev_b")])
    )
    assert result.imported == 1
    imported = b.runtime.templates.load("s1")
    assert len(imported) == 3 and np.allclose(imported[0].vector, enrolled[0].vector)

    # Kiosk A sees its own upload confirmed and leaves its templates alone.
    assert (
        apply(
            a,
            sharing_roster(a, "dev_a", recipients=recipients, shared=[delivered(upload, "dev_a")]),
        ).imported
        == 0
    )
    assert a.runtime.sharing.status()["shared"] == 1

    # Withdrawn or no longer expected there: the copy on kiosk B goes, kiosk A keeps its own.
    assert apply(b, sharing_roster(b, "dev_b", recipients=recipients, version="v2")).removed == 1
    assert b.runtime.templates.load("s1") == []
    apply(a, sharing_roster(a, "dev_a", recipients=recipients, version="v2"))
    assert len(a.runtime.templates.load("s1")) == 3


def test_kiosk_ignores_keys_sealed_for_another_kiosk(kiosks: tuple[Harness, Harness]) -> None:
    a, b = kiosks
    recipients = [
        ("dev_a", a.runtime.sharing.public_key()),
        ("dev_b", b.runtime.sharing.public_key()),
    ]
    apply(a, sharing_roster(a, "dev_a", recipients=recipients))
    a.runtime.sharing.enrolled("s1", templates(3))
    upload = outbox(a)[0]
    stolen = delivered(upload, "dev_a")
    result = apply(b, sharing_roster(b, "dev_b", recipients=recipients, shared=[stolen]))
    assert result.imported == 0 and b.runtime.templates.load("s1") == []


def test_only_students_who_agreed_to_sharing_are_shared(kiosks: tuple[Harness, Harness]) -> None:
    a, b = kiosks
    recipients = [
        ("dev_a", a.runtime.sharing.public_key()),
        ("dev_b", b.runtime.sharing.public_key()),
    ]
    apply(a, sharing_roster(a, "dev_a", recipients=recipients, share_face=frozenset({"s2"})))
    assert not a.runtime.sharing.enrolled("s1", templates(1))
    # s3 has no face consent at all.
    assert not a.runtime.sharing.enrolled("s3", templates(1))
    assert a.runtime.sharing.enrolled("s2", templates(2))
    # Consent to sharing withdrawn before the upload went out: it never leaves.
    apply(
        a, sharing_roster(a, "dev_a", recipients=recipients, share_face=frozenset(), version="v2")
    )
    assert outbox(a) == []


def test_new_kiosk_gets_keys_from_one_that_holds_them(kiosks: tuple[Harness, Harness]) -> None:
    a, b = kiosks
    recipients = [
        ("dev_a", a.runtime.sharing.public_key()),
        ("dev_b", b.runtime.sharing.public_key()),
    ]
    apply(a, sharing_roster(a, "dev_a", recipients=recipients))
    a.runtime.sharing.enrolled("s1", templates(4))
    upload = outbox(a)[0]
    apply(b, sharing_roster(b, "dev_b", recipients=recipients, shared=[delivered(upload, "dev_b")]))

    newcomer = sealing.new_private_key()
    request = {
        "studentId": "s1",
        "version": upload["version"],
        "deviceId": "dev_c",
        "publicKey": sealing.public_b64(newcomer),
    }
    result = apply(
        b,
        sharing_roster(
            b,
            "dev_b",
            recipients=recipients,
            shared=[delivered(upload, "dev_b")],
            wrap_requests=[request],
            version="v2",
        ),
    )
    assert result.wraps == 1
    wrap = outbox(b)[0]["wraps"][0]
    key = sealing.open_sealed(
        newcomer, wrap["ephemeral"], wrap["sealed"], sealing.key_aad(ORG_ID, "s1", "dev_c")
    )
    plain = sealing.decrypt_blob(
        key, upload["nonce"], upload["ciphertext"], sealing.templates_aad(ORG_ID, "s1")
    )
    assert len(decode_templates(plain)) == 3


def test_turning_sharing_off_removes_imported_templates(kiosks: tuple[Harness, Harness]) -> None:
    a, b = kiosks
    recipients = [
        ("dev_a", a.runtime.sharing.public_key()),
        ("dev_b", b.runtime.sharing.public_key()),
    ]
    apply(a, sharing_roster(a, "dev_a", recipients=recipients))
    a.runtime.sharing.enrolled("s1", templates(5))
    upload = outbox(a)[0]
    apply(b, sharing_roster(b, "dev_b", recipients=recipients, shared=[delivered(upload, "dev_b")]))
    b.runtime.templates.replace("s2", templates(6), b.clock.wall())  # enrolled on B itself

    result = apply(b, sharing_roster(b, "dev_b", recipients=[], enabled=False, version="v2"))
    assert result.removed == 1
    assert b.runtime.templates.load("s1") == []
    assert len(b.runtime.templates.load("s2")) == 3


@respx.mock
async def test_refused_upload_is_dropped_and_unclear_failure_retried(
    kiosks: tuple[Harness, Harness],
) -> None:
    a, b = kiosks
    recipients = [
        ("dev_a", a.runtime.sharing.public_key()),
        ("dev_b", b.runtime.sharing.public_key()),
    ]
    apply(a, sharing_roster(a, "dev_a", recipients=recipients))
    a.runtime.sharing.enrolled("s1", templates(8))

    route = respx.post(f"{API}/face-templates").mock(return_value=httpx.Response(503))
    assert await a.runtime.sync.push_shared_templates() == 0
    assert len(outbox(a)) == 1

    route.mock(
        return_value=httpx.Response(409, json={"error": {"code": "conflict", "message": "no"}})
    )
    assert await a.runtime.sync.push_shared_templates() == 1
    assert outbox(a) == [] and a.runtime.sharing.status()["shared"] == 0


@respx.mock
async def test_deleting_an_enrolment_removes_the_shared_copy(
    kiosks: tuple[Harness, Harness],
) -> None:
    a, b = kiosks
    recipients = [
        ("dev_a", a.runtime.sharing.public_key()),
        ("dev_b", b.runtime.sharing.public_key()),
    ]
    apply(a, sharing_roster(a, "dev_a", recipients=recipients))
    a.runtime.sharing.enrolled("s1", templates(9))
    a.runtime.sharing.deleted("s1")
    assert [op["op"] for op in outbox(a)] == ["delete"]
    route = respx.post(f"{API}/face-templates/delete").mock(
        return_value=httpx.Response(200, json={"data": {}})
    )
    await a.runtime.sync.push_shared_templates()
    assert json.loads(route.calls[0].request.content) == {"studentId": "s1"}


@respx.mock
async def test_heartbeat_sends_public_key_and_revocation_forgets_it(
    kiosks: tuple[Harness, Harness],
) -> None:
    a, _ = kiosks
    sent: list[dict[str, Any]] = []

    def hb(request: httpx.Request) -> httpx.Response:
        sent.append(json.loads(request.content))
        return httpx.Response(401, json={"error": {"code": "device_revoked", "message": "x"}})

    respx.post(f"{API}/heartbeat").mock(side_effect=hb)
    public = a.runtime.sharing.public_key()
    await a.runtime.sync.tick()
    assert sent[0]["sharingPublicKey"] == public
    assert a.secrets.get(SHARING_KEY) is None


@respx.mock
async def test_enrolment_during_an_upload_is_not_lost(kiosks: tuple[Harness, Harness]) -> None:
    a, b = kiosks
    recipients = [
        ("dev_a", a.runtime.sharing.public_key()),
        ("dev_b", b.runtime.sharing.public_key()),
    ]
    apply(a, sharing_roster(a, "dev_a", recipients=recipients))
    a.runtime.sharing.enrolled("s1", templates(10))
    uploaded: list[str] = []

    def receive(request: httpx.Request) -> httpx.Response:
        uploaded.append(json.loads(request.content)["studentId"])
        if len(uploaded) == 1:
            # Another enrolment finishes on the worker thread while this request is in flight.
            assert a.runtime.sharing.enrolled("s2", templates(11))
        return httpx.Response(200, json={"data": {}})

    respx.post(f"{API}/face-templates").mock(side_effect=receive)
    assert await a.runtime.sync.push_shared_templates() == 2
    assert uploaded == ["s1", "s2"]
    students = a.runtime.sharing._load().students
    assert students["s1"]["synced"] and students["s2"]["synced"]


@respx.mock
async def test_students_removed_from_the_roster_lose_their_templates(
    kiosks: tuple[Harness, Harness],
) -> None:
    a, b = kiosks
    recipients = [
        ("dev_a", a.runtime.sharing.public_key()),
        ("dev_b", b.runtime.sharing.public_key()),
    ]
    apply(a, sharing_roster(a, "dev_a", recipients=recipients))
    a.runtime.templates.replace("s1", templates(12), a.clock.wall())
    a.runtime.sharing.enrolled("s1", templates(12))

    removed = sharing_roster(a, "dev_a", recipients=recipients, version="v2")
    removed["students"] = [s for s in removed["students"] if s["id"] != "s1"]
    removed["sessions"][0]["expectedStudentIds"] = ["s2", "s3"]
    removed["removedStudentIds"] = ["s1"]
    respx.get(f"{API}/roster").mock(
        return_value=httpx.Response(
            200, json={"data": {"bundle": a.keys.sign(removed, "attendai.roster+jws")}}
        )
    )
    assert await a.runtime.sync.pull_roster(force=True)
    assert a.runtime.templates.load("s1") == []
    assert "s1" not in a.runtime.sharing._load().students
    assert outbox(a) == []
    assert "templates_deleted_consent_withdrawn" in a.runtime.audit.actions()
