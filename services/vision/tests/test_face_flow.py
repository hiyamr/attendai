"""Face check-in and enrolment through the API with a fake camera, detector and provider."""

import time
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from attendai_vision.services import interactions
from tests.conftest import (
    Harness,
    auth,
    elevated_token,
    install_roster,
    kiosk_token,
    make_face,
    roster_payload,
)


@pytest.fixture(autouse=True)
def short_waits(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(interactions, "VERIFY_WAIT_S", 2.0)
    monkeypatch.setattr(interactions, "CAPTURE_WAIT_S", 2.0)


@pytest.fixture
def session(ready: Harness) -> Iterator[tuple[TestClient, str, str]]:
    with ready.client() as client:
        kiosk = kiosk_token(client)
        bio = elevated_token(client, ready, kiosk, "biometric_admin", "nonce-face-bio-000001")
        yield client, kiosk, bio


def enrol(client: TestClient, bio: str, student_id: str = "s1") -> dict:  # type: ignore[type-arg]
    start = client.post("/enrol/start", json={"studentId": student_id}, headers=auth(bio))
    assert start.status_code == 200, start.text
    interaction_id = start.json()["data"]["interactionId"]
    r = client.post(f"/enrol/{interaction_id}/capture", headers=auth(bio))
    assert r.status_code == 200, r.text
    return r.json()["data"]  # type: ignore[no-any-return]


def face_checkin(client: TestClient, kiosk: str, code: str = "C100") -> dict:  # type: ignore[type-arg]
    start = client.post("/checkin/face/start", json={"studentCode": code}, headers=auth(kiosk))
    assert start.status_code == 200, start.text
    data = start.json()["data"]
    assert set(data) == {"interactionId", "streamTicket", "expiresAt"}
    r = client.post(f"/checkin/face/{data['interactionId']}/verify", headers=auth(kiosk))
    assert r.status_code == 200, r.text
    return r.json()["data"]  # type: ignore[no-any-return]


def test_enrol_then_face_checkin(ready: Harness, session: tuple[TestClient, str, str]) -> None:
    client, kiosk, bio = session
    assert enrol(client, bio) == {"result": "enrolled", "samples": 5}
    assert len(ready.runtime.templates.load("s1")) == 5
    result = face_checkin(client, kiosk)
    assert result["result"] == "checked_in"
    assert result["student"] == {"displayName": "Student s1"}
    assert result["alreadyCheckedIn"] is False
    assert ready.runtime.events.due(ready.clock.wall())[0]["method"] == "face"
    actions = ready.runtime.audit.actions()
    assert "enrolment_started" in actions and "template_enrolled" in actions


def test_face_rejects_different_person(
    ready: Harness, session: tuple[TestClient, str, str]
) -> None:
    client, kiosk, bio = session
    enrol(client, bio)
    ready.provider.person = 2
    assert face_checkin(client, kiosk) == {"result": "rejected", "reason": "not_matched"}
    assert ready.runtime.events.counts()["pending"] == 0


def test_face_rejects_multiple_faces(ready: Harness, session: tuple[TestClient, str, str]) -> None:
    client, kiosk, bio = session
    enrol(client, bio)
    ready.detector.faces = [make_face(x=40, w=170), make_face(x=400, w=170)]
    assert face_checkin(client, kiosk)["reason"] == "multiple_faces"


def test_face_without_face_in_view(ready: Harness, session: tuple[TestClient, str, str]) -> None:
    client, kiosk, bio = session
    enrol(client, bio)
    ready.detector.faces = []
    assert face_checkin(client, kiosk)["reason"] == "no_face"


def test_feedback_reports_state_and_box(
    ready: Harness, session: tuple[TestClient, str, str]
) -> None:
    client, kiosk, bio = session
    enrol(client, bio)
    ready.detector.faces = [make_face(x=300, y=200, w=60, h=70)]
    start = client.post("/checkin/face/start", json={"studentCode": "C100"}, headers=auth(kiosk))
    interaction_id = start.json()["data"]["interactionId"]
    deadline = time.monotonic() + 2
    feedback: dict = {}  # type: ignore[type-arg]
    while time.monotonic() < deadline:
        feedback = client.get(
            f"/interactions/{interaction_id}/feedback", headers=auth(kiosk)
        ).json()["data"]
        if feedback["hint"]:
            break
        time.sleep(0.05)
    assert feedback["state"] == "adjust"
    assert feedback["hint"] == "too_far"
    assert feedback["face"] is not None
    assert 0 <= feedback["face"]["x"] <= 1
    other_kiosk = kiosk_token(client)
    other = client.get(f"/interactions/{interaction_id}/feedback", headers=auth(other_kiosk))
    assert other.status_code == 404, "interactions are bound to the token that started them"
    assert (
        client.post(
            f"/interactions/{interaction_id}/cancel", json={}, headers=auth(kiosk)
        ).status_code
        == 200
    )
    done = client.get(f"/interactions/{interaction_id}/feedback", headers=auth(kiosk))
    assert done.json()["data"]["state"] == "done"


def test_face_unavailable_cases_are_indistinguishable(
    ready: Harness, session: tuple[TestClient, str, str]
) -> None:
    client, kiosk, _ = session
    codes = ["C100", "C300", "C400", "UNKNOWN1"]  # not enrolled, no consent, not expected, unknown
    for code in codes:
        r = client.post("/checkin/face/start", json={"studentCode": code}, headers=auth(kiosk))
        assert r.status_code == 409
        assert r.json()["error"]["code"] == "face_unavailable"
        assert "PIN" in r.json()["error"]["message"]


def test_enrolment_requires_consent(session: tuple[TestClient, str, str]) -> None:
    client, _, bio = session
    r = client.post("/enrol/start", json={"studentId": "s3"}, headers=auth(bio))
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "consent_required"


def test_delete_template(ready: Harness, session: tuple[TestClient, str, str]) -> None:
    client, _, bio = session
    enrol(client, bio)
    r = client.delete("/enrol/s1", headers=auth(bio))
    assert r.json()["data"] == {"deleted": True}
    assert ready.runtime.templates.load("s1") == []
    assert "template_deleted" in ready.runtime.audit.actions()


def test_cross_model_templates_need_reenrolment(
    ready: Harness, session: tuple[TestClient, str, str]
) -> None:
    client, kiosk, bio = session
    enrol(client, bio)
    ready.provider.model = "other-model"
    r = client.post("/checkin/face/start", json={"studentCode": "C100"}, headers=auth(kiosk))
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "face_unavailable"


def test_camera_only_open_during_interaction(
    ready: Harness, session: tuple[TestClient, str, str]
) -> None:
    client, _kiosk, bio = session
    assert not ready.runtime.camera.is_open, "camera closed while idle"
    enrol(client, bio)
    assert ready.runtime.camera.status()[0] == "ready", "released after the interaction"
    ready.runtime.camera._idle_close()
    assert not ready.runtime.camera.is_open


def test_only_one_interaction_at_a_time(
    ready: Harness, session: tuple[TestClient, str, str]
) -> None:
    client, kiosk, bio = session
    enrol(client, bio)
    first = client.post("/checkin/face/start", json={"studentCode": "C100"}, headers=auth(kiosk))
    assert first.status_code == 200
    second = client.post("/checkin/face/start", json={"studentCode": "C100"}, headers=auth(kiosk))
    assert second.status_code == 409
    assert second.json()["error"]["code"] == "camera_busy"


def test_stream_ticket_is_single_use_and_short_lived(
    ready: Harness, session: tuple[TestClient, str, str]
) -> None:
    client, kiosk, bio = session
    enrol(client, bio)
    start = client.post("/checkin/face/start", json={"studentCode": "C100"}, headers=auth(kiosk))
    ticket = start.json()["data"]["streamTicket"]
    interaction_id = start.json()["data"]["interactionId"]
    interaction = ready.runtime.interactions.consume_ticket(ticket)
    assert interaction.id == interaction_id
    with pytest.raises(Exception, match="not valid"):
        ready.runtime.interactions.consume_ticket(ticket)
    reused = client.get("/stream", params={"ticket": ticket})
    assert reused.status_code == 401
    client.post(f"/interactions/{interaction_id}/cancel", json={}, headers=auth(kiosk))

    start = client.post("/checkin/face/start", json={"studentCode": "C100"}, headers=auth(kiosk))
    ticket = start.json()["data"]["streamTicket"]
    ready.clock.advance(61)
    assert client.get("/stream", params={"ticket": ticket}).status_code == 401


async def test_stream_yields_mjpeg_frames(
    ready: Harness, session: tuple[TestClient, str, str]
) -> None:
    client, kiosk, bio = session
    enrol(client, bio)
    start = client.post("/checkin/face/start", json={"studentCode": "C100"}, headers=auth(kiosk))
    interaction = ready.runtime.interactions.consume_ticket(start.json()["data"]["streamTicket"])
    chunks = ready.runtime.interactions.stream(interaction)
    chunk = await anext(chunks)
    assert chunk.startswith(b"--frame\r\nContent-Type: image/jpeg")
    assert b"\xff\xd8" in chunk
    ready.runtime.interactions.cancel(interaction.id, interaction.owner)
    with pytest.raises(StopAsyncIteration):
        for _ in range(100):
            await anext(chunks)


def test_liveness_challenge_when_enabled(
    ready: Harness, session: tuple[TestClient, str, str], pin_hash: str
) -> None:
    from tests.conftest import install_roster, roster_payload

    client, kiosk, bio = session
    enrol(client, bio)
    install_roster(
        ready,
        roster_payload(
            ready.clock.wall(),
            pin_hash=pin_hash,
            version="v2",
            settings={
                "faceEnabled": True,
                "pinEnabled": True,
                "manualEnabled": True,
                "livenessEnabled": True,
                "faceThreshold": None,
            },
        ),
    )
    # The fake face looks straight ahead and never turns: the challenge started but wasn't done.
    assert face_checkin(client, kiosk)["reason"] == "liveness_incomplete"
    ready.detector.faces = []
    assert face_checkin(client, kiosk)["reason"] == "no_face", "no face is not a failed turn"


def test_face_feature_disabled(
    ready: Harness, session: tuple[TestClient, str, str], pin_hash: str
) -> None:
    from tests.conftest import install_roster, roster_payload

    client, kiosk, _ = session
    install_roster(
        ready,
        roster_payload(
            ready.clock.wall(),
            pin_hash=pin_hash,
            version="v3",
            settings={
                "faceEnabled": False,
                "pinEnabled": True,
                "manualEnabled": True,
                "livenessEnabled": False,
                "faceThreshold": None,
            },
        ),
    )
    r = client.post("/checkin/face/start", json={"studentCode": "C100"}, headers=auth(kiosk))
    assert r.json()["error"]["code"] == "face_unavailable"


def test_models_missing_returns_503(ready: Harness, session: tuple[TestClient, str, str]) -> None:
    client, kiosk, bio = session
    assert ready.runtime.models is not None
    ready.runtime.models.detector = None
    r = client.post("/checkin/face/start", json={"studentCode": "C100"}, headers=auth(kiosk))
    assert r.status_code == 503
    assert r.json()["error"]["code"] == "models_unavailable"
    e = client.post("/enrol/start", json={"studentId": "s1"}, headers=auth(bio))
    assert e.status_code == 503


def face_identify(client: TestClient, kiosk: str) -> dict:  # type: ignore[type-arg]
    start = client.post("/checkin/face/identify", headers=auth(kiosk))
    assert start.status_code == 200, start.text
    data = start.json()["data"]
    r = client.post(f"/checkin/face/{data['interactionId']}/verify", headers=auth(kiosk))
    assert r.status_code == 200, r.text
    return r.json()["data"]  # type: ignore[no-any-return]


def test_identify_checks_in_without_a_code(
    ready: Harness, session: tuple[TestClient, str, str]
) -> None:
    client, kiosk, bio = session
    enrol(client, bio, "s1")
    ready.provider.person = 2
    enrol(client, bio, "s2")
    result = face_identify(client, kiosk)
    assert result["result"] == "checked_in"
    assert result["student"] == {"displayName": "Student s2"}
    event = ready.runtime.events.due(ready.clock.wall())[0]
    assert event["method"] == "face"
    assert event["studentId"] == "s2"


def test_identify_refuses_a_stranger(ready: Harness, session: tuple[TestClient, str, str]) -> None:
    client, kiosk, bio = session
    enrol(client, bio, "s1")
    ready.provider.person = 9
    assert face_identify(client, kiosk) == {"result": "rejected", "reason": "not_identified"}
    assert ready.runtime.events.counts()["pending"] == 0


def test_identify_refuses_when_two_students_look_alike(
    ready: Harness, session: tuple[TestClient, str, str]
) -> None:
    client, kiosk, bio = session
    enrol(client, bio, "s1")
    enrol(client, bio, "s2")  # same fake person: indistinguishable
    assert face_identify(client, kiosk)["reason"] == "not_identified"
    assert ready.runtime.events.counts()["pending"] == 0


def test_identify_skips_students_whose_consent_was_withdrawn(
    ready: Harness, session: tuple[TestClient, str, str]
) -> None:
    client, kiosk, bio = session
    enrol(client, bio, "s1")
    start = client.post("/checkin/face/identify", headers=auth(kiosk))
    assert start.status_code == 200
    install_roster(
        ready,
        roster_payload(
            ready.clock.wall(), pin_hash=None, version="v2", consent={"s1": False, "s2": True}
        ),
    )
    interaction_id = start.json()["data"]["interactionId"]
    r = client.post(f"/checkin/face/{interaction_id}/verify", headers=auth(kiosk))
    assert r.json()["data"]["reason"] == "not_identified"


def test_identify_needs_someone_enrolled(session: tuple[TestClient, str, str]) -> None:
    client, kiosk, _ = session
    r = client.post("/checkin/face/identify", headers=auth(kiosk))
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "identify_unavailable"


def test_locking_stops_an_enrolment_in_progress(
    ready: Harness, session: tuple[TestClient, str, str]
) -> None:
    client, kiosk, bio = session
    start = client.post("/enrol/start", json={"studentId": "s1"}, headers=auth(bio))
    assert start.status_code == 200
    assert client.post("/lock", json={}, headers=auth(bio)).status_code == 200
    assert not ready.runtime.interactions.active
    # The camera is free for students straight away.
    r = client.post("/checkin/face/start", json={"studentCode": "C100"}, headers=auth(kiosk))
    assert r.json()["error"]["code"] != "camera_busy"
