from collections.abc import Callable
from dataclasses import dataclass
from typing import Protocol

import numpy as np
import numpy.typing as npt

Frame = npt.NDArray[np.uint8]


class CameraError(RuntimeError):
    pass


class CameraUnavailableError(CameraError):
    pass


class CameraBusyError(CameraError):
    pass


class CameraSource(Protocol):
    @property
    def index(self) -> int: ...

    @property
    def name(self) -> str: ...

    @property
    def is_open(self) -> bool: ...

    def open(self) -> None:
        """Open the device or raise CameraUnavailableError."""

    def read(self) -> Frame | None:
        """Return the next BGR frame, or None if the device produced nothing."""

    def close(self) -> None: ...


CameraFactory = Callable[[int], CameraSource]


@dataclass(frozen=True)
class CameraInfo:
    index: int
    name: str
    available: bool
