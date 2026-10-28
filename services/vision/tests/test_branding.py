"""Organisation branding arrives in the signed roster and reaches the kiosk."""

import pytest

from attendai_vision.sync.engine import RosterRejectedError
from tests.conftest import Harness, auth, install_roster, kiosk_token, roster_payload

LOGO = "data:image/png;base64,iVBORw0KGgo="
BASE = {
    "faceEnabled": True,
    "pinEnabled": True,
    "manualEnabled": True,
    "livenessEnabled": False,
    "faceThreshold": None,
}


def test_branding_reaches_kiosk_status(ready: Harness, pin_hash: str) -> None:
    branding = {
        "colour": "#1f6f5c",
        "logo": LOGO,
        "welcome": "Welcome to Northfield",
        "css": ".kiosk-header { background: #0f2a24; }",
    }
    install_roster(
        ready,
        roster_payload(
            ready.clock.wall(),
            pin_hash=pin_hash,
            version="v2",
            settings={**BASE, "branding": branding},
        ),
    )
    with ready.client() as client:
        status = client.get("/status", headers=auth(kiosk_token(client))).json()["data"]
    assert {k: status["branding"][k] for k in branding} == branding


def test_missing_branding_is_empty(ready: Harness) -> None:
    with ready.client() as client:
        status = client.get("/status", headers=auth(kiosk_token(client))).json()["data"]
    assert all(value is None for value in status["branding"].values())


@pytest.mark.parametrize(
    "branding",
    [
        {"css": ".kiosk-main { background: url(https://evil.test/x.png); }"},
        {"css": "@import 'https://evil.test/x.css';"},
        {"css": "</style><script>alert(1)</script>"},
        {"logo": "data:image/svg+xml;base64,PHN2Zz4="},
        {"colour": "red"},
        {"headingFont": "x; } body { display:none"},
        {"radius": "huge"},
    ],
)
def test_unsafe_branding_is_refused(
    ready: Harness, pin_hash: str, branding: dict[str, str]
) -> None:
    with pytest.raises((RosterRejectedError, ValueError)):
        install_roster(
            ready,
            roster_payload(
                ready.clock.wall(),
                pin_hash=pin_hash,
                version="v3",
                settings={**BASE, "branding": branding},
            ),
        )
