import {
	attendanceEvent,
	attendanceRecord,
	deviceGroup,
	groupMember,
	sessionAttendee,
	student,
} from "@attendai/db/schema";
import type { RosterPayload } from "@attendai/shared/contracts/device";
import { and, eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { markAttendance } from "@/server/services/attendance";
import {
	type AuthenticatedDevice,
	buildRoster,
	deviceGroupIds,
	ingestEvents,
	revokeDevice,
	updateDevice,
} from "@/server/services/devices";
import { getGroup, updateGroup } from "@/server/services/groups";
import { getSessionDetail, updateSession } from "@/server/services/sessions";
import { getStudent, listStudents, updateStudent } from "@/server/services/students";
import { db } from "@/services";

import {
	createFixture,
	decodeJws,
	deviceEvent,
	expectCode,
	pairTestDevice,
	type TestOrgFixture,
} from "./helpers";

let a: TestOrgFixture;
let b: TestOrgFixture;
let deviceA: AuthenticatedDevice;
let deviceB: AuthenticatedDevice;

beforeAll(async () => {
	a = await createFixture("Alpha", 3);
	b = await createFixture("Bravo", 3);
	deviceA = (await pairTestDevice(a.org.owner, [a.assignedGroup.id])).device;
	deviceB = (await pairTestDevice(b.org.owner, [b.assignedGroup.id])).device;
});

describe("tenant isolation through services", () => {
	it("hides another organisation's students", async () => {
		const target = b.students[0]?.id ?? "";
		await expectCode(getStudent(a.org.owner, target), "not_found");
		await expectCode(updateStudent(a.org.owner, target, { givenName: "Changed" }), "not_found");
		const [row] = await db.select().from(student).where(eq(student.id, target));
		expect(row?.givenName).toBe("Bravo0");
		const list = await listStudents(a.org.owner, {
			status: "all",
			sort: "name",
			dir: "asc",
			page: 1,
			pageSize: 100,
		});
		const ids = list.items.map((s) => s.id);
		expect(ids).not.toContain(target);
		expect(ids).toContain(a.students[0]?.id);
	});

	it("hides another organisation's groups", async () => {
		await expectCode(getGroup(a.org.owner, b.assignedGroup.id), "not_found");
		await expectCode(updateGroup(a.org.owner, b.assignedGroup.id, { name: "Taken over" }), "not_found");
	});

	it("hides another organisation's sessions", async () => {
		await expectCode(getSessionDetail(a.org.owner, b.session.id), "not_found");
		await expectCode(updateSession(a.org.owner, b.session.id, { title: "Taken over" }), "not_found");
		await expectCode(
			markAttendance(a.org.owner, b.session.id, { studentId: b.students[0]?.id ?? "", status: "absent" }),
			"not_found",
		);
	});

	it("hides another organisation's devices", async () => {
		await expectCode(updateDevice(a.org.owner, deviceB.id, { name: "Taken over" }), "not_found");
		await expectCode(revokeDevice(a.org.owner, deviceB.id), "not_found");
	});

	it("keeps tutors to their assigned groups", async () => {
		await expectCode(getGroup(a.org.tutor, a.otherGroup.id), "forbidden");
		await expectCode(getStudent(a.org.tutor, a.otherStudent.id), "forbidden");
		await expect(getGroup(a.org.tutor, a.assignedGroup.id)).resolves.toMatchObject({
			id: a.assignedGroup.id,
		});
	});
});

describe("composite foreign keys reject cross-organisation rows", () => {
	it("rejects a group membership pointing at another organisation's student", async () => {
		await expect(
			db.insert(groupMember).values({
				organizationId: a.org.organizationId,
				groupId: a.assignedGroup.id,
				studentId: b.students[0]?.id ?? "",
			}),
		).rejects.toThrow();
	});

	it("rejects an expected attendee on another organisation's session", async () => {
		await expect(
			db.insert(sessionAttendee).values({
				organizationId: a.org.organizationId,
				sessionId: b.session.id,
				studentId: a.students[0]?.id ?? "",
			}),
		).rejects.toThrow();
	});

	it("rejects attendance records that mix organisations", async () => {
		await expect(
			db.insert(attendanceRecord).values({
				organizationId: a.org.organizationId,
				sessionId: a.session.id,
				studentId: b.students[0]?.id ?? "",
				status: "present",
				source: "manual",
			}),
		).rejects.toThrow();
		await expect(
			db.insert(attendanceRecord).values({
				organizationId: b.org.organizationId,
				sessionId: a.session.id,
				studentId: b.students[0]?.id ?? "",
				status: "present",
				source: "manual",
			}),
		).rejects.toThrow();
	});

	it("rejects assigning another organisation's group to a device", async () => {
		await expect(
			db.insert(deviceGroup).values({
				organizationId: a.org.organizationId,
				deviceId: deviceA.id,
				groupId: b.assignedGroup.id,
			}),
		).rejects.toThrow();
	});
});

describe("device assignment", () => {
	it("refuses to assign another organisation's group through the service", async () => {
		await expectCode(
			updateDevice(a.org.owner, deviceA.id, { groupIds: [b.assignedGroup.id] }),
			"bad_request",
		);
		expect(await deviceGroupIds(deviceA.id, a.org.organizationId)).toEqual([a.assignedGroup.id]);
	});

	it("only puts sessions of assigned groups in the roster", async () => {
		const { jws } = await buildRoster(deviceA);
		const { payload } = decodeJws<RosterPayload>(jws);
		const sessionIds = payload.sessions.map((s) => s.id);
		expect(sessionIds).toEqual([a.session.id]);
		expect(sessionIds).not.toContain(a.otherSession.id);
		expect(sessionIds).not.toContain(b.session.id);
	});

	it("rejects events for another organisation's session and stores nothing", async () => {
		const event = deviceEvent(b.session.id, b.students[0]?.id ?? "");
		const [result] = await ingestEvents(deviceA, [event]);
		expect(result).toMatchObject({ outcome: "rejected", reason: "session_not_assigned" });
		const rows = await db.select().from(attendanceEvent).where(eq(attendanceEvent.eventId, event.eventId));
		expect(rows).toHaveLength(0);
	});

	it("rejects events for an unassigned group's session and stores nothing", async () => {
		const event = deviceEvent(a.otherSession.id, a.otherStudent.id);
		const [result] = await ingestEvents(deviceA, [event]);
		expect(result).toMatchObject({ outcome: "rejected", reason: "session_not_assigned" });
		const rows = await db.select().from(attendanceEvent).where(eq(attendanceEvent.eventId, event.eventId));
		expect(rows).toHaveLength(0);
	});

	it("rejects events naming another organisation's student and stores nothing", async () => {
		const event = deviceEvent(a.session.id, b.students[0]?.id ?? "");
		const [result] = await ingestEvents(deviceA, [event]);
		expect(result).toMatchObject({ outcome: "rejected", reason: "unknown_student" });
		const records = await db
			.select()
			.from(attendanceRecord)
			.where(
				and(
					eq(attendanceRecord.sessionId, a.session.id),
					inArray(
						attendanceRecord.studentId,
						b.students.map((s) => s.id),
					),
				),
			);
		expect(records).toHaveLength(0);
		const rows = await db.select().from(attendanceEvent).where(eq(attendanceEvent.eventId, event.eventId));
		expect(rows).toHaveLength(0);
	});
});
