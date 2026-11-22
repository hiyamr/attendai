import pytest

from tests.conftest import ADMIN_PASSPHRASE, Harness, auth, kiosk_token


def test_health_is_public_and_reports_readiness(harness: Harness) -> None:
    with harness.client() as client:
        r = client.get("/health")
    assert r.status_code == 200
    data = r.json()["data"]
    assert data["status"] == "ok"
    assert data["paired"] is False
    assert data["ready"] == {"camera": True, "models": True, "keyring": True}


@pytest.mark.parametrize("host", ["evil.example:8765", "127.0.0.1:9999", "192.168.1.5:8765", ""])
def test_rejects_non_loopback_host_header(harness: Harness, host: str) -> None:
    with harness.client() as client:
        r = client.get("/health", headers={"Host": host})
    assert r.status_code == 403
    assert r.json()["error"]["code"] == "host_not_allowed"


def test_accepts_localhost_host_header(harness: Harness) -> None:
    with harness.client() as client:
        r = client.get("/health", headers={"Host": "localhost:8765"})
    assert r.status_code == 200


def test_rejects_unlisted_origin(harness: Harness) -> None:
    with harness.client() as client:
        r = client.get("/health", headers={"Origin": "https://evil.example"})
        null_origin = client.get("/health", headers={"Origin": "null"})
    assert r.status_code == 403
    assert r.json()["error"]["code"] == "origin_not_allowed"
    assert null_origin.status_code == 403


def test_allowed_origin_gets_cors_headers(harness: Harness) -> None:
    with harness.client() as client:
        r = client.get("/health", headers={"Origin": "http://localhost:3001"})
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == "http://localhost:3001"
    assert r.headers["cache-control"] == "no-store"


def test_preflight_handles_private_network_access(harness: Harness) -> None:
    with harness.client() as client:
        r = client.options(
            "/status",
            headers={
                "Origin": "http://127.0.0.1:3001",
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "authorization",
                "Access-Control-Request-Private-Network": "true",
            },
        )
        denied = client.options(
            "/status",
            headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"},
        )
    assert r.status_code == 204
    assert r.headers["access-control-allow-private-network"] == "true"
    assert r.headers["access-control-allow-origin"] == "http://127.0.0.1:3001"
    assert "Authorization" in r.headers["access-control-allow-headers"]
    assert denied.status_code == 403


def test_cors_does_not_replace_token_auth(ready: Harness) -> None:
    with ready.client() as client:
        r = client.get("/status", headers={"Origin": "http://localhost:3001"})
        bad = client.get("/status", headers=auth("not-a-token"))
        wrong_scheme = client.get("/status", headers={"Authorization": "Basic abc"})
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "unauthorized"
    assert bad.status_code == 401
    assert wrong_scheme.status_code == 401


def test_paired_kiosk_opens_without_a_passphrase(ready: Harness) -> None:
    with ready.client() as client:
        r = client.post("/kiosk/unlock", json={})
        assert r.status_code == 200
        assert r.json()["data"]["scopes"] == ["kiosk"]
    assert "kiosk_opened" in ready.runtime.audit.actions()


def test_recovery_unlock_rejects_wrong_passphrase_then_locks_out(ready: Harness) -> None:
    from attendai_vision.services import device as dev
    from attendai_vision.storage import kv

    with ready.runtime.db.session() as s:
        kv.put(s, dev.REVOKED, "1")
    with ready.client() as client:
        # A missing passphrase counts as a wrong one.
        assert client.post("/kiosk/unlock", json={}).status_code == 403
        for _ in range(3):
            r = client.post("/kiosk/unlock", json={"adminPassphrase": "wrong passphrase"})
            assert r.status_code == 403
        r = client.post("/kiosk/unlock", json={"adminPassphrase": "wrong passphrase"})
        assert r.status_code == 429
        assert r.json()["error"]["details"]["retryAfterSeconds"] == 900
        r = client.post("/kiosk/unlock", json={"adminPassphrase": ADMIN_PASSPHRASE})
        assert r.status_code == 429


def test_lock_revokes_presented_and_elevated_tokens(ready: Harness) -> None:
    from tests.conftest import elevated_token

    with ready.client() as client:
        kiosk = kiosk_token(client)
        staff = elevated_token(client, ready, kiosk, "staff", "nonce-lock-0000000001")
        assert client.post("/lock", headers=auth(kiosk)).status_code == 200
        assert client.get("/status", headers=auth(kiosk)).status_code == 401
        assert client.get("/students", headers=auth(staff)).status_code == 401


def test_kiosk_token_expires(ready: Harness) -> None:
    with ready.client() as client:
        kiosk = kiosk_token(client)
        ready.clock.advance(12 * 3600 + 1)
        assert client.get("/status", headers=auth(kiosk)).status_code == 401


def test_validation_errors_use_envelope(ready: Harness) -> None:
    with ready.client() as client:
        r = client.post("/kiosk/unlock", json={"adminPassphrase": ""})
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "invalid_request"
