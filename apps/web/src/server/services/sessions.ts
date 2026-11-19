import type { Executor } from "@attendai/db";
import {
	attendanceRecord,
	classSession,
	device,
	group,
	groupMember,
	schedule,
	sessionAttendee,
	student,
	user,
} from "@attendai/db/schema";
import { lateAfter } from "@attendai/shared/attendance";
import { expandWeeklyRule, isValidTimeZone, zonedInstant } from "@attendai/shared/recurrence";
import { and, asc, eq, gte, inArray, isNull, lt, notInArray, or, type SQL, sql } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/services";

import { audit } from "../audit";
import { assertCan, type MemberContext } from "../context";
import { badRequest, conflict, notFound } from "../http";
import { accessibleGroupIds, assertGroupAccess, assertSessionAccess } from "../scope";
import { getSettings } from "./organisation";

const HORIZON_DAYS = 56;
const DAY = 86_400_000;

type GroupPolicy = {
	lateThresholdMinutes: number;
	windowOpensMinutesBefore: number;
	windowClosesMinutesAfter: number;
};

async function groupPolicy(
	organizationId: string,
	groupId: string | null,
	executor: Executor = db,
): Promise<GroupPolicy> {
	const settings = await getSettings(organizationId, executor);
	const base = {
		lateThresholdMinutes: settings.lateThresholdMinutes,
		windowOpensMinutesBefore: settings.windowOpensMinutesBefore,
		windowClosesMinutesAfter: settings.windowClosesMinutesAfter,
	};
	if (!groupId) return base;
	const [row] = await executor
		.select({
			late: group.lateThresholdMinutes,
			opens: group.windowOpensMinutesBefore,
			closes: group.windowClosesMinutesAfter,
		})
		.from(group)
		.where(and(eq(group.organizationId, organizationId), eq(group.id, groupId)));
	return {
		lateThresholdMinutes: row?.late ?? base.lateThresholdMinutes,
		windowOpensMinutesBefore: row?.opens ?? base.windowOpensMinutesBefore,
		windowClosesMinutesAfter: row?.closes ?? base.windowClosesMinutesAfter,
	};
}

function windowFor(startsAt: Date, endsAt: Date, policy: GroupPolicy) {
	return {
		windowOpensAt: new Date(startsAt.getTime() - policy.windowOpensMinutesBefore * 60_000),
		windowClosesAt: new Date(
			Math.min(startsAt.getTime() + policy.windowClosesMinutesAfter * 60_000, endsAt.getTime() + 15 * 60_000),
		),
	};
}

async function activeGroupStudents(executor: Executor, organizationId: string, groupId: string) {
	const rows = await executor
		.select({ studentId: groupMember.studentId })
		.from(groupMember)
		.innerJoin(student, eq(student.id, groupMember.studentId))
		.where(
			and(
				eq(groupMember.organizationId, organizationId),
				eq(groupMember.groupId, groupId),
				isNull(groupMember.leftAt),
				isNull(student.archivedAt),
			),
		);
	return rows.map((r) => r.studentId);
}

/**
 * Adds the group's current students to these sessions in one statement, so the number of query
 * parameters doesn't grow with sessions times students (Postgres allows 65,535).
 */
async function addGroupAttendees(
	executor: Executor,
	organizationId: string,
	groupId: string,
	sessionIds: string[],
) {
	if (sessionIds.length === 0) return;
	await executor
		.insert(sessionAttendee)
		.select((qb) =>
			qb
				.select({
					organizationId: classSession.organizationId,
					sessionId: classSession.id,
					studentId: groupMember.studentId,
					source: sql<"group">`'group'`.as("source"),
					addedAt: sql<Date>`now()`.as("added_at"),
				})
				.from(classSession)
				.innerJoin(
					groupMember,
					and(
						eq(groupMember.organizationId, organizationId),
						eq(groupMember.groupId, groupId),
						isNull(groupMember.leftAt),
					),
				)
				.innerJoin(student, and(eq(student.id, groupMember.studentId), isNull(student.archivedAt)))
				.where(and(eq(classSession.organizationId, organizationId), inArray(classSession.id, sessionIds))),
		)
		.onConflictDoNothing();
}

