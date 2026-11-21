"""Deliberate face interactions (check-in or enrolment).

Biometric processing happens only here, on a worker thread that exists for the lifetime of
one interaction. The camera is acquired when the interaction starts and released when it
ends; frames live only in memory (the latest JPEG for the preview stream) and are dropped
when the interaction finishes.
"""

import asyncio
import hashlib
import secrets
import threading
import time
from collections import deque
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Literal

import cv2

from attendai_vision.camera.base import (
    CameraBusyError,
    CameraError,
    CameraSource,
    Frame,
)
from attendai_vision.camera.manager import CameraManager
from attendai_vision.detection.quality import (
    ENROLMENT_THRESHOLDS,
    Hint,
    QualityThresholds,
    assess,
    estimate_pose,
)
from attendai_vision.detection.yunet import FaceDetector
from attendai_vision.enrollment.capture import ENROLMENT_FRAMES, build_templates
from attendai_vision.errors import ApiError, models_unavailable
from attendai_vision.liveness.head_turn import HeadTurnChallenge
from attendai_vision.log import get_logger
from attendai_vision.recognition.provider import BiometricProvider, Embedding
from attendai_vision.services.audit import AuditLog
from attendai_vision.services.checkin import CheckinService, kiosk_locked, rejected
from attendai_vision.services.consent_freshness import ConsentFreshness
from attendai_vision.services.lockout import LockoutService
from attendai_vision.services.roster import RosterService
from attendai_vision.services.sharing import FaceSharing
from attendai_vision.services.templates import TemplateStore
from attendai_vision.timeutil import Clock, iso
from attendai_vision.verification.decision import (
    REQUIRED_FRAMES,
    VerificationPolicy,
    decide,
    effective_threshold,
    frame_scores,
)
from attendai_vision.verification.identify import (
    MAX_CANDIDATES,
    identify,
    identify_policy,
)

log = get_logger(__name__)

Kind = Literal["checkin", "identify", "enrol"]
State = Literal["searching", "adjust", "ready", "verifying", "done"]

CHECKIN_TTL_S = 60.0
ENROL_TTL_S = 120.0
TICKET_TTL_S = 60.0
# How long a check-in or enrolment keeps looking for good frames. The camera can take a few
# seconds to start, and people need time to settle in front of it.
VERIFY_WAIT_S = 20.0
CAPTURE_WAIT_S = 60.0
SAMPLE_INTERVAL_S = 0.12
FRAME_INTERVAL_S = 1 / 15
MAX_EMPTY_READS = 60
STREAM_MAX_WIDTH = 640
FINISHED_RETENTION_S = 120.0

_HINT_TO_REASON: dict[str, str] = {
    "no_face": "no_face",
    "multiple_faces": "multiple_faces",
    "too_dark": "too_dark",
    "too_bright": "too_bright",
    "too_blurry": "too_blurry",
    "too_far": "too_far",
    "too_close": "too_close",
    "hold_still": "not_facing",
}


def face_unavailable() -> ApiError:
    return ApiError(
        409,
        "face_unavailable",
        "Face check-in is not available for this code. Please use your PIN instead.",
    )


def identify_unavailable() -> ApiError:
    return ApiError(409, "identify_unavailable", "Enter your student code to check in.")


def camera_unavailable() -> ApiError:
    return ApiError(503, "camera_unavailable", "The camera could not be started.")


def camera_busy() -> ApiError:
    return ApiError(409, "camera_busy", "The camera is already in use.")


