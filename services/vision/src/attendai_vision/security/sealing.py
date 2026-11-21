"""End-to-end encryption for sharing face templates between an organisation's kiosks.

Each kiosk has an X25519 key pair; the private key never leaves the OS credential store.
A student's templates are encrypted under a random per-student key, and that key is sealed
separately for each approved kiosk's public key (ephemeral X25519, HKDF-SHA256, AES-256-GCM).
The AttendAI server only ever stores the ciphertext and the sealed keys, so it can't read them.

Associated data binds every sealed key to its organisation, student and receiving kiosk, and
every template blob to its organisation and student, so nothing can be moved between them.
"""

import base64
import hashlib
import os

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.hashes import SHA256
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

KEY_BYTES = 32
NONCE_BYTES = 12
_SEAL_INFO = b"attendai/face-seal/v1"


class SealingError(Exception):
    pass


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def unb64(value: str) -> bytes:
    try:
        return base64.b64decode(value, validate=True)
    except ValueError as exc:
        raise SealingError("invalid base64") from exc


def generate_key() -> bytes:
    """A fresh key for one student's templates."""
    return os.urandom(KEY_BYTES)


def new_private_key() -> X25519PrivateKey:
    return X25519PrivateKey.generate()


def private_to_b64(key: X25519PrivateKey) -> str:
    raw = key.private_bytes(
        serialization.Encoding.Raw, serialization.PrivateFormat.Raw, serialization.NoEncryption()
    )
    return b64(raw)


def private_from_b64(value: str) -> X25519PrivateKey:
    return X25519PrivateKey.from_private_bytes(unb64(value))


def public_b64(key: X25519PrivateKey) -> str:
    raw = key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    return b64(raw)


def fingerprint(public_key_b64: str) -> str:
    """Short, readable fingerprint so people can check a kiosk's key in the dashboard."""
    digest = hashlib.sha256(unb64(public_key_b64)).hexdigest()[:16].upper()
    return " ".join(digest[i : i + 4] for i in range(0, 16, 4))


def key_aad(organization_id: str, student_id: str, device_id: str) -> bytes:
    return f"attendai/face-key/v1:{organization_id}:{student_id}:{device_id}".encode()


def templates_aad(organization_id: str, student_id: str) -> bytes:
    return f"attendai/face-templates/v1:{organization_id}:{student_id}".encode()


def _derive(shared: bytes, ephemeral: bytes, recipient: bytes) -> bytes:
    return HKDF(
        algorithm=SHA256(), length=KEY_BYTES, salt=ephemeral + recipient, info=_SEAL_INFO
    ).derive(shared)


def seal(student_key: bytes, recipient_public_b64: str, aad: bytes) -> tuple[str, str]:
    """Seal a student key for one kiosk. Returns (ephemeral public key, nonce + ciphertext)."""
    recipient_raw = unb64(recipient_public_b64)
    if len(recipient_raw) != 32:
        raise SealingError("recipient key must be 32 bytes")
    ephemeral = X25519PrivateKey.generate()
    ephemeral_raw = ephemeral.public_key().public_bytes(
        serialization.Encoding.Raw, serialization.PublicFormat.Raw
    )
    try:
        shared = ephemeral.exchange(X25519PublicKey.from_public_bytes(recipient_raw))
    except ValueError as exc:  # low-order point: the shared secret would be all zeros
        raise SealingError("recipient key is not usable") from exc
    wrap_key = _derive(shared, ephemeral_raw, recipient_raw)
    nonce = os.urandom(NONCE_BYTES)
    sealed = AESGCM(wrap_key).encrypt(nonce, student_key, aad)
    return b64(ephemeral_raw), b64(nonce + sealed)


def open_sealed(
    private_key: X25519PrivateKey, ephemeral_b64: str, sealed_b64: str, aad: bytes
) -> bytes:
    """Open a student key sealed for this kiosk."""
    ephemeral_raw = unb64(ephemeral_b64)
    blob = unb64(sealed_b64)
    if len(ephemeral_raw) != 32 or len(blob) <= NONCE_BYTES:
        raise SealingError("malformed sealed key")
    recipient_raw = private_key.public_key().public_bytes(
        serialization.Encoding.Raw, serialization.PublicFormat.Raw
    )
    try:
        shared = private_key.exchange(X25519PublicKey.from_public_bytes(ephemeral_raw))
    except ValueError as exc:  # low-order point: the shared secret would be all zeros
        raise SealingError("ephemeral key is not usable") from exc
    wrap_key = _derive(shared, ephemeral_raw, recipient_raw)
    try:
        key = AESGCM(wrap_key).decrypt(blob[:NONCE_BYTES], blob[NONCE_BYTES:], aad)
    except InvalidTag as exc:
        raise SealingError("sealed key failed authentication") from exc
    if len(key) != KEY_BYTES:
        raise SealingError("unexpected key length")
    return key


def encrypt_blob(student_key: bytes, plaintext: bytes, aad: bytes) -> tuple[str, str]:
    nonce = os.urandom(NONCE_BYTES)
    return b64(nonce), b64(AESGCM(student_key).encrypt(nonce, plaintext, aad))


def decrypt_blob(student_key: bytes, nonce_b64: str, ciphertext_b64: str, aad: bytes) -> bytes:
    try:
        return AESGCM(student_key).decrypt(unb64(nonce_b64), unb64(ciphertext_b64), aad)
    except InvalidTag as exc:
        raise SealingError("templates failed authentication") from exc
