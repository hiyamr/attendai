"""Full local API scope matrix."""

from typing import Any

import httpx
import pytest
import respx

from attendai_vision.security.passwords import hash_secret
from tests.conftest import (
    ADMIN_PASSPHRASE,
    SERVER,
    STAFF_PIN,
    Harness,
    auth,
    elevated_token,
    kiosk_token,
)

ENDPOINTS: list[tuple[str, str, dict[str, Any] | None, str | None]] = [
    ("GET", "/status", None, "kiosk"),
    ("GET", "/sessions/current", None, "kiosk"),
    ("GET", "/staff", None, "kiosk"),
    ("POST", "/checkin/face/start", {"studentCode": "C100"}, "kiosk"),
    ("POST", "/checkin/face/identify", None, "kiosk"),
    ("GET", "/interactions/x/feedback", None, "kiosk"),
    ("POST", "/checkin/face/x/verify", None, "kiosk"),
    ("POST", "/interactions/x/cancel", {}, "kiosk"),
    ("POST", "/checkin/pin", {"studentCode": "C900", "pin": "000000"}, "kiosk"),
    ("POST", "/elevate", {"grant": "a.b.c"}, "kiosk"),
    ("POST", "/checkin/manual", {"studentId": "nobody"}, "staff"),
    ("GET", "/students", None, "staff"),
    ("GET", "/students?purpose=enrolment", None, "biometric_admin"),
    ("POST", "/enrol/start", {"studentId": "nobody"}, "biometric_admin"),
    ("POST", "/enrol/x/capture", None, "biometric_admin"),
    ("DELETE", "/enrol/nobody", None, "biometric_admin"),
    ("GET", "/cameras", None, "device_admin"),
    ("PUT", "/camera", {"index": 0}, "device_admin"),
    ("POST", "/sync", None, "device_admin"),
    ("GET", "/events/local", None, "device_admin"),
    ("POST", "/recovery", {"recoveryCode": "RCVR-1234"}, "recovery"),
]

TOKEN_SCOPES = {
    "kiosk": {"kiosk"},
    "staff": {"kiosk", "staff"},
    "biometric_admin": {"kiosk", "biometric_admin"},
    "device_admin": {"kiosk", "device_admin"},
}


@pytest.fixture
def tokens(ready: Harness) -> dict[str, str]:
    client = ready.client()
    kiosk = kiosk_token(client)
    return {
        "kiosk": kiosk,
        "staff": elevated_token(client, ready, kiosk, "staff", "nonce-matrix-staff-0001"),
        "biometric_admin": elevated_token(
            client, ready, kiosk, "biometric_admin", "nonce-matrix-bio-00001"
        ),
        "device_admin": elevated_token(
            client, ready, kiosk, "device_admin", "nonce-matrix-dev-00001"
        ),
    }


@pytest.mark.parametrize("holder", list(TOKEN_SCOPES))
@pytest.mark.parametrize(("method", "path", "body", "scope"), ENDPOINTS)
@respx.mock
def test_scope_matrix(
    ready: Harness,
    tokens: dict[str, str],
    holder: str,
    method: str,
    path: str,
    body: dict[str, Any] | None,
    scope: str | None,
) -> None:
    respx.route(host="server.test").mock(return_value=httpx.Response(503))
    with ready.client() as client:
        r = client.request(method, path, json=body, headers=auth(tokens[holder]))
    allowed = scope in TOKEN_SCOPES[holder]
    if allowed:
        assert r.status_code != 401, r.text
        assert not (r.status_code == 403 and r.json()["error"]["code"] == "forbidden_scope")
    else:
        assert r.status_code == 403, (holder, path, r.text)
        assert r.json()["error"]["code"] == "forbidden_scope"


@pytest.mark.parametrize(("method", "path", "body", "scope"), ENDPOINTS)
def test_every_protected_endpoint_needs_a_token(
    ready: Harness, method: str, path: str, body: dict[str, Any] | None, scope: str | None
) -> None:
    with ready.client() as client:
        r = client.request(method, path, json=body)
    assert r.status_code == 401


