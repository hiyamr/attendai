import itertools
import json
import uuid
from datetime import timedelta
from typing import Any

import httpx
import numpy as np
import pytest
import respx

from attendai_vision.recognition.provider import Template
from attendai_vision.security.keystore import DEVICE_CREDENTIAL
from attendai_vision.sync.engine import BACKOFF_CAP_S, backoff_delay
from attendai_vision.timeutil import iso
from tests.conftest import (
    ADMIN_PASSPHRASE,
    DEVICE_ID,
    KID,
    ORG_ID,
    SERVER,
    STUDENT_PIN,
    Harness,
    auth,
    kiosk_token,
    roster_payload,
)

API = f"{SERVER}/api/v1/device"


def add_events(h: Harness, n: int) -> list[str]:
    ids = []
    with h.runtime.db.session() as s:
        for i in range(n):
            event_id = str(uuid.uuid4())
            ids.append(event_id)
            h.runtime.events.add(
                s,
                payload={
                    "eventId": event_id,
                    "sessionId": "sess1",
                    "studentId": f"bulk{i}",
                    "method": "pin",
                    "capturedAt": iso(h.clock.wall()),
                    "clockOffsetMs": 0,
                    "grantId": "g1",
                    "actorMemberId": None,
                },
                provisional_status="present",
                captured_at=h.clock.wall(),
                now=h.clock.wall() + timedelta(microseconds=i),
            )
    return ids


class FakeServer:
    """Minimal idempotent /events implementation keyed by eventId."""

    def __init__(self) -> None:
        self.applied: dict[str, str] = {}
        self.calls: list[list[str]] = []
        self.fail_next_after_processing = 0

    def events(self, request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        ids = [e["eventId"] for e in body["events"]]
        assert len(ids) <= 200
        self.calls.append(ids)
        results = []
        for event in body["events"]:
            digest = json.dumps(event, sort_keys=True)
            previous = self.applied.setdefault(event["eventId"], digest)
            outcome = "applied" if previous == digest else "conflict"
            results.append(
                {
                    "eventId": event["eventId"],
                    "outcome": outcome,
                    "status": "present",
                    "reason": None,
                }
            )
        if self.fail_next_after_processing:
            self.fail_next_after_processing -= 1
            raise httpx.ReadTimeout("response lost")
        return httpx.Response(200, json={"data": {"results": results}})


async def test_queue_survives_restart(ready: Harness) -> None:
    with ready.client() as client:
        token = kiosk_token(client)
        r = client.post(
            "/checkin/pin", json={"studentCode": "C100", "pin": STUDENT_PIN}, headers=auth(token)
        )
        assert r.json()["data"]["result"] == "checked_in"
    restarted = ready.restart()
    try:
        assert restarted.runtime.events.counts()["pending"] == 1
        payload = restarted.runtime.events.due(restarted.clock.wall())[0]
        assert payload["studentId"] == "s1"
    finally:
        restarted.runtime.close()


@respx.mock
async def test_push_marks_only_acknowledged_events(ready: Harness) -> None:
    ids = add_events(ready, 3)

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "data": {
                    "results": [
                        {
                            "eventId": ids[0],
                            "outcome": "applied",
                            "status": "present",
                            "reason": None,
                        },
                        {
                            "eventId": ids[1],
                            "outcome": "rejected",
                            "status": None,
                            "reason": "not_expected",
                        },
                        {
                            "eventId": "unrelated",
                            "outcome": "applied",
                            "status": None,
                            "reason": None,
                        },
                    ]
                }
            },
        )

    respx.post(f"{API}/events").mock(side_effect=handler)
    pushed = await ready.runtime.sync.push(force=False)
    assert pushed == 2
    counts = ready.runtime.events.counts()
    assert counts == {"pending": 1, "sent": 1, "failed": 1, "quarantined": 0}
    local = {e.event_id: e for e in ready.runtime.events.recent()}
    assert local[ids[1]].reason == "not_expected"
    assert local[ids[2]].status == "pending"


