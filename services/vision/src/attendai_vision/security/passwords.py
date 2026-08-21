import contextlib
import re

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

# Parameters agreed with the server (argon2id, m=19 MiB, t=2, p=1).
_HASHER = PasswordHasher(time_cost=2, memory_cost=19456, parallelism=1)
_PHC = re.compile(r"^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$")
# Upper bounds so a malicious verifier cannot make the kiosk burn memory or CPU.
_MAX_MEMORY_KIB = 262144
_MAX_TIME_COST = 10
_MAX_PARALLELISM = 8

_DUMMY_HASH = _HASHER.hash("attendai-dummy-verifier")


def hash_secret(secret: str) -> str:
    return _HASHER.hash(secret)


def is_supported_phc(phc: str) -> bool:
    match = _PHC.match(phc)
    if not match:
        return False
    memory, time_cost, parallelism = (int(g) for g in match.groups())
    return (
        memory <= _MAX_MEMORY_KIB
        and time_cost <= _MAX_TIME_COST
        and parallelism <= _MAX_PARALLELISM
    )


def verify_secret(phc: str | None, secret: str) -> bool:
    """Constant-shape verification: unknown verifiers still cost one argon2 run."""
    if phc is None or not is_supported_phc(phc):
        with contextlib.suppress(VerificationError):
            _HASHER.verify(_DUMMY_HASH, secret + "\x00")
        return False
    try:
        return _HASHER.verify(phc, secret)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False
