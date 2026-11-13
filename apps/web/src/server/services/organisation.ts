import type { Executor } from "@attendai/db";
import {
	auditLog,
	device,
	faceTemplateBlob,
	groupTutor,
	invitation,
	member,
	memberStaffId,
	organization,
	organizationSettings,
	student,
	studentEnrolment,
	user,
	userPreference,
} from "@attendai/db/schema";
import { isValidTimeZone } from "@attendai/shared/recurrence";
import { and, count, countDistinct, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/services";

import { audit } from "../audit";
import { assertCan, isOrganisationWide, type MemberContext } from "../context";
import { badRequest, notFound } from "../http";
import { ensureStaffIds } from "./staff-ids";

export type OrganisationSettings = typeof organizationSettings.$inferSelect;

export async function getSettings(
	organizationId: string,
	executor: Executor = db,
): Promise<OrganisationSettings> {
	const [row] = await executor
		.select()
		.from(organizationSettings)
		.where(eq(organizationSettings.organizationId, organizationId));
	if (row) return row;
	const [created] = await executor
		.insert(organizationSettings)
		.values({ organizationId })
		.onConflictDoNothing()
		.returning();
	if (created) return created;
	const [existing] = await executor
		.select()
		.from(organizationSettings)
		.where(eq(organizationSettings.organizationId, organizationId));
	if (!existing) throw notFound("Organisation settings");
	return existing;
}

export const settingsUpdateSchema = z
	.object({
		timezone: z.string().refine(isValidTimeZone, "Choose a valid time zone."),
		lateThresholdMinutes: z.number().int().min(0).max(120),
		windowOpensMinutesBefore: z.number().int().min(0).max(240),
		windowClosesMinutesAfter: z.number().int().min(5).max(480),
		checkInFace: z.boolean(),
		checkInPin: z.boolean(),
		checkInManual: z.boolean(),
		biometricEnabled: z.boolean(),
		livenessEnabled: z.boolean(),
		faceThreshold: z.number().min(0.36).max(0.8).nullable(),
		offlineGrantHours: z
			.number()
			.int()
			.min(1)
			.max(14 * 24),
		eventRetentionDays: z.number().int().min(30).max(3650),
		auditRetentionDays: z.number().int().min(90).max(3650),
		attentionMinimumRate: z.number().min(0.1).max(1),
		attentionConsecutiveAbsences: z.number().int().min(2).max(10),
	})
	.partial()
	.refine(
		(value) => value.checkInPin !== false || value.checkInManual !== false || value.checkInFace !== false,
		{
			message: "Keep at least one check-in method enabled.",
		},
	);

export async function updateSettings(ctx: MemberContext, input: z.infer<typeof settingsUpdateSchema>) {
	assertCan(ctx, "settings.manage");
	const before = await getSettings(ctx.organizationId);
	const next = { ...before, ...input };
	if (!next.checkInFace && !next.checkInPin && !next.checkInManual) {
		throw badRequest("Keep at least one check-in method enabled.");
	}
	return db.transaction(async (tx) => {
		const [updated] = await tx
			.update(organizationSettings)
			.set(input)
			.where(eq(organizationSettings.organizationId, ctx.organizationId))
			.returning();
		const changed = Object.keys(input).filter(
			(key) => before[key as keyof OrganisationSettings] !== input[key as keyof typeof input],
		);
		if (changed.length > 0) {
			await audit(tx, ctx, {
				action: "settings.updated",
				entityType: "organisation",
				entityId: ctx.organizationId,
				metadata: { changed },
			});
		}
		return updated;
	});
}

export const ONBOARDING_STEPS = [
	"workspace",
	"preferences",
	"group",
	"students",
	"device",
	"session",
] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export async function updateOnboarding(
	ctx: MemberContext,
	change: { complete?: OnboardingStep; skip?: OnboardingStep; dismiss?: boolean; reopen?: boolean },
) {
	const settings = await getSettings(ctx.organizationId);
	const state = { ...settings.onboarding };
	if (change.complete && !state.completed.includes(change.complete)) {
		state.completed = [...state.completed, change.complete];
		state.skipped = state.skipped.filter((step) => step !== change.complete);
	}
	if (change.skip && !state.skipped.includes(change.skip) && !state.completed.includes(change.skip)) {
		state.skipped = [...state.skipped, change.skip];
	}
	if (change.dismiss) state.dismissedAt = new Date().toISOString();
	if (change.reopen) state.dismissedAt = null;
	await db
		.update(organizationSettings)
		.set({ onboarding: state })
		.where(eq(organizationSettings.organizationId, ctx.organizationId));
	return state;
}

export async function getOrganisation(organizationId: string) {
	const [row] = await db.select().from(organization).where(eq(organization.id, organizationId));
	if (!row) throw notFound("Organisation");
	return row;
}

export async function listMemberships(userId: string) {
	return db
		.select({
			organizationId: organization.id,
			name: organization.name,
			slug: organization.slug,
			role: member.role,
		})
		.from(member)
		.innerJoin(organization, eq(member.organizationId, organization.id))
		.where(eq(member.userId, userId))
		.orderBy(organization.name);
}

export async function listMembers(ctx: MemberContext) {
	await ensureStaffIds(ctx.organizationId);
	const rows = await db
		.select({
			memberId: member.id,
			userId: user.id,
			name: user.name,
			email: user.email,
			role: member.role,
			joinedAt: member.createdAt,
			staffId: memberStaffId.staffId,
		})
		.from(member)
		.innerJoin(user, eq(member.userId, user.id))
		.leftJoin(memberStaffId, eq(memberStaffId.memberId, member.id))
		.where(eq(member.organizationId, ctx.organizationId))
		.orderBy(user.name);
	const memberIds = rows.map((row) => row.memberId);
	const assignments = memberIds.length
		? await db
				.select({ memberId: groupTutor.memberId, groupId: groupTutor.groupId })
				.from(groupTutor)
				.where(
					and(eq(groupTutor.organizationId, ctx.organizationId), inArray(groupTutor.memberId, memberIds)),
				)
		: [];
	return rows.map((row) => ({
		...row,
		groupIds: assignments.filter((a) => a.memberId === row.memberId).map((a) => a.groupId),
	}));
}

export async function listInvitations(ctx: MemberContext) {
	if (!isOrganisationWide(ctx)) return [];
	return db
		.select({
			id: invitation.id,
			email: invitation.email,
			role: invitation.role,
			status: invitation.status,
			expiresAt: invitation.expiresAt,
			createdAt: invitation.createdAt,
		})
		.from(invitation)
		.where(and(eq(invitation.organizationId, ctx.organizationId), eq(invitation.status, "pending")))
		.orderBy(desc(invitation.createdAt));
}

export async function getPreferences(userId: string) {
	const [row] = await db.select().from(userPreference).where(eq(userPreference.userId, userId));
	if (row) return row;
	const [created] = await db.insert(userPreference).values({ userId }).onConflictDoNothing().returning();
	return created ?? (await db.select().from(userPreference).where(eq(userPreference.userId, userId)))[0];
}

export const preferencesSchema = z
	.object({
		theme: z.enum(["light", "dark", "system"]),
		emailReviewQueue: z.boolean(),
		emailDeviceChanges: z.boolean(),
		inAppReviewQueue: z.boolean(),
		inAppDeviceChanges: z.boolean(),
		inAppMemberChanges: z.boolean(),
	})
	.partial();

export async function updatePreferences(userId: string, input: z.infer<typeof preferencesSchema>) {
	await getPreferences(userId);
	const [row] = await db
		.update(userPreference)
		.set(input)
		.where(eq(userPreference.userId, userId))
		.returning();
	return row;
}

export async function listAudit(
	ctx: MemberContext,
	options: { limit: number; before?: Date; entityType?: string },
) {
	assertCan(ctx, "audit.read");
	const conditions = [eq(auditLog.organizationId, ctx.organizationId)];
	if (options.before) conditions.push(lt(auditLog.createdAt, options.before));
	if (options.entityType) conditions.push(eq(auditLog.entityType, options.entityType));
	return db
		.select()
		.from(auditLog)
		.where(and(...conditions))
		.orderBy(desc(auditLog.createdAt))
		.limit(options.limit);
}

/** Aggregate counts for the privacy page. No personal data, only totals. */
export async function privacyOverview(ctx: MemberContext) {
	const [students] = await db
		.select({
			active: count(),
			consented: sql<number>`count(*) filter (where ${student.biometricConsent})`.mapWith(Number),
			sharing:
				sql<number>`count(*) filter (where ${student.biometricConsent} and ${student.consentCoversSharing})`.mapWith(
					Number,
				),
		})
		.from(student)
		.where(and(eq(student.organizationId, ctx.organizationId), isNull(student.archivedAt)));
	const [enrolments] = await db
		.select({
			students: countDistinct(studentEnrolment.studentId),
			devices: countDistinct(studentEnrolment.deviceId),
		})
		.from(studentEnrolment)
		.innerJoin(device, eq(device.id, studentEnrolment.deviceId))
		.where(
			and(
				eq(studentEnrolment.organizationId, ctx.organizationId),
				isNull(studentEnrolment.removedAt),
				eq(device.status, "active"),
			),
		);
	const [sharing] = await db
		.select({
			kiosks: sql<number>`count(*) filter (where ${device.sharingApprovedAt} is not null)`.mapWith(Number),
			templates:
				sql<number>`(select count(*) from ${faceTemplateBlob} where ${faceTemplateBlob.organizationId} = ${ctx.organizationId})`.mapWith(
					Number,
				),
		})
		.from(device)
		.where(and(eq(device.organizationId, ctx.organizationId), eq(device.status, "active")));
	return {
		activeStudents: students?.active ?? 0,
		consentedStudents: students?.consented ?? 0,
		sharingStudents: students?.sharing ?? 0,
		approvedKiosks: sharing?.kiosks ?? 0,
		sharedTemplates: sharing?.templates ?? 0,
		enrolledStudents: enrolments?.students ?? 0,
		devicesWithEnrolments: enrolments?.devices ?? 0,
	};
}
