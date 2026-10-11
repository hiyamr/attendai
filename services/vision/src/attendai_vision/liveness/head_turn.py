"""EXPERIMENTAL head-turn challenge.

The person is asked to turn their head to one side and back. Progress is judged from
landmark geometry only. This is a usability experiment, not anti-spoofing: it does not
defend against video replays or masks and must not be described as liveness detection
in any product claim. Disabled unless the organisation enables it in the roster.
"""

from dataclasses import dataclass, field
from typing import Literal

from attendai_vision.detection.quality import Pose

TURN_YAW = 0.22
FRONTAL_YAW = 0.08

Stage = Literal["look_straight", "turn", "turn_back", "passed"]


@dataclass
class HeadTurnChallenge:
    turn_yaw: float = TURN_YAW
    frontal_yaw: float = FRONTAL_YAW
    _seen_frontal: bool = field(default=False, init=False)
    _turned: bool = field(default=False, init=False)
    _passed: bool = field(default=False, init=False)

    @property
    def passed(self) -> bool:
        return self._passed

    @property
    def stage(self) -> Stage:
        """What the person should do next."""
        if self._passed:
            return "passed"
        if self._turned:
            return "turn_back"
        return "turn" if self._seen_frontal else "look_straight"

    @property
    def started(self) -> bool:
        """True once a frontal face was seen, so the person was actually asked to turn."""
        return self._seen_frontal

    @property
    def progress(self) -> float:
        if self._passed:
            return 1.0
        if self._turned:
            return 0.66
        return 0.33 if self._seen_frontal else 0.0

    def observe(self, pose: Pose) -> bool:
        """Feed one frame's pose: frontal, then turned, then frontal again passes."""
        if self._passed:
            return True
        frontal = abs(pose.yaw) <= self.frontal_yaw
        if not self._seen_frontal:
            self._seen_frontal = frontal
        elif not self._turned:
            self._turned = abs(pose.yaw) >= self.turn_yaw
        elif frontal:
            self._passed = True
        return self._passed
