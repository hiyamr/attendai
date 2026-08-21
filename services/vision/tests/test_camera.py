import threading
import time
from collections.abc import Callable

import numpy as np
import pytest

from attendai_vision.camera.base import CameraBusyError, CameraUnavailableError
from attendai_vision.camera.manager import CameraManager, discover_cameras
from attendai_vision.camera.synthetic import SYNTHETIC_CAMERA_NAME, SyntheticCamera
from attendai_vision.config import Settings
from attendai_vision.runtime import camera_factory_for
from tests.conftest import FakeCamera


class HangingCamera(FakeCamera):
    def open(self) -> None:
        time.sleep(5)


class BlankCamera(FakeCamera):
    def read(self) -> np.ndarray | None:
        return None


def factory_from(table: dict[int, Callable[[int], FakeCamera]]) -> Callable[[int], FakeCamera]:
    def make(index: int) -> FakeCamera:
        return table.get(index, lambda i: FakeCamera(i, fail=True))(index)

    return make


def test_discovery_reports_working_cameras_and_skips_missing() -> None:
    factory = factory_from({0: FakeCamera, 2: BlankCamera})
    cameras = discover_cameras(factory, range(4), timeout_s=1)
    assert [(c.index, c.available) for c in cameras] == [(0, True), (2, False)]
    assert all(c.name.startswith("Camera ") for c in cameras)


def test_discovery_times_out_hanging_driver() -> None:
    factory = factory_from({0: HangingCamera, 1: FakeCamera})
    started = time.monotonic()
    cameras = discover_cameras(factory, range(2), timeout_s=0.3)
    assert time.monotonic() - started < 2
    assert [(c.index, c.available) for c in cameras] == [(0, False), (1, True)]


def test_discovery_uses_friendly_name_only_when_unambiguous() -> None:
    single = discover_cameras(factory_from({0: FakeCamera}), range(3), names=["Integrated Camera"])
    double = discover_cameras(
        factory_from({0: FakeCamera, 1: FakeCamera}), range(3), names=["A", "B"]
    )
    assert single[0].name == "Integrated Camera"
    assert [c.name for c in double] == ["Camera 0", "Camera 1"]


def test_discovery_includes_selected_camera_even_if_it_fails() -> None:
    cameras = discover_cameras(factory_from({}), range(3), always_include=1)
    assert [(c.index, c.available) for c in cameras] == [(1, False)]


class ManualTimer:
    """Timer stand-in that fires only when the test says so."""

    def __init__(self, _seconds: float, fn: Callable[[], None]) -> None:
        self.fn = fn
        self.daemon = False
        self.cancelled = False

    def start(self) -> None:
        timers.append(self)

    def cancel(self) -> None:
        self.cancelled = True


timers: list[ManualTimer] = []


def test_manager_single_owner_and_idle_close() -> None:
    timers.clear()
    made: list[FakeCamera] = []

    def factory(i: int) -> FakeCamera:
        made.append(FakeCamera(i))
        return made[-1]

    manager = CameraManager(factory, selected=0, timer_factory=ManualTimer)  # type: ignore[arg-type]
    assert manager.status() == ("ready", "Camera 0")
    camera = manager.acquire("a")
    assert camera.is_open
    assert manager.status()[0] == "in_use"
    with pytest.raises(CameraBusyError):
        manager.acquire("b")
    with pytest.raises(CameraBusyError):
        manager.select(1)
    manager.release("a")
    assert manager.is_open, "camera stays open until the idle timeout"
    timers[-1].fn()
    assert not manager.is_open
    assert made[0].closed == 1


def test_manager_reacquire_before_idle_timeout_reuses_device() -> None:
    timers.clear()
    made: list[FakeCamera] = []
    manager = CameraManager(
        lambda i: made.append(FakeCamera(i)) or made[-1],  # type: ignore[func-returns-value]
        selected=0,
        timer_factory=ManualTimer,  # type: ignore[arg-type]
    )
    manager.acquire("a")
    manager.release("a")
    manager.acquire("b")
    assert len(made) == 1
    assert timers[-1].cancelled


def test_manager_open_failure_marks_unavailable() -> None:
    manager = CameraManager(lambda i: FakeCamera(i, fail=True), selected=0)
    with pytest.raises(CameraUnavailableError):
        manager.acquire("a")
    assert manager.status()[0] == "unavailable"


def test_manager_not_configured_without_selection() -> None:
    manager = CameraManager(FakeCamera, selected=None)
    assert manager.status() == ("not_configured", None)
    with pytest.raises(CameraUnavailableError):
        manager.acquire("a")


def test_discover_refused_while_in_use() -> None:
    manager = CameraManager(FakeCamera, selected=0)
    manager.acquire("a")
    with pytest.raises(CameraBusyError):
        manager.discover(range(2))
    manager.shutdown()


def test_real_timer_closes_camera_after_idle() -> None:
    made: list[FakeCamera] = []
    done = threading.Event()

    def factory(i: int) -> FakeCamera:
        cam = FakeCamera(i)
        original = cam.close

        def close() -> None:
            original()
            done.set()

        cam.close = close  # type: ignore[method-assign]
        made.append(cam)
        return cam

    manager = CameraManager(factory, selected=0, idle_seconds=0.05)
    manager.acquire("a")
    manager.release("a")
    assert done.wait(2)
    assert not manager.is_open


def test_synthetic_camera_is_explicit_and_test_only(tmp_path: object) -> None:
    synthetic = Settings(_env_file=None, camera="synthetic")  # type: ignore[call-arg]
    camera = camera_factory_for(synthetic)(0)
    assert isinstance(camera, SyntheticCamera)
    assert camera.name == SYNTHETIC_CAMERA_NAME
    camera.open()
    frame = camera.read()
    assert frame is not None and frame.shape == (480, 640, 3)
    camera.close()

    default = camera_factory_for(Settings(_env_file=None))  # type: ignore[call-arg]
    assert not isinstance(default(0), SyntheticCamera)

    with pytest.raises(ValueError, match="automated tests only"):
        Settings(
            _env_file=None, env="production", camera="synthetic", server_url="https://x.example"
        )  # type: ignore[call-arg]