/**
 * Re-syncs expected attendees for a group's sessions that have not started yet,
 * so membership changes apply to the future without rewriting history.
 */
export async function refreshUpcomingAttendees(
	organizationId: string,
	groupId: string,
	executor: Executor = db,
) {
	const sessions = await executor
		.select({ id: classSession.id })
		.from(classSession)
		.where(
			and(
				eq(classSession.organizationId, organizationId),
				eq(classSession.groupId, groupId),
				eq(classSession.status, "scheduled"),
				gte(classSession.windowClosesAt, new Date()),
			),
		);
	if (sessions.length === 0) return;
	const students = await activeGroupStudents(executor, organizationId, groupId);
	const sessionIds = sessions.map((s) => s.id);
	await executor
		.delete(sessionAttendee)
		.where(
			and(
				eq(sessionAttendee.organizationId, organizationId),
				inArray(sessionAttendee.sessionId, sessionIds),
				eq(sessionAttendee.source, "group"),
				students.length ? notInArray(sessionAttendee.studentId, students) : sql`true`,
			),
		);
	await addGroupAttendees(executor, organizationId, groupId, sessionIds);
}

export async function materialiseSchedule(
	scheduleId: string,
	organizationId: string,
	executor: Executor = db,
) {
	const [rule] = await executor
		.select()
		.from(schedule)
		.where(and(eq(schedule.organizationId, organizationId), eq(schedule.id, scheduleId)));
	if (!rule?.active) return 0;
	const [owner] = await executor
		.select({ name: group.name })
		.from(group)
		.where(and(eq(group.organizationId, organizationId), eq(group.id, rule.groupId)));
	const policy = await groupPolicy(organizationId, rule.groupId, executor);
	const lateThreshold = rule.lateThresholdMinutes ?? policy.lateThresholdMinutes;
	const now = new Date();
	const from =
		rule.materialisedUntil && rule.materialisedUntil > now
			? rule.materialisedUntil
			: new Date(now.getTime() - DAY);
	const to = new Date(now.getTime() + HORIZON_DAYS * DAY);
	if (from >= to) return 0;

	const occurrences = expandWeeklyRule(
		{
			weekdays: rule.weekdays,
			startTime: rule.startTime,
			durationMinutes: rule.durationMinutes,
			timezone: rule.timezone,
			startDate: rule.startDate,
			endDate: rule.endDate,
		},
		from,
		to,
	);
	let created = 0;
	if (occurrences.length) {
		const inserted = await executor
			.insert(classSession)
			.values(
				occurrences.map((o) => ({
					organizationId,
					groupId: rule.groupId,
					scheduleId: rule.id,
					occurrenceDate: o.occurrenceDate,
					title: rule.title || owner?.name || "Session",
					startsAt: o.startsAt,
					endsAt: o.endsAt,
					lateThresholdMinutes: lateThreshold,
					deviceId: rule.deviceId,
					...windowFor(o.startsAt, o.endsAt, policy),
				})),
			)
			.onConflictDoNothing({ target: [classSession.scheduleId, classSession.occurrenceDate] })
			.returning({ id: classSession.id });
		created = inserted.length;
		await addGroupAttendees(
			executor,
			organizationId,
			rule.groupId,
			inserted.map((s) => s.id),
		);
	}
	await executor.update(schedule).set({ materialisedUntil: to }).where(eq(schedule.id, rule.id));
	return created;
}

/** Cheap, idempotent top-up of the rolling horizon; called before reading sessions. */
export async function ensureMaterialised(organizationId: string) {
	const threshold = new Date(Date.now() + (HORIZON_DAYS - 7) * DAY);
	const due = await db
		.select({ id: schedule.id })
		.from(schedule)
		// Archived groups keep their timetables for a restore, but get no new sessions.
		.innerJoin(group, and(eq(group.id, schedule.groupId), isNull(group.archivedAt)))
		.where(
			and(
				eq(schedule.organizationId, organizationId),
				eq(schedule.active, true),
				or(isNull(schedule.materialisedUntil), lt(schedule.materialisedUntil, threshold)),
			),
		);
	// One transaction per timetable: sessions are never left without their expected students.
	for (const rule of due) await db.transaction((tx) => materialiseSchedule(rule.id, organizationId, tx));
}

