import { randomUUID } from "node:crypto";

import {
	attendanceCorrection,
	attendanceRecord,
	auditLog,
	classSession,
	sessionAttendee,
} from "@attendai/db/schema";
import { can } from "@attendai/shared/permissions";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { dashboard, report } from "@/server/services/analytics";
import { markAttendance } from "@/server/services/attendance";
import { createPairingCode, ingestEvents, revokeDevice } from "@/server/services/devices";
import { createGroup } from "@/server/services/groups";
import { createOneTimeSession } from "@/server/services/sessions";
import { summary } from "@/server/services/stats";
import { createStudent } from "@/server/services/students";
import { db } from "@/services";

import {
	createFixture,
	createOrganisation,
	createStudents,
	deviceEvent,
	expectCode,
	pairTestDevice,
	type TestOrg,
	type TestOrgFixture,
} from "./helpers";

let a: TestOrgFixture;

beforeAll(async () => {
	a = await createFixture("Foxtrot", 3);
});

describe("role permissions", () => {
	it("stops tutors adding students or sessions", async () => {
		await expectCode(
			createStudent(a.org.tutor, { givenName: "Blocked", familyName: "", groupIds: [a.assignedGroup.id] }),
			"forbidden",
		);
		await expectCode(
			createOneTimeSession(a.org.tutor, {
				title: "Blocked",
				groupId: a.assignedGroup.id,
				date: "2030-01-07",
				startTime: "10:00",
				durationMinutes: 60,
			} as never),
			"forbidden",
		);
	});

	it("stops tutors from managing devices", async () => {
		const { device } = await pairTestDevice(a.org.owner, [a.assignedGroup.id]);
		await expectCode(revokeDevice(a.org.tutor, device.id), "forbidden");
		await expectCode(createPairingCode(a.org.tutor, { groupIds: [] }), "forbidden");
		await expect(revokeDevice(a.org.admin, device.id)).resolves.toBeUndefined();
	});

	it("stops tutors from correcting attendance in groups they are not assigned to", async () => {
		await expectCode(
			markAttendance(a.org.tutor, a.otherSession.id, {
				studentId: a.otherStudent.id,
				status: "present",
				reason: "Seen in class",
			}),
			"forbidden",
		);
	});

	it("only lets owners delete the organisation", () => {
		expect(can("owner", "organisation.delete")).toBe(true);
		expect(can("admin", "organisation.delete")).toBe(false);
		expect(can("tutor", "organisation.delete")).toBe(false);
		expect(can("tutor", "devices.manage")).toBe(false);
		expect(can("tutor", "attendance.correct")).toBe(true);
	});
});

describe("manual corrections", () => {
	it("requires a reason and records the correction and an audit entry", async () => {
		const { device } = await pairTestDevice(a.org.owner, [a.assignedGroup.id]);
		const studentId = a.students[0]?.id ?? "";
		const [applied] = await ingestEvents(device, [deviceEvent(a.session.id, studentId)]);
		expect(applied?.outcome).toBe("applied");

		await expectCode(
			markAttendance(a.org.tutor, a.session.id, { studentId, status: "absent" }),
			"bad_request",
		);

		const record = await markAttendance(a.org.tutor, a.session.id, {
			studentId,
			status: "absent",
			reason: "Left before the register was checked",
		});
		expect(record).toMatchObject({
			status: "absent",
			manuallyOverridden: true,
			updatedBy: a.org.tutor.userId,
		});

		const corrections = await db
			.select()
			.from(attendanceCorrection)
			.where(eq(attendanceCorrection.recordId, record.id));
		expect(corrections).toHaveLength(1);
		expect(corrections[0]).toMatchObject({
			fromStatus: applied?.status,
			toStatus: "absent",
			reason: "Left before the register was checked",
			actorUserId: a.org.tutor.userId,
		});

		const audits = await db
			.select()
			.from(auditLog)
			.where(and(eq(auditLog.entityId, record.id), eq(auditLog.action, "attendance.corrected")));
		expect(audits).toHaveLength(1);
		expect(audits[0]).toMatchObject({ organizationId: a.org.organizationId, actorId: a.org.tutor.userId });
		expect(JSON.stringify(audits[0]?.metadata)).not.toContain("Left before");
	});
});

describe("analytics", () => {
	let org: TestOrg;

	beforeAll(async () => {
		org = await createOrganisation("Golf");
	});

	it("excludes cancelled and unstarted sessions and excused absences from the rate", async () => {
		const group = await createGroup(org.owner, { name: "Golf group", colour: "ink" });
		const students = await createStudents(org.owner, group.id, 4, "Golf");
		const base = Date.now() - 3 * 86_400_000;
		const session = async (offsetHours: number, status: "completed" | "cancelled" | "scheduled") => {
			const startsAt = new Date(base + offsetHours * 3600_000);
			const id = randomUUID();
			await db.insert(classSession).values({
				id,
				organizationId: org.organizationId,
				groupId: group.id,
				title: `Golf ${status}`,
				startsAt,
				endsAt: new Date(startsAt.getTime() + 3600_000),
				status,
				lateThresholdMinutes: 10,
				windowOpensAt: new Date(startsAt.getTime() - 15 * 60_000),
				windowClosesAt: new Date(startsAt.getTime() + 45 * 60_000),
			});
			await db
				.insert(sessionAttendee)
				.values(
					students.map((s) => ({ organizationId: org.organizationId, sessionId: id, studentId: s.id })),
				);
			return id;
		};
		const held = await session(0, "completed");
		const cancelled = await session(24, "cancelled");
		await session(48, "scheduled");

		const statuses = ["present", "late", "absent", "excused"] as const;
		await db.insert(attendanceRecord).values(
			students.map((s, index) => ({
				organizationId: org.organizationId,
				sessionId: held,
				studentId: s.id,
				status: statuses[index] ?? "absent",
				source: "manual" as const,
			})),
		);
		await db.insert(attendanceRecord).values({
			organizationId: org.organizationId,
			sessionId: cancelled,
			studentId: students[0]?.id ?? "",
			status: "absent",
			source: "manual",
		});

		const overall = await summary(db, { organizationId: org.organizationId });
		expect(overall).toMatchObject({
			expected: 4,
			present: 1,
			late: 1,
			absent: 1,
			excused: 1,
			notRecorded: 0,
		});
		expect(overall.rate).toBeCloseTo(2 / 3);
		expect(overall.lateRate).toBeCloseTo(0.5);

		const result = await report(org.admin, {
			from: new Date(base - 86_400_000).toISOString(),
			to: new Date().toISOString(),
		});
		expect(result.overall.rate).toBeCloseTo(2 / 3);
		expect(result.sessions).toEqual({ held: 1, cancelled: 1, unrecorded: 1 });
		expect(result.trend).toHaveLength(1);
		expect(result.weekdays).toHaveLength(1);

		const overview = await dashboard(org.admin);
		expect(overview.last30.rate).toBeCloseTo(2 / 3);
	});
});
