import json
import subprocess
import sys
import threading

import cv2

from attendai_vision.camera.base import CameraUnavailableError, Frame
from attendai_vision.log import get_logger

log = get_logger(__name__)

# Backend probing makes OpenCV print warnings for every index that does not exist.
cv2.utils.logging.setLogLevel(cv2.utils.logging.LOG_LEVEL_ERROR)


def backends_for_platform(platform: str = sys.platform) -> list[int]:
    if platform == "win32":
        return [cv2.CAP_DSHOW, cv2.CAP_MSMF]
    if platform == "darwin":
        return [cv2.CAP_AVFOUNDATION]
    return [cv2.CAP_V4L2]


class OpenCVCamera:
    def __init__(self, index: int, *, open_timeout_ms: int = 3000) -> None:
        self._index = index
        self._open_timeout_ms = open_timeout_ms
        self._capture: cv2.VideoCapture | None = None
        self._name = f"Camera {index}"
        self._lock = threading.Lock()

    @property
    def index(self) -> int:
        return self._index

    @property
    def name(self) -> str:
        return self._name

    @property
    def is_open(self) -> bool:
        return self._capture is not None

    def open(self) -> None:
        with self._lock:
            if self._capture is not None:
                return
            for backend in backends_for_platform():
                capture = cv2.VideoCapture(
                    self._index,
                    backend,
                    [cv2.CAP_PROP_OPEN_TIMEOUT_MSEC, self._open_timeout_ms],
                )
                if capture.isOpened():
                    capture.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
                    capture.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
                    self._capture = capture
                    return
                capture.release()
            raise CameraUnavailableError(f"camera {self._index} could not be opened")

    def read(self) -> Frame | None:
        with self._lock:
            if self._capture is None:
                return None
            ok, frame = self._capture.read()
        if not ok or frame is None:
            return None
        return frame  # type: ignore[return-value]

    def close(self) -> None:
        with self._lock:
            if self._capture is not None:
                self._capture.release()
                self._capture = None


def windows_camera_names(timeout_s: float = 5.0) -> list[str]:
    """Friendly names of attached cameras from PnP, in enumeration order (best effort)."""
    if sys.platform != "win32":
        return []
    script = (
        "Get-CimInstance Win32_PnPEntity | "
        "Where-Object { $_.PNPClass -in @('Camera','Image') -and $_.Status -eq 'OK' } | "
        "Select-Object -ExpandProperty Name | ConvertTo-Json -Compress"
    )
    try:
        result = subprocess.run(  # noqa: S603
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script],  # noqa: S607
            capture_output=True,
            text=True,
            timeout=timeout_s,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return []
    try:
        names = json.loads(result.stdout or "null")
    except json.JSONDecodeError:
        return []
    if isinstance(names, str):
        return [names]
    if isinstance(names, list):
        return [n for n in names if isinstance(n, str)]
    return []
