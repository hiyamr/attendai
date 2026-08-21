"""Compact JWS (EdDSA / Ed25519) verification against keys pinned at pairing."""

import base64
import binascii
import json
from collections.abc import Mapping
from typing import Any

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey


class JwsError(Exception):
    pass


def b64url_decode(value: str) -> bytes:
    if not value or any(c in value for c in "+/="):
        raise JwsError("invalid base64url segment")
    try:
        return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    except (binascii.Error, ValueError) as exc:
        raise JwsError("invalid base64url segment") from exc


def b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def load_public_key(encoded: str) -> Ed25519PublicKey:
    raw = b64url_decode(encoded)
    if len(raw) != 32:
        raise JwsError("Ed25519 public key must be 32 bytes")
    return Ed25519PublicKey.from_public_bytes(raw)


def verify_compact(
    token: str,
    keys: Mapping[str, str],
    *,
    payload_typ: str,
    header_typ_required: bool,
) -> dict[str, Any]:
    """Verify signature and type; returns the payload. Callers check claims."""
    if not isinstance(token, str) or token.count(".") != 2:
        raise JwsError("malformed compact JWS")
    header_b64, payload_b64, signature_b64 = token.split(".")
    try:
        header = json.loads(b64url_decode(header_b64))
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise JwsError("malformed JWS header") from exc
    if not isinstance(header, dict):
        raise JwsError("malformed JWS header")
    if header.get("alg") != "EdDSA":
        raise JwsError("unsupported JWS algorithm")
    if "crit" in header:
        raise JwsError("unsupported critical JWS header")
    expected_header_typ = f"{payload_typ}+jws"
    header_typ = header.get("typ")
    if header_typ is None and header_typ_required:
        raise JwsError("JWS header type missing")
    if header_typ is not None and header_typ != expected_header_typ:
        raise JwsError("unexpected JWS header type")
    kid = header.get("kid")
    if not isinstance(kid, str) or kid not in keys:
        raise JwsError("unknown signing key")
    signature = b64url_decode(signature_b64)
    try:
        load_public_key(keys[kid]).verify(signature, f"{header_b64}.{payload_b64}".encode("ascii"))
    except InvalidSignature as exc:
        raise JwsError("invalid signature") from exc
    try:
        payload = json.loads(b64url_decode(payload_b64))
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise JwsError("malformed JWS payload") from exc
    if not isinstance(payload, dict) or payload.get("typ") != payload_typ:
        raise JwsError("unexpected payload type")
    return payload
