from datetime import timedelta

from attendai_vision.security.clock import ClockTrust
from tests.conftest import STUDENT_PIN, Harness, auth, install_roster, kiosk_token, roster_payload


def _pin(h: Harness) -> tuple[int, dict[str, object]]:
    with h.client() as client:
        token = kiosk_token(client)
        r = client.post(
            "/checkin/pin", json={"studentCode": "C100", "pin": STUDENT_PIN}, headers=auth(token)
        )
    return r.status_code, r.json()


def test_clock_rollback_makes_clock_untrusted_until_sync(ready: Harness) -> None:
    ready.clock.advance(600)
    ready.runtime.clock_trust.checkpoint()
    ready.clock.set_wall(ready.clock.wall() - timedelta(minutes=10))
    status = ready.runtime.clock_trust.status()
    assert not status.trusted
    code, body = _pin(ready)
    assert code == 409
    assert body["error"]["code"] == "clock_untrusted"  # type: ignore[index]

    restarted = ready.restart()
    try:
        assert not restarted.runtime.clock_trust.status().trusted, "persisted across restart"
        now = restarted.clock.wall()
        restarted.runtime.clock_trust.record_sync(now, now, now)
        assert restarted.runtime.clock_trust.status().trusted
    finally:
        restarted.runtime.close()


def test_small_backward_adjustment_is_tolerated(ready: Harness) -> None:
    ready.clock.advance(600)
    ready.runtime.clock_trust.checkpoint()
    ready.clock.set_wall(ready.clock.wall() - timedelta(minutes=4))
    assert ready.runtime.clock_trust.status().trusted


def test_grant_expiry_uses_monotonic_time(ready: Harness, pin_hash: str) -> None:
    install_roster(
        ready,
        roster_payload(ready.clock.wall(), pin_hash=pin_hash, grant_hours=2, grant_id="g-short"),
    )
    # Wall clock frozen (e.g. someone keeps resetting it) while real time passes.
    ready.clock.advance(3 * 3600, wall=False)
    status = ready.runtime.clock_trust.status()
    assert status.trusted
    assert not status.grant_valid
    code, body = _pin(ready)
    assert code == 409
    assert body["error"]["code"] == "offline_authorisation_expired"  # type: ignore[index]


def test_grant_expiry_survives_restart_with_monotonic_accounting(
    ready: Harness, pin_hash: str
) -> None:
    install_roster(
        ready,
        roster_payload(ready.clock.wall(), pin_hash=pin_hash, grant_hours=2, grant_id="g-short"),
    )
    ready.clock.advance(90 * 60, wall=False)
    ready.runtime.clock_trust.checkpoint()
    assert ready.runtime.clock_trust.status().grant_valid

    restarted = ready.restart()
    try:
        # New process: monotonic counter restarts; wall clock was not advanced.
        assert restarted.runtime.clock_trust.status().grant_valid
        restarted.clock.advance(40 * 60, wall=False)
        status = restarted.runtime.clock_trust.status()
        assert status.offline_elapsed is not None
        assert status.offline_elapsed >= timedelta(minutes=130)
        assert not status.grant_valid
    finally:
        restarted.runtime.close()


def test_monotonic_checkpoint_happens_each_minute(harness: Harness) -> None:
    trust = harness.runtime.clock_trust
    now = harness.clock.wall()
    trust.record_sync(now, now, now)
    harness.clock.advance(61, wall=False)
    trust.status()
    reloaded = ClockTrust(harness.runtime.db, harness.clock)
    assert reloaded.status().offline_elapsed is not None
    assert reloaded.status().offline_elapsed >= timedelta(seconds=61)  # type: ignore[operator]


def test_revoked_grant_id_blocks_checkins(ready: Harness, pin_hash: str) -> None:
    install_roster(
        ready, roster_payload(ready.clock.wall(), pin_hash=pin_hash, grant_id="g2", revoked=["g2"])
    )
    code, body = _pin(ready)
    assert code == 409
    assert body["error"]["code"] == "offline_authorisation_expired"  # type: ignore[index]
