"""OS credential store access.

There is deliberately no file-based fallback: if the platform cannot provide a secure
keyring backend the service refuses to run, because the data key protects biometric
templates and PIN verifiers.
"""

import base64
from typing import Protocol

import keyring
import keyring.errors

from attendai_vision.errors import KeyringUnavailableError

SERVICE_NAME = "AttendAI Vision"
_INSECURE_BACKENDS = frozenset(
    {
        "keyring.backends.fail.Keyring",
        "keyring.backends.null.Keyring",
        "keyrings.alt.file.PlaintextKeyring",
        "keyrings.alt.file.EncryptedKeyring",
    }
)


class SecretStore(Protocol):
    @property
    def backend_name(self) -> str: ...

    def check(self) -> None:
        """Raise KeyringUnavailableError if secrets cannot be stored securely."""

    def get(self, name: str) -> str | None: ...

    def set(self, name: str, value: str) -> None: ...

    def delete(self, name: str) -> None: ...


def _backend_id(backend: object) -> str:
    cls = type(backend)
    return f"{cls.__module__}.{cls.__qualname__}"


class KeyringSecretStore:
    def __init__(self, namespace: str) -> None:
        self._namespace = namespace

    @property
    def backend_name(self) -> str:
        return _backend_id(keyring.get_keyring())

    def check(self) -> None:
        backend = keyring.get_keyring()
        backend_id = _backend_id(backend)
        priority = getattr(backend, "priority", 0)
        if backend_id in _INSECURE_BACKENDS or (
            isinstance(priority, int | float) and priority <= 0
        ):
            raise KeyringUnavailableError(
                f"No secure OS credential store is available (keyring backend: {backend_id}). "
                "AttendAI Vision stores its encryption key only in Windows Credential Manager, "
                "macOS Keychain or a Secret Service provider on Linux, and will not start "
                "without one."
            )

    def _user(self, name: str) -> str:
        return f"{self._namespace}:{name}"

    def get(self, name: str) -> str | None:
        try:
            value = keyring.get_password(SERVICE_NAME, self._user(name))
        except keyring.errors.KeyringError as exc:
            raise KeyringUnavailableError("The OS credential store could not be read") from exc
        return value if isinstance(value, str) else None

    def set(self, name: str, value: str) -> None:
        try:
            keyring.set_password(SERVICE_NAME, self._user(name), value)
        except keyring.errors.KeyringError as exc:
            raise KeyringUnavailableError("The OS credential store could not be written") from exc

    def delete(self, name: str) -> None:
        try:
            keyring.delete_password(SERVICE_NAME, self._user(name))
        except keyring.errors.PasswordDeleteError:
            return
        except keyring.errors.KeyringError as exc:
            raise KeyringUnavailableError("The OS credential store could not be written") from exc


DATA_KEY = "data-key"
DEVICE_CREDENTIAL = "device-credential"


def load_or_create_data_key(store: SecretStore, *, create: bool) -> bytes | None:
    from attendai_vision.security.crypto import KEY_BYTES, generate_key

    encoded = store.get(DATA_KEY)
    if encoded is not None:
        key = base64.b64decode(encoded)
        if len(key) != KEY_BYTES:
            raise KeyringUnavailableError("The stored data key is malformed")
        return key
    if not create:
        return None
    key = generate_key()
    store.set(DATA_KEY, base64.b64encode(key).decode("ascii"))
    return key
