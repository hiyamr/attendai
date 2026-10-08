"""Picking one student out of a small, known group: the students expected in the current session
who have consented and enrolled on this device.

Choosing among several people raises the chance of a wrong match compared with checking one
claimed identity, so this is stricter than 1:1 verification. A student is only chosen when:

- their frames pass 1:1 verification at a raised threshold,
- nobody else in the group also passes, and
- their average score beats the next closest student by a clear gap.

Anything less returns ``not_identified`` and the kiosk asks for the student's code instead.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from statistics import fmean

from attendai_vision.verification.decision import VerificationPolicy, decide

# Added to the 1:1 threshold when choosing among a group.
IDENTIFY_THRESHOLD_BOOST = 0.05
# Required lead of the best student's average score over the next closest student.
IDENTIFY_MIN_GAP = 0.10
# Above this many candidates the kiosk asks for a code; the wrong-match risk grows with the group.
MAX_CANDIDATES = 60


@dataclass(frozen=True)
class Identification:
    student_id: str | None
    reason: str | None
    best_mean: float | None = None
    runner_up_mean: float | None = None

    @property
    def identified(self) -> bool:
        return self.student_id is not None


def identify_policy(base: VerificationPolicy) -> VerificationPolicy:
    return replace(base, threshold=base.threshold + IDENTIFY_THRESHOLD_BOOST)


def identify(
    scores_by_student: Mapping[str, Sequence[float]],
    policy: VerificationPolicy,
    *,
    multiple_faces: bool = False,
    min_gap: float = IDENTIFY_MIN_GAP,
) -> Identification:
    """Choose at most one student. ``policy`` should already be the stricter identify policy."""
    if multiple_faces:
        return Identification(None, "multiple_faces")
    if not scores_by_student:
        return Identification(None, "not_identified")
    accepted: list[str] = []
    means: dict[str, float] = {}
    for student_id, scores in scores_by_student.items():
        decision = decide(scores, policy)
        if decision.reason == "timeout":
            return Identification(None, "timeout")
        window = list(scores)[-policy.required_frames :]
        means[student_id] = fmean(window)
        if decision.accepted:
            accepted.append(student_id)
    ranked = sorted(means.items(), key=lambda item: item[1], reverse=True)
    best_id, best_mean = ranked[0]
    runner_up = ranked[1][1] if len(ranked) > 1 else None
    if len(accepted) != 1 or accepted[0] != best_id:
        return Identification(None, "not_identified", best_mean, runner_up)
    if runner_up is not None and best_mean - runner_up < min_gap:
        return Identification(None, "not_identified", best_mean, runner_up)
    return Identification(best_id, None, best_mean, runner_up)
