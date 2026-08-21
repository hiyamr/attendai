"""TEST-ONLY synthetic camera.

Selectable exclusively with ATTENDAI_CAMERA=synthetic (refused in production). It produces
procedural noise frames that contain no faces, so automated tests can exercise the
camera, streaming and interaction plumbing without a webcam.
"""

import numpy as np

from attendai_vision.camera.base import CameraUnavailableError, Frame

SYNTHETIC_CAMERA_NAME = "Synthetic test camera (not a real device)"


class SyntheticCamera:
    def __init__(self, index: int = 0, *, fail_open: bool = False) -> None:
        self._index = index
        self._open = False
        self._fail_open = fail_open
        self._rng = np.random.default_rng(index)
        self._tick = 0

    @property
    def index(self) -> int:
        return self._index

    @property
    def name(self) -> str:
        return SYNTHETIC_CAMERA_NAME

    @property
    def is_open(self) -> bool:
        return self._open

    def open(self) -> None:
        if self._fail_open:
            raise CameraUnavailableError("synthetic camera configured to fail")
        self._open = True

    def read(self) -> Frame | None:
        if not self._open:
            return None
        self._tick += 1
        gradient = np.linspace(40, 200, 640, dtype=np.float32)[None, :, None]
        frame = np.broadcast_to(gradient, (480, 640, 3)).copy()
        frame += self._rng.normal(0, 8, frame.shape).astype(np.float32)
        return np.clip(frame, 0, 255).astype(np.uint8)

    def close(self) -> None:
        self._open = False
