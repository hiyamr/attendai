import {
	attendanceEvent,
	auditLog,
	devicePairingCode,
	deviceRecoveryCode,
	devMailbox,
	notification,
	organizationSettings,
} from "@attendai/db/schema";
import { and, eq, lt, sql } from "drizzle-orm";

import { db } from "@/services";

import { audit } from "../audit";
import { assertCan, type MemberContext } from "../context";

/**
 * Applies each organisation's retention periods. Attendance records are kept;
 * raw device events, audit entries and expired one-time codes are removed once past their period.
 */
export async function applyRetention(organizationId?: string) {
	const organisations = await db
		.select({
			id: organizationSettings.organizationId,
			eventDays: organizationSettings.eventRetentionDays,
			auditDays: organizationSettings.auditRetentionDays,
		})
		.from(organizationSettings)
		.where(organizationId ? eq(organizationSettings.organizationId, organizationId) : sql`true`);
	const summary = { events: 0, audit: 0, codes: 0, notifications: 0 };
	for (const org of organisations) {
		const events = await db
			.delete(attendanceEvent)
			.where(
				and(
					eq(attendanceEvent.organizationId, org.id),
					lt(attendanceEvent.receivedAt, new Date(Date.now() - org.eventDays * 86_400_000)),
					sql`(${attendanceEvent.outcome} not in ('pending_review','conflict') or ${attendanceEvent.reviewDecision} is not null)`,
				),
			)
			.returning({ id: attendanceEvent.id });
		const audits = await db
			.delete(auditLog)
			.where(
				and(
					eq(auditLog.organizationId, org.id),
					lt(auditLog.createdAt, new Date(Date.now() - org.auditDays * 86_400_000)),
				),
			)
			.returning({ id: auditLog.id });
		summary.events += events.length;
		summary.audit += audits.length;
	}
	const weekAgo = new Date(Date.now() - 7 * 86_400_000);
	const codes = await db
		.delete(devicePairingCode)
		.where(lt(devicePairingCode.expiresAt, weekAgo))
		.returning({ id: devicePairingCode.id });
	const recovery = await db
		.delete(deviceRecoveryCode)
		.where(lt(deviceRecoveryCode.expiresAt, weekAgo))
		.returning({ id: deviceRecoveryCode.id });
	const notes = await db
		.delete(notification)
		.where(lt(notification.createdAt, new Date(Date.now() - 90 * 86_400_000)))
		.returning({ id: notification.id });
	await db.delete(devMailbox).where(lt(devMailbox.createdAt, new Date(Date.now() - 14 * 86_400_000)));
	summary.codes = codes.length + recovery.length;
	summary.notifications = notes.length;
	return summary;
}

export async function runRetention(ctx: MemberContext) {
	assertCan(ctx, "retention.manage");
	const summary = await applyRetention(ctx.organizationId);
	await audit(db, ctx, {
		action: "retention.applied",
		entityType: "organisation",
		entityId: ctx.organizationId,
		metadata: { events: summary.events, audit: summary.audit },
	});
	return summary;
}
