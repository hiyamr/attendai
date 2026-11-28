import {
	attendanceEvent,
	attendanceRecord,
	classSession,
	device,
	group,
	groupMember,
	sessionAttendee,
	student,
} from "@attendai/db/schema";
import { type AttendanceDisplayStatus, needsAttention } from "@attendai/shared/attendance";
import { toCsv } from "@attendai/shared/csv";
import { and, count, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/services";

import { assertCan, type MemberContext } from "../context";
import { badRequest } from "../http";
import { accessibleGroupIds } from "../scope";
import { groupCount } from "./groups";
import { getSettings, type OrganisationSettings } from "./organisation";
import { upcomingAndActive } from "./sessions";
import {
	COUNTED_SESSION_STATUSES,
	dailyTrend,
	summary,
	summaryByGroup,
	summaryByStudent,
	weekdayPattern,
} from "./stats";

const DAY = 86_400_000;

async function studentsNeedingAttention(
	ctx: MemberContext,
	groups: string[] | null,
	settings: OrganisationSettings,
) {
	const since = new Date(Date.now() - 60 * DAY);
	const where = [
		eq(sessionAttendee.organizationId, ctx.organizationId),
		inArray(classSession.status, [...COUNTED_SESSION_STATUSES]),
		gte(classSession.startsAt, since),
		isNull(student.archivedAt),
	];
	if (groups) where.push(groups.length ? inArray(classSession.groupId, groups) : sql`false`);
	const rows = await db
		.select({
			studentId: student.id,
			givenName: student.givenName,
			familyName: student.familyName,
			startsAt: classSession.startsAt,
			status: attendanceRecord.status,
		})
		.from(sessionAttendee)
		.innerJoin(classSession, eq(classSession.id, sessionAttendee.sessionId))
		.innerJoin(student, eq(student.id, sessionAttendee.studentId))
		.leftJoin(
			attendanceRecord,
			and(
				eq(attendanceRecord.sessionId, sessionAttendee.sessionId),
				eq(attendanceRecord.studentId, sessionAttendee.studentId),
			),
		)
		.where(and(...where))
		.orderBy(desc(classSession.startsAt));

	const byStudent = new Map<string, { name: string; statuses: AttendanceDisplayStatus[] }>();
	for (const row of rows) {
		const entry = byStudent.get(row.studentId) ?? {
			name: `${row.givenName} ${row.familyName}`.trim(),
			statuses: [],
		};
		entry.statuses.push(row.status ?? "not_recorded");
		byStudent.set(row.studentId, entry);
	}
	const flagged = [];
	for (const [studentId, entry] of byStudent) {
		const result = needsAttention(entry.statuses, {
			minimumRate: settings.attentionMinimumRate,
			consecutiveAbsences: settings.attentionConsecutiveAbsences,
			minimumSessions: 4,
		});
		if (result.flagged) {
			const run = entry.statuses.findIndex((s) => s !== "absent" && s !== "excused");
			flagged.push({
				studentId,
				name: entry.name,
				reason: result.reason,
				rate: result.rate,
				consecutiveAbsences: run === -1 ? entry.statuses.length : run,
				sessions: entry.statuses.length,
			});
		}
	}
	return flagged.sort((a, b) => (a.rate ?? 0) - (b.rate ?? 0)).slice(0, 8);
}

export async function dashboard(ctx: MemberContext) {
	const [settings, groups] = await Promise.all([getSettings(ctx.organizationId), accessibleGroupIds(ctx)]);
	const now = Date.now();
	const scope = groups ? { groupIds: groups } : {};
	const [sessions, last30, previous30, trend, attention, devices, recent, totals, reviewCount] =
		await Promise.all([
			upcomingAndActive(ctx),
			summary(db, { organizationId: ctx.organizationId, from: new Date(now - 30 * DAY), ...scope }),
			summary(db, {
				organizationId: ctx.organizationId,
				from: new Date(now - 60 * DAY),
				to: new Date(now - 30 * DAY),
				...scope,
			}),
			dailyTrend(db, {
				organizationId: ctx.organizationId,
				from: new Date(now - 42 * DAY),
				timezone: settings.timezone,
				...scope,
			}),
			studentsNeedingAttention(ctx, groups, settings),
			db
				.select({
					id: device.id,
					name: device.name,
					status: device.status,
					lastSeenAt: device.lastSeenAt,
					lastSyncAt: device.lastSyncAt,
					pendingCount: device.pendingCount,
					quarantinedCount: device.quarantinedCount,
					cameraStatus: device.cameraStatus,
					clockTrusted: device.clockTrusted,
				})
				.from(device)
				.where(and(eq(device.organizationId, ctx.organizationId), eq(device.status, "active"))),
			db
				.select({
					recordId: attendanceRecord.id,
					studentId: student.id,
					givenName: student.givenName,
					familyName: student.familyName,
					status: attendanceRecord.status,
					method: attendanceRecord.method,
					checkedInAt: attendanceRecord.checkedInAt,
					sessionId: classSession.id,
					sessionTitle: classSession.title,
				})
				.from(attendanceRecord)
				.innerJoin(student, eq(student.id, attendanceRecord.studentId))
				.innerJoin(classSession, eq(classSession.id, attendanceRecord.sessionId))
				.where(
					and(
						eq(attendanceRecord.organizationId, ctx.organizationId),
						inArray(attendanceRecord.status, ["present", "late"]),
						gte(attendanceRecord.checkedInAt, new Date(now - 2 * DAY)),
						groups ? (groups.length ? inArray(classSession.groupId, groups) : sql`false`) : sql`true`,
					),
				)
				.orderBy(desc(attendanceRecord.checkedInAt))
				.limit(8),
			Promise.all([
				db
					.select({ value: count() })
					.from(student)
					.where(and(eq(student.organizationId, ctx.organizationId), isNull(student.archivedAt))),
				groupCount(ctx.organizationId),
			]),
			db
				.select({ value: count() })
				.from(attendanceEvent)
				.where(
					and(
						eq(attendanceEvent.organizationId, ctx.organizationId),
						inArray(attendanceEvent.outcome, ["pending_review", "conflict"]),
						isNull(attendanceEvent.reviewDecision),
					),
				),
		]);
	return {
		timezone: settings.timezone,
		onboarding: settings.onboarding,
		sessions,
		last30,
		previous30,
		trend,
		attention,
		devices: devices.map((d) => ({
			...d,
			online: d.lastSeenAt !== null && now - d.lastSeenAt.getTime() < 3 * 60_000,
		})),
		recent: recent.map((r) => ({ ...r, name: `${r.givenName} ${r.familyName.charAt(0)}.`.trim() })),
		totals: { students: totals[0][0]?.value ?? 0, groups: totals[1] },
		reviewCount: reviewCount[0]?.value ?? 0,
	};
}

export const reportSchema = z.object({
	from: z.iso.datetime({ offset: true }),
	to: z.iso.datetime({ offset: true }),
	groupId: z.string().optional(),
});

export async function report(ctx: MemberContext, query: z.infer<typeof reportSchema>) {
	assertCan(ctx, "reports.read");
	const from = new Date(query.from);
	const to = new Date(query.to);
	if (to <= from) throw badRequest("The end date must be after the start date.");
	if (to.getTime() - from.getTime() > 400 * DAY) throw badRequest("Choose a range of up to 400 days.");
	const [settings, scoped] = await Promise.all([getSettings(ctx.organizationId), accessibleGroupIds(ctx)]);
	let groupIds = scoped ?? undefined;
	if (query.groupId) {
		if (scoped && !scoped.includes(query.groupId)) groupIds = [];
		else groupIds = [query.groupId];
	}
	const filters = { organizationId: ctx.organizationId, from, to, groupIds };

	const [overall, trend, byGroup, byStudent, weekdays, sessionCounts] = await Promise.all([
		summary(db, filters),
		dailyTrend(db, { ...filters, timezone: settings.timezone }),
		summaryByGroup(db, filters),
		summaryByStudent(db, filters),
		weekdayPattern(db, { ...filters, timezone: settings.timezone }),
		db
			.select({ status: classSession.status, value: count() })
			.from(classSession)
			.where(
				and(
					eq(classSession.organizationId, ctx.organizationId),
					gte(classSession.startsAt, from),
					lt(classSession.startsAt, to),
					lt(classSession.startsAt, new Date()),
					groupIds ? (groupIds.length ? inArray(classSession.groupId, groupIds) : sql`false`) : sql`true`,
				),
			)
			.groupBy(classSession.status),
	]);

	const studentIds = [...byStudent.keys()];
	const [groupRows, studentRows] = await Promise.all([
		byGroup.size
			? db
					.select({ id: group.id, name: group.name, colour: group.colour })
					.from(group)
					.where(
						and(
							eq(group.organizationId, ctx.organizationId),
							inArray(group.id, [...byGroup.keys()].filter(Boolean)),
						),
					)
			: [],
		studentIds.length
			? db
					.select({
						id: student.id,
						code: student.code,
						givenName: student.givenName,
						familyName: student.familyName,
						archivedAt: student.archivedAt,
					})
					.from(student)
					.where(and(eq(student.organizationId, ctx.organizationId), inArray(student.id, studentIds)))
			: [],
	]);

	const counts = Object.fromEntries(sessionCounts.map((row) => [row.status, row.value]));
	return {
		timezone: settings.timezone,
		overall,
		trend,
		weekdays,
		sessions: {
			held: (counts.completed ?? 0) + (counts.active ?? 0),
			cancelled: counts.cancelled ?? 0,
			unrecorded: counts.scheduled ?? 0,
		},
		groups: groupRows
			.map((g) => ({ ...g, attendance: byGroup.get(g.id) }))
			.filter((g) => g.attendance)
			.sort((a, b) => (b.attendance?.rate ?? 0) - (a.attendance?.rate ?? 0)),
		students: studentRows
			.map((s) => ({
				...s,
				name: `${s.givenName} ${s.familyName}`.trim(),
				attendance: byStudent.get(s.id),
			}))
			.sort((a, b) => (a.attendance?.rate ?? 0) - (b.attendance?.rate ?? 0)),
	};
}

export async function reportCsv(ctx: MemberContext, query: z.infer<typeof reportSchema>) {
	const data = await report(ctx, query);
	return toCsv(
		[
			"student_code",
			"student",
			"archived",
			"expected",
			"present",
			"late",
			"absent",
			"excused",
			"not_recorded",
			"attendance_rate",
		],
		data.students.map((s) => [
			s.code,
			s.name,
			s.archivedAt ? "yes" : "no",
			s.attendance?.expected,
			s.attendance?.present,
			s.attendance?.late,
			s.attendance?.absent,
			s.attendance?.excused,
			s.attendance?.notRecorded,
			s.attendance?.rate === null || s.attendance?.rate === undefined
				? ""
				: (s.attendance.rate * 100).toFixed(1),
		]),
	);
}

export async function setupProgress(ctx: MemberContext) {
	const [students, groups, devices, sessions, memberships] = await Promise.all([
		db.select({ value: count() }).from(student).where(eq(student.organizationId, ctx.organizationId)),
		groupCount(ctx.organizationId),
		db.select({ value: count() }).from(device).where(eq(device.organizationId, ctx.organizationId)),
		db
			.select({ value: count() })
			.from(classSession)
			.where(
				and(
					eq(classSession.organizationId, ctx.organizationId),
					inArray(classSession.status, ["active", "completed"]),
				),
			),
		db
			.select({ value: count() })
			.from(groupMember)
			.where(and(eq(groupMember.organizationId, ctx.organizationId), isNull(groupMember.leftAt))),
	]);
	return {
		hasGroup: groups > 0,
		hasStudents: (students[0]?.value ?? 0) > 0 && (memberships[0]?.value ?? 0) > 0,
		hasDevice: (devices[0]?.value ?? 0) > 0,
		hasSession: (sessions[0]?.value ?? 0) > 0,
	};
}