/**
 * Completes sessions whose attendance window has closed after they were started (manually or by a check-in).
 * Unrecorded expected attendees become absent. Sessions never started stay "scheduled" and are not counted.
 */
export async function finaliseDueSessions(organizationId: string) {
	const due = await db
		.select({ id: classSession.id })
		.from(classSession)
		.where(
			and(
				eq(classSession.organizationId, organizationId),
				eq(classSession.status, "active"),
				lt(classSession.endsAt, new Date(Date.now() - 15 * 60_000)),
				lt(classSession.windowClosesAt, new Date()),
			),
		);
	for (const session of due) await completeSession(organizationId, session.id, null);
}

async function completeSession(organizationId: string, sessionId: string, actor: MemberContext | null) {
	await db.transaction(async (tx) => {
		const [locked] = await tx
			.select({ status: classSession.status })
			.from(classSession)
			.where(and(eq(classSession.organizationId, organizationId), eq(classSession.id, sessionId)))
			.for("update");
		if (locked?.status !== "active") return;
		const missing = await tx
			.select({ studentId: sessionAttendee.studentId })
			.from(sessionAttendee)
			.leftJoin(
				attendanceRecord,
				and(
					eq(attendanceRecord.sessionId, sessionAttendee.sessionId),
					eq(attendanceRecord.studentId, sessionAttendee.studentId),
				),
			)
			.where(and(eq(sessionAttendee.sessionId, sessionId), isNull(attendanceRecord.id)));
		if (missing.length) {
			await tx
				.insert(attendanceRecord)
				.values(
					missing.map((m) => ({
						organizationId,
						sessionId,
						studentId: m.studentId,
						status: "absent" as const,
						source: "system" as const,
					})),
				)
				.onConflictDoNothing();
		}
		await tx
			.update(classSession)
			.set({ status: "completed", endedAt: new Date() })
			.where(eq(classSession.id, sessionId));
		if (actor) {
			await audit(tx, actor, {
				action: "session.ended",
				entityType: "session",
				entityId: sessionId,
				metadata: { markedAbsent: missing.length },
			});
		}
	});
}

export const sessionListSchema = z.object({
	from: z.iso.datetime({ offset: true }),
	to: z.iso.datetime({ offset: true }),
	groupId: z.string().optional(),
	status: z.enum(["scheduled", "active", "completed", "cancelled"]).optional(),
});

export async function listSessions(ctx: MemberContext, query: z.infer<typeof sessionListSchema>) {
	assertCan(ctx, "sessions.read");
	await ensureMaterialised(ctx.organizationId);
	await finaliseDueSessions(ctx.organizationId);
	const groups = await accessibleGroupIds(ctx);
	const from = new Date(query.from);
	const to = new Date(query.to);
	if (to.getTime() - from.getTime() > 120 * DAY) throw badRequest("Choose a range of up to 120 days.");
	const where: SQL[] = [
		eq(classSession.organizationId, ctx.organizationId),
		gte(classSession.startsAt, from),
		lt(classSession.startsAt, to),
	];
	if (query.groupId) where.push(eq(classSession.groupId, query.groupId));
	if (query.status) where.push(eq(classSession.status, query.status));
	if (groups) {
		const scope = or(
			groups.length ? inArray(classSession.groupId, groups) : sql`false`,
			eq(classSession.createdBy, ctx.userId),
		);
		if (scope) where.push(scope);
	}

	const rows = await db
		.select({
			id: classSession.id,
			title: classSession.title,
			startsAt: classSession.startsAt,
			endsAt: classSession.endsAt,
			status: classSession.status,
			groupId: classSession.groupId,
			groupName: group.name,
			groupColour: group.colour,
			scheduleId: classSession.scheduleId,
			deviceName: device.name,
			expected:
				sql<number>`(select count(*) from ${sessionAttendee} where ${sessionAttendee.sessionId} = ${classSession.id})`.mapWith(
					Number,
				),
			attended:
				sql<number>`(select count(*) from ${attendanceRecord} where ${attendanceRecord.sessionId} = ${classSession.id} and ${attendanceRecord.status} in ('present','late'))`.mapWith(
					Number,
				),
		})
		.from(classSession)
		.leftJoin(group, eq(group.id, classSession.groupId))
		.leftJoin(device, eq(device.id, classSession.deviceId))
		.where(and(...where))
		.orderBy(asc(classSession.startsAt))
		.limit(1000);
	return rows;
}

