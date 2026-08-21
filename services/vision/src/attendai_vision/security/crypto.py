import hashlib
import hmac
import os

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

KEY_BYTES = 32
NONCE_BYTES = 12


class DecryptionError(Exception):
    pass


class FieldCipher:
    """AES-256-GCM field encryption. Associated data binds a ciphertext to its row."""

    def __init__(self, key: bytes) -> None:
        if len(key) != KEY_BYTES:
            raise ValueError("data key must be 32 bytes")
        self._aead = AESGCM(key)
        self._lookup_key = hmac.new(key, b"attendai-vision/lookup/v1", hashlib.sha256).digest()

    def encrypt(self, plaintext: bytes, associated_data: str) -> tuple[bytes, bytes]:
        nonce = os.urandom(NONCE_BYTES)
        return nonce, self._aead.encrypt(nonce, plaintext, associated_data.encode("utf-8"))

    def decrypt(self, nonce: bytes, ciphertext: bytes, associated_data: str) -> bytes:
        try:
            return self._aead.decrypt(nonce, ciphertext, associated_data.encode("utf-8"))
        except InvalidTag as exc:
            raise DecryptionError("ciphertext failed authentication") from exc

    def lookup(self, value: str) -> str:
        """Keyed hash used to index encrypted values (e.g. student codes) without storing them."""
        return hmac.new(self._lookup_key, value.encode("utf-8"), hashlib.sha256).hexdigest()


def generate_key() -> bytes:
    return os.urandom(KEY_BYTES)