@dataclass(eq=False)
class Interaction:
    id: str
    kind: Kind
    student_id: str
    owner: str
    expires_mono: float
    expires_at: datetime
    required: int
    thresholds: QualityThresholds
    actor_member_id: str | None = None
    candidates: tuple[str, ...] = ()
    ticket_digest: str | None = field(default=None, repr=False)
    ticket_expires_mono: float = 0.0
    ticket_used: bool = False
    state: State = "searching"
    hint: Hint | None = None
    box: tuple[float, float, float, float] | None = None
    samples: deque[Embedding] = field(default_factory=lambda: deque(maxlen=ENROLMENT_FRAMES))
    multiple_faces_last: bool = False
    liveness: HeadTurnChallenge | None = None
    latest_jpeg: bytes | None = field(default=None, repr=False)
    frame_seq: int = 0
    verifying: bool = False
    finished: bool = False
    finished_mono: float = 0.0
    camera_failed: bool = False
    result: dict[str, Any] | None = None
    lock: threading.Lock = field(default_factory=threading.Lock, repr=False)
    stop: threading.Event = field(default_factory=threading.Event, repr=False)
    worker: threading.Thread | None = field(default=None, repr=False)
    decided: asyncio.Lock = field(default_factory=asyncio.Lock, repr=False)

    @property
    def progress(self) -> float:
        if self.liveness is not None and not self.liveness.passed:
            return round(self.liveness.progress * 0.3, 3)
        base = 0.3 if self.liveness is not None else 0.0
        return round(base + (1 - base) * min(len(self.samples), self.required) / self.required, 3)

    @property
    def samples_ready(self) -> bool:
        live_ok = self.liveness is None or self.liveness.passed
        return live_ok and len(self.samples) >= self.required