@respx.mock
async def test_crash_between_send_and_ack_resends_without_duplicates(ready: Harness) -> None:
    ids = add_events(ready, 2)
    server = FakeServer()
    server.fail_next_after_processing = 1
    respx.post(f"{API}/events").mock(side_effect=server.events)

    assert await ready.runtime.sync.push(force=False) == 0
    assert ready.runtime.events.counts()["pending"] == 2, "ambiguous failure leaves pending"

    restarted = ready.restart()
    try:
        assert await restarted.runtime.sync.push(force=True) == 2
        assert server.calls[0] == server.calls[1] == ids
        assert set(server.applied) == set(ids)
        assert restarted.runtime.events.counts()["sent"] == 2
        outcomes = {e.outcome for e in restarted.runtime.events.recent()}
        assert outcomes == {"applied"}, "same payload on retry, so no conflict"
    finally:
        restarted.runtime.close()


@respx.mock
async def test_batches_are_at_most_200(ready: Harness) -> None:
    add_events(ready, 250)
    server = FakeServer()
    respx.post(f"{API}/events").mock(side_effect=server.events)
    assert await ready.runtime.sync.push(force=False) == 250
    assert [len(c) for c in server.calls] == [200, 50]


@respx.mock
async def test_failed_push_backs_off(ready: Harness) -> None:
    add_events(ready, 1)
    route = respx.post(f"{API}/events").mock(return_value=httpx.Response(503))
    await ready.runtime.sync.push(force=False)
    assert route.call_count == 1
    assert ready.runtime.events.due(ready.clock.wall()) == [], "deferred"
    await ready.runtime.sync.push(force=False)
    assert route.call_count == 1, "no retry before next_attempt_at"
    ready.clock.advance(11)
    await ready.runtime.sync.push(force=False)
    assert route.call_count == 2
    with ready.runtime.db.session() as s:
        from attendai_vision.storage.models import AttendanceEvent

        row = s.query(AttendanceEvent).one()
        assert row.attempts == 2
        assert row.status == "pending"


def test_backoff_is_exponential_with_jitter_and_capped() -> None:
    low = [backoff_delay(n, lambda: 0.0).total_seconds() for n in range(1, 12)]
    high = [backoff_delay(n, lambda: 1.0).total_seconds() for n in range(1, 12)]
    assert high[:4] == [5, 10, 20, 40]
    assert low[:4] == [2.5, 5, 10, 20]
    assert max(high) == BACKOFF_CAP_S
    assert all(b >= a for a, b in itertools.pairwise(high))


@respx.mock
async def test_missing_results_stay_pending(ready: Harness) -> None:
    add_events(ready, 2)
    respx.post(f"{API}/events").mock(
        return_value=httpx.Response(200, json={"data": {"results": []}})
    )
    assert await ready.runtime.sync.push(force=False) == 0
    assert ready.runtime.events.counts()["pending"] == 2


def heartbeat_response(h: Harness, version: str = "v1", grant_hours: int = 72) -> dict[str, Any]:
    now = h.clock.wall()
    grant = h.keys.sign(
        {
            "typ": "attendai.grant",
            "deviceId": DEVICE_ID,
            "grantId": "g-hb",
            "issuedAt": iso(now + timedelta(seconds=1)),
            "expiresAt": iso(now + timedelta(hours=grant_hours)),
        },
        "attendai.grant+jws",
    )
    return {
        "data": {
            "serverTime": iso(now + timedelta(seconds=30)),
            "rosterVersion": version,
            "grant": grant,
        }
    }


