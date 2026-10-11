from dataclasses import dataclass
from typing import Literal

import cv2
import numpy as np

from attendai_vision.camera.base import Frame
from attendai_vision.detection.yunet import Face

Hint = Literal[
    "no_face",
    "multiple_faces",
    "too_dark",
    "too_bright",
    "too_blurry",
    "too_far",
    "too_close",
    "turn_head",
    "turn_back",
    "hold_still",
]


@dataclass(frozen=True)
class QualityThresholds:
    min_face_ratio: float = 0.18
    max_face_ratio: float = 0.65
    min_brightness: float = 60.0
    max_brightness: float = 210.0
    min_sharpness: float = 40.0
    max_abs_yaw: float = 0.28
    max_abs_pitch: float = 0.35
    max_abs_roll_deg: float = 20.0
    min_score: float = 0.8


# Stricter than check-in so stored templates are clear and frontal. Pitch keeps the check-in
# limit because laptop cameras sit above the screen and people look slightly down at them.
ENROLMENT_THRESHOLDS = QualityThresholds(min_face_ratio=0.2, min_sharpness=50.0, max_abs_yaw=0.2)


@dataclass(frozen=True)
class Pose:
    yaw: float
    pitch: float
    roll_deg: float


@dataclass(frozen=True)
class QualityReport:
    ok: bool
    hint: Hint | None
    face: Face | None
    box: tuple[float, float, float, float] | None
    brightness: float | None = None
    sharpness: float | None = None
    pose: Pose | None = None


def estimate_pose(face: Face) -> Pose:
    """Rough head pose proxies from the five landmarks.

    yaw: horizontal nose offset from the eye midpoint, in inter-ocular distances
    (sign follows image x). pitch: vertical nose position between the eye line and the
    mouth line, centred on the typical frontal ratio. roll: eye-line angle.
    """
    right_eye, left_eye, nose, mouth_r, mouth_l = (face.landmarks[i] for i in range(5))
    eye_mid = (right_eye + left_eye) / 2
    mouth_mid = (mouth_r + mouth_l) / 2
    eye_dx, eye_dy = float(left_eye[0] - right_eye[0]), float(left_eye[1] - right_eye[1])
    inter_ocular = max(float(np.hypot(eye_dx, eye_dy)), 1e-6)
    yaw = float(nose[0] - eye_mid[0]) / inter_ocular
    vertical = max(float(mouth_mid[1] - eye_mid[1]), 1e-6)
    pitch = float(nose[1] - eye_mid[1]) / vertical - 0.55
    roll = float(np.degrees(np.arctan2(eye_dy, eye_dx)))
    return Pose(yaw=yaw, pitch=pitch, roll_deg=roll)


def _face_region(frame: Frame, face: Face) -> Frame:
    height, width = frame.shape[:2]
    x0 = max(int(face.x), 0)
    y0 = max(int(face.y), 0)
    x1 = min(int(face.x + face.w), width)
    y1 = min(int(face.y + face.h), height)
    if x1 <= x0 or y1 <= y0:
        return frame[0:0, 0:0]
    return frame[y0:y1, x0:x1]


def measure(frame: Frame, face: Face) -> tuple[float, float]:
    """Mean brightness and Laplacian-variance sharpness of the face region."""
    region = _face_region(frame, face)
    if region.size == 0:
        return 0.0, 0.0
    gray = cv2.cvtColor(region, cv2.COLOR_BGR2GRAY) if region.ndim == 3 else region
    # Normalise scale so sharpness does not depend on how close the person stands.
    gray = cv2.resize(gray, (112, 112), interpolation=cv2.INTER_AREA)
    brightness = float(gray.mean())
    sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    return brightness, sharpness


def assess(
    frame: Frame, faces: list[Face], thresholds: QualityThresholds | None = None
) -> QualityReport:
    t = thresholds or QualityThresholds()
    candidates = [f for f in faces if f.score >= t.min_score]
    if not candidates:
        return QualityReport(ok=False, hint="no_face", face=None, box=None)
    height, width = frame.shape[:2]
    if len(candidates) > 1:
        return QualityReport(ok=False, hint="multiple_faces", face=None, box=None)
    face = candidates[0]
    box = (
        max(face.x / width, 0.0),
        max(face.y / height, 0.0),
        min(face.w / width, 1.0),
        min(face.h / height, 1.0),
    )
    ratio = face.w / width
    brightness, sharpness = measure(frame, face)
    pose = estimate_pose(face)

    def fail(hint: Hint) -> QualityReport:
        return QualityReport(False, hint, face, box, brightness, sharpness, pose)

    if ratio < t.min_face_ratio:
        return fail("too_far")
    touches_edge = face.x < 0 or face.y < 0 or face.x + face.w > width or face.y + face.h > height
    if ratio > t.max_face_ratio or touches_edge:
        return fail("too_close")
    if brightness < t.min_brightness:
        return fail("too_dark")
    if brightness > t.max_brightness:
        return fail("too_bright")
    if sharpness < t.min_sharpness:
        return fail("too_blurry")
    if (
        abs(pose.yaw) > t.max_abs_yaw
        or abs(pose.pitch) > t.max_abs_pitch
        or abs(pose.roll_deg) > t.max_abs_roll_deg
    ):
        return fail("hold_still")
    return QualityReport(True, None, face, box, brightness, sharpness, pose)