def test_kiosk_token_denied_privileged_actions(ready: Harness, tokens: dict[str, str]) -> None:
    denied = [
        ("POST", "/enrol/start", {"studentId": "s1"}),
        ("DELETE", "/enrol/s1", None),
        ("PUT", "/camera", {"index": 1}),
        ("GET", "/cameras", None),
        ("POST", "/checkin/manual", {"studentId": "s1"}),
        ("POST", "/sync", None),
        ("GET", "/events/local", None),
        ("POST", "/recovery", {"recoveryCode": "RCVR-1234"}),
    ]
    with ready.client() as client:
        for method, path, body in denied:
            r = client.request(method, path, json=body, headers=auth(tokens["kiosk"]))
            assert r.status_code == 403, path


def test_staff_cannot_enrol_or_configure(ready: Harness, tokens: dict[str, str]) -> None:
    with ready.client() as client:
        for method, path, body in [
            ("POST", "/enrol/start", {"studentId": "s1"}),
            ("DELETE", "/enrol/s1", None),
            ("PUT", "/camera", {"index": 1}),
            ("POST", "/sync", None),
        ]:
            r = client.request(method, path, json=body, headers=auth(tokens["staff"]))
            assert r.status_code == 403, path


def test_tutor_passphrase_opens_tutor_areas_only(ready: Harness) -> None:
    with ready.client() as client:
        kiosk = kiosk_token(client)
        r = client.post(
            "/elevate", json={"memberId": "m_tutor", "passphrase": STAFF_PIN}, headers=auth(kiosk)
        )
        assert r.status_code == 200, r.text
        data = r.json()["data"]
        assert data["scopes"] == ["kiosk", "biometric_admin", "staff"]
        assert data["memberName"] == "Tess Tutor"
        token = data["token"]
        assert client.get("/students", headers=auth(token)).status_code == 200
        assert client.get("/students?purpose=enrolment", headers=auth(token)).status_code == 200
        assert client.get("/cameras", headers=auth(token)).status_code == 403
    assert ready.runtime.audit.actions()[-1] == "elevation"


def test_admin_passphrase_also_opens_device_settings(
    ready: Harness, pin_hash: str, staff_pin_hash: str
) -> None:
    from tests.conftest import install_roster, roster_payload

    install_roster(
        ready,
        roster_payload(
            ready.clock.wall(),
            pin_hash=pin_hash,
            staff_pin_hash=staff_pin_hash,
            admin_pin_hash=hash_secret("admin only words"),
            version="v2",
        ),
    )
    with ready.client() as client:
        kiosk = kiosk_token(client)
        r = client.post(
            "/elevate",
            json={"memberId": "m_admin", "passphrase": "admin only words"},
            headers=auth(kiosk),
        )
        assert r.status_code == 200, r.text
        assert r.json()["data"]["scopes"] == ["kiosk", "biometric_admin", "device_admin", "staff"]
        token = r.json()["data"]["token"]
        assert client.get("/cameras", headers=auth(token)).status_code == 200
        # Each person's passphrase only works for them.
        swapped = client.post(
            "/elevate", json={"memberId": "m_admin", "passphrase": STAFF_PIN}, headers=auth(kiosk)
        )
        assert swapped.status_code == 403


@respx.mock
def test_wrong_or_unknown_staff_passphrase(ready: Harness) -> None:
    respx.route(host="server.test").mock(return_value=httpx.Response(503))
    with ready.client() as client:
        kiosk = kiosk_token(client)
        wrong = client.post(
            "/elevate", json={"memberId": "m_tutor", "passphrase": "nope nope"}, headers=auth(kiosk)
        )
        not_set = client.post(
            "/elevate", json={"memberId": "m_admin", "passphrase": STAFF_PIN}, headers=auth(kiosk)
        )
        unknown = client.post(
            "/elevate", json={"memberId": "m_ghost", "passphrase": STAFF_PIN}, headers=auth(kiosk)
        )
        device = client.post(
            "/elevate",
            json={"memberId": "m_tutor", "passphrase": ADMIN_PASSPHRASE},
            headers=auth(kiosk),
        )
    for r in (wrong, not_set, unknown, device):
        assert r.status_code == 403
        assert r.json()["error"]["code"] == "invalid_passphrase"


def test_staff_passphrase_locks_out_after_repeated_failures(ready: Harness) -> None:
    with ready.client() as client:
        kiosk = kiosk_token(client)
        codes = [
            client.post(
                "/elevate",
                json={"memberId": "m_tutor", "passphrase": "wrong words"},
                headers=auth(kiosk),
            ).status_code
            for _ in range(6)
        ]
        assert codes[-1] == 429
        right = client.post(
            "/elevate", json={"memberId": "m_tutor", "passphrase": STAFF_PIN}, headers=auth(kiosk)
        )
        assert right.status_code == 429, "the right passphrase waits out the lockout too"


