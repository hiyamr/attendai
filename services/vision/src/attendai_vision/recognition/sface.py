import threading
from pathlib import Path

import cv2

from attendai_vision import RECOGNISER_MODEL_ID
from attendai_vision.camera.base import Frame
from attendai_vision.detection.yunet import Face
from attendai_vision.errors import ModelError
from attendai_vision.recognition.provider import Embedding, cosine, l2_normalise


class SFaceProvider:
    """OpenCV SFace: alignCrop on YuNet landmarks, 128-d feature, cosine similarity."""

    template_version = 1

    def __init__(self, model_path: Path) -> None:
        if not model_path.is_file():
            raise ModelError(f"recogniser model missing: {model_path.name}")
        try:
            self._net = cv2.FaceRecognizerSF.create(str(model_path), "")
        except cv2.error as exc:
            raise ModelError("recogniser model failed to load") from exc
        self._lock = threading.Lock()

    @property
    def model_id(self) -> str:
        return RECOGNISER_MODEL_ID

    def extract(self, frame: Frame, face: Face) -> Embedding:
        with self._lock:
            aligned = self._net.alignCrop(frame, face.raw)
            feature = self._net.feature(aligned)
        return l2_normalise(feature)

    def compare(self, a: Embedding, b: Embedding) -> float:
        return cosine(a, b)
