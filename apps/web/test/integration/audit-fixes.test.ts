import { randomUUID } from "node:crypto";

import {
	classSession,
	groupMember,
	schedule,
	sessionAttendee,
	student,
	studentEnrolment,
} from "@attendai/db/schema";
import type { RosterPayload } from "@attendai/shared/contracts/device";
import { and, eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { clientAddress } from "@/server/rate-limit";
import { buildRoster, issueElevation } from "@/server/services/devices";
import { createGroup, setGroupArchived } from "@/server/services/groups";
import { createSchedule, ensureMaterialised } from "@/server/services/sessions";
import { db } from "@/services";

import { createFixture, decodeJws, expectCode, pairTestDevice, type TestOrgFixture } from "./helpers";

let a: TestOrgFixture;

beforeAll(async () => {
	a = await createFixture("Oscar", 2);
});

const today = () => new Date().toISOString().slice(0, 10);

describe("kiosk staff tools", () => {
	it("are only issued to tutors on kiosks that serve one of their groups", async () => {
		const other = await pairTestDevice(a.org.owner, [a.otherGroup.id]);
		const own = await pairTestDevice(a.org.owner, [a.assignedGroup.id]);
		await expectCode(issueElevation(a.org.tutor, other.device.id, "biometric_admin"), "forbidden");
		expect(await issueElevation(a.org.tutor, own.device.id, "biometric_admin")).toMatch(/\./);
		expect(await issueElevation(a.org.admin, other.device.id, "biometric_admin")).toMatch(/\./);
	});
});

describe("timetables", () => {
	it("give a large group's sessions all their students in one go", async () => {
		const big = await createGroup(a.org.owner, { name: "Big lecture", colour: "ink" });
		const ids = Array.from({ length: 300 }, () => randomUUID());
		await db.insert(student).values(
			ids.map((id, i) => ({
				id,
				organizationId: a.org.organizationId,
				code: `BIG${i}`,
				givenName: `Big${i}`,
				familyName: "Tester",
			})),
		);
		await db
			.insert(groupMember)
			.values(ids.map((studentId) => ({ organizationId: a.org.organizationId, groupId: big.id, studentId })));
		// Every day for eight weeks: before, 300 students x ~57 sessions overflowed Postgres's parameter limit.
		const created = await createSchedule(a.org.owner, {
			groupId: big.id,
			weekdays: [1, 2, 3, 4, 5, 6, 7],
			startTime: "23:30",
			durationMinutes: 20,
			startDate: today(),
			endDate: null,
		});
		const sessions = await db
			.select({ id: classSession.id })
			.from(classSession)
			.where(eq(classSession.scheduleId, created.id));
		expect(sessions.length).toBeGreaterThan(50);
		const attendees = await db
			.select({ sessionId: sessionAttendee.sessionId })
			.from(sessionAttendee)
			.where(
				inArray(
					sessionAttendee.sessionId,
					sessions.map((s) => s.id),
				),
			);
		expect(attendees.length).toBe(sessions.length * 300);
	});

	it("of archived groups don't create new sessions", async () => {
		const archived = await createGroup(a.org.owner, { name: "Old course", colour: "clay" });
		const rule = await createSchedule(a.org.owner, {
			groupId: archived.id,
			weekdays: [1, 2, 3, 4, 5, 6, 7],
			startTime: "23:30",
			durationMinutes: 20,
			startDate: today(),
			endDate: null,
		});
		await setGroupArchived(a.org.owner, archived.id, true);
		await db.update(schedule).set({ materialisedUntil: null }).where(eq(schedule.id, rule.id));
		await ensureMaterialised(a.org.organizationId);
		const scheduled = await db
			.select({ id: classSession.id })
			.from(classSession)
			.where(and(eq(classSession.groupId, archived.id), eq(classSession.status, "scheduled")));
		expect(scheduled).toEqual([]);
	});
});

describe("rosters", () => {
	it("give the same version for a heartbeat as for the full download", async () => {
		const { device } = await pairTestDevice(a.org.owner, [a.assignedGroup.id]);
		const full = await buildRoster(device);
		const quick = await buildRoster(device, { versionOnly: true });
		expect(quick).toMatchObject({ jws: null, version: full.version });
	});

	it("tell a kiosk which students it enrolled must have their faces deleted", async () => {
		const { device } = await pairTestDevice(a.org.owner, [a.assignedGroup.id]);
		const [withdrawn, untouched] = [a.otherStudent.id, a.students[0]?.id ?? ""];
		await db.insert(studentEnrolment).values({
			organizationId: a.org.organizationId,
			studentId: withdrawn,
			deviceId: device.id,
			modelId: "sface-2021dec",
			enrolledAt: new Date(),
		});
		const { payload } = decodeJws<RosterPayload>((await buildRoster(device)).jws);
		expect(payload.removedStudentIds).toEqual([withdrawn]);
		expect(payload.removedStudentIds).not.toContain(untouched);
	});
});

describe("rate limits", () => {
	it("key on the address our proxy added, not one the client made up", () => {
		const request = new Request("http://localhost/", {
			headers: { "x-forwarded-for": "1.2.3.4, 203.0.113.9" },
		});
		expect(clientAddress(request)).toBe("203.0.113.9");
	});
});
