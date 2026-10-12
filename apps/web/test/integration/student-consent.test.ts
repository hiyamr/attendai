import { consentRecord, student } from "@attendai/db/schema";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { createStudent, studentUpdateSchema } from "@/server/services/students";
import { db } from "@/services";

import { createFixture, type TestOrgFixture } from "./helpers";

let a: TestOrgFixture;

beforeAll(async () => {
	a = await createFixture("Hotel", 1);
});

describe("face check-in consent when adding a student", () => {
	it("records consent with a history entry when switched on", async () => {
		const created = await createStudent(a.org.owner, {
			givenName: "Consenting",
			familyName: "Adult",
			groupIds: [a.assignedGroup.id],
			biometricConsent: true,
		});
		const [row] = await db.select().from(student).where(eq(student.id, created.id));
		expect(row?.biometricConsent).toBe(true);
		const history = await db
			.select()
			.from(consentRecord)
			.where(and(eq(consentRecord.studentId, created.id), eq(consentRecord.action, "granted")));
		expect(history).toHaveLength(1);
		expect(history[0]?.evidence).toBe("Recorded when the student was added");
	});

	it("records nothing when switched off", async () => {
		const created = await createStudent(a.org.owner, {
			givenName: "Not",
			familyName: "Asked",
			groupIds: [a.assignedGroup.id],
			biometricConsent: false,
		});
		const [row] = await db.select().from(student).where(eq(student.id, created.id));
		expect(row?.biometricConsent).toBe(false);
		const history = await db.select().from(consentRecord).where(eq(consentRecord.studentId, created.id));
		expect(history).toHaveLength(0);
	});

	it("can't be changed through a profile edit", () => {
		const parsed = studentUpdateSchema.parse({ givenName: "Renamed", biometricConsent: true });
		expect("biometricConsent" in parsed).toBe(false);
	});
});
