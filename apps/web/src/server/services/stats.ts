import type { Executor } from "@attendai/db";
import { attendanceRecord, classSession, sessionAttendee } from "@attendai/db/schema";
import { type AttendanceSummary, summaryFromCounts } from "@attendai/shared/attendance";
import { and, count, eq, gte, inArray, lt, type SQL, sql } from "drizzle-orm";
import type { SelectedFields } from "drizzle-orm/pg-core";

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

/** Status counts over expected attendees of counted sessions, plus the given key columns. */
function counted<K extends SelectedFields>(executor: Executor, keys: K, filters: CountFilters) {
	return executor
		.select({ ...keys, ...statusCounts })
		.from(sessionAttendee)
		.innerJoin(classSession, eq(classSession.id, sessionAttendee.sessionId))
		.leftJoin(
			attendanceRecord,
			and(
				eq(attendanceRecord.sessionId, sessionAttendee.sessionId),
				eq(attendanceRecord.studentId, sessionAttendee.studentId),
			),
		)
		.where(and(...conditions(filters)));
}

export async function summary(executor: Executor, filters: CountFilters): Promise<AttendanceSummary> {
	const [row] = await counted(executor, {}, filters);
	return summaryFromCounts(row ?? { expected: 0, present: 0, late: 0, absent: 0, excused: 0 });
}

export async function summaryByStudent(executor: Executor, filters: CountFilters) {
	const rows = await counted(executor, { studentId: sessionAttendee.studentId }, filters).groupBy(
		sessionAttendee.studentId,
	);
	return new Map(rows.map((row) => [row.studentId, summaryFromCounts(row)]));
}

export async function summaryByGroup(executor: Executor, filters: CountFilters) {
	const rows = await counted(executor, { groupId: classSession.groupId }, filters).groupBy(
		classSession.groupId,
	);
	return new Map(rows.map((row) => [row.groupId ?? "", summaryFromCounts(row)]));
}

export async function summaryBySession(executor: Executor, filters: CountFilters) {
	const rows = await counted(executor, { sessionId: sessionAttendee.sessionId }, filters).groupBy(
		sessionAttendee.sessionId,
	);
	return new Map(rows.map((row) => [row.sessionId, summaryFromCounts(row)]));
}

/** Daily attendance buckets in the organisation's time zone. */
export async function dailyTrend(executor: Executor, filters: CountFilters & { timezone: string }) {
	const day = sql<string>`to_char(${classSession.startsAt} at time zone ${filters.timezone}, 'YYYY-MM-DD')`;
	const rows = await counted(executor, { day }, filters).groupBy(sql`1`).orderBy(sql`1`);
	return rows.map((row) => ({ day: row.day, ...summaryFromCounts(row) }));
}

/** Weekday pattern (1 = Monday) of absences and late arrivals. */
export async function weekdayPattern(executor: Executor, filters: CountFilters & { timezone: string }) {
	const weekday =
		sql<number>`extract(isodow from ${classSession.startsAt} at time zone ${filters.timezone})`.mapWith(
			Number,
		);
	const rows = await counted(executor, { weekday }, filters).groupBy(sql`1`).orderBy(sql`1`);
	return rows.map((row) => ({ weekday: row.weekday, ...summaryFromCounts(row) }));
}