class InteractionManager:
    def __init__(
        self,
        *,
        clock: Clock,
        camera: CameraManager,
        detector: Callable[[], FaceDetector | None],
        provider: Callable[[], BiometricProvider | None],
        roster: RosterService,
        templates: TemplateStore,
        checkin: CheckinService,
        lockouts: LockoutService,
        audit: AuditLog,
        face_threshold: float,
        consent: ConsentFreshness,
        sharing: FaceSharing | None = None,
    ) -> None:
        self._clock = clock
        self._camera = camera
        self._detector = detector
        self._provider = provider
        self._roster = roster
        self._templates = templates
        self._checkin = checkin
        self._lockouts = lockouts
        self._audit = audit
        self._face_threshold = face_threshold
        self._consent = consent
        self._sharing = sharing
        self._lock = threading.Lock()
        self._active: Interaction | None = None
        self._finished: dict[str, Interaction] = {}

    def cancel_owned_by(self, owners: set[str]) -> None:
        """Stops the capture started with any of these tokens, so locking can't leave it running."""
        with self._lock:
            it = self._active
        if it is not None and not it.finished and it.owner in owners:
            self._finish(it)

    @property
    def active(self) -> bool:
        with self._lock:
            return self._active is not None and not self._active.finished

    def _models(self) -> tuple[FaceDetector, BiometricProvider]:
        detector, provider = self._detector(), self._provider()
        if detector is None or provider is None:
            raise models_unavailable()
        return detector, provider

    def start_checkin(self, student_code: str, owner: str) -> dict[str, Any]:
        status = self._checkin.guard()
        settings = self._roster.settings()
        if not settings.faceEnabled or not self._consent.face_allowed():
            raise face_unavailable()
        _, provider = self._models()
        if self._lockouts.device_locked():
            raise kiosk_locked()
        sessions = self._checkin.open_sessions(status)
        student = self._roster.student_by_code(student_code)
        if (
            student is None
            or not student.biometric_consent
            or self._checkin.session_for(sessions, student.id) is None
            or self._templates.compatible_count(
                student.id, provider.model_id, provider.template_version
            )
            == 0
        ):
            raise face_unavailable()
        liveness = HeadTurnChallenge() if settings.livenessEnabled else None
        return self._start("checkin", student.id, owner, CHECKIN_TTL_S, liveness, None)

    def start_identify(self, owner: str) -> dict[str, Any]:
        """Tap-to-start face check-in without a code, limited to the open sessions' groups."""
        status = self._checkin.guard()
        settings = self._roster.settings()
        if not settings.faceEnabled or not self._consent.face_allowed():
            raise face_unavailable()
        _, provider = self._models()
        if self._lockouts.device_locked():
            raise kiosk_locked()
        sessions = self._checkin.open_sessions(status)
        expected = {sid for x in sessions for sid in x.expected_student_ids}
        enrolled = self._templates.enrolled_student_ids(
            provider.model_id, provider.template_version
        )
        candidates = tuple(
            sorted(
                s.id
                for s in self._roster.students(list(expected))
                if s.biometric_consent and s.id in enrolled
            )
        )
        if not candidates or len(candidates) > MAX_CANDIDATES:
            raise identify_unavailable()
        liveness = HeadTurnChallenge() if settings.livenessEnabled else None
        return self._start(
            "identify", "", owner, CHECKIN_TTL_S, liveness, None, candidates=candidates
        )

    def start_enrolment(
        self, student_id: str, owner: str, actor_member_id: str | None
    ) -> dict[str, Any]:
        self._models()
        if not self._consent.face_allowed():
            raise ApiError(
                409,
                "consent_unconfirmed",
                "This device needs to connect to the internet to confirm consent before enrolling.",
            )
        student = self._roster.student(student_id)
        if student is None:
            raise ApiError(
                404,
                "student_not_found",
                "This student is not on this device yet. "
                "They need a session on it in the next few days.",
            )
        if not student.biometric_consent:
            raise ApiError(
                409,
                "consent_required",
                "Biometric consent has not been recorded for this student.",
            )
        return self._start("enrol", student.id, owner, ENROL_TTL_S, None, actor_member_id)

    def _start(
        self,
        kind: Kind,
        student_id: str,
        owner: str,
        ttl: float,
        liveness: HeadTurnChallenge | None,
        actor_member_id: str | None,
        *,
        candidates: tuple[str, ...] = (),
    ) -> dict[str, Any]:
        detector, provider = self._models()
        interaction_id = secrets.token_urlsafe(16)
        ticket = secrets.token_urlsafe(32)
        now_mono = self._clock.monotonic()
        with self._lock:
            self._expire_locked()
            if self._active is not None and not self._active.finished:
                raise camera_busy()
            interaction = Interaction(
                id=interaction_id,
                kind=kind,
                student_id=student_id,
                owner=owner,
                expires_mono=now_mono + ttl,
                expires_at=self._clock.wall() + timedelta(seconds=ttl),
                required=ENROLMENT_FRAMES if kind == "enrol" else REQUIRED_FRAMES,
                thresholds=ENROLMENT_THRESHOLDS if kind == "enrol" else QualityThresholds(),
                actor_member_id=actor_member_id,
                candidates=candidates,
                ticket_digest=hashlib.sha256(ticket.encode()).hexdigest(),
                ticket_expires_mono=now_mono + TICKET_TTL_S,
                liveness=liveness,
            )
            try:
                camera = self._camera.acquire(interaction_id)
            except CameraBusyError as exc:
                raise camera_busy() from exc
            except CameraError as exc:
                raise camera_unavailable() from exc
            self._active = interaction
        worker = threading.Thread(
            target=self._run,
            args=(interaction, camera, detector, provider),
            name=f"interaction-{kind}",
            daemon=True,
        )
        interaction.worker = worker
        worker.start()
        if kind == "enrol":
            self._audit.record("enrolment_started", actor_member_id, {"studentId": student_id})
        return {
            "interactionId": interaction_id,
            "streamTicket": ticket,
            "expiresAt": iso(interaction.expires_at),
        }

    def _run(
        self,
        it: Interaction,
        camera: CameraSource,
        detector: FaceDetector,
        provider: BiometricProvider,
    ) -> None:
        empty_reads = 0
        last_sample = 0.0
        try:
            while not it.stop.is_set() and self._clock.monotonic() < it.expires_mono:
                started = time.monotonic()
                frame = camera.read()
                if frame is None:
                    empty_reads += 1
                    if empty_reads >= MAX_EMPTY_READS:
                        it.camera_failed = True
                        self._camera.mark_failed()
                        break
                    time.sleep(0.02)
                    continue
                empty_reads = 0
                jpeg = _encode_preview(frame)
                faces = detector.detect(frame)
                with it.lock:
                    it.latest_jpeg = jpeg
                    it.frame_seq += 1
                if it.liveness is not None and not it.liveness.passed:
                    self._liveness_step(it, faces, frame)
                else:
                    report = assess(frame, faces, it.thresholds)
                    now = time.monotonic()
                    with it.lock:
                        it.multiple_faces_last = report.hint == "multiple_faces"
                        if it.multiple_faces_last:
                            # Another person in view: earlier samples may not be the claimant.
                            it.samples.clear()
                        if report.ok and report.face is not None:
                            due = now - last_sample >= SAMPLE_INTERVAL_S
                            if due:
                                it.samples.append(provider.extract(frame, report.face))
                                last_sample = now
                        it.hint = report.hint
                        it.box = report.box
                        it.state = self._state_for(it, report.ok)
                elapsed = time.monotonic() - started
                if elapsed < FRAME_INTERVAL_S:
                    it.stop.wait(FRAME_INTERVAL_S - elapsed)
        except Exception:
            log.exception("interaction worker failed")
            it.camera_failed = True
        finally:
            self._camera.release(it.id)
            with it.lock:
                it.latest_jpeg = None
                if not it.verifying:
                    it.state = "done"

    def _liveness_step(self, it: Interaction, faces: list[Any], frame: Frame) -> None:
        assert it.liveness is not None
        confident = [f for f in faces if f.score >= it.thresholds.min_score]
        with it.lock:
            if len(confident) == 1:
                it.liveness.observe(estimate_pose(confident[0]))
                height, width = frame.shape[:2]
                face = confident[0]
                it.box = (face.x / width, face.y / height, face.w / width, face.h / height)
                stage = it.liveness.stage
                it.hint = (
                    "hold_still"
                    if stage == "look_straight"
                    else "turn_back"
                    if stage == "turn_back"
                    else "turn_head"
                )
            else:
                it.box = None
                it.hint = "no_face" if not confident else "multiple_faces"
            it.state = "verifying" if it.verifying else "adjust"

    @staticmethod
    def _state_for(it: Interaction, ok: bool) -> State:
        if it.verifying:
            return "verifying"
        if ok:
            return "ready"
        return "searching" if it.hint == "no_face" else "adjust"

    def get(self, interaction_id: str, owner: str) -> Interaction:
        with self._lock:
            self._expire_locked()
            it = self._active if self._active and self._active.id == interaction_id else None
            it = it or self._finished.get(interaction_id)
        if it is None or not secrets.compare_digest(it.owner, owner):
            raise ApiError(404, "interaction_not_found", "This check-in has ended.")
        return it

    def feedback(self, interaction_id: str, owner: str) -> dict[str, Any]:
        it = self.get(interaction_id, owner)
        with it.lock:
            done = it.finished or (it.worker is not None and not it.worker.is_alive())
            box = it.box
            return {
                "state": "done" if done and not it.verifying else it.state,
                "hint": None if done else it.hint,
                "face": (
                    {"x": box[0], "y": box[1], "w": box[2], "h": box[3]}
                    if box is not None and not done
                    else None
                ),
                "progress": 1.0 if it.result is not None else it.progress,
            }

    async def _wait_for_samples(self, it: Interaction, timeout: float) -> None:
        with it.lock:
            it.verifying = True
            it.state = "verifying"
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline and not it.finished:
            with it.lock:
                if it.samples_ready:
                    return
            if it.worker is not None and not it.worker.is_alive():
                return
            await asyncio.sleep(0.05)

    def _failure_reason(self, it: Interaction) -> str:
        if it.liveness is not None and not it.liveness.passed:
            # Only blame the head turn when the person was actually asked to do it.
            if it.multiple_faces_last:
                return "multiple_faces"
            return "liveness_incomplete" if it.liveness.started else "no_face"
        if it.multiple_faces_last:
            return "multiple_faces"
        return _HINT_TO_REASON.get(it.hint or "", "timeout")

    async def verify(self, interaction_id: str, owner: str) -> dict[str, Any]:
        it = self.get(interaction_id, owner)
        if it.kind not in ("checkin", "identify"):
            raise ApiError(404, "interaction_not_found", "This check-in has ended.")
        decide_fn = self._decide_identify if it.kind == "identify" else self._decide_checkin
        async with it.decided:
            if it.result is not None:
                return it.result
            if it.finished:
                return rejected("timeout")
            await self._wait_for_samples(it, VERIFY_WAIT_S)
            try:
                result = await asyncio.to_thread(decide_fn, it)
            finally:
                self._finish(it)
            it.result = result
            return result

    def _decide_checkin(self, it: Interaction) -> dict[str, Any]:
        with it.lock:
            ready = it.samples_ready
            samples = list(it.samples)
            multiple = it.multiple_faces_last
            reason = None if ready else self._failure_reason(it)
        if it.camera_failed and not ready:
            raise camera_unavailable()
        if reason is not None:
            return rejected(reason)
        provider = self._provider()
        if provider is None:
            raise models_unavailable()
        status = self._checkin.guard()
        sessions = self._checkin.open_sessions(status)
        student = self._roster.student(it.student_id)
        if student is None or not student.biometric_consent:
            return rejected("not_matched")
        session = self._checkin.session_for(sessions, student.id)
        if session is None:
            return rejected("not_expected")
        templates = [
            t
            for t in self._templates.load(student.id)
            if t.model_id == provider.model_id and t.template_version == provider.template_version
        ]
        if not templates:
            return rejected("not_matched")
        threshold = effective_threshold(self._face_threshold, self._roster.settings().faceThreshold)
        decision = decide(
            frame_scores(provider, samples, templates),
            VerificationPolicy(threshold=threshold),
            multiple_faces=multiple,
        )
        if not decision.accepted:
            return rejected(decision.reason or "not_matched")
        return self._checkin.record(student, session, "face", status)

    def _decide_identify(self, it: Interaction) -> dict[str, Any]:
        with it.lock:
            ready = it.samples_ready
            samples = list(it.samples)
            multiple = it.multiple_faces_last
            reason = None if ready else self._failure_reason(it)
        if it.camera_failed and not ready:
            raise camera_unavailable()
        if reason is not None:
            return rejected(reason)
        provider = self._provider()
        if provider is None:
            raise models_unavailable()
        status = self._checkin.guard()
        sessions = self._checkin.open_sessions(status)
        expected = {sid for x in sessions for sid in x.expected_student_ids}
        # Re-read the roster: consent or membership may have changed since the tap.
        students = {
            s.id: s
            for s in self._roster.students(list(it.candidates))
            if s.biometric_consent and s.id in expected
        }
        scores: dict[str, list[float]] = {}
        for student_id in students:
            templates = [
                t
                for t in self._templates.load(student_id)
                if t.model_id == provider.model_id
                and t.template_version == provider.template_version
            ]
            if templates:
                scores[student_id] = frame_scores(provider, samples, templates)
        threshold = effective_threshold(self._face_threshold, self._roster.settings().faceThreshold)
        result = identify(
            scores,
            identify_policy(VerificationPolicy(threshold=threshold)),
            multiple_faces=multiple,
        )
        if result.student_id is None:
            return rejected(result.reason or "not_identified")
        session = self._checkin.session_for(sessions, result.student_id)
        assert session is not None  # candidates were filtered to expected students above
        return self._checkin.record(students[result.student_id], session, "face", status)

    async def capture(self, interaction_id: str, owner: str) -> dict[str, Any]:
        it = self.get(interaction_id, owner)
        if it.kind != "enrol":
            raise ApiError(404, "interaction_not_found", "This enrolment has ended.")
        async with it.decided:
            if it.result is not None:
                return it.result
            if it.finished:
                return {"result": "rejected", "reason": "timeout"}
            await self._wait_for_samples(it, CAPTURE_WAIT_S)
            try:
                result = await asyncio.to_thread(self._decide_enrolment, it)
            finally:
                self._finish(it)
            it.result = result
            return result

    def _decide_enrolment(self, it: Interaction) -> dict[str, Any]:
        with it.lock:
            samples = list(it.samples)
            reason = None if it.samples_ready else self._failure_reason(it)
        if it.camera_failed and reason is not None:
            raise camera_unavailable()
        if reason is not None:
            return {"result": "rejected", "reason": reason}
        provider = self._provider()
        if provider is None:
            raise models_unavailable()
        student = self._roster.student(it.student_id)
        if student is None or not student.biometric_consent:
            return {"result": "rejected", "reason": "consent_required"}
        outcome = build_templates(provider, samples, required=it.required)
        if not outcome.accepted:
            return {"result": "rejected", "reason": outcome.reason}
        stored = self._templates.replace(student.id, outcome.templates, self._clock.wall())
        if self._sharing is not None:
            self._sharing.enrolled(student.id, outcome.templates)
        self._audit.record(
            "template_enrolled",
            it.actor_member_id,
            {"studentId": student.id, "samples": stored, "modelId": provider.model_id},
        )
        return {"result": "enrolled", "samples": stored}

    def cancel(self, interaction_id: str, owner: str) -> None:
        self._finish(self.get(interaction_id, owner))

    def _finish(self, it: Interaction) -> None:
        it.stop.set()
        if it.worker is not None and it.worker is not threading.current_thread():
            it.worker.join(timeout=3)
        with it.lock:
            it.finished = True
            it.finished_mono = self._clock.monotonic()
            it.state = "done"
            it.latest_jpeg = None
            it.samples.clear()
        with self._lock:
            if self._active is it:
                self._active = None
            self._finished[it.id] = it

    def _expire_locked(self) -> None:
        now = self._clock.monotonic()
        active = self._active
        if (
            active is not None
            and (
                now >= active.expires_mono
                or (active.worker is not None and not active.worker.is_alive())
            )
            and not active.decided.locked()
        ):
            active.stop.set()
            active.finished = True
            active.finished_mono = now
            active.samples.clear()
            self._finished[active.id] = active
            self._active = None
        for key in [
            k for k, v in self._finished.items() if now - v.finished_mono > FINISHED_RETENTION_S
        ]:
            del self._finished[key]

    def consume_ticket(self, ticket: str) -> Interaction:
        digest = hashlib.sha256(ticket.encode()).hexdigest()
        now = self._clock.monotonic()
        with self._lock:
            it = self._active
            if (
                it is None
                or it.finished
                or it.ticket_digest is None
                or not secrets.compare_digest(it.ticket_digest, digest)
                or it.ticket_used
                or now >= it.ticket_expires_mono
            ):
                raise ApiError(401, "unauthorized", "This preview link is not valid.")
            it.ticket_used = True
            return it

    async def stream(self, it: Interaction) -> AsyncIterator[bytes]:
        last_seq = -1
        while not it.finished and not it.stop.is_set():
            with it.lock:
                jpeg, seq = it.latest_jpeg, it.frame_seq
            if jpeg is not None and seq != last_seq:
                last_seq = seq
                yield (
                    b"--frame\r\nContent-Type: image/jpeg\r\nContent-Length: "
                    + str(len(jpeg)).encode()
                    + b"\r\n\r\n"
                    + jpeg
                    + b"\r\n"
                )
            await asyncio.sleep(FRAME_INTERVAL_S / 2)

    def shutdown(self) -> None:
        with self._lock:
            active = self._active
        if active is not None:
            self._finish(active)


def _encode_preview(frame: Frame) -> bytes | None:
    height, width = frame.shape[:2]
    if width > STREAM_MAX_WIDTH:
        scale = STREAM_MAX_WIDTH / width
        frame = cv2.resize(frame, (STREAM_MAX_WIDTH, int(height * scale)))  # type: ignore[assignment]
    ok, buffer = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 70])
    return buffer.tobytes() if ok else None
