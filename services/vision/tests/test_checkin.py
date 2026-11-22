import json
from datetime import timedelta

import httpx
import respx

from attendai_vision.services.events import PENDING
from attendai_vision.storage.models import AttendanceEvent
from tests.conftest import (
    SERVER,
    STAFF_PIN,
    STUDENT_PIN,
    Harness,
    auth,
    elevated_token,
    install_roster,
    kiosk_token,
    roster_payload,
)


def pin(client: object, token: str, code: str = "C100", value: str = STUDENT_PIN) -> dict:  # type: ignore[type-arg]
    r = client.post("/checkin/pin", json={"studentCode": code, "pin": value}, headers=auth(token))  # type: ignore[attr-defined]
    assert r.status_code == 200, r.text
    return r.json()["data"]  # type: ignore[no-any-return]


def test_pin_checkin_persists_pending_event_before_success(ready: Harness) -> None:
    with ready.client() as client:
        token = kiosk_token(client)
        result = pin(client, token)
    assert result == {
        "result": "checked_in",
        "student": {"displayName": "Student s1"},
        "status": "present",
        "checkedInAt": result["checkedInAt"],
        "alreadyCheckedIn": False,
    }
    with ready.runtime.db.session() as s:
        row = s.query(AttendanceEvent).one()
        assert row.status == PENDING
        assert row.method == "pin"
    payload = ready.runtime.events.due(ready.clock.wall())[0]
    assert payload["sessionId"] == "sess1"
    assert payload["studentId"] == "s1"
    assert payload["grantId"] == "g1"
    assert payload["actorMemberId"] is None
    assert isinstance(payload["clockOffsetMs"], int)


def test_already_checked_in_is_idempotent(ready: Harness) -> None:
    with ready.client() as client:
        token = kiosk_token(client)
        first = pin(client, token)
        second = pin(client, token)
    assert second["alreadyCheckedIn"] is True
    assert second["checkedInAt"] == first["checkedInAt"]
    assert ready.runtime.events.counts()["pending"] == 1


def test_late_status_from_session_late_after(ready: Harness) -> None:
    ready.clock.advance(11 * 60)
    with ready.client() as client:
        token = kiosk_token(client)
        assert pin(client, token)["status"] == "late"


def test_unknown_code_and_wrong_pin_look_identical(ready: Harness) -> None:
    with ready.client() as client:
        token = kiosk_token(client)
        wrong = pin(client, token, value="000000")
        unknown = pin(client, token, code="NOPE99")
    assert wrong == unknown == {"result": "rejected", "reason": "invalid_pin"}


def test_not_expected_student(ready: Harness) -> None:
    with ready.client() as client:
        token = kiosk_token(client)
        assert pin(client, token, code="C400")["reason"] == "not_expected"


def test_student_of_an_overlapping_session_checks_in_by_pin(ready: Harness, pin_hash: str) -> None:
    payload = roster_payload(ready.clock.wall(), pin_hash=pin_hash, version="v2")
    second = dict(payload["sessions"][0], id="sess2", groupName="Year 2")
    second["expectedStudentIds"] = ["s4"]
    payload["sessions"].append(second)
    install_roster(ready, payload)
    with ready.client() as client:
        token = kiosk_token(client)
        assert pin(client, token, code="C400")["result"] == "checked_in"
        assert pin(client, token)["result"] == "checked_in"
    events = ready.runtime.events.due(ready.clock.wall())
    assert {e["studentId"]: e["sessionId"] for e in events} == {"s4": "sess2", "s1": "sess1"}


def test_clock_offset_beyond_a_week_pauses_checkin(ready: Harness) -> None:
    wall = ready.clock.wall()
    ready.runtime.clock_trust.record_sync(wall + timedelta(days=8), wall, wall)
    with ready.client() as client:
        token = kiosk_token(client)
        r = client.post(
            "/checkin/pin", json={"studentCode": "C100", "pin": STUDENT_PIN}, headers=auth(token)
        )
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "clock_untrusted"


def test_student_lockout_doubles_and_persists_across_restart(ready: Harness) -> None:
    with ready.client() as client:
        token = kiosk_token(client)
        for _ in range(4):
            assert pin(client, token, value="000000")["reason"] == "invalid_pin"
        locked = pin(client, token, value="000000")
        assert locked == {"result": "rejected", "reason": "locked", "retryAfterSeconds": 900}
        assert pin(client, token)["reason"] == "locked", "correct PIN refused while locked"

    restarted = ready.restart()
    try:
        with restarted.client() as client:
            token = kiosk_token(client)
            assert pin(client, token)["reason"] == "locked"
            restarted.clock.advance(901)
            for _ in range(4):
                pin(client, token, value="000000")
            second = pin(client, token, value="000000")
            assert second["retryAfterSeconds"] == 1800
    finally:
        restarted.runtime.close()


def test_unknown_codes_are_also_locked_out(ready: Harness) -> None:
    with ready.client() as client:
        token = kiosk_token(client)
        results = [pin(client, token, code="GHOST1", value="000000") for _ in range(5)]
    assert results[-1]["reason"] == "locked"


