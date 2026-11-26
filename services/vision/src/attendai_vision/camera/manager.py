import threading
from collections.abc import Callable, Iterable
from typing import Literal

from attendai_vision.camera.base import (
    CameraBusyError,
    CameraError,
    CameraFactory,
    CameraInfo,
    CameraSource,
    CameraUnavailableError,
)
from attendai_vision.log import get_logger

log = get_logger(__name__)

CameraStatus = Literal["ready", "in_use", "unavailable", "not_configured"]
DEFAULT_PROBE_INDICES = range(6)
# A cold Windows Media Foundation start has been measured at over 15 s on a laptop webcam.
DEFAULT_PROBE_TIMEOUT_S = 20.0


def _probe(factory: CameraFactory, index: int) -> bool | None:
    """True if a frame was read, False if opened without frames, None if it would not open.

    The probe frame is discarded immediately; it is never stored or inspected.
    """
    camera = factory(index)
    try:
        camera.open()
    except CameraError:
        return None
    try:
        return any(camera.read() is not None for _ in range(3))
    finally:
        camera.close()


def discover_cameras(
    factory: CameraFactory,
    indices: Iterable[int] = DEFAULT_PROBE_INDICES,
    *,
    timeout_s: float = DEFAULT_PROBE_TIMEOUT_S,
    names: list[str] | None = None,
    always_include: int | None = None,
) -> list[CameraInfo]:
    found: list[tuple[int, bool]] = []
    for index in indices:
        result: list[bool | None] = []

        def run(i: int = index, out: list[bool | None] = result) -> None:
            try:
                out.append(_probe(factory, i))
            except Exception:  # a misbehaving driver must not abort discovery
                log.warning("camera probe failed", extra={"fields": {"index": i}})
                out.append(None)

        thread = threading.Thread(target=run, name=f"camera-probe-{index}", daemon=True)
        thread.start()
        thread.join(timeout_s)
        if thread.is_alive() or not result:
            log.warning("camera probe timed out", extra={"fields": {"index": index}})
            found.append((index, False))
            continue
        outcome = result[0]
        if outcome is None:
            if index == always_include:
                found.append((index, False))
            continue
        found.append((index, outcome))
    use_names = names is not None and len(names) == 1 and len(found) == 1
    return [
        CameraInfo(
            index=index,
            name=names[0] if use_names and names else f"Camera {index}",
            available=available,
        )
        for index, available in found
    ]


class CameraManager:
    """Single owner of the camera. Opens on demand and closes after an idle timeout."""

    def __init__(
        self,
        factory: CameraFactory,
        *,
        selected: int | None,
        idle_seconds: float = 30.0,
        name_provider: Callable[[], list[str]] | None = None,
        timer_factory: Callable[[float, Callable[[], None]], threading.Timer] | None = None,
    ) -> None:
        self._factory = factory
        self._selected = selected
        self._idle_seconds = idle_seconds
        self._name_provider = name_provider
        self._timer_factory = timer_factory or (lambda s, fn: threading.Timer(s, fn))
        self._lock = threading.RLock()
        self._camera: CameraSource | None = None
        self._owner: str | None = None
        self._idle_timer: threading.Timer | None = None
        self._last_error = False
        self._name: str | None = None

    @property
    def selected(self) -> int | None:
        return self._selected

    def status(self) -> tuple[CameraStatus, str | None]:
        with self._lock:
            if self._selected is None:
                return "not_configured", None
            name = self._name or f"Camera {self._selected}"
            if self._owner is not None:
                return "in_use", name
            if self._last_error:
                return "unavailable", name
            return "ready", name

    def select(self, index: int) -> None:
        with self._lock:
            if self._owner is not None:
                raise CameraBusyError("camera is in use")
            self._close_locked()
            self._selected = index
            self._name = None
            self._last_error = False

    def acquire(self, owner: str) -> CameraSource:
        with self._lock:
            if self._owner is not None and self._owner != owner:
                raise CameraBusyError("camera is in use")
            if self._selected is None:
                raise CameraUnavailableError("no camera selected")
            self._cancel_timer()
            if self._camera is None or not self._camera.is_open:
                camera = self._factory(self._selected)
                try:
                    camera.open()
                except CameraError:
                    self._last_error = True
                    raise
                self._camera = camera
                if self._name is None and not camera.name.startswith("Camera "):
                    self._name = camera.name
            self._last_error = False
            self._owner = owner
            return self._camera

    def release(self, owner: str) -> None:
        with self._lock:
            if self._owner != owner:
                return
            self._owner = None
            self._cancel_timer()
            timer = self._timer_factory(self._idle_seconds, self._idle_close)
            timer.daemon = True
            self._idle_timer = timer
            timer.start()

    def mark_failed(self) -> None:
        with self._lock:
            self._last_error = True
            # Drop the dead handle so the next acquire reopens the device.
            self._close_locked()

    def _idle_close(self) -> None:
        with self._lock:
            if self._owner is None:
                self._close_locked()

    def _cancel_timer(self) -> None:
        if self._idle_timer is not None:
            self._idle_timer.cancel()
            self._idle_timer = None

    def _close_locked(self) -> None:
        self._cancel_timer()
        if self._camera is not None:
            self._camera.close()
            self._camera = None

    @property
    def is_open(self) -> bool:
        with self._lock:
            return self._camera is not None and self._camera.is_open

    def discover(self, indices: Iterable[int] = DEFAULT_PROBE_INDICES) -> list[CameraInfo]:
        with self._lock:
            if self._owner is not None:
                raise CameraBusyError("camera is in use")
            self._close_locked()
            names = self._name_provider() if self._name_provider else None
            cameras = discover_cameras(
                self._factory, indices, names=names, always_include=self._selected
            )
            for cam in cameras:
                if cam.index == self._selected and not cam.name.startswith("Camera "):
                    self._name = cam.name
            return cameras

    def shutdown(self) -> None:
        with self._lock:
            self._owner = None
            self._close_locked()