@respx.mock
async def test_heartbeat_syncs_clock_uploads_audit_and_pulls_new_roster(
    ready: Harness, pin_hash: str
) -> None:
    ready.runtime.audit.record("camera_changed", "m_admin", {"index": 1})
    sent: list[dict[str, Any]] = []

    def hb(request: httpx.Request) -> httpx.Response:
        sent.append(json.loads(request.content))
        assert request.headers["Authorization"] == f"Bearer adc_{DEVICE_ID}_secret"
        return httpx.Response(200, json=heartbeat_response(ready, version="v2"))

    new_roster = roster_payload(ready.clock.wall(), pin_hash=pin_hash, version="v2")
    roster_route = respx.get(f"{API}/roster").mock(
        return_value=httpx.Response(
            200,
            json={"data": {"bundle": ready.keys.sign(new_roster, "attendai.roster+jws")}},
            headers={"ETag": '"v2"'},
        )
    )
    respx.post(f"{API}/heartbeat").mock(side_effect=hb)
    respx.post(f"{API}/events").mock(
        return_value=httpx.Response(200, json={"data": {"results": []}})
    )
    await ready.runtime.sync.tick()
    body = sent[0]
    assert body["models"] == {"detector": "yunet-2023mar", "recognizer": "sface-2021dec"}
    assert body["clockTrusted"] is True
    assert body["camera"]["status"] == "ready"
    assert [a["action"] for a in body["audit"]] == ["camera_changed"]
    assert ready.runtime.audit.pending_upload() == []
    status = ready.runtime.clock_trust.status()
    assert status.offset_ms == 30000
    assert status.grant is not None and status.grant.grant_id == "g-hb"
    assert roster_route.call_count == 1
    meta = ready.runtime.roster.meta()
    assert meta is not None and meta.roster_version == "v2"


@respx.mock
async def test_roster_pull_uses_etag(ready: Harness) -> None:
    ready.runtime.device.set_value("roster_etag", '"v1"')
    route = respx.get(f"{API}/roster").mock(return_value=httpx.Response(304))
    assert await ready.runtime.sync.pull_roster() is False
    assert route.calls[0].request.headers["If-None-Match"] == '"v1"'


@respx.mock
async def test_invalid_roster_is_not_applied(ready: Harness, pin_hash: str) -> None:
    other = roster_payload(
        ready.clock.wall(), pin_hash=pin_hash, version="v9", device_id="dev_other"
    )
    respx.get(f"{API}/roster").mock(
        return_value=httpx.Response(
            200, json={"data": {"bundle": ready.keys.sign(other, "attendai.roster+jws")}}
        )
    )
    from attendai_vision.sync.engine import RosterRejectedError

    with pytest.raises(RosterRejectedError):
        await ready.runtime.sync.pull_roster(force=True)
    meta = ready.runtime.roster.meta()
    assert meta is not None and meta.roster_version == "v1"


@respx.mock
async def test_consent_withdrawal_deletes_templates(ready: Harness, pin_hash: str) -> None:
    vector = np.ones(128, dtype=np.float32)
    ready.runtime.templates.replace(
        "s1", (Template("sface-2021dec", 1, vector),) * 5, ready.clock.wall()
    )
    ready.runtime.templates.replace(
        "s2", (Template("sface-2021dec", 1, vector),) * 5, ready.clock.wall()
    )
    withdrawn = roster_payload(
        ready.clock.wall(), pin_hash=pin_hash, version="v2", consent={"s1": False, "s2": True}
    )
    respx.get(f"{API}/roster").mock(
        return_value=httpx.Response(
            200, json={"data": {"bundle": ready.keys.sign(withdrawn, "attendai.roster+jws")}}
        )
    )
    assert await ready.runtime.sync.pull_roster(force=True)
    assert ready.runtime.templates.load("s1") == []
    assert len(ready.runtime.templates.load("s2")) == 5
    assert "templates_deleted_consent_withdrawn" in ready.runtime.audit.actions()
    with ready.client() as client:
        token = kiosk_token(client)
        r = client.post("/checkin/face/start", json={"studentCode": "C100"}, headers=auth(token))
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "face_unavailable"


@respx.mock
async def test_revocation_quarantines_events_and_wipes_sensitive_data(ready: Harness) -> None:
    ids = add_events(ready, 3)
    ready.runtime.templates.replace(
        "s1", (Template("sface-2021dec", 1, np.ones(128, dtype=np.float32)),), ready.clock.wall()
    )
    with ready.client() as client:
        token = kiosk_token(client)
    respx.post(f"{API}/heartbeat").mock(
        return_value=httpx.Response(
            401, json={"error": {"code": "device_revoked", "message": "revoked"}}
        )
    )
    events_route = respx.post(f"{API}/events")
    await ready.runtime.sync.tick()

    info = ready.runtime.device.load()
    assert info.revoked
    assert ready.runtime.events.counts() == {"pending": 0, "sent": 0, "failed": 0, "quarantined": 3}
    assert ready.runtime.templates.count() == 0
    assert ready.runtime.roster.meta() is None
    assert ready.runtime.roster.student("s1") is None
    assert ready.secrets.get(DEVICE_CREDENTIAL) is None
    assert ready.secrets.get("data-key") is not None, "key kept so quarantine stays readable"
    assert not events_route.called

    with ready.client() as client:
        assert client.get("/status", headers=auth(token)).status_code == 401
        r = client.post("/kiosk/unlock", json={"adminPassphrase": ADMIN_PASSPHRASE})
        assert r.json()["data"]["scopes"] == ["recovery"]
    await ready.runtime.sync.tick()
    assert not events_route.called, "quarantined events are never auto-uploaded"
    assert sorted(p["eventId"] for p in ready.runtime.events.quarantined_payloads()) == sorted(ids)

    restarted = ready.restart()
    try:
        assert restarted.runtime.events.counts()["quarantined"] == 3
    finally:
        restarted.runtime.close()


