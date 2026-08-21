"""1:1 verification decision against the claimed student's templates only."""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from attendai_vision.config import FACE_THRESHOLD_FLOOR
from attendai_vision.recognition.provider import (
    BiometricProvider,
    Embedding,
    Template,
    TemplateMismatchError,
    compare_template,
)

REQUIRED_FRAMES = 5
MIN_MATCHING_FRAMES = 3
DEFAULT_MARGIN = 0.05

Outcome = Literal["accept", "reject", "uncertain"]


@dataclass(frozen=True)
class VerificationPolicy:
    threshold: float = 0.40
    margin: float = DEFAULT_MARGIN
    required_frames: int = REQUIRED_FRAMES
    min_matching_frames: int = MIN_MATCHING_FRAMES

    def __post_init__(self) -> None:
        if self.threshold < FACE_THRESHOLD_FLOOR:
            raise ValueError(f"face threshold may not be below {FACE_THRESHOLD_FLOOR}")
        if not 0 < self.min_matching_frames <= self.required_frames:
            raise ValueError("min_matching_frames must be between 1 and required_frames")


@dataclass(frozen=True)
class Decision:
    outcome: Outcome
    reason: str | None
    matching_frames: int
    best_score: float | None

    @property
    def accepted(self) -> bool:
        return self.outcome == "accept"


def effective_threshold(configured: float, roster_override: float | None) -> float:
    value = roster_override if roster_override is not None else configured
    return max(value, FACE_THRESHOLD_FLOOR)


def frame_scores(
    provider: BiometricProvider, probes: Sequence[Embedding], templates: Sequence[Template]
) -> list[float]:
    """Best score of each probe frame against the claimed student's templates.

    Raises TemplateMismatchError when any stored template belongs to another model.
    """
    if not templates:
        raise TemplateMismatchError("no templates enrolled")
    return [max(compare_template(provider, probe, t) for t in templates) for probe in probes]


def decide(
    scores: Sequence[float],
    policy: VerificationPolicy,
    *,
    multiple_faces: bool = False,
) -> Decision:
    if multiple_faces:
        return Decision("reject", "multiple_faces", 0, None)
    if len(scores) < policy.required_frames:
        return Decision("reject", "timeout", 0, max(scores) if scores else None)
    window = list(scores)[-policy.required_frames :]
    best = max(window)
    matching = sum(1 for s in window if s >= policy.threshold)
    if matching >= policy.min_matching_frames and best >= policy.threshold + policy.margin:
        return Decision("accept", None, matching, best)
    if matching == 0:
        return Decision("reject", "not_matched", 0, best)
    # Some frames matched but not convincingly: never accept, ask the person to retry.
    return Decision("uncertain", "not_matched", matching, best)
