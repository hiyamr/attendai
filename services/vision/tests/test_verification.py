import numpy as np
import pytest

from attendai_vision.detection.quality import Pose
from attendai_vision.enrollment.capture import build_templates
from attendai_vision.liveness.head_turn import HeadTurnChallenge
from attendai_vision.recognition.provider import Template, TemplateMismatchError, l2_normalise
from attendai_vision.verification.decision import (
    VerificationPolicy,
    decide,
    effective_threshold,
    frame_scores,
)
from tests.conftest import FakeProvider, person_vector

POLICY = VerificationPolicy(threshold=0.40, margin=0.05)


def noisy(seed: int, n: int, noise: float) -> list[np.ndarray]:
    rng = np.random.default_rng(seed + 100)
    return [l2_normalise(person_vector(seed) + rng.normal(scale=noise, size=128)) for _ in range(n)]


def test_accepts_same_person() -> None:
    provider = FakeProvider()
    templates = [Template(provider.model_id, 1, v) for v in noisy(1, 5, 0.05)]
    scores = frame_scores(provider, noisy(1, 5, 0.05), templates)
    decision = decide(scores, POLICY)
    assert decision.accepted
    assert decision.matching_frames == 5


def test_rejects_different_person() -> None:
    provider = FakeProvider()
    templates = [Template(provider.model_id, 1, v) for v in noisy(1, 5, 0.05)]
    scores = frame_scores(provider, noisy(2, 5, 0.05), templates)
    decision = decide(scores, POLICY)
    assert decision.outcome == "reject"
    assert decision.reason == "not_matched"


def test_uncertain_when_too_few_frames_match() -> None:
    decision = decide([0.55, 0.52, 0.30, 0.20, 0.10], POLICY)
    assert decision.outcome == "uncertain"
    assert not decision.accepted
    assert decision.reason == "not_matched"


def test_uncertain_when_best_score_lacks_margin() -> None:
    decision = decide([0.41, 0.42, 0.43, 0.40, 0.44], POLICY)
    assert decision.outcome == "uncertain"


def test_accepts_three_of_five_with_margin() -> None:
    assert decide([0.60, 0.20, 0.55, 0.30, 0.50], POLICY).accepted


def test_multiple_faces_always_rejected() -> None:
    decision = decide([0.9] * 5, POLICY, multiple_faces=True)
    assert decision.outcome == "reject"
    assert decision.reason == "multiple_faces"


def test_too_few_frames_is_timeout() -> None:
    assert decide([0.9, 0.9], POLICY).reason == "timeout"


def test_cross_model_templates_are_never_compared() -> None:
    provider = FakeProvider()
    templates = [Template("arcface-other", 1, v) for v in noisy(1, 5, 0.05)]
    with pytest.raises(TemplateMismatchError, match="re-enrolment"):
        frame_scores(provider, noisy(1, 5, 0.05), templates)
    old_version = [Template(provider.model_id, 0, v) for v in noisy(1, 5, 0.05)]
    with pytest.raises(TemplateMismatchError):
        frame_scores(provider, noisy(1, 5, 0.05), old_version)


def test_threshold_floor() -> None:
    with pytest.raises(ValueError, match=r"0.363"):
        VerificationPolicy(threshold=0.30)
    assert effective_threshold(0.40, None) == 0.40
    assert effective_threshold(0.40, 0.50) == 0.50
    assert effective_threshold(0.40, 0.20) == 0.363


def test_enrolment_builds_five_templates() -> None:
    provider = FakeProvider()
    result = build_templates(provider, noisy(1, 5, 0.05))
    assert result.accepted
    assert len(result.templates) == 5
    assert all(t.model_id == provider.model_id for t in result.templates)


def test_enrolment_rejects_mixed_people_and_too_few_frames() -> None:
    provider = FakeProvider()
    mixed = noisy(1, 4, 0.05) + noisy(2, 1, 0.05)
    assert build_templates(provider, mixed).reason == "inconsistent_samples"
    assert build_templates(provider, noisy(1, 3, 0.05)).reason == "timeout"


def test_head_turn_challenge_sequence() -> None:
    challenge = HeadTurnChallenge()
    assert challenge.stage == "look_straight" and not challenge.started
    assert not challenge.observe(Pose(0.3, 0, 0)), "must start frontal"
    assert not challenge.observe(Pose(0.0, 0, 0))
    assert not challenge.observe(Pose(0.1, 0, 0))
    assert not challenge.observe(Pose(-0.3, 0, 0))
    assert challenge.progress > 0.5
    assert challenge.stage == "turn_back" and challenge.started
    assert challenge.observe(Pose(0.02, 0, 0))
    assert challenge.passed