export async function getSessionDetail(ctx: MemberContext, sessionId: string) {
	assertCan(ctx, "sessions.read");
	await finaliseDueSessions(ctx.organizationId);
	const session = await assertSessionAccess(ctx, sessionId);
	const [groupRow] = session.groupId
		? await db
				.select({ id: group.id, name: group.name, colour: group.colour })
				.from(group)
				.where(eq(group.id, session.groupId))
		: [];
	const [deviceRow] = session.deviceId
		? await db
				.select({ id: device.id, name: device.name })
				.from(device)
				.where(eq(device.id, session.deviceId))
		: [];
	const attendees = await db
		.select({
			studentId: student.id,
			code: student.code,
			givenName: student.givenName,
			familyName: student.familyName,
			archivedAt: student.archivedAt,
			biometricConsent: student.biometricConsent,
			source: sessionAttendee.source,
			recordId: attendanceRecord.id,
			status: attendanceRecord.status,
			method: attendanceRecord.method,
			checkedInAt: attendanceRecord.checkedInAt,
			manuallyOverridden: attendanceRecord.manuallyOverridden,
			updatedByName: user.name,
		})
		.from(sessionAttendee)
		.innerJoin(student, eq(student.id, sessionAttendee.studentId))
		.leftJoin(
			attendanceRecord,
			and(
				eq(attendanceRecord.sessionId, sessionAttendee.sessionId),
				eq(attendanceRecord.studentId, sessionAttendee.studentId),
			),
		)
		.leftJoin(user, eq(user.id, attendanceRecord.updatedBy))
		.where(
			and(eq(sessionAttendee.organizationId, ctx.organizationId), eq(sessionAttendee.sessionId, sessionId)),
		)
		.orderBy(asc(student.familyName), asc(student.givenName));

	return {
		...session,
		lateAfter: lateAfter(session.startsAt, session.lateThresholdMinutes),
		group: groupRow ?? null,
		device: deviceRow ?? null,
		attendees: attendees.map((a) => ({ ...a, name: `${a.givenName} ${a.familyName}`.trim() })),
	};
}

export const oneTimeSessionSchema = z.object({
	title: z.string().trim().min(1, "Give the session a title.").max(120),
	groupId: z.string().nullable(),
	date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date."),
	startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a start time."),
	durationMinutes: z
		.number()
		.int()
		.min(10)
		.max(12 * 60),
	lateThresholdMinutes: z.number().int().min(0).max(120).nullable().optional(),
	deviceId: z.string().nullable().optional(),
	notes: z.string().trim().max(2000).optional(),
	studentIds: z.array(z.string()).max(500).optional(),
});

export async function createOneTimeSession(ctx: MemberContext, input: z.infer<typeof oneTimeSessionSchema>) {
	assertCan(ctx, "sessions.write");
	if (input.groupId) await assertGroupAccess(ctx, input.groupId);
	else if (await accessibleGroupIds(ctx)) throw badRequest("Choose one of your groups for this session.");
	const settings = await getSettings(ctx.organizationId);
	const startsAt = zonedInstant(input.date, input.startTime, settings.timezone);
	const endsAt = new Date(startsAt.getTime() + input.durationMinutes * 60_000);
	const policy = await groupPolicy(ctx.organizationId, input.groupId);
	if (input.deviceId) await assertDevice(ctx.organizationId, input.deviceId);

	return db.transaction(async (tx) => {
		const [created] = await tx
			.insert(classSession)
			.values({
				organizationId: ctx.organizationId,
				groupId: input.groupId,
				title: input.title,
				startsAt,
				endsAt,
				lateThresholdMinutes: input.lateThresholdMinutes ?? policy.lateThresholdMinutes,
				deviceId: input.deviceId ?? null,
				notes: input.notes || null,
				createdBy: ctx.userId,
				...windowFor(startsAt, endsAt, policy),
			})
			.returning();
		if (!created) throw new Error("Session was not created");
		const groupStudents = input.groupId
			? await activeGroupStudents(tx, ctx.organizationId, input.groupId)
			: [];
		const extra = await validStudents(tx, ctx.organizationId, input.studentIds ?? []);
		const attendees = [
			...groupStudents.map((studentId) => ({ studentId, source: "group" as const })),
			...extra
				.filter((id) => !groupStudents.includes(id))
				.map((studentId) => ({ studentId, source: "manual" as const })),
		];
		if (attendees.length) {
			await tx
				.insert(sessionAttendee)
				.values(attendees.map((a) => ({ organizationId: ctx.organizationId, sessionId: created.id, ...a })));
		}
		await audit(tx, ctx, { action: "session.created", entityType: "session", entityId: created.id });
		return created;
	});
}

