"""Multi-frame enrolment: five good-quality frames, all stored as separate templates."""

import itertools
from collections.abc import Sequence
from dataclasses import dataclass

from attendai_vision.recognition.provider import BiometricProvider, Embedding, Template

ENROLMENT_FRAMES = 5
# Samples of one person under the same conditions agree far more strongly than this;
# a lower pairwise score suggests someone else entered the frame mid-capture.
MIN_PAIRWISE_SIMILARITY = 0.5


@dataclass(frozen=True)
class EnrolmentResult:
    accepted: bool
    reason: str | None
    templates: tuple[Template, ...] = ()


def build_templates(
    provider: BiometricProvider,
    samples: Sequence[Embedding],
    *,
    required: int = ENROLMENT_FRAMES,
    min_pairwise: float = MIN_PAIRWISE_SIMILARITY,
) -> EnrolmentResult:
    if len(samples) < required:
        return EnrolmentResult(False, "timeout")
    chosen = list(samples)[-required:]
    worst = min(provider.compare(a, b) for a, b in itertools.combinations(chosen, 2))
    if worst < min_pairwise:
        return EnrolmentResult(False, "inconsistent_samples")
    return EnrolmentResult(
        True,
        None,
        tuple(Template(provider.model_id, provider.template_version, s) for s in chosen),
    )
