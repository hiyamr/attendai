import { attendanceEvent, attendanceRecord } from "@attendai/db/schema";
import type { DeviceEvent } from "@attendai/shared/contracts/device";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { markAttendance } from "@/server/services/attendance";
import { type AuthenticatedDevice, ingestEvents } from "@/server/services/devices";
import { recordConsent } from "@/server/services/students";
import { db } from "@/services";

import { createFixture, deviceEvent, pairTestDevice, type TestOrgFixture } from "./helpers";

let a: TestOrgFixture;
let kiosk: AuthenticatedDevice;

beforeAll(async () => {
	a = await createFixture("Echo", 10);
	kiosk = (await pairTestDevice(a.org.owner, [a.assignedGroup.id])).device;
});

const studentId = (index: number) => a.students[index]?.id ?? "";

async function storedEvents(eventId: string) {
	return db.select().from(attendanceEvent).where(eq(attendanceEvent.eventId, eventId));
}

async function recordsFor(index: number) {
	return db
		.select()
		.from(attendanceRecord)
		.where(
			and(eq(attendanceRecord.sessionId, a.session.id), eq(attendanceRecord.studentId, studentId(index))),
		);
}

describe("idempotent ingest", () => {
	it("returns the original result when the same event is sent twice", async () => {
		const event = deviceEvent(a.session.id, studentId(0), {
			capturedAt: new Date(Date.now() - 12 * 60_000).toISOString(),
		});
		const [first] = await ingestEvents(kiosk, [event]);
		const [second] = await ingestEvents(kiosk, [event]);
		expect(first).toMatchObject({ outcome: "applied", status: "present" });
		expect(second).toEqual(first);
		expect(await storedEvents(event.eventId)).toHaveLength(1);
		expect(await recordsFor(0)).toHaveLength(1);
	});

	it("marks a reused event id with a different payload as a conflict and keeps the original", async () => {
		const event = deviceEvent(a.session.id, studentId(1));
		await ingestEvents(kiosk, [event]);
		const altered: DeviceEvent = { ...event, method: "face", studentId: studentId(2) };
		const [result] = await ingestEvents(kiosk, [altered]);
		expect(result).toMatchObject({ outcome: "conflict", reason: "event_id_reused" });
		const rows = await storedEvents(event.eventId);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ studentId: studentId(1), method: "pin", outcome: "applied" });
		expect(await recordsFor(2)).toHaveLength(0);
	});

	it("treats an event repeated within one batch as a retry", async () => {
		const event = deviceEvent(a.session.id, studentId(8));
		const altered: DeviceEvent = { ...event, method: "face" };
		const [first, repeat, conflict] = await ingestEvents(kiosk, [event, event, altered]);
		expect(first).toMatchObject({ outcome: "applied" });
		expect(repeat).toEqual(first);
		expect(conflict).toMatchObject({ outcome: "conflict", reason: "event_id_reused" });
		expect(await storedEvents(event.eventId)).toHaveLength(1);
	});

	it("stores one event and one record when the same batch arrives concurrently", async () => {
		const event = deviceEvent(a.session.id, studentId(3));
		const results = await Promise.all([
			ingestEvents(kiosk, [event]),
			ingestEvents(kiosk, [event]),
			ingestEvents(kiosk, [event]),
		]);
		for (const [result] of results) expect(result).toMatchObject({ outcome: "applied" });
		expect(await storedEvents(event.eventId)).toHaveLength(1);
		expect(await recordsFor(3)).toHaveLength(1);
	});

	it("keeps one record when different events for the same student arrive concurrently", async () => {
		const first = deviceEvent(a.session.id, studentId(4));
		const second = deviceEvent(a.session.id, studentId(4), { method: "face" });
		await Promise.all([ingestEvents(kiosk, [first]), ingestEvents(kiosk, [second])]);
		expect(await recordsFor(4)).toHaveLength(1);
		expect(await storedEvents(first.eventId)).toHaveLength(1);
		expect(await storedEvents(second.eventId)).toHaveLength(1);
	});
});

describe("attendance rules on ingest", () => {
	it("never lets a device event change a manual decision", async () => {
		await markAttendance(a.org.tutor, a.session.id, { studentId: studentId(5), status: "absent" });
		const [result] = await ingestEvents(kiosk, [deviceEvent(a.session.id, studentId(5))]);
		expect(result).toMatchObject({ outcome: "ignored_overridden", status: null });
		const [record] = await recordsFor(5);
		expect(record).toMatchObject({ status: "absent", manuallyOverridden: true, source: "manual" });
	});

	it("sends events captured in the future to review", async () => {
		const event = deviceEvent(a.session.id, studentId(6), {
			capturedAt: new Date(Date.now() + 2 * 3600_000).toISOString(),
		});
		const [result] = await ingestEvents(kiosk, [event]);
		expect(result).toMatchObject({ outcome: "pending_review", reason: "captured_in_future" });
		expect(await recordsFor(6)).toHaveLength(0);
	});

	it("sends events whose corrected time falls outside the window to review", async () => {
		const event = deviceEvent(a.session.id, studentId(6), { clockOffsetMs: -3 * 3600_000 });
		const [result] = await ingestEvents(kiosk, [event]);
		expect(result).toMatchObject({ outcome: "pending_review", reason: "outside_attendance_window" });
		const [stored] = await storedEvents(event.eventId);
		expect(stored?.correctedAt.getTime()).toBe(new Date(event.capturedAt).getTime() - 3 * 3600_000);
		expect(await recordsFor(6)).toHaveLength(0);
	});

	it("rejects face check-ins after consent is withdrawn while PIN still works", async () => {
		const target = studentId(7);
		await recordConsent(a.org.admin, target, { action: "granted", confirmAdult: true, evidence: "Form 001" });
		await recordConsent(a.org.admin, target, { action: "withdrawn" });
		// A minute after withdrawal, well inside the clock tolerance.
		const afterWithdrawal = new Date(Date.now() + 60_000).toISOString();

		const [face] = await ingestEvents(kiosk, [
			deviceEvent(a.session.id, target, { method: "face", capturedAt: afterWithdrawal }),
		]);
		expect(face).toMatchObject({ outcome: "rejected", reason: "biometric_consent_withdrawn" });
		expect(await recordsFor(7)).toHaveLength(0);

		const [pin] = await ingestEvents(kiosk, [deviceEvent(a.session.id, target, { method: "pin" })]);
		expect(pin).toMatchObject({ outcome: "applied" });
		const [record] = await recordsFor(7);
		expect(record).toMatchObject({ method: "pin", source: "device", manuallyOverridden: false });
	});

	it("rejects students who are not expected at the session", async () => {
		const [result] = await ingestEvents(kiosk, [deviceEvent(a.session.id, a.otherStudent.id)]);
		expect(result).toMatchObject({ outcome: "rejected", reason: "not_expected" });
	});
});
