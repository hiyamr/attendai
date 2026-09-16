/** Plain-English explanations of device event reasons. Unknown codes fall back to a readable form. */
const REASONS: Record<string, string> = {
	outside_attendance_window: "Checked in outside the session's check-in window",
	captured_in_future: "The device clock was ahead of the server",
	recovered_after_revocation: "Recorded on a device before it was revoked",
	event_id_reused: "The device sent a different check-in under an ID it had already used",
	concurrent_duplicate: "The same check-in arrived twice at once",
	manual_decision_kept: "A tutor had already recorded this student, so their decision was kept",
	excused_kept: "The student was already marked excused",
	student_archived: "The student was archived",
	not_expected: "The student was not on this session's register",
	session_cancelled: "The session was cancelled",
	session_not_assigned: "The device was not assigned to this session",
	unknown_session: "The session no longer exists",
	unknown_student: "The student no longer exists",
	biometric_consent_withdrawn: "Captured by face after consent was withdrawn",
};

export function reasonLabel(reason: string | null | undefined): string | null {
	if (!reason) return null;
	return REASONS[reason] ?? reason.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
}

export const OUTCOME_LABELS: Record<string, string> = {
	applied: "Applied",
	ignored_overridden: "Kept the earlier decision",
	rejected: "Rejected",
	pending_review: "Waiting for review",
	conflict: "Conflict",
};