def test_shared_device_passphrase_no_longer_opens_staff_tools(ready: Harness) -> None:
    with ready.client() as client:
        kiosk = kiosk_token(client)
        r = client.post(
            "/staff/unlock", json={"adminPassphrase": ADMIN_PASSPHRASE}, headers=auth(kiosk)
        )
    assert r.status_code == 404


def test_elevated_tokens_expire_after_five_minutes(ready: Harness, tokens: dict[str, str]) -> None:
    ready.clock.advance(301)
    with ready.client() as client:
        assert client.get("/students", headers=auth(tokens["staff"])).status_code == 401
        assert client.get("/status", headers=auth(tokens["kiosk"])).status_code == 200


def test_recovery_token_only_reaches_recovery(ready: Harness) -> None:
    ready.runtime.sync.handle_revocation()
    with ready.client() as client:
        r = client.post("/kiosk/unlock", json={"adminPassphrase": ADMIN_PASSPHRASE})
        assert r.status_code == 200
        assert r.json()["data"]["scopes"] == ["recovery"]
        token = r.json()["data"]["token"]
        assert client.get("/status", headers=auth(token)).status_code == 403
        assert (
            client.post("/elevate", json={"grant": "a.b.c"}, headers=auth(token)).status_code == 403
        )
        with respx.mock:
            respx.post(f"{SERVER}/api/v1/device/recovery").mock(
                return_value=httpx.Response(200, json={"data": {"accepted": 0}})
            )
            r = client.post("/recovery", json={"recoveryCode": "RCVR-1234"}, headers=auth(token))
        assert r.status_code == 200


def test_staff_list_for_offline_pin_picker(ready: Harness, staff_pin_hash: str) -> None:
    with ready.client() as client:
        kiosk = kiosk_token(client)
        r = client.get("/staff", headers=auth(kiosk))
    assert r.status_code == 200
    assert r.json() == {
        "data": {"staff": [{"memberId": "m_tutor", "name": "Tess Tutor", "role": "tutor"}]}
    }
    assert "argon2" not in r.text
    assert staff_pin_hash not in r.text
    assert "pinVerifier" not in r.text


def test_enrolment_list_covers_every_roster_student(ready: Harness, tokens: dict[str, str]) -> None:
    with ready.client() as client:
        enrolment = client.get(
            "/students?purpose=enrolment", headers=auth(tokens["biometric_admin"])
        )
    assert enrolment.status_code == 200, enrolment.text
    ids = {s["id"] for s in enrolment.json()["data"]["students"]}
    assert ids == {s.id for s in ready.runtime.roster.all_students()}
    assert ids


def test_signed_grant_works_without_kiosk_token_once(ready: Harness) -> None:
    from tests.conftest import elevation_grant

    grant = elevation_grant(
        ready.keys, ready.clock.wall(), ["biometric_admin"], nonce="nonce-dashboard-000001"
    )
    with ready.client() as client:
        r = client.post("/elevate/grant", json={"grant": grant})
        assert r.status_code == 200, r.text
        data = r.json()["data"]
        assert data["scopes"] == ["kiosk", "biometric_admin"]
        token = data["token"]
        assert client.get("/students?purpose=enrolment", headers=auth(token)).status_code == 200
        assert client.get("/cameras", headers=auth(token)).status_code == 403
        replay = client.post("/elevate/grant", json={"grant": grant})
        assert replay.status_code == 403
        assert replay.json()["error"]["code"] == "invalid_grant"
        forged = client.post("/elevate/grant", json={"grant": "a.b.c"})
        assert forged.status_code == 403


def test_health_names_the_paired_device(ready: Harness) -> None:
    with ready.client() as client:
        device_id = client.get("/health").json()["data"]["deviceId"]
    assert device_id == ready.runtime.device.load().device_id


@respx.mock
def test_enrol_fetches_a_fresh_roster_for_an_unknown_student(ready: Harness) -> None:
    roster = respx.get(f"{SERVER}/api/v1/device/roster").mock(return_value=httpx.Response(503))
    with ready.client() as client:
        kiosk = kiosk_token(client)
        bio = elevated_token(client, ready, kiosk, "biometric_admin", "nonce-enrol-refresh-01")
        r = client.post("/enrol/start", json={"studentId": "s_new"}, headers=auth(bio))
    assert roster.called
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "student_not_found"
