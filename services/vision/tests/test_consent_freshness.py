"""Offline devices stop relying on consent they can't confirm."""

import httpx
import numpy as np
import respx

from attendai_vision.recognition.provider import Template
from tests.conftest import SERVER, Harness, auth, kiosk_token
from tests.test_sync import heartbeat_response

API = f"{SERVER}/api/v1/device"
HOUR = 3600


def face_feature(h: Harness) -> bool:
    with h.client() as client:
        status = client.get("/status", headers=auth(kiosk_token(client))).json()["data"]
    return bool(status["features"]["face"])


def test_face_pauses_after_a_day_without_confirming(ready: Harness) -> None:
    assert ready.runtime.consent.face_allowed()
    ready.clock.advance(23 * HOUR)
    assert ready.runtime.consent.face_allowed()
    ready.clock.advance(2 * HOUR)
    assert not ready.runtime.consent.face_allowed()
    assert face_feature(ready) is False


def test_freezing_the_wall_clock_does_not_extend_it(ready: Harness) -> None:
    ready.clock.advance(25 * HOUR, wall=False)
    assert not ready.runtime.consent.face_allowed()


@respx.mock
async def test_heartbeat_with_current_roster_confirms_consent(ready: Harness) -> None:
    ready.clock.advance(25 * HOUR)
    assert not ready.runtime.consent.face_allowed()
    response = httpx.Response(200, json=heartbeat_response(ready))
    respx.post(f"{API}/heartbeat").mock(return_value=response)
    await ready.runtime.sync.heartbeat()
    assert ready.runtime.consent.face_allowed()


@respx.mock
async def test_templates_are_deleted_after_a_week_offline(ready: Harness) -> None:
    respx.route(host="server.test").mock(return_value=httpx.Response(503))
    provider = ready.provider
    vector = np.ones(128, dtype=np.float32) / np.sqrt(128)
    template = Template(provider.model_id, provider.template_version, vector)
    ready.runtime.templates.replace("s1", (template,), ready.clock.wall())
    ready.clock.advance(6 * 24 * HOUR)
    await ready.runtime.sync.tick()
    assert ready.runtime.templates.count() == 1
    ready.clock.advance(2 * 24 * HOUR)
    await ready.runtime.sync.tick()
    assert ready.runtime.templates.count() == 0
    assert "templates_deleted_consent_unconfirmed" in ready.runtime.audit.actions()


@respx.mock
async def test_stale_consent_is_reconfirmed_before_purging_when_the_server_answers(
    ready: Harness,
) -> None:
    provider = ready.provider
    vector = np.ones(128, dtype=np.float32) / np.sqrt(128)
    template = Template(provider.model_id, provider.template_version, vector)
    ready.runtime.templates.replace("s1", (template,), ready.clock.wall())
    ready.clock.advance(9 * 24 * HOUR)
    assert ready.runtime.consent.purge_due()
    respx.post(f"{API}/heartbeat").mock(
        return_value=httpx.Response(200, json=heartbeat_response(ready))
    )
    respx.get(f"{API}/roster").mock(return_value=httpx.Response(304))
    await ready.runtime.sync.tick()
    assert ready.runtime.templates.count() == 1
    assert "templates_deleted_consent_unconfirmed" not in ready.runtime.audit.actions()
