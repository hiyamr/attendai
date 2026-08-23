import type { Executor } from "@attendai/db";
import { attendanceRecord, classSession, sessionAttendee } from "@attendai/db/schema";
import { type AttendanceSummary, summariseAttendance } from "@attendai/shared/attendance";
import { and, count, eq, gte, inArray, lt, type SQL, sql } from "drizzle-orm";

/** Sessions that count towards attendance statistics: started or completed, never cancelled or unheld. */
export const COUNTED_SESSION_STATUSES = ["active", "completed"] as const;

export type CountFilters = {
	organizationId: string;
	studentIds?: string[];
	groupIds?: string[];
	sessionIds?: string[];
	from?: Date;
	to?: Date;
};

function conditions(filters: CountFilters): SQL[] {
	const where: SQL[] = [
		eq(sessionAttendee.organizationId, filters.organizationId),
		inArray(classSession.status, [...COUNTED_SESSION_STATUSES]),
	];
	if (filters.studentIds) where.push(inArray(sessionAttendee.studentId, filters.studentIds));
	if (filters.groupIds) where.push(inArray(classSession.groupId, filters.groupIds));
	if (filters.sessionIds) where.push(inArray(sessionAttendee.sessionId, filters.sessionIds));
	if (filters.from) where.push(gte(classSession.startsAt, filters.from));
	if (filters.to) where.push(lt(classSession.startsAt, filters.to));
	return where;
}

const statusCounts = {
	expected: count(),
	present: sql<number>`count(*) filter (where ${attendanceRecord.status} = 'present')`.mapWith(Number),
	late: sql<number>`count(*) filter (where ${attendanceRecord.status} = 'late')`.mapWith(Number),
	absent: sql<number>`count(*) filter (where ${attendanceRecord.status} = 'absent')`.mapWith(Number),
	excused: sql<number>`count(*) filter (where ${attendanceRecord.status} = 'excused')`.mapWith(Number),
};

type Counts = { expected: number; present: number; late: number; absent: number; excused: number };

export function toSummary(row: Counts | undefined): AttendanceSummary {
	if (!row) return summariseAttendance([]);
	const notRecorded = row.expected - row.present - row.late - row.absent - row.excused;
	const records = [
		...Array(row.present).fill({ status: "present" }),
		...Array(row.late).fill({ status: "late" }),
		...Array(row.absent).fill({ status: "absent" }),
		...Array(row.excused).fill({ status: "excused" }),
		...Array(Math.max(0, notRecorded)).fill({ status: "not_recorded" }),
	];
	return summariseAttendance(records);
}

function joined(executor: Executor, select: Record<string, unknown>) {
	return executor
		.select(select as typeof statusCounts)
		.from(sessionAttendee)
		.innerJoin(classSession, eq(classSession.id, sessionAttendee.sessionId))
		.leftJoin(
			attendanceRecord,
			and(
				eq(attendanceRecord.sessionId, sessionAttendee.sessionId),
				eq(attendanceRecord.studentId, sessionAttendee.studentId),
			),
		);
}

export async function summary(executor: Executor, filters: CountFilters): Promise<AttendanceSummary> {
	const [row] = await joined(executor, statusCounts).where(and(...conditions(filters)));
	return toSummary(row);
}

export async function summaryByStudent(executor: Executor, filters: CountFilters) {
	const rows = await executor
		.select({ studentId: sessionAttendee.studentId, ...statusCounts })
		.from(sessionAttendee)
		.innerJoin(classSession, eq(classSession.id, sessionAttendee.sessionId))
		.leftJoin(
			attendanceRecord,
			and(
				eq(attendanceRecord.sessionId, sessionAttendee.sessionId),
				eq(attendanceRecord.studentId, sessionAttendee.studentId),
			),
		)
		.where(and(...conditions(filters)))
		.groupBy(sessionAttendee.studentId);
	return new Map(rows.map((row) => [row.studentId, toSummary(row)]));
}

export async function summaryByGroup(executor: Executor, filters: CountFilters) {
	const rows = await executor
		.select({ groupId: classSession.groupId, ...statusCounts })
		.from(sessionAttendee)
		.innerJoin(classSession, eq(classSession.id, sessionAttendee.sessionId))
		.leftJoin(
			attendanceRecord,
			and(
				eq(attendanceRecord.sessionId, sessionAttendee.sessionId),
				eq(attendanceRecord.studentId, sessionAttendee.studentId),
			),
		)
		.where(and(...conditions(filters)))
		.groupBy(classSession.groupId);
	return new Map(rows.map((row) => [row.groupId ?? "", toSummary(row)]));
}

export async function summaryBySession(executor: Executor, filters: CountFilters) {
	const rows = await executor
		.select({ sessionId: sessionAttendee.sessionId, ...statusCounts })
		.from(sessionAttendee)
		.innerJoin(classSession, eq(classSession.id, sessionAttendee.sessionId))
		.leftJoin(
			attendanceRecord,
			and(
				eq(attendanceRecord.sessionId, sessionAttendee.sessionId),
				eq(attendanceRecord.studentId, sessionAttendee.studentId),
			),
		)
		.where(and(...conditions(filters)))
		.groupBy(sessionAttendee.sessionId);
	return new Map(rows.map((row) => [row.sessionId, toSummary(row)]));
}

/** Daily attendance buckets in the organisation's time zone. */
export async function dailyTrend(executor: Executor, filters: CountFilters & { timezone: string }) {
	const day = sql<string>`to_char(${classSession.startsAt} at time zone ${filters.timezone}, 'YYYY-MM-DD')`;
	const rows = await executor
		.select({ day, ...statusCounts })
		.from(sessionAttendee)
		.innerJoin(classSession, eq(classSession.id, sessionAttendee.sessionId))
		.leftJoin(
			attendanceRecord,
			and(
				eq(attendanceRecord.sessionId, sessionAttendee.sessionId),
				eq(attendanceRecord.studentId, sessionAttendee.studentId),
			),
		)
		.where(and(...conditions(filters)))
		.groupBy(sql`1`)
		.orderBy(sql`1`);
	return rows.map((row) => ({ day: row.day, ...toSummary(row) }));
}

/** Weekday pattern (1 = Monday) of absences and late arrivals. */
export async function weekdayPattern(executor: Executor, filters: CountFilters & { timezone: string }) {
	const weekday =
		sql<number>`extract(isodow from ${classSession.startsAt} at time zone ${filters.timezone})`.mapWith(
			Number,
		);
	const rows = await executor
		.select({ weekday, ...statusCounts })
		.from(sessionAttendee)
		.innerJoin(classSession, eq(classSession.id, sessionAttendee.sessionId))
		.leftJoin(
			attendanceRecord,
			and(
				eq(attendanceRecord.sessionId, sessionAttendee.sessionId),
				eq(attendanceRecord.studentId, sessionAttendee.studentId),
			),
		)
		.where(and(...conditions(filters)))
		.groupBy(sql`1`)
		.orderBy(sql`1`);
	return rows.map((row) => ({ weekday: row.weekday, ...toSummary(row) }));
}
