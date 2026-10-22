import { consentRecord, consentRequest, student } from "@attendai/db/schema";
import { CONSENT_NOTICE_VERSION } from "@attendai/shared/consent";
import { desc, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import {
	consentResponseSchema,
	createConsentLink,
	respondToConsentLink,
	viewConsentLink,
} from "@/server/services/consent";
import { createStudent, recordConsent } from "@/server/services/students";
import { db } from "@/services";

import { createFixture, expectCode, type TestOrgFixture } from "./helpers";

let a: TestOrgFixture;

beforeAll(async () => {
	a = await createFixture("Kilo", 1);
});

const tokenOf = (url: string) => url.split("/consent/")[1] ?? "";

async function newStudent(givenName: string) {
	return createStudent(a.org.owner, { givenName, familyName: "Test", groupIds: [a.assignedGroup.id] });
}

async function latestRecord(studentId: string) {
	const [row] = await db
		.select()
		.from(consentRecord)
		.where(eq(consentRecord.studentId, studentId))
		.orderBy(desc(consentRecord.createdAt))
		.limit(1);
	return row;
}

describe("consent recorded by staff", () => {
	it("isn't recorded when a student is added", async () => {
		const created = await newStudent("Fresh");
		const [row] = await db.select().from(student).where(eq(student.id, created.id));
		expect(row?.biometricConsent).toBe(false);
		expect(await latestRecord(created.id)).toBeUndefined();
	});

	it("needs a signed form reference and is marked as a paper form", async () => {
		const created = await newStudent("Paper");
		await expectCode(
			recordConsent(a.org.owner, created.id, { action: "granted", confirmAdult: true }),
			"bad_request",
		);
		await recordConsent(a.org.owner, created.id, {
			action: "granted",
			confirmAdult: true,
			evidence: "Form 031",
		});
		const record = await latestRecord(created.id);
		expect(record?.method).toBe("paper_form");
		expect(record?.evidence).toBe("Form 031");
	});
});

describe("consent links", () => {
	it("lets the student agree and later withdraw on their own link", async () => {
		const created = await newStudent("Linked");
		const { url } = await createConsentLink(a.org.tutor, created.id);
		const token = tokenOf(url);
		expect(await viewConsentLink(token)).toMatchObject({
			firstName: "Linked",
			consent: false,
			canGrant: true,
		});

		await respondToConsentLink(token, { action: "granted", adult: true, understood: true });
		let record = await latestRecord(created.id);
		expect(record).toMatchObject({
			action: "granted",
			method: "student_link",
			noticeVersion: CONSENT_NOTICE_VERSION,
		});
		expect(record?.recordedBy).toBeNull();

		await respondToConsentLink(token, { action: "withdrawn" });
		record = await latestRecord(created.id);
		expect(record).toMatchObject({ action: "withdrawn", method: "student_link" });
		const [row] = await db.select().from(student).where(eq(student.id, created.id));
		expect(row?.biometricConsent).toBe(false);
	});

	it("only accepts an explicit yes to both statements", () => {
		expect(consentResponseSchema.safeParse({ action: "granted", adult: true }).success).toBe(false);
		expect(
			consentResponseSchema.safeParse({ action: "granted", adult: false, understood: true }).success,
		).toBe(false);
		expect(
			consentResponseSchema.safeParse({ action: "granted", adult: true, understood: true }).success,
		).toBe(true);
	});

	it("replaces older links, which can still be used to withdraw but not to agree", async () => {
		const created = await newStudent("Replaced");
		const first = tokenOf((await createConsentLink(a.org.owner, created.id)).url);
		const second = tokenOf((await createConsentLink(a.org.owner, created.id)).url);
		expect((await viewConsentLink(first))?.canGrant).toBe(false);
		await expectCode(
			respondToConsentLink(first, { action: "granted", adult: true, understood: true }),
			"conflict",
		);
		await respondToConsentLink(second, { action: "granted", adult: true, understood: true });
		await respondToConsentLink(first, { action: "withdrawn" });
		expect((await latestRecord(created.id))?.action).toBe("withdrawn");
	});

	it("can't be used to agree once expired", async () => {
		const created = await newStudent("Expired");
		const token = tokenOf((await createConsentLink(a.org.owner, created.id)).url);
		await db
			.update(consentRequest)
			.set({ expiresAt: new Date(Date.now() - 1000) })
			.where(eq(consentRequest.studentId, created.id));
		expect(await viewConsentLink(token)).toMatchObject({ canGrant: false, expired: true });
		await expectCode(
			respondToConsentLink(token, { action: "granted", adult: true, understood: true }),
			"conflict",
		);
	});

	it("rejects unknown links", async () => {
		expect(await viewConsentLink("not-a-real-token")).toBeNull();
		await expectCode(respondToConsentLink("not-a-real-token", { action: "withdrawn" }), "not_found");
	});
});
