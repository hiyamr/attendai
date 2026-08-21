import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol

import cv2
import numpy as np
import numpy.typing as npt

from attendai_vision import DETECTOR_MODEL_ID
from attendai_vision.camera.base import Frame
from attendai_vision.errors import ModelError

# OpenCV 5 warns that DNN targets are unsupported by its new graph engine; CPU is intended.
cv2.utils.logging.setLogLevel(cv2.utils.logging.LOG_LEVEL_ERROR)


@dataclass(frozen=True)
class Face:
    """A detected face in pixel coordinates.

    ``landmarks`` are YuNet's five points in order: right eye, left eye, nose tip,
    right mouth corner, left mouth corner (subject's perspective).
    ``raw`` is the detector row (15 floats) that SFace's alignCrop expects.
    """

    x: float
    y: float
    w: float
    h: float
    score: float
    landmarks: npt.NDArray[np.float32]
    raw: npt.NDArray[np.float32] = field(repr=False)

    @classmethod
    def from_row(cls, row: npt.NDArray[np.float32]) -> "Face":
        row = np.asarray(row, dtype=np.float32)
        return cls(
            x=float(row[0]),
            y=float(row[1]),
            w=float(row[2]),
            h=float(row[3]),
            landmarks=row[4:14].reshape(5, 2).copy(),
            score=float(row[14]),
            raw=row.copy(),
        )


class FaceDetector(Protocol):
    @property
    def model_id(self) -> str: ...

    def detect(self, frame: Frame) -> list[Face]: ...


class YuNetDetector:
    def __init__(
        self, model_path: Path, *, score_threshold: float = 0.8, nms_threshold: float = 0.3
    ) -> None:
        if not model_path.is_file():
            raise ModelError(f"detector model missing: {model_path.name}")
        try:
            self._net = cv2.FaceDetectorYN.create(
                str(model_path), "", (320, 320), score_threshold, nms_threshold, 5000
            )
        except cv2.error as exc:
            raise ModelError("detector model failed to load") from exc
        self._lock = threading.Lock()
        self._size: tuple[int, int] | None = None

    @property
    def model_id(self) -> str:
        return DETECTOR_MODEL_ID

    def detect(self, frame: Frame) -> list[Face]:
        height, width = frame.shape[:2]
        with self._lock:
            if self._size != (width, height):
                self._net.setInputSize((width, height))
                self._size = (width, height)
            _, faces = self._net.detect(frame)
        if faces is None:
            return []
        return [Face.from_row(row) for row in faces]