async function validStudents(executor: Executor, organizationId: string, ids: string[]) {
	if (!ids.length) return [];
	const rows = await executor
		.select({ id: student.id })
		.from(student)
		.where(
			and(eq(student.organizationId, organizationId), inArray(student.id, ids), isNull(student.archivedAt)),
		);
	if (rows.length !== new Set(ids).size) throw badRequest("Some students could not be found.");
	return rows.map((r) => r.id);
}

async function assertDevice(organizationId: string, deviceId: string) {
	const [row] = await db
		.select({ id: device.id })
		.from(device)
		.where(
			and(eq(device.organizationId, organizationId), eq(device.id, deviceId), eq(device.status, "active")),
		);
	if (!row) throw badRequest("Choose an active device from this organisation.");
}

export const scheduleSchema = z.object({
	groupId: z.string().min(1, "Choose a group."),
	title: z.string().trim().max(120).optional(),
	weekdays: z.array(z.number().int().min(1).max(7)).min(1, "Choose at least one day.").max(7),
	startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a start time."),
	durationMinutes: z
		.number()
		.int()
		.min(10)
		.max(12 * 60),
	startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
	endDate: z
		.string()
		.regex(/^\d{4}-\d{2}-\d{2}$/)
		.nullable(),
	deviceId: z.string().nullable().optional(),
	lateThresholdMinutes: z.number().int().min(0).max(120).nullable().optional(),
	timezone: z.string().refine(isValidTimeZone).optional(),
});

export async function createSchedule(ctx: MemberContext, input: z.infer<typeof scheduleSchema>) {
	assertCan(ctx, "sessions.write");
	await assertGroupAccess(ctx, input.groupId);
	if (input.endDate && input.endDate < input.startDate)
		throw badRequest("The end date must be after the start date.");
	if (input.deviceId) await assertDevice(ctx.organizationId, input.deviceId);
	const settings = await getSettings(ctx.organizationId);
	const [created] = await db
		.insert(schedule)
		.values({
			organizationId: ctx.organizationId,
			groupId: input.groupId,
			title: input.title || null,
			weekdays: [...new Set(input.weekdays)].sort(),
			startTime: input.startTime,
			durationMinutes: input.durationMinutes,
			timezone: input.timezone ?? settings.timezone,
			startDate: input.startDate,
			endDate: input.endDate,
			deviceId: input.deviceId ?? null,
			lateThresholdMinutes: input.lateThresholdMinutes ?? null,
		})
		.returning();
	if (!created) throw new Error("Schedule was not created");
	const sessions = await materialiseSchedule(created.id, ctx.organizationId);
	await audit(db, ctx, {
		action: "schedule.created",
		entityType: "schedule",
		entityId: created.id,
		metadata: { sessions },
	});
	return { ...created, sessionsCreated: sessions };
}

/** Ending a schedule removes its future unstarted sessions but keeps everything already held. */
export async function endSchedule(ctx: MemberContext, scheduleId: string) {
	assertCan(ctx, "sessions.write");
	const [rule] = await db
		.select()
		.from(schedule)
		.where(and(eq(schedule.organizationId, ctx.organizationId), eq(schedule.id, scheduleId)));
	if (!rule) throw notFound("Schedule");
	await assertGroupAccess(ctx, rule.groupId);
	await db.transaction(async (tx) => {
		await tx.update(schedule).set({ active: false }).where(eq(schedule.id, scheduleId));
		await tx
			.delete(classSession)
			.where(
				and(
					eq(classSession.organizationId, ctx.organizationId),
					eq(classSession.scheduleId, scheduleId),
					eq(classSession.status, "scheduled"),
					gte(classSession.startsAt, new Date()),
				),
			);
		await audit(tx, ctx, { action: "schedule.ended", entityType: "schedule", entityId: scheduleId });
	});
}

