import { describe, expect, it } from "vitest";

import {
	classifyCheckIn,
	type DeviceEventInput,
	displayName,
	evaluateDeviceEvent,
	needsAttention,
	summariseAttendance,
	summaryFromCounts,
} from "../src/attendance";

const startsAt = new Date("2026-03-02T16:00:00Z");
const session = {
	status: "active" as const,
	startsAt,
	windowOpensAt: new Date("2026-03-02T15:45:00Z"),
	windowClosesAt: new Date("2026-03-02T17:00:00Z"),
	lateThresholdMinutes: 10,
};

function input(overrides: Partial<DeviceEventInput> = {}): DeviceEventInput {
	return {
		method: "pin",
		capturedAt: new Date("2026-03-02T15:58:00Z"),
		clockOffsetMs: 0,
		receivedAt: new Date("2026-03-02T16:30:00Z"),
		session,
		record: null,
		studentActive: true,
		isExpected: true,
		biometricConsentWithdrawnAt: null,
		...overrides,
	};
}

describe("classifyCheckIn", () => {
	it("treats arrivals up to the threshold as present", () => {
		expect(classifyCheckIn(new Date("2026-03-02T16:10:00Z"), startsAt, 10)).toBe("present");
		expect(classifyCheckIn(new Date("2026-03-02T16:10:01Z"), startsAt, 10)).toBe("late");
	});
});

describe("evaluateDeviceEvent", () => {
	it("applies a first valid check-in", () => {
		expect(evaluateDeviceEvent(input())).toMatchObject({
			outcome: "applied",
			status: "present",
			changesRecord: true,
		});
	});

	it("marks late arrivals late", () => {
		expect(evaluateDeviceEvent(input({ capturedAt: new Date("2026-03-02T16:20:00Z") }))).toMatchObject({
			outcome: "applied",
			status: "late",
		});
	});

	it("never overwrites a tutor decision", () => {
		expect(
			evaluateDeviceEvent(
				input({ record: { status: "absent", checkedInAt: null, manuallyOverridden: true } }),
			),
		).toMatchObject({ outcome: "ignored_overridden", status: "absent" });
	});

	it("keeps the earliest check-in", () => {
		const earlier = new Date("2026-03-02T15:50:00Z");
		expect(
			evaluateDeviceEvent(
				input({ record: { status: "present", checkedInAt: earlier, manuallyOverridden: false } }),
			),
		).toMatchObject({ outcome: "applied", changesRecord: false, checkedInAt: earlier });
	});

	it("upgrades a late record when an earlier event arrives after sync", () => {
		expect(
			evaluateDeviceEvent(
				input({
					record: {
						status: "late",
						checkedInAt: new Date("2026-03-02T16:25:00Z"),
						manuallyOverridden: false,
					},
				}),
			),
		).toMatchObject({ outcome: "applied", status: "present", changesRecord: true });
	});

	it("rejects students who are not expected, archived, or in cancelled sessions", () => {
		expect(evaluateDeviceEvent(input({ isExpected: false }))).toMatchObject({ outcome: "rejected" });
		expect(evaluateDeviceEvent(input({ studentActive: false }))).toMatchObject({ outcome: "rejected" });
		expect(evaluateDeviceEvent(input({ session: { ...session, status: "cancelled" } }))).toMatchObject({
			outcome: "rejected",
		});
	});

	it("corrects device clock skew with the measured offset", () => {
		expect(
			evaluateDeviceEvent(
				input({ capturedAt: new Date("2026-03-02T17:58:00Z"), clockOffsetMs: -2 * 3600_000 }),
			),
		).toMatchObject({ outcome: "applied", status: "present" });
	});

	it("sends implausible timestamps to review instead of applying them", () => {
		expect(evaluateDeviceEvent(input({ capturedAt: new Date("2026-03-02T19:00:00Z") }))).toMatchObject({
			outcome: "pending_review",
		});
		expect(
			evaluateDeviceEvent(
				input({ capturedAt: new Date("2026-03-02T16:55:00Z"), receivedAt: new Date("2026-03-02T16:30:00Z") }),
			),
		).toMatchObject({ outcome: "pending_review", reason: "captured_in_future" });
	});

	it("rejects face events captured after consent was withdrawn but allows PIN", () => {
		const withdrawn = new Date("2026-03-02T15:00:00Z");
		expect(
			evaluateDeviceEvent(input({ method: "face", biometricConsentWithdrawnAt: withdrawn })),
		).toMatchObject({
			outcome: "rejected",
			reason: "biometric_consent_withdrawn",
		});
		expect(
			evaluateDeviceEvent(input({ method: "pin", biometricConsentWithdrawnAt: withdrawn })),
		).toMatchObject({
			outcome: "applied",
		});
	});

	it("keeps excused records", () => {
		expect(
			evaluateDeviceEvent(
				input({ record: { status: "excused", checkedInAt: null, manuallyOverridden: false } }),
			),
		).toMatchObject({ outcome: "ignored_overridden", status: "excused" });
	});
});

describe("summariseAttendance", () => {
	it("excludes excused absences from the denominator and counts late as attended", () => {
		const statuses = ["present", "late", "absent", "excused", "present"] as const;
		const summary = summariseAttendance(statuses.map((status) => ({ status })));
		expect(summary).toMatchObject({ expected: 5, present: 2, late: 1, absent: 1, excused: 1 });
		expect(summary.rate).toBeCloseTo(0.75);
		expect(summary.lateRate).toBeCloseTo(1 / 3);
	});

	it("returns null rates when nothing is countable", () => {
		expect(summariseAttendance([{ status: "excused" }]).rate).toBeNull();
		expect(summariseAttendance([]).rate).toBeNull();
	});

	it("gives the same summary from database counts as from records", () => {
		const statuses = ["present", "late", "absent", "excused", "not_recorded", "present"] as const;
		const fromRecords = summariseAttendance(statuses.map((status) => ({ status })));
		const fromCounts = summaryFromCounts({ expected: 6, present: 2, late: 1, absent: 1, excused: 1 });
		expect(fromCounts).toEqual(fromRecords);
		expect(fromCounts.notRecorded).toBe(1);
	});
});

describe("needsAttention", () => {
	const options = { minimumRate: 0.8, consecutiveAbsences: 3, minimumSessions: 4 };

	it("flags consecutive absences, ignoring excused gaps", () => {
		expect(needsAttention(["absent", "excused", "absent", "absent", "present"], options).reason).toBe(
			"consecutive_absences",
		);
	});

	it("flags low attendance only with enough history", () => {
		expect(needsAttention(["absent", "present", "absent", "present"], options).reason).toBe("low_rate");
		expect(needsAttention(["absent", "present"], options).flagged).toBe(false);
	});
});

describe("displayName", () => {
	it("shows the given name and family initial", () => {
		expect(displayName("Sam", "rahman")).toBe("Sam R.");
		expect(displayName("Ola", "")).toBe("Ola");
	});
});
