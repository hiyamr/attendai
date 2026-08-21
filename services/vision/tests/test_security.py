import json
import logging
import os

import keyring
import numpy as np
import pytest
from keyring.backends import fail

from attendai_vision import cli
from attendai_vision.config import Settings
from attendai_vision.errors import KeyringUnavailableError
from attendai_vision.log import JsonFormatter
from attendai_vision.recognition.provider import Template
from attendai_vision.runtime import Runtime, build_runtime
from attendai_vision.security.crypto import DecryptionError, FieldCipher, generate_key
from attendai_vision.security.keystore import KeyringSecretStore
from attendai_vision.security.passwords import hash_secret, verify_secret
from attendai_vision.storage.models import BiometricTemplate
from tests.conftest import Harness, MemorySecretStore


def test_aes_gcm_round_trip() -> None:
    cipher = FieldCipher(generate_key())
    nonce, ct = cipher.encrypt(b"secret", "row:1")
    assert b"secret" not in ct
    assert cipher.decrypt(nonce, ct, "row:1") == b"secret"


def test_aes_gcm_tamper_detection() -> None:
    cipher = FieldCipher(generate_key())
    nonce, ct = cipher.encrypt(b"secret", "row:1")
    tampered = bytes([ct[0] ^ 1]) + ct[1:]
    with pytest.raises(DecryptionError):
        cipher.decrypt(nonce, tampered, "row:1")


def test_aes_gcm_wrong_associated_data_or_key() -> None:
    cipher = FieldCipher(generate_key())
    nonce, ct = cipher.encrypt(b"secret", "row:1")
    with pytest.raises(DecryptionError):
        cipher.decrypt(nonce, ct, "row:2")
    with pytest.raises(DecryptionError):
        FieldCipher(generate_key()).decrypt(nonce, ct, "row:1")


def test_nonces_are_unique() -> None:
    cipher = FieldCipher(generate_key())
    assert len({cipher.encrypt(b"x", "a")[0] for _ in range(200)}) == 200


def test_templates_are_encrypted_at_rest_and_bound_to_row(ready: Harness) -> None:
    vector = np.linspace(-1, 1, 128, dtype=np.float32)
    ready.runtime.templates.replace(
        "s1", (Template("sface-2021dec", 1, vector),), ready.clock.wall()
    )
    with ready.runtime.db.session() as s:
        row = s.query(BiometricTemplate).one()
        assert vector.tobytes() not in row.ciphertext
        row.student_id = "s2"
    with pytest.raises(DecryptionError):
        ready.runtime.templates.load("s2")


def test_roster_personal_fields_are_not_stored_in_plaintext(
    ready: Harness, pin_hash: str, staff_pin_hash: str
) -> None:
    raw = ready.settings.database_path.read_bytes()
    wal = ready.settings.database_path.with_name(ready.settings.database_path.name + "-wal")
    blob = raw + (wal.read_bytes() if wal.exists() else b"")
    assert b"Student Full s1" not in blob
    assert b"Tess Tutor" not in blob
    assert pin_hash.encode() not in blob
    assert staff_pin_hash.encode() not in blob
    assert b"C100" not in blob


def test_fail_backend_is_refused() -> None:
    previous = keyring.get_keyring()
    keyring.set_keyring(fail.Keyring())
    try:
        with pytest.raises(KeyringUnavailableError, match="No secure OS credential store"):
            KeyringSecretStore("x").check()
    finally:
        keyring.set_keyring(previous)


def test_runtime_refuses_to_start_without_keyring(settings: Settings) -> None:
    with pytest.raises(KeyringUnavailableError):
        Runtime(settings=settings, secrets=MemorySecretStore(available=False))
    assert not settings.database_path.exists(), "nothing is written before the keyring check"


def test_production_entry_point_uses_os_keyring_only(settings: Settings) -> None:
    previous = keyring.get_keyring()
    keyring.set_keyring(fail.Keyring())
    try:
        with pytest.raises(KeyringUnavailableError):
            build_runtime(settings)
    finally:
        keyring.set_keyring(previous)


def test_serve_exits_with_clear_message_without_keyring(
    settings: Settings, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("ATTENDAI_DATA_DIR", str(settings.data_dir))
    monkeypatch.setenv("ATTENDAI_MODELS_DIR", str(settings.models_dir))
    previous = keyring.get_keyring()
    keyring.set_keyring(fail.Keyring())
    try:
        code = cli.main(["serve"])
    finally:
        keyring.set_keyring(previous)
        logging.getLogger().handlers.clear()
    assert code == cli.EXIT_KEYRING
    assert "cannot start" in capsys.readouterr().err


def test_wrong_data_key_is_detected(harness: Harness) -> None:
    harness.runtime.close()
    harness.secrets.values["data-key"] = __import__("base64").b64encode(os.urandom(32)).decode()
    with pytest.raises(KeyringUnavailableError, match="does not match"):
        Runtime(
            settings=harness.settings,
            secrets=harness.secrets,
            clock=harness.clock,
            models=harness.runtime.models,
        )


def test_config_refuses_non_loopback_host_unless_allowed() -> None:
    with pytest.raises(ValueError, match="loopback"):
        Settings(_env_file=None, host="0.0.0.0")  # type: ignore[call-arg]  # noqa: S104
    Settings(_env_file=None, host="0.0.0.0", allow_non_loopback=True)  # type: ignore[call-arg]  # noqa: S104


def test_config_requires_https_server_in_production() -> None:
    with pytest.raises(ValueError, match="https"):
        Settings(_env_file=None, env="production", server_url="http://attendai.example")  # type: ignore[call-arg]
    Settings(_env_file=None, env="production", server_url="http://localhost:3001")  # type: ignore[call-arg]
    Settings(_env_file=None, env="production", server_url="https://attendai.example")  # type: ignore[call-arg]


def test_config_face_threshold_floor() -> None:
    with pytest.raises(ValueError):
        Settings(_env_file=None, face_threshold=0.3)  # type: ignore[call-arg]


def test_argon2_verifier_bounds() -> None:
    phc = hash_secret("123456")
    assert verify_secret(phc, "123456")
    assert not verify_secret(phc, "654321")
    assert not verify_secret(None, "123456")
    assert not verify_secret("$argon2i$v=19$m=19456,t=2,p=1$abc$def", "123456")
    huge = phc.replace("m=19456", "m=4194304")
    assert not verify_secret(huge, "123456")


def test_log_formatter_redacts_sensitive_fields() -> None:
    record = logging.makeLogRecord(
        {
            "msg": "event",
            "levelno": logging.INFO,
            "levelname": "INFO",
            "fields": {"token": "abc", "pin": "1234", "fullName": "Sam", "status": 200},
        }
    )
    entry = json.loads(JsonFormatter().format(record))
    assert entry["token"] == "[redacted]"
    assert entry["pin"] == "[redacted]"
    assert entry["fullName"] == "[redacted]"
    assert entry["status"] == 200