@respx.mock
async def test_recovery_upload(ready: Harness) -> None:
    ids = add_events(ready, 2)
    ready.runtime.sync.handle_revocation()
    route = respx.post(f"{API}/recovery")

    route.mock(side_effect=httpx.ConnectError("offline"))
    from attendai_vision.errors import ApiError

    with pytest.raises(ApiError) as failed:
        await ready.runtime.sync.recover("RCVR-1")
    assert failed.value.code == "server_unreachable"
    assert ready.runtime.events.counts()["quarantined"] == 2

    route.mock(
        return_value=httpx.Response(400, json={"error": {"code": "invalid_code", "message": "x"}})
    )
    with pytest.raises(ApiError) as invalid:
        await ready.runtime.sync.recover("RCVR-2")
    assert invalid.value.code == "invalid_code"
    assert ready.runtime.events.counts()["quarantined"] == 2

    def ok(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        assert body["deviceId"] == DEVICE_ID
        assert body["recoveryCode"] == "RCVR-3"
        assert sorted(e["eventId"] for e in body["events"]) == sorted(ids)
        assert "Authorization" not in request.headers
        return httpx.Response(200, json={"data": {"accepted": 2}})

    route.mock(side_effect=ok)
    assert await ready.runtime.sync.recover("RCVR-3") == 2
    assert ready.runtime.events.counts()["quarantined"] == 0
    assert "recovery_uploaded" in ready.runtime.audit.actions()


@respx.mock
async def test_pairing_via_local_api(harness: Harness) -> None:
    now = harness.clock.wall()

    def pair(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        assert body["code"] == "ABCD-1234"
        assert body["models"] == {"detector": "yunet-2023mar", "recognizer": "sface-2021dec"}
        return httpx.Response(
            201,
            json={
                "data": {
                    "deviceId": DEVICE_ID,
                    "organizationId": ORG_ID,
                    "organizationName": "Test Org",
                    "credential": f"adc_{DEVICE_ID}_xyz",
                    "signingKeys": [{"kid": KID, "publicKey": harness.keys.public_b64}],
                    "serverTime": iso(now),
                }
            },
        )

    respx.post(f"{API}/pair").mock(side_effect=pair)
    with harness.client() as client:
        short = client.post(
            "/pair", json={"code": "ABCD-1234", "deviceName": "Desk", "adminPassphrase": "short"}
        )
        assert short.status_code == 400
        r = client.post(
            "/pair",
            json={"code": "ABCD-1234", "deviceName": "Desk", "adminPassphrase": ADMIN_PASSPHRASE},
        )
        assert r.status_code == 201, r.text
        assert r.json()["data"] == {"deviceId": DEVICE_ID, "organizationName": "Test Org"}
        again = client.post(
            "/pair",
            json={"code": "ABCD-1234", "deviceName": "Desk", "adminPassphrase": ADMIN_PASSPHRASE},
        )
        assert again.status_code == 409
        assert kiosk_token(client)
    assert harness.secrets.get(DEVICE_CREDENTIAL) == f"adc_{DEVICE_ID}_xyz"


@respx.mock
async def test_pairing_invalid_code(harness: Harness) -> None:
    respx.post(f"{API}/pair").mock(
        return_value=httpx.Response(
            400, json={"error": {"code": "invalid_code", "message": "nope"}}
        )
    )
    with harness.client() as client:
        r = client.post(
            "/pair",
            json={"code": "ABCD-0000", "deviceName": "Desk", "adminPassphrase": ADMIN_PASSPHRASE},
        )
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "invalid_code"
    assert not harness.runtime.device.load().paired


@respx.mock
async def test_manual_sync_endpoint(ready: Harness) -> None:
    from tests.conftest import elevated_token

    add_events(ready, 1)
    server = FakeServer()
    respx.post(f"{API}/heartbeat").mock(
        return_value=httpx.Response(200, json=heartbeat_response(ready))
    )
    respx.get(f"{API}/roster").mock(return_value=httpx.Response(304))
    respx.post(f"{API}/events").mock(side_effect=server.events)
    with ready.client() as client:
        kiosk = kiosk_token(client)
        admin = elevated_token(client, ready, kiosk, "device_admin", "nonce-sync-0000000001")
        r = client.post("/sync", headers=auth(admin))
        events = client.get("/events/local", headers=auth(admin)).json()["data"]["events"]
    assert r.json()["data"] == {"pushed": 1, "pulled": False, "error": None}
    assert events[0]["status"] == "sent"
    assert "manual_sync" in ready.runtime.audit.actions()


@respx.mock
async def test_rate_limited_heartbeat_honours_retry_after(ready: Harness) -> None:
    route = respx.post(f"{API}/heartbeat").mock(
        return_value=httpx.Response(
            429,
            json={"error": {"code": "rate_limited", "message": "slow"}},
            headers={"Retry-After": "120"},
        )
    )
    respx.get(f"{API}/roster").mock(return_value=httpx.Response(304))
    await ready.runtime.sync.tick()
    ready.clock.advance(60)
    await ready.runtime.sync.tick()
    assert route.call_count == 1
    ready.clock.advance(61)
    await ready.runtime.sync.tick()
    assert route.call_count == 2


@respx.mock
async def test_reports_offline_as_soon_as_the_server_stops_answering(ready: Harness) -> None:
    ready.runtime.sync._contact()
    assert ready.runtime.sync.online()
    respx.post(f"{API}/heartbeat").mock(side_effect=httpx.ConnectError("offline"))
    respx.get(f"{API}/roster").mock(side_effect=httpx.ConnectError("offline"))
    ready.clock.advance(61)
    await ready.runtime.sync.tick()
    assert not ready.runtime.sync.online()


@respx.mock
async def test_roster_updates_names(ready: Harness, pin_hash: str) -> None:
    renamed = roster_payload(ready.clock.wall(), pin_hash=pin_hash, version="v-renamed")
    renamed["organizationName"] = "Renamed Org"
    renamed["deviceName"] = "Front desk"
    respx.get(f"{API}/roster").mock(
        return_value=httpx.Response(
            200, json={"data": {"bundle": ready.keys.sign(renamed, "attendai.roster+jws")}}
        )
    )
    await ready.runtime.sync.pull_roster(force=True)
    info = ready.runtime.device.load()
    assert info.organization_name == "Renamed Org"
    assert info.device_name == "Front desk"


@respx.mock
async def test_heartbeat_with_new_version_fetches_the_full_roster(
    ready: Harness, pin_hash: str
) -> None:
    newer = roster_payload(ready.clock.wall(), pin_hash=pin_hash, version="v-newer")
    newer["organizationName"] = "Newer Org"
    bundle = ready.keys.sign(newer, "attendai.roster+jws")

    def roster(request: httpx.Request) -> httpx.Response:
        # A stale "not modified" for conditional requests, as a cache in front might give.
        if request.headers.get("If-None-Match"):
            return httpx.Response(304)
        return httpx.Response(200, json={"data": {"bundle": bundle}})

    ready.runtime.device.set_value("roster_etag", '"v1"')
    respx.post(f"{API}/heartbeat").mock(
        return_value=httpx.Response(200, json=heartbeat_response(ready, version="v-newer"))
    )
    respx.get(f"{API}/roster").mock(side_effect=roster)
    respx.post(f"{API}/events").mock(
        return_value=httpx.Response(200, json={"data": {"results": []}})
    )
    await ready.runtime.sync.tick()
    assert ready.runtime.device.load().organization_name == "Newer Org"
