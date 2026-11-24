import {
	auditLog,
	device,
	deviceGrant,
	member,
	organization,
	organizationSettings,
	platformAuditLog,
	session,
	student,
	user,
} from "@attendai/db/schema";
import { and, asc, count, desc, eq, ilike, inArray, isNull, max, or, sql } from "drizzle-orm";
import { z } from "zod";

import { ENV } from "@/env.server";
import { auth, db } from "@/services";

import { badRequest, notFound } from "../http";
import { type PlatformActor, platformAudit } from "../platform";
import { notifyAdmins } from "./notifications";

/**
 * What platform administrators can see and do. Deliberately no attendance records, student
 * details or anything biometric: support needs organisations, members and devices only.
 *
 * Every function takes the actor from requirePlatformAdmin or requirePlatformAdminPage, so nothing
 * here can be called without that check having passed first.
 */

export async function listOrganisations(_actor: PlatformActor, q?: string) {
	const term = q?.trim();
	const orgs = await db
		.select({
			id: organization.id,
			name: organization.name,
			slug: organization.slug,
			createdAt: organization.createdAt,
			suspendedAt: organizationSettings.suspendedAt,
		})
		.from(organization)
		.leftJoin(organizationSettings, eq(organizationSettings.organizationId, organization.id))
		.where(
			term ? or(ilike(organization.name, `%${term}%`), ilike(organization.slug, `%${term}%`)) : undefined,
		)
		.orderBy(asc(organization.name))
		.limit(200);
	const ids = orgs.map((o) => o.id);
	if (ids.length === 0) return [];
	const [members, students, devices, activity] = await Promise.all([
		db
			.select({ id: member.organizationId, n: count() })
			.from(member)
			.where(inArray(member.organizationId, ids))
			.groupBy(member.organizationId),
		db
			.select({ id: student.organizationId, n: count() })
			.from(student)
			.where(and(inArray(student.organizationId, ids), isNull(student.archivedAt)))
			.groupBy(student.organizationId),
		db
			.select({ id: device.organizationId, n: count(), lastSeen: max(device.lastSeenAt) })
			.from(device)
			.where(and(inArray(device.organizationId, ids), eq(device.status, "active")))
			.groupBy(device.organizationId),
		db
			.select({ id: auditLog.organizationId, last: max(auditLog.createdAt) })
			.from(auditLog)
			.where(inArray(auditLog.organizationId, ids))
			.groupBy(auditLog.organizationId),
	]);
	const by = <T extends { id: string }>(rows: T[]) => new Map(rows.map((r) => [r.id, r]));
	const m = by(members);
	const s = by(students);
	const d = by(devices);
	const a = by(activity);
	return orgs.map((o) => {
		const lastSeen = d.get(o.id)?.lastSeen ?? null;
		const lastAudit = a.get(o.id)?.last ?? null;
		const lastActivity =
			lastSeen && lastAudit
				? new Date(Math.max(lastSeen.getTime(), lastAudit.getTime()))
				: (lastSeen ?? lastAudit);
		return {
			...o,
			members: m.get(o.id)?.n ?? 0,
			students: s.get(o.id)?.n ?? 0,
			activeDevices: d.get(o.id)?.n ?? 0,
			lastActivity,
		};
	});
}

export async function getOrganisationDetail(_actor: PlatformActor, organizationId: string) {
	const [org] = await db
		.select({
			id: organization.id,
			name: organization.name,
			slug: organization.slug,
			createdAt: organization.createdAt,
			suspendedAt: organizationSettings.suspendedAt,
			suspendedReason: organizationSettings.suspendedReason,
		})
		.from(organization)
		.leftJoin(organizationSettings, eq(organizationSettings.organizationId, organization.id))
		.where(eq(organization.id, organizationId));
	if (!org) throw notFound("Organisation");
	const [members, devices, history] = await Promise.all([
		db
			.select({
				memberId: member.id,
				userId: user.id,
				name: user.name,
				email: user.email,
				role: member.role,
				joinedAt: member.createdAt,
				lastSignIn: sql<Date | null>`(select max(${session.createdAt}) from ${session} where ${session.userId} = ${user.id})`,
			})
			.from(member)
			.innerJoin(user, eq(user.id, member.userId))
			.where(eq(member.organizationId, organizationId))
			.orderBy(asc(user.name)),
		db
			.select({
				id: device.id,
				name: device.name,
				status: device.status,
				lastSeenAt: device.lastSeenAt,
				softwareVersion: device.softwareVersion,
			})
			.from(device)
			.where(eq(device.organizationId, organizationId))
			.orderBy(asc(device.name)),
		db
			.select()
			.from(platformAuditLog)
			.where(eq(platformAuditLog.organizationId, organizationId))
			.orderBy(desc(platformAuditLog.createdAt))
			.limit(20),
	]);
	return { ...org, members, devices, history };
}

