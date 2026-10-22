import { auditLog, consentRecord, consentRequest, organization, student } from "@attendai/db/schema";
import { CONSENT_NOTICE_VERSION } from "@attendai/shared/consent";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { ENV } from "@/env.server";
import { db, sendEmail } from "@/services";

import { audit } from "../audit";
import { assertCan, type MemberContext } from "../context";
import { randomToken, sha256 } from "../crypto";
import { AppError, badRequest, notFound } from "../http";
import { assertStudentAccess } from "../scope";
import { getSettings } from "./organisation";

/**
 * Face check-in consent given by the student themselves. Staff create a one-off link (shown as a
 * QR code or emailed); the student reads the notice and agrees on their own device. The same link
 * lets them withdraw later. Each record keeps the version of the notice they saw.
 */
export const CONSENT_LINK_DAYS = 14;

export async function createConsentLink(
	ctx: MemberContext,
	studentId: string,
	options: { email?: boolean } = {},
) {
	assertCan(ctx, "consent.manage");
	await assertStudentAccess(ctx, studentId);
	const [row] = await db
		.select()
		.from(student)
		.where(and(eq(student.organizationId, ctx.organizationId), eq(student.id, studentId)));
	if (!row) throw notFound("Student");
	if (row.archivedAt) throw badRequest("Restore the student before asking for consent.");
	const settings = await getSettings(ctx.organizationId);
	if (!settings.biometricEnabled) {
		throw badRequest("Turn on face check-in in Settings, then Attendance rules, first.");
	}
	const token = randomToken(24);
	const now = new Date();
	const expiresAt = new Date(now.getTime() + CONSENT_LINK_DAYS * 86_400_000);
	await db.transaction(async (tx) => {
		await tx
			.update(consentRequest)
			.set({ replacedAt: now })
			.where(
				and(
					eq(consentRequest.studentId, studentId),
					isNull(consentRequest.respondedAt),
					isNull(consentRequest.replacedAt),
				),
			);
		await tx.insert(consentRequest).values({
			organizationId: ctx.organizationId,
			studentId,
			tokenHash: sha256(token),
			createdBy: ctx.userId,
			expiresAt,
		});
		await audit(tx, ctx, { action: "consent.link_created", entityType: "student", entityId: studentId });
	});
	const url = `${ENV.BETTER_AUTH_URL}/consent/${token}`;
	let emailed = false;
	if (options.email && row.email) {
		const [org] = await db
			.select({ name: organization.name })
			.from(organization)
			.where(eq(organization.id, ctx.organizationId));
		const orgName = org?.name ?? "your tutoring centre";
		await sendEmail({
			to: row.email,
			subject: `${orgName}: would you like to check in by face?`,
			category: "consent_request",
			text: `${orgName} has asked whether you'd like to use face check-in on their attendance kiosk. It's optional, and your PIN always works too.\n\nRead what it involves and choose here:\n${url}\n\nThe link works for ${CONSENT_LINK_DAYS} days.`,
			html: `<p>${escapeHtml(orgName)} has asked whether you'd like to use face check-in on their attendance kiosk. It's optional, and your PIN always works too.</p><p><a href="${url}">Read what it involves and choose</a></p><p>The link works for ${CONSENT_LINK_DAYS} days.</p>`,
		});
		emailed = true;
	}
	return { url, expiresAt, emailed };
}

export type ConsentLinkView = {
	organisationName: string;
	firstName: string;
	consent: boolean;
	canGrant: boolean;
	expired: boolean;
};

async function findRequest(token: string) {
	const [row] = await db
		.select({
			request: consentRequest,
			organisationName: organization.name,
			givenName: student.givenName,
			consent: student.biometricConsent,
			archivedAt: student.archivedAt,
		})
		.from(consentRequest)
		.innerJoin(
			student,
			and(
				eq(student.id, consentRequest.studentId),
				eq(student.organizationId, consentRequest.organizationId),
			),
		)
		.innerJoin(organization, eq(organization.id, consentRequest.organizationId))
		.where(eq(consentRequest.tokenHash, sha256(token)));
	return row ?? null;
}

export async function viewConsentLink(token: string): Promise<ConsentLinkView | null> {
	const row = await findRequest(token);
	if (!row || row.archivedAt) return null;
	const expired = row.request.expiresAt.getTime() <= Date.now();
	return {
		organisationName: row.organisationName,
		firstName: row.givenName,
		consent: row.consent,
		canGrant: !expired && !row.request.replacedAt,
		expired: expired || Boolean(row.request.replacedAt),
	};
}

export const consentResponseSchema = z.discriminatedUnion("action", [
	z.object({ action: z.literal("granted"), adult: z.literal(true), understood: z.literal(true) }),
	z.object({ action: z.literal("withdrawn") }),
]);

export async function respondToConsentLink(token: string, input: z.infer<typeof consentResponseSchema>) {
	const row = await findRequest(token);
	if (!row || row.archivedAt) throw notFound("Consent link");
	const { request } = row;
	if (input.action === "granted") {
		if (request.replacedAt || request.expiresAt.getTime() <= Date.now()) {
			throw new AppError("conflict", "This link has expired. Ask a member of staff for a new one.");
		}
		const settings = await getSettings(request.organizationId);
		if (!settings.biometricEnabled) throw badRequest("Face check-in isn't available here at the moment.");
	}
	const granted = input.action === "granted";
	if (row.consent === granted) return { consent: granted };
	const now = new Date();
	await db.transaction(async (tx) => {
		await tx.insert(consentRecord).values({
			organizationId: request.organizationId,
			studentId: request.studentId,
			action: input.action,
			method: "student_link",
			noticeVersion: CONSENT_NOTICE_VERSION,
			evidence: granted
				? "Given by the student on their consent link"
				: "Withdrawn by the student on their consent link",
			recordedBy: null,
			createdAt: now,
		});
		await tx
			.update(student)
			.set({ biometricConsent: granted, consentUpdatedAt: now })
			.where(and(eq(student.organizationId, request.organizationId), eq(student.id, request.studentId)));
		await tx.update(consentRequest).set({ respondedAt: now }).where(eq(consentRequest.id, request.id));
		await tx.insert(auditLog).values({
			organizationId: request.organizationId,
			actorType: "system",
			actorName: "Student, using their consent link",
			action: `consent.${input.action}`,
			entityType: "student",
			entityId: request.studentId,
			metadata: { method: "student_link", noticeVersion: CONSENT_NOTICE_VERSION },
		});
	});
	return { consent: granted };
}

function escapeHtml(value: string) {
	return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
