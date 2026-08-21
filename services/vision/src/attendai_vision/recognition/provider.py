from dataclasses import dataclass, field
from typing import Protocol

import numpy as np
import numpy.typing as npt

from attendai_vision.camera.base import Frame
from attendai_vision.detection.yunet import Face

Embedding = npt.NDArray[np.float32]


class TemplateMismatchError(Exception):
    """Templates from different models or versions are never comparable."""


@dataclass(frozen=True)
class Template:
    model_id: str
    template_version: int
    vector: Embedding = field(repr=False)


class BiometricProvider(Protocol):
    @property
    def model_id(self) -> str: ...

    @property
    def template_version(self) -> int: ...

    def extract(self, frame: Frame, face: Face) -> Embedding: ...

    def compare(self, a: Embedding, b: Embedding) -> float:
        """Similarity in [-1, 1]; higher means more alike."""


def l2_normalise(vector: npt.ArrayLike) -> Embedding:
    arr = np.asarray(vector, dtype=np.float32).reshape(-1)
    norm = float(np.linalg.norm(arr))
    if norm == 0.0:
        raise ValueError("zero-length embedding")
    return (arr / norm).astype(np.float32)


def cosine(a: Embedding, b: Embedding) -> float:
    return float(np.dot(l2_normalise(a), l2_normalise(b)))


def ensure_compatible(provider: BiometricProvider, template: Template) -> None:
    if (
        template.model_id != provider.model_id
        or template.template_version != provider.template_version
    ):
        raise TemplateMismatchError(
            f"template from {template.model_id} v{template.template_version} cannot be compared "
            f"with {provider.model_id} v{provider.template_version}; re-enrolment needed"
        )


def compare_template(provider: BiometricProvider, probe: Embedding, template: Template) -> float:
    ensure_compatible(provider, template)
    return provider.compare(probe, template.vector)
