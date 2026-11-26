export const ATTENDANCE_STATUSES = ["present", "late", "absent", "excused"] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];
export type AttendanceDisplayStatus = AttendanceStatus | "not_recorded";

export const CHECK_IN_METHODS = ["face", "pin", "manual"] as const;
export type CheckInMethod = (typeof CHECK_IN_METHODS)[number];

export const EVENT_OUTCOMES = [
	"applied",
	"ignored_overridden",
	"rejected",
	"pending_review",
	"conflict",
] as const;

const SESSION_STATUSES = ["scheduled", "active", "completed", "cancelled"] as const;
type SessionStatus = (typeof SESSION_STATUSES)[number];

export const STATUS_LABELS: Record<AttendanceDisplayStatus, string> = {
	present: "Present",
	late: "Late",
	absent: "Absent",
	excused: "Excused",
	not_recorded: "Not yet recorded",
};

export const METHOD_LABELS: Record<CheckInMethod, string> = {
	face: "Face verification",
	pin: "PIN",
	manual: "Manual",
};

const MINUTE = 60_000;

/** Maximum tolerated difference between a corrected device timestamp and the session window. */
const CLOCK_TOLERANCE_MS = 10 * MINUTE;

export function lateAfter(startsAt: Date, lateThresholdMinutes: number): Date {
	return new Date(startsAt.getTime() + lateThresholdMinutes * MINUTE);
}

export function classifyCheckIn(
	checkedInAt: Date,
	startsAt: Date,
	lateThresholdMinutes: number,
): "present" | "late" {
	return checkedInAt.getTime() > lateAfter(startsAt, lateThresholdMinutes).getTime() ? "late" : "present";
}

type SessionWindow = {
	status: SessionStatus;
	startsAt: Date;
	windowOpensAt: Date;
	windowClosesAt: Date;
	lateThresholdMinutes: number;
};

type ExistingRecord = {
	status: AttendanceStatus;
	checkedInAt: Date | null;
	manuallyOverridden: boolean;
};

export type DeviceEventInput = {
	method: CheckInMethod;
	capturedAt: Date;
	clockOffsetMs: number;
	receivedAt: Date;
	session: SessionWindow;
	record: ExistingRecord | null;
	studentActive: boolean;
	isExpected: boolean;
	biometricConsentWithdrawnAt: Date | null;
};

export type DeviceEventDecision =
	| { outcome: "applied"; status: "present" | "late"; checkedInAt: Date; changesRecord: boolean }
	| { outcome: "ignored_overridden"; status: AttendanceStatus; reason: string }
	| { outcome: "rejected"; reason: string }
	| { outcome: "pending_review"; reason: string };

/**
 * The single rule set for applying a check-in captured by a device.
 * Tutor decisions always win; the earliest valid check-in wins otherwise.
 */