export const suspendSchema = z.object({ reason: z.string().trim().min(3, "Give a short reason.").max(300) });

export async function suspendOrganisation(actor: PlatformActor, organizationId: string, reason: string) {
	const org = await getOrganisationDetail(actor, organizationId);
	if (org.suspendedAt) return;
	await db
		.update(organizationSettings)
		.set({ suspendedAt: new Date(), suspendedReason: reason })
		.where(eq(organizationSettings.organizationId, organizationId));
	await platformAudit(actor, {
		action: "organisation.suspended",
		targetType: "organisation",
		targetId: organizationId,
		organizationId,
		metadata: { reason },
	});
}

export async function restoreOrganisation(actor: PlatformActor, organizationId: string) {
	const org = await getOrganisationDetail(actor, organizationId);
	if (!org.suspendedAt) return;
	await db
		.update(organizationSettings)
		.set({ suspendedAt: null, suspendedReason: null })
		.where(eq(organizationSettings.organizationId, organizationId));
	await platformAudit(actor, {
		action: "organisation.restored",
		targetType: "organisation",
		targetId: organizationId,
		organizationId,
	});
}

async function memberOf(organizationId: string, userId: string) {
	const [row] = await db
		.select({ email: user.email, name: user.name })
		.from(member)
		.innerJoin(user, eq(user.id, member.userId))
		.where(and(eq(member.organizationId, organizationId), eq(member.userId, userId)));
	if (!row) throw notFound("Member");
	return row;
}

/** Signs someone out on every browser and device they use. */
export async function signOutEverywhere(actor: PlatformActor, organizationId: string, userId: string) {
	await memberOf(organizationId, userId);
	if (userId === actor.userId) throw badRequest("Use your own account settings to sign yourself out.");
	const removed = await db.delete(session).where(eq(session.userId, userId)).returning({ id: session.id });
	await platformAudit(actor, {
		action: "user.signed_out_everywhere",
		targetType: "user",
		targetId: userId,
		organizationId,
		metadata: { sessions: removed.length },
	});
	return removed.length;
}

/** Emails the person a password reset link, the same as "Forgot password" would. */
export async function sendPasswordReset(actor: PlatformActor, organizationId: string, userId: string) {
	const target = await memberOf(organizationId, userId);
	await auth.api.requestPasswordReset({
		body: { email: target.email, redirectTo: `${ENV.BETTER_AUTH_URL}/reset-password` },
	});
	await platformAudit(actor, {
		action: "user.password_reset_sent",
		targetType: "user",
		targetId: userId,
		organizationId,
	});
}

export async function revokeDeviceAsAdmin(actor: PlatformActor, deviceId: string) {
	const [target] = await db.select().from(device).where(eq(device.id, deviceId));
	if (!target) throw notFound("Device");
	if (target.status === "revoked") return;
	const now = new Date();
	await db.transaction(async (tx) => {
		await tx.update(device).set({ status: "revoked", revokedAt: now }).where(eq(device.id, deviceId));
		await tx
			.update(deviceGrant)
			.set({ revokedAt: now })
			.where(and(eq(deviceGrant.deviceId, deviceId), isNull(deviceGrant.revokedAt)));
		// The organisation's own audit trail shows this too, attributed to AttendAI support.
		await tx.insert(auditLog).values({
			organizationId: target.organizationId,
			actorType: "system",
			actorId: null,
			actorName: "AttendAI support",
			action: "device.revoked",
			entityType: "device",
			entityId: deviceId,
		});
	});
	await platformAudit(actor, {
		action: "device.revoked",
		targetType: "device",
		targetId: deviceId,
		organizationId: target.organizationId,
	});
	await notifyAdmins(target.organizationId, {
		kind: "device",
		title: `${target.name} was revoked by AttendAI support`,
		body: "Unsynchronised check-ins on it are kept in quarantine until recovered.",
		href: "/app/devices",
	});
}

export async function platformHistory(_actor: PlatformActor, limit = 100) {
	return db
		.select({
			id: platformAuditLog.id,
			actorName: platformAuditLog.actorName,
			action: platformAuditLog.action,
			targetType: platformAuditLog.targetType,
			targetId: platformAuditLog.targetId,
			organizationId: platformAuditLog.organizationId,
			organizationName: organization.name,
			metadata: platformAuditLog.metadata,
			createdAt: platformAuditLog.createdAt,
		})
		.from(platformAuditLog)
		.leftJoin(organization, eq(organization.id, platformAuditLog.organizationId))
		.orderBy(desc(platformAuditLog.createdAt))
		.limit(limit);
}
