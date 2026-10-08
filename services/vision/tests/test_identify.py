"""Choosing one student from the session's enrolled group."""

import pytest

from attendai_vision.verification.decision import VerificationPolicy
from attendai_vision.verification.identify import (
    IDENTIFY_THRESHOLD_BOOST,
    identify,
    identify_policy,
)

POLICY = identify_policy(VerificationPolicy(threshold=0.40))


def test_policy_is_stricter_than_one_to_one() -> None:
    assert POLICY.threshold == pytest.approx(0.40 + IDENTIFY_THRESHOLD_BOOST)


def test_clear_single_match_is_identified() -> None:
    result = identify({"s1": [0.8] * 5, "s2": [0.1] * 5}, POLICY)
    assert result.student_id == "s1"


def test_lone_candidate_still_needs_to_pass_the_raised_threshold() -> None:
    assert identify({"s1": [0.8] * 5}, POLICY).student_id == "s1"
    assert identify({"s1": [0.43] * 5}, POLICY).reason == "not_identified"


def test_two_passing_students_is_not_identified() -> None:
    result = identify({"s1": [0.8] * 5, "s2": [0.75] * 5}, POLICY)
    assert result.student_id is None
    assert result.reason == "not_identified"


def test_best_must_lead_runner_up_by_the_gap() -> None:
    # s2 never passes on its own frames, but it is too close to s1 to be sure.
    close = identify({"s1": [0.55] * 5, "s2": [0.44] * 2 + [0.50] * 3}, POLICY)
    assert close.reason == "not_identified"
    clear = identify({"s1": [0.62] * 5, "s2": [0.30] * 5}, POLICY)
    assert clear.student_id == "s1"


def test_nobody_matching_is_not_identified() -> None:
    assert identify({"s1": [0.1] * 5, "s2": [0.2] * 5}, POLICY).reason == "not_identified"


def test_multiple_faces_and_short_capture() -> None:
    assert identify({"s1": [0.9] * 5}, POLICY, multiple_faces=True).reason == "multiple_faces"
    assert identify({"s1": [0.9] * 2}, POLICY).reason == "timeout"
    assert identify({}, POLICY).reason == "not_identified"
