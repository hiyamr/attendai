from datetime import timedelta

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from attendai_vision.security.jws import b64url_encode
from attendai_vision.sync.engine import RosterRejectedError, SyncEngine
from tests.conftest import (
    Harness,
    auth,
    elevation_grant,
    kiosk_token,
    roster_payload,
)


def _bundle(h: Harness, **kwargs: object) -> str:
    return h.keys.sign(
        roster_payload(h.clock.wall(), pin_hash=None, **kwargs),  # type: ignore[arg-type]
        "attendai.roster+jws",
    )


def test_valid_roster_verifies(ready: Harness) -> None:
    payload = SyncEngine.verify_roster(_bundle(ready), ready.runtime.device.load())
    assert payload.deviceId == "dev_1"
    assert len(payload.students) == 4


def test_tampered_roster_rejected(ready: Harness) -> None:
    header, payload, sig = _bundle(ready).split(".")
    forged = roster_payload(ready.clock.wall(), pin_hash=None, consent={"s3": True})
    import json

    forged_b64 = b64url_encode(json.dumps(forged).encode())
    assert forged_b64 != payload
    with pytest.raises(RosterRejectedError):
        SyncEngine.verify_roster(f"{header}.{forged_b64}.{sig}", ready.runtime.device.load())


def test_unsigned_roster_rejected(ready: Harness) -> None:
    import json

    header = b64url_encode(json.dumps({"alg": "none", "typ": "attendai.roster+jws"}).encode())
    body = b64url_encode(json.dumps(roster_payload(ready.clock.wall(), pin_hash=None)).encode())
    for token in (f"{header}.{body}.", f"{header}.{body}", "garbage"):
        with pytest.raises(RosterRejectedError):
            SyncEngine.verify_roster(token, ready.runtime.device.load())


def test_roster_signed_by_unknown_key_rejected(ready: Harness) -> None:
    other = Ed25519PrivateKey.generate()
    bundle = ready.keys.sign(
        roster_payload(ready.clock.wall(), pin_hash=None), "attendai.roster+jws", key=other
    )
    with pytest.raises(RosterRejectedError):
        SyncEngine.verify_roster(bundle, ready.runtime.device.load())
    unknown_kid = ready.keys.sign(
        roster_payload(ready.clock.wall(), pin_hash=None), "attendai.roster+jws", kid="k-unknown"
    )
    with pytest.raises(RosterRejectedError):
        SyncEngine.verify_roster(unknown_kid, ready.runtime.device.load())


def test_roster_for_another_device_rejected(ready: Harness) -> None:
    with pytest.raises(RosterRejectedError):
        SyncEngine.verify_roster(_bundle(ready, device_id="dev_other"), ready.runtime.device.load())


def test_roster_with_wrong_type_rejected(ready: Harness) -> None:
    payload = roster_payload(ready.clock.wall(), pin_hash=None)
    as_grant = ready.keys.sign(payload, "attendai.grant+jws")
    no_typ = ready.keys.sign(payload, None)
    for token in (as_grant, no_typ):
        with pytest.raises(RosterRejectedError):
            SyncEngine.verify_roster(token, ready.runtime.device.load())


def _elevate(h: Harness, grant: str) -> tuple[int, dict[str, object]]:
    with h.client() as client:
        kiosk = kiosk_token(client)
        r = client.post("/elevate", json={"grant": grant}, headers=auth(kiosk))
    return r.status_code, r.json()


def test_elevation_grant_accepted_once(ready: Harness) -> None:
    grant = elevation_grant(ready.keys, ready.clock.wall(), ["device_admin"])
    status, body = _elevate(ready, grant)
    assert status == 200
    data = body["data"]
    assert isinstance(data, dict)
    assert data["scopes"] == ["kiosk", "device_admin"]
    assert data["memberName"] == "Ada Admin"
    status, body = _elevate(ready, grant)
    assert status == 403
    assert body["error"]["code"] == "invalid_grant"  # type: ignore[index]


def test_elevation_replay_rejected_after_restart(ready: Harness) -> None:
    grant = elevation_grant(ready.keys, ready.clock.wall(), ["staff"])
    assert _elevate(ready, grant)[0] == 200
    restarted = ready.restart()
    try:
        assert _elevate(restarted, grant)[0] == 403
    finally:
        restarted.runtime.close()


def test_expired_elevation_grant_rejected(ready: Harness) -> None:
    grant = elevation_grant(ready.keys, ready.clock.wall() - timedelta(minutes=6), ["staff"])
    assert _elevate(ready, grant)[0] == 403


def test_elevation_lifetime_over_five_minutes_rejected(ready: Harness) -> None:
    grant = elevation_grant(
        ready.keys, ready.clock.wall(), ["staff"], lifetime=timedelta(minutes=10)
    )
    assert _elevate(ready, grant)[0] == 403


@pytest.mark.parametrize(
    "kwargs",
    [{"device_id": "dev_other"}, {"org_id": "org_other"}],
)
def test_elevation_for_other_device_or_org_rejected(ready: Harness, kwargs: dict[str, str]) -> None:
    grant = elevation_grant(ready.keys, ready.clock.wall(), ["staff"], **kwargs)  # type: ignore[arg-type]
    assert _elevate(ready, grant)[0] == 403


def test_tutor_cannot_receive_device_admin(ready: Harness) -> None:
    grant = elevation_grant(ready.keys, ready.clock.wall(), ["device_admin"], role="tutor")
    assert _elevate(ready, grant)[0] == 403
    ok = elevation_grant(
        ready.keys,
        ready.clock.wall(),
        ["biometric_admin"],
        role="tutor",
        nonce="nonce-tutor-bio-0000001",
    )
    assert _elevate(ready, ok)[0] == 200


def test_elevation_signed_by_unknown_key_rejected(ready: Harness) -> None:
    import json

    other = Ed25519PrivateKey.generate()
    genuine = elevation_grant(ready.keys, ready.clock.wall(), ["staff"])
    payload = json.loads(__import__("base64").urlsafe_b64decode(genuine.split(".")[1] + "=="))
    forged = ready.keys.sign(payload, None, key=other)
    assert _elevate(ready, forged)[0] == 403


def test_elevation_audited(ready: Harness) -> None:
    grant = elevation_grant(ready.keys, ready.clock.wall(), ["staff"])
    assert _elevate(ready, grant)[0] == 200
    assert "elevation" in ready.runtime.audit.actions()
