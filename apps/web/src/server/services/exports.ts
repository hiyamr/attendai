import {
	attendanceRecord,
	auditLog,
	classSession,
	device,
	group,
	sessionAttendee,
} from "@attendai/db/schema";
import { toCsv } from "@attendai/shared/csv";
import { and, asc, desc, eq, gte, inArray, lt, or, type SQL, sql } from "drizzle-orm";

import { db } from "@/services";

import { audit } from "../audit";
import { assertCan, type MemberContext } from "../context";
import { accessibleGroupIds } from "../scope";
import { attendanceCsv, historySchema } from "./attendance";
import { getSettings } from "./organisation";
import { exportStudentsCsv } from "./students";

const DAY = 86_400_000;
const AUDIT_EXPORT_LIMIT = 20_000;

export const EXPORT_KINDS = ["students", "attendance", "sessions", "audit"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

function formatter(timezone: string) {
	return new Intl.DateTimeFormat("en-GB", { timeZone: timezone, dateStyle: "short", timeStyle: "short" });
}

/** Sessions that started in the last 365 days, with expected and attended counts. */
export async function sessionsCsv(ctx: MemberContext) {
	assertCan(ctx, "sessions.read");
	const settings = await getSettings(ctx.organizationId);
	const groups = await accessibleGroupIds(ctx);
	const now = Date.now();
	const where: SQL[] = [
		eq(classSession.organizationId, ctx.organizationId),
		gte(classSession.startsAt, new Date(now - 365 * DAY)),
		lt(classSession.startsAt, new Date(now + DAY)),
	];
	if (groups) {
		const scope = or(
			groups.length ? inArray(classSession.groupId, groups) : sql`false`,
			eq(classSession.createdBy, ctx.userId),
		);
		if (scope) where.push(scope);
	}
	const count = (status: string) =>
		sql<number>`(select count(*) from ${attendanceRecord} where ${attendanceRecord.sessionId} = ${classSession.id} and ${attendanceRecord.status} = ${status})`.mapWith(
			Number,
		);
	const rows = await db
		.select({
			title: classSession.title,
			groupName: group.name,
			startsAt: classSession.startsAt,
			endsAt: classSession.endsAt,
			status: classSession.status,
			cancelReason: classSession.cancelReason,
			deviceName: device.name,
			expected:
				sql<number>`(select count(*) from ${sessionAttendee} where ${sessionAttendee.sessionId} = ${classSession.id})`.mapWith(
					Number,
				),
			present: count("present"),
			late: count("late"),
			absent: count("absent"),
			excused: count("excused"),
		})
		.from(classSession)
		.leftJoin(group, eq(group.id, classSession.groupId))
		.leftJoin(device, eq(device.id, classSession.deviceId))
		.where(and(...where))
		.orderBy(asc(classSession.startsAt));
	const fmt = formatter(settings.timezone);
	await audit(db, ctx, {
		action: "sessions.exported",
		entityType: "session",
		metadata: { rows: rows.length },
	});
	return toCsv(
		[
			"session",
			"group",
			"starts_at",
			"ends_at",
			"status",
			"cancel_reason",
			"device",
			"expected",
			"present",
			"late",
			"absent",
			"excused",
		],
		rows.map((r) => [
			r.title,
			r.groupName,
			fmt.format(r.startsAt),
			fmt.format(r.endsAt),
			r.status,
			r.cancelReason,
			r.deviceName,
			r.expected,
			r.present,
			r.late,
			r.absent,
			r.excused,
		]),
	);
}

/** Audit trail for administrators. Metadata never contains PINs, tokens or biometric data. */
export async function auditCsv(ctx: MemberContext) {
	assertCan(ctx, "audit.read");
	const settings = await getSettings(ctx.organizationId);
	const rows = await db
		.select()
		.from(auditLog)
		.where(eq(auditLog.organizationId, ctx.organizationId))
		.orderBy(desc(auditLog.createdAt))
		.limit(AUDIT_EXPORT_LIMIT);
	const fmt = formatter(settings.timezone);
	await audit(db, ctx, {
		action: "audit.exported",
		entityType: "audit_log",
		metadata: { rows: rows.length },
	});
	return toCsv(
		["time", "actor_type", "actor", "action", "entity_type", "entity_id", "details"],
		rows.map((r) => [
			fmt.format(r.createdAt),
			r.actorType,
			r.actorName,
			r.action,
			r.entityType,
			r.entityId,
			JSON.stringify(r.metadata),
		]),
	);
}

export async function exportCsv(ctx: MemberContext, kind: ExportKind, options: { includeArchived: boolean }) {
	assertCan(ctx, "data.export");
	const stamp = new Date().toISOString().slice(0, 10);
	switch (kind) {
		case "students":
			return {
				filename: `students-${stamp}.csv`,
				csv: await exportStudentsCsv(ctx, options.includeArchived),
			};
		case "attendance": {
			const settings = await getSettings(ctx.organizationId);
			return {
				filename: `attendance-${stamp}.csv`,
				csv: await attendanceCsv(ctx, historySchema.parse({}), settings.timezone),
			};
		}
		case "sessions":
			return { filename: `sessions-${stamp}.csv`, csv: await sessionsCsv(ctx) };
		case "audit":
			return { filename: `audit-${stamp}.csv`, csv: await auditCsv(ctx) };
	}
}