export async function listSchedules(organizationId: string, groupId: string) {
	return db
		.select({
			id: schedule.id,
			title: schedule.title,
			weekdays: schedule.weekdays,
			startTime: schedule.startTime,
			durationMinutes: schedule.durationMinutes,
			timezone: schedule.timezone,
			startDate: schedule.startDate,
			endDate: schedule.endDate,
			active: schedule.active,
			deviceName: device.name,
		})
		.from(schedule)
		.leftJoin(device, eq(device.id, schedule.deviceId))
		.where(and(eq(schedule.organizationId, organizationId), eq(schedule.groupId, groupId)))
		.orderBy(asc(schedule.createdAt));
}

export async function startSession(ctx: MemberContext, sessionId: string) {
	assertCan(ctx, "sessions.run");
	const session = await assertSessionAccess(ctx, sessionId);
	if (session.status === "active") return session;
	if (session.status !== "scheduled") throw conflict("Only scheduled sessions can be started.");
	if (session.startsAt.getTime() - Date.now() > 12 * 3600_000)
		throw badRequest("This session is more than 12 hours away.");
	return db.transaction(async (tx) => {
		if (session.groupId) await refreshUpcomingAttendees(ctx.organizationId, session.groupId, tx);
		const now = new Date();
		const [updated] = await tx
			.update(classSession)
			.set({
				status: "active",
				startedAt: now,
				windowOpensAt: now < session.windowOpensAt ? now : session.windowOpensAt,
				windowClosesAt:
					session.windowClosesAt < new Date(now.getTime() + 15 * 60_000)
						? new Date(now.getTime() + 15 * 60_000)
						: session.windowClosesAt,
			})
			.where(eq(classSession.id, sessionId))
			.returning();
		await audit(tx, ctx, { action: "session.started", entityType: "session", entityId: sessionId });
		return updated;
	});
}

export async function endSession(ctx: MemberContext, sessionId: string) {
	assertCan(ctx, "sessions.run");
	const session = await assertSessionAccess(ctx, sessionId);
	if (session.status !== "active") throw conflict("Only active sessions can be ended.");
	await completeSession(ctx.organizationId, sessionId, ctx);
}

export async function cancelSession(ctx: MemberContext, sessionId: string, reason: string) {
	assertCan(ctx, "sessions.write");
	const session = await assertSessionAccess(ctx, sessionId);
	if (session.status === "completed") throw conflict("Completed sessions cannot be cancelled.");
	if (session.status === "cancelled") return;
	await db.transaction(async (tx) => {
		await tx
			.update(classSession)
			.set({ status: "cancelled", cancelledAt: new Date(), cancelReason: reason || null })
			.where(eq(classSession.id, sessionId));
		await audit(tx, ctx, { action: "session.cancelled", entityType: "session", entityId: sessionId });
	});
}

export const sessionUpdateSchema = z.object({
	title: z.string().trim().min(1).max(120).optional(),
	date: z
		.string()
		.regex(/^\d{4}-\d{2}-\d{2}$/)
		.optional(),
	startTime: z
		.string()
		.regex(/^([01]\d|2[0-3]):[0-5]\d$/)
		.optional(),
	durationMinutes: z.number().int().min(10).max(720).optional(),
	lateThresholdMinutes: z.number().int().min(0).max(120).optional(),
	deviceId: z.string().nullable().optional(),
	notes: z.string().trim().max(2000).nullable().optional(),
});