export function evaluateDeviceEvent(input: DeviceEventInput): DeviceEventDecision {
	const { session, record } = input;
	const correctedAt = new Date(input.capturedAt.getTime() + input.clockOffsetMs);

	if (!input.studentActive) return { outcome: "rejected", reason: "student_archived" };
	if (!input.isExpected) return { outcome: "rejected", reason: "not_expected" };
	if (session.status === "cancelled") return { outcome: "rejected", reason: "session_cancelled" };

	if (
		input.method === "face" &&
		input.biometricConsentWithdrawnAt &&
		correctedAt.getTime() >= input.biometricConsentWithdrawnAt.getTime()
	) {
		return { outcome: "rejected", reason: "biometric_consent_withdrawn" };
	}

	if (correctedAt.getTime() > input.receivedAt.getTime() + CLOCK_TOLERANCE_MS) {
		return { outcome: "pending_review", reason: "captured_in_future" };
	}
	if (
		correctedAt.getTime() < session.windowOpensAt.getTime() - CLOCK_TOLERANCE_MS ||
		correctedAt.getTime() > session.windowClosesAt.getTime() + CLOCK_TOLERANCE_MS
	) {
		return { outcome: "pending_review", reason: "outside_attendance_window" };
	}

	const checkedInAt = new Date(
		Math.min(
			Math.max(correctedAt.getTime(), session.windowOpensAt.getTime()),
			session.windowClosesAt.getTime(),
		),
	);

	if (record?.manuallyOverridden) {
		return { outcome: "ignored_overridden", status: record.status, reason: "manual_decision_kept" };
	}

	const status = classifyCheckIn(checkedInAt, session.startsAt, session.lateThresholdMinutes);

	if (record && (record.status === "present" || record.status === "late") && record.checkedInAt) {
		if (record.checkedInAt.getTime() <= checkedInAt.getTime()) {
			return {
				outcome: "applied",
				status: record.status,
				checkedInAt: record.checkedInAt,
				changesRecord: false,
			};
		}
	}
	if (record?.status === "excused") {
		return { outcome: "ignored_overridden", status: "excused", reason: "excused_kept" };
	}

	return { outcome: "applied", status, checkedInAt, changesRecord: true };
}

export type CountableRecord = { status: AttendanceDisplayStatus };

export type AttendanceSummary = {
	expected: number;
	present: number;
	late: number;
	absent: number;
	excused: number;
	notRecorded: number;
	/** Share of countable attendees who attended (present or late); null when nothing is countable. */
	rate: number | null;
	/** Share of attendees who arrived late, among those who attended. */
	lateRate: number | null;
};

/**
 * Consistent attendance maths used by the dashboard, reports and exports.
 * Excused absences are removed from the denominator; late counts as attended.
 * Callers must only pass records from sessions that are started or completed and not cancelled.
 */
export function summariseAttendance(records: Iterable<CountableRecord>): AttendanceSummary {
	const counts = { expected: 0, present: 0, late: 0, absent: 0, excused: 0 };
	for (const record of records) {
		counts.expected += 1;
		if (record.status !== "not_recorded") counts[record.status] += 1;
	}
	return summaryFromCounts(counts);
}

/** The same maths from counts the database already aggregated. Expected includes not-recorded attendees. */
export function summaryFromCounts({
	expected,
	present,
	late,
	absent,
	excused,
}: Pick<AttendanceSummary, "expected" | "present" | "late" | "absent" | "excused">): AttendanceSummary {
	const attended = present + late;
	const countable = expected - excused;
	return {
		expected,
		present,
		late,
		absent,
		excused,
		notRecorded: Math.max(0, expected - attended - absent - excused),
		rate: countable > 0 ? attended / countable : null,
		lateRate: attended > 0 ? late / attended : null,
	};
}

/** Students needing attention: low attendance or a run of consecutive absences. */
export function needsAttention(
	recentStatuses: AttendanceDisplayStatus[],
	options: { minimumRate: number; consecutiveAbsences: number; minimumSessions: number },
): { flagged: boolean; reason: "low_rate" | "consecutive_absences" | null; rate: number | null } {
	const summary = summariseAttendance(recentStatuses.map((status) => ({ status })));
	let run = 0;
	for (const status of recentStatuses) {
		if (status === "absent") run += 1;
		else if (status !== "excused") break;
	}
	if (run >= options.consecutiveAbsences)
		return { flagged: true, reason: "consecutive_absences", rate: summary.rate };
	if (
		summary.expected >= options.minimumSessions &&
		summary.rate !== null &&
		summary.rate < options.minimumRate
	) {
		return { flagged: true, reason: "low_rate", rate: summary.rate };
	}
	return { flagged: false, reason: null, rate: summary.rate };
}

export function displayName(givenName: string, familyName: string): string {
	const initial = familyName.trim().charAt(0).toUpperCase();
	return initial ? `${givenName.trim()} ${initial}.` : givenName.trim();
}
