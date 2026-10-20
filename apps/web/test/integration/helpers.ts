import { randomUUID } from "node:crypto";

import { member, organization, organizationSettings, user } from "@attendai/db/schema";
import type { DeviceEvent } from "@attendai/shared/contracts/device";
import type { Role } from "@attendai/shared/permissions";
import { localDateOf, localTimeOf } from "@attendai/shared/recurrence";
import { expect } from "vitest";

import type { MemberContext } from "@/server/context";
import { authenticateDevice, createPairingCode, pairDevice } from "@/server/services/devices";
import { createGroup } from "@/server/services/groups";
import { createOneTimeSession, startSession } from "@/server/services/sessions";
import { createStudent } from "@/server/services/students";
import { db } from "@/services";

const TIMEZONE = "Europe/London";

export type TestOrg = { organizationId: string } & Record<Role, MemberContext>;

export async function createOrganisation(label: string): Promise<TestOrg> {
	const organizationId = randomUUID();
	await db.insert(organization).values({
		id: organizationId,
		name: `${label} Academy`,
		slug: `${label.toLowerCase()}-${organizationId.slice(0, 8)}`,
		createdAt: new Date(),
	});
	await db.insert(organizationSettings).values({ organizationId, biometricEnabled: true });
	const contexts = {} as Record<Role, MemberContext>;
	for (const role of ["owner", "admin", "tutor"] as const) {
		const userId = randomUUID();
		const email = `${role}.${organizationId.slice(0, 8)}@example.test`;
		await db.insert(user).values({
			id: userId,
			name: `${label} ${role}`,
			email,
			emailVerified: true,
			createdAt: new Date(),
			updatedAt: new Date(),
		});
		const memberId = randomUUID();
		await db.insert(member).values({ id: memberId, organizationId, userId, role, createdAt: new Date() });
		contexts[role] = {
			userId,
			userName: `${label} ${role}`,
			userEmail: email,
			sessionId: `session-${userId}`,
			organizationId,
			memberId,
			role,
			suspended: false,
		};
	}
	return { organizationId, ...contexts };
}

export async function createStudents(ctx: MemberContext, groupId: string, count: number, prefix: string) {
	const students = [];
	for (let i = 0; i < count; i++) {
		students.push(
			await createStudent(ctx, { givenName: `${prefix}${i}`, familyName: "Tester", groupIds: [groupId] }),
		);
	}
	return students;
}

/** A session that started ten minutes ago and is in progress. */
export async function createActiveSession(ctx: MemberContext, groupId: string, title = "Test session") {
	const start = new Date(Math.floor((Date.now() - 10 * 60_000) / 60_000) * 60_000);
	const session = await createOneTimeSession(ctx, {
		title,
		groupId,
		date: localDateOf(start, TIMEZONE),
		startTime: localTimeOf(start, TIMEZONE),
		durationMinutes: 60,
	});
	const started = await startSession(ctx, session.id);
	if (!started) throw new Error("Session did not start");
	return started;
}

export type TestOrgFixture = {
	org: TestOrg;
	assignedGroup: { id: string };
	otherGroup: { id: string };
	students: { id: string }[];
	otherStudent: { id: string };
	session: { id: string };
	otherSession: { id: string };
};

/** Two groups (tutor assigned to the first), students in each and an active session per group. */
export async function createFixture(label: string, studentCount = 8): Promise<TestOrgFixture> {
	const org = await createOrganisation(label);
	const assignedGroup = await createGroup(org.owner, {
		name: `${label} assigned`,
		colour: "moss",
		tutorMemberIds: [org.tutor.memberId],
	});
	const otherGroup = await createGroup(org.owner, { name: `${label} other`, colour: "clay" });
	const students = await createStudents(org.owner, assignedGroup.id, studentCount, label);
	const [otherStudent] = await createStudents(org.owner, otherGroup.id, 1, `${label}Other`);
	if (!otherStudent) throw new Error("Student was not created");
	const session = await createActiveSession(org.owner, assignedGroup.id, `${label} assigned session`);
	const otherSession = await createActiveSession(org.owner, otherGroup.id, `${label} other session`);
	return { org, assignedGroup, otherGroup, students, otherStudent, session, otherSession };
}

export async function pairTestDevice(ctx: MemberContext, groupIds: string[]) {
	const { code } = await createPairingCode(ctx, { groupIds });
	const { response } = await pairDevice({
		code,
		name: "Test kiosk",
		platform: "test",
		softwareVersion: "0.0.0",
		models: {},
	});
	const device = await authenticateDevice(deviceRequest(response.credential));
	return { device, credential: response.credential, response, code };
}

export function deviceRequest(credential: string) {
	return new Request("http://localhost/api/v1/device/roster", {
		headers: { authorization: `Bearer ${credential}` },
	});
}

export function deviceEvent(
	sessionId: string,
	studentId: string,
	overrides: Partial<DeviceEvent> = {},
): DeviceEvent {
	return {
		eventId: randomUUID(),
		sessionId,
		studentId,
		method: "pin",
		capturedAt: new Date().toISOString(),
		clockOffsetMs: 0,
		grantId: "test-grant",
		actorMemberId: null,
		...overrides,
	};
}

export async function expectCode(promise: Promise<unknown>, code: string) {
	await expect(promise).rejects.toMatchObject({ code });
}

export function decodeJws<T>(jws: string): { header: Record<string, unknown>; payload: T; parts: string[] } {
	const parts = jws.split(".");
	return {
		header: JSON.parse(Buffer.from(parts[0] ?? "", "base64url").toString()),
		payload: JSON.parse(Buffer.from(parts[1] ?? "", "base64url").toString()) as T,
		parts,
	};
}