export async function updateSession(
	ctx: MemberContext,
	sessionId: string,
	input: z.infer<typeof sessionUpdateSchema>,
) {
	assertCan(ctx, "sessions.write");
	const session = await assertSessionAccess(ctx, sessionId);
	if (session.status === "cancelled" || session.status === "completed") {
		throw conflict("Finished sessions cannot be rescheduled.");
	}
	if (input.deviceId) await assertDevice(ctx.organizationId, input.deviceId);
	const settings = await getSettings(ctx.organizationId);
	let startsAt = session.startsAt;
	let endsAt = session.endsAt;
	if (input.date || input.startTime || input.durationMinutes) {
		if (session.status !== "scheduled")
			throw conflict("A session's time cannot change after it has started.");
		const formatter = new Intl.DateTimeFormat("en-CA", {
			timeZone: settings.timezone,
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			hourCycle: "h23",
		});
		const parts = Object.fromEntries(formatter.formatToParts(session.startsAt).map((p) => [p.type, p.value]));
		const date = input.date ?? `${parts.year}-${parts.month}-${parts.day}`;
		const time = input.startTime ?? `${parts.hour}:${parts.minute}`;
		const duration =
			input.durationMinutes ?? Math.round((session.endsAt.getTime() - session.startsAt.getTime()) / 60_000);
		startsAt = zonedInstant(date, time, settings.timezone);
		endsAt = new Date(startsAt.getTime() + duration * 60_000);
	}
	const policy = await groupPolicy(ctx.organizationId, session.groupId);
	const [updated] = await db
		.update(classSession)
		.set({
			...(input.title && { title: input.title }),
			...(input.lateThresholdMinutes !== undefined && { lateThresholdMinutes: input.lateThresholdMinutes }),
			...(input.deviceId !== undefined && { deviceId: input.deviceId }),
			...(input.notes !== undefined && { notes: input.notes }),
			startsAt,
			endsAt,
			...(session.status === "scheduled" ? windowFor(startsAt, endsAt, policy) : {}),
		})
		.where(eq(classSession.id, sessionId))
		.returning();
	await audit(db, ctx, {
		action: "session.updated",
		entityType: "session",
		entityId: sessionId,
		metadata: { fields: Object.keys(input) },
	});
	return updated;
}

export async function addAttendees(ctx: MemberContext, sessionId: string, studentIds: string[]) {
	assertCan(ctx, "sessions.write");
	const session = await assertSessionAccess(ctx, sessionId);
	if (session.status === "cancelled") throw conflict("This session was cancelled.");
	const ids = await validStudents(db, ctx.organizationId, studentIds);
	if (ids.length) {
		await db
			.insert(sessionAttendee)
			.values(
				ids.map((studentId) => ({
					organizationId: ctx.organizationId,
					sessionId,
					studentId,
					source: "manual" as const,
				})),
			)
			.onConflictDoNothing();
	}
	await audit(db, ctx, {
		action: "session.attendees_added",
		entityType: "session",
		entityId: sessionId,
		metadata: { count: ids.length },
	});
}

export async function removeAttendee(ctx: MemberContext, sessionId: string, studentId: string) {
	assertCan(ctx, "sessions.write");
	const session = await assertSessionAccess(ctx, sessionId);
	if (session.status === "completed")
		throw conflict("Completed sessions keep their attendee list. Record the student as excused instead.");
	await db.transaction(async (tx) => {
		await tx
			.delete(attendanceRecord)
			.where(and(eq(attendanceRecord.sessionId, sessionId), eq(attendanceRecord.studentId, studentId)));
		await tx
			.delete(sessionAttendee)
			.where(
				and(
					eq(sessionAttendee.organizationId, ctx.organizationId),
					eq(sessionAttendee.sessionId, sessionId),
					eq(sessionAttendee.studentId, studentId),
				),
			);
		await audit(tx, ctx, {
			action: "session.attendee_removed",
			entityType: "session",
			entityId: sessionId,
			metadata: { studentId },
		});
	});
}

export async function upcomingAndActive(ctx: MemberContext, limit = 6) {
	await ensureMaterialised(ctx.organizationId);
	await finaliseDueSessions(ctx.organizationId);
	const now = new Date();
	const rows = await listSessions(ctx, {
		from: new Date(now.getTime() - 12 * 3600_000).toISOString(),
		to: new Date(now.getTime() + 7 * DAY).toISOString(),
	});
	const active = rows.filter((r) => r.status === "active");
	const upcoming = rows.filter((r) => r.status === "scheduled" && r.endsAt > now).slice(0, limit);
	return { active, upcoming };
}