def test_device_wide_lockout_and_staff_unlock(ready: Harness) -> None:
    with ready.client() as client:
        token = kiosk_token(client)
        codes = [f"X{i:03d}" for i in range(20)]
        for code in codes:
            pin(client, token, code=code, value="000000")
        r = client.post(
            "/checkin/pin", json={"studentCode": "C100", "pin": STUDENT_PIN}, headers=auth(token)
        )
        assert r.status_code == 423
        assert r.json()["error"]["code"] == "kiosk_locked"

    restarted = ready.restart()
    try:
        with restarted.client() as client:
            token = kiosk_token(client)
            r = client.post(
                "/checkin/pin",
                json={"studentCode": "C100", "pin": STUDENT_PIN},
                headers=auth(token),
            )
            assert r.status_code == 423, "device lock survives restart"
            elevate = client.post(
                "/elevate",
                json={"staffCode": "t100", "passphrase": STAFF_PIN},
                headers=auth(token),
            )
            assert elevate.status_code == 200
            assert pin(client, token)["result"] == "checked_in"
        assert "kiosk_pin_lock_cleared" in restarted.runtime.audit.actions()
    finally:
        restarted.runtime.close()


def test_manual_checkin_records_actor(ready: Harness) -> None:
    with ready.client() as client:
        kiosk = kiosk_token(client)
        staff = elevated_token(client, ready, kiosk, "staff", "nonce-manual-000000001")
        r = client.post("/checkin/manual", json={"studentId": "s2"}, headers=auth(staff))
        assert r.status_code == 200
        assert r.json()["data"]["result"] == "checked_in"
        stranger = client.post("/checkin/manual", json={"studentId": "s4"}, headers=auth(staff))
        assert stranger.json()["data"]["reason"] == "not_expected"
    payload = ready.runtime.events.due(ready.clock.wall())[0]
    assert payload["method"] == "manual"
    assert payload["actorMemberId"] == "m_admin"
    assert "manual_checkin" in ready.runtime.audit.actions()


def test_no_session_open(ready: Harness) -> None:
    ready.clock.advance(3 * 3600)
    with ready.client() as client:
        token = kiosk_token(client)
        r = client.post(
            "/checkin/pin", json={"studentCode": "C100", "pin": STUDENT_PIN}, headers=auth(token)
        )
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "no_active_session"


def test_kiosk_views_never_include_student_names(ready: Harness) -> None:
    with ready.client() as client:
        token = kiosk_token(client)
        pin(client, token)
        bodies = [
            client.get("/sessions/current", headers=auth(token)).text,
            client.get("/status", headers=auth(token)).text,
        ]
    for body in bodies:
        assert "Student" not in body
    current = json.loads(bodies[0])["data"]["current"]
    assert current["expectedCount"] == 3
    assert current["checkedInCount"] == 1


def test_staff_student_list_includes_full_names(ready: Harness) -> None:
    with ready.client() as client:
        kiosk = kiosk_token(client)
        staff = elevated_token(client, ready, kiosk, "staff", "nonce-list-00000000001")
        r = client.get("/students", params={"q": "s2"}, headers=auth(staff))
    rows = r.json()["data"]["students"]
    assert rows == [
        {
            "id": "s2",
            "code": "C200",
            "fullName": "Student Full s2",
            "enrolled": False,
            "biometricConsent": True,
            "checkedIn": False,
        }
    ]


def test_status_reports_counts_and_grant(ready: Harness) -> None:
    with ready.client() as client:
        token = kiosk_token(client)
        pin(client, token)
        data = client.get("/status", headers=auth(token)).json()["data"]
    assert data["paired"] is True
    assert data["pendingCount"] == 1
    assert data["grant"]["valid"] is True
    assert data["clockTrusted"] is True
    assert data["features"] == {"face": True, "pin": True, "manual": True}
    assert data["models"]["detector"] == "yunet-2023mar"
    assert data["biometricStorage"] == {"available": True}
    assert data["camera"]["status"] == "ready"


def test_grant_expiry_stops_checkins_but_not_sync(ready: Harness) -> None:
    with ready.client() as client:
        token = kiosk_token(client)
        pin(client, token)
        ready.clock.advance(73 * 3600)
        r = client.post(
            "/checkin/pin",
            json={"studentCode": "C200", "pin": STUDENT_PIN},
            headers=auth(kiosk_token(client)),
        )
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "offline_authorisation_expired"
    assert len(ready.runtime.events.due(ready.clock.wall() + timedelta(days=1))) == 1


@respx.mock
def test_student_added_moments_ago_can_check_in(ready: Harness, pin_hash: str) -> None:
    """A code the kiosk doesn't know yet fetches the roster once before deciding."""
    payload = roster_payload(ready.clock.wall(), pin_hash=pin_hash, version="v2")
    payload["students"].append(
        {
            "id": "s9",
            "code": "C900",
            "displayName": "Student s9",
            "fullName": "Student Full s9",
            "biometricConsent": False,
            "consentChangedAt": None,
            "pin": {"verifier": pin_hash, "version": 1},
        }
    )
    payload["sessions"][0]["expectedStudentIds"].append("s9")
    route = respx.get(f"{SERVER}/api/v1/device/roster").mock(
        return_value=httpx.Response(
            200, json={"data": {"bundle": ready.keys.sign(payload, "attendai.roster+jws")}}
        )
    )
    with ready.client() as client:
        token = kiosk_token(client)
        assert pin(client, token, code="C900")["result"] == "checked_in"
        # Unknown codes straight after don't download the roster again.
        assert pin(client, token, code="NOPE99")["reason"] == "invalid_pin"
    assert route.call_count == 1
