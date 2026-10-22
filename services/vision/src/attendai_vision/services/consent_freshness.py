"""How recently this device confirmed consent with the server.

Consent can be withdrawn on the server at any time. Online, the heartbeat notices a new roster
within a minute and the templates are deleted straight away. Offline, the device can't know, so
it limits how long it relies on what it last heard:

- face check-in and enrolment pause once consent hasn't been confirmed for 24 hours,
- all templates are deleted once it hasn't been confirmed for 7 days.

The age is the larger of the wall-clock time since the last confirmation and the clock tracker's
offline time, which counts monotonic time and so can't be shortened by changing the clock.
"""

from datetime import datetime, timedelta

from attendai_vision.security.clock import ClockTrust
from attendai_vision.services import device as dev
from attendai_vision.services.device import DeviceStore
from attendai_vision.services.roster import RosterService
from attendai_vision.timeutil import parse_iso

FACE_PAUSE_AFTER = timedelta(hours=24)
TEMPLATE_PURGE_AFTER = timedelta(days=7)


class ConsentFreshness:
    def __init__(self, device: DeviceStore, roster: RosterService, clock_trust: ClockTrust) -> None:
        self._device = device
        self._roster = roster
        self._clock_trust = clock_trust

    def confirm(self, at: datetime) -> None:
        """Record that the device holds the server's current roster, consent included."""
        self._device.set_time(dev.CONSENT_CONFIRMED_AT, at)

    def confirmed_at(self) -> datetime | None:
        stored = self._device.get_value(dev.CONSENT_CONFIRMED_AT)
        candidates = [parse_iso(stored)] if stored else []
        meta = self._roster.meta()
        if meta is not None:
            candidates.append(meta.server_time)
        return max(candidates) if candidates else None

    def age(self) -> timedelta | None:
        confirmed = self.confirmed_at()
        if confirmed is None:
            return None
        status = self._clock_trust.status()
        age = status.now - confirmed
        if status.offline_elapsed is not None:
            age = max(age, status.offline_elapsed)
        return max(age, timedelta(0))

    def face_allowed(self) -> bool:
        age = self.age()
        return age is not None and age <= FACE_PAUSE_AFTER and self._clock_trust.status().trusted

    def purge_due(self) -> bool:
        age = self.age()
        return age is not None and age > TEMPLATE_PURGE_AFTER
