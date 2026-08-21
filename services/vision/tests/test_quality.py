import cv2
import numpy as np

from attendai_vision.detection.quality import assess, estimate_pose
from tests.conftest import make_face, textured_frame


def test_good_frame_passes() -> None:
    report = assess(textured_frame(), [make_face()])
    assert report.ok, report
    assert report.hint is None
    assert report.box is not None
    x, y, w, h = report.box
    assert 0 < x < 1 and 0 < y < 1 and 0 < w < 1 and 0 < h < 1


def test_no_face() -> None:
    report = assess(textured_frame(), [])
    assert not report.ok and report.hint == "no_face"


def test_low_confidence_detection_counts_as_no_face() -> None:
    assert assess(textured_frame(), [make_face(score=0.3)]).hint == "no_face"


def test_multiple_faces_rejected() -> None:
    faces = [make_face(x=60, w=180), make_face(x=380, w=180)]
    assert assess(textured_frame(), faces).hint == "multiple_faces"


def test_dark_frame() -> None:
    assert assess(textured_frame(brightness=25), [make_face()]).hint == "too_dark"


def test_bright_frame() -> None:
    assert assess(textured_frame(brightness=240), [make_face()]).hint == "too_bright"


def test_blurred_frame() -> None:
    blurred = cv2.GaussianBlur(textured_frame(), (31, 31), 12)
    report = assess(blurred, [make_face()])
    assert report.hint == "too_blurry"
    assert report.sharpness is not None and report.sharpness < 40


def test_uniform_frame_is_blurry() -> None:
    flat = np.full((480, 640, 3), 128, dtype=np.uint8)
    assert assess(flat, [make_face()]).hint == "too_blurry"


def test_face_too_far_and_too_close() -> None:
    assert assess(textured_frame(), [make_face(x=300, y=200, w=60, h=70)]).hint == "too_far"
    assert assess(textured_frame(), [make_face(x=60, y=20, w=520, h=440)]).hint == "too_close"
    assert assess(textured_frame(), [make_face(x=500, w=200)]).hint == "too_close"


def test_turned_head_asks_to_hold_still() -> None:
    face = make_face(yaw=0.45)
    assert abs(estimate_pose(face).yaw) > 0.4
    assert assess(textured_frame(), [face]).hint == "hold_still"


def test_frontal_pose_estimate() -> None:
    pose = estimate_pose(make_face())
    assert abs(pose.yaw) < 0.01
    assert abs(pose.roll_deg) < 0.5
    assert abs(pose.pitch) < 0.2
