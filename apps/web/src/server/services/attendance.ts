import type { Executor } from "@attendai/db";
import {
	attendanceCorrection,
	attendanceEvent,
	attendanceRecord,
	classSession,
	device,
	group,
	sessionAttendee,
	student,
	user,
} from "@attendai/db/schema";
import {
	ATTENDANCE_STATUSES,
	type AttendanceStatus,
	evaluateDeviceEvent,
	STATUS_LABELS,
} from "@attendai/shared/attendance";
import { toCsv } from "@attendai/shared/csv";
import { and, desc, eq, gte, ilike, inArray, isNull, lt, or, type SQL, sql } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/services";

import { audit } from "../audit";
import { assertCan, type MemberContext } from "../context";
import { badRequest, conflict, notFound } from "../http";
import { accessibleGroupIds, assertSessionAccess } from "../scope";

export const markSchema = z.object({
	studentId: z.string().min(1),
	status: z.enum(ATTENDANCE_STATUSES),
	reason: z.string().trim().max(500).optional(),
});

/**
 * Records a tutor's decision. Manual decisions are authoritative: device events arriving later
 * never change a manually overridden record.
 */
export async function markAttendance(
	ctx: MemberContext,
	sessionId: string,
	input: z.infer<typeof markSchema>,
) {
	assertCan(ctx, "attendance.correct");
	const session = await assertSessionAccess(ctx, sessionId);
	if (session.status === "cancelled")
		throw conflict("Attendance cannot be recorded for a cancelled session.");
	if (session.status === "scheduled" && session.startsAt.getTime() - Date.now() > 30 * 60_000) {
		throw conflict("Start the session before recording attendance.");
	}

	return db.transaction(async (tx) => {
		const [attendee] = await tx
			.select({ studentId: sessionAttendee.studentId })
			.from(sessionAttendee)
			.where(
				and(
					eq(sessionAttendee.organizationId, ctx.organizationId),
					eq(sessionAttendee.sessionId, sessionId),
					eq(sessionAttendee.studentId, input.studentId),
				),
			);
		if (!attendee) throw badRequest("This student is not expected at this session.");

		const [existing] = await tx
			.select()
			.from(attendanceRecord)
			.where(and(eq(attendanceRecord.sessionId, sessionId), eq(attendanceRecord.studentId, input.studentId)))
			.for("update");

		const isCorrection =
			Boolean(existing && existing.status !== input.status) || session.status === "completed";
		if (isCorrection && !input.reason) throw badRequest("Give a reason for this correction.");
		if (existing && existing.status === input.status && existing.manuallyOverridden) return existing;

		const now = new Date();
		const attended = input.status === "present" || input.status === "late";
		const values = {
			status: input.status,
			method: attended ? ("manual" as const) : null,
			checkedInAt: attended ? (existing?.checkedInAt ?? now) : null,
			source: "manual" as const,
			manuallyOverridden: true,
			updatedBy: ctx.userId,
		};
		const [record] = existing
			? await tx.update(attendanceRecord).set(values).where(eq(attendanceRecord.id, existing.id)).returning()
			: await tx
					.insert(attendanceRecord)
					.values({ organizationId: ctx.organizationId, sessionId, studentId: input.studentId, ...values })
					.returning();
		if (!record) throw new Error("Attendance was not recorded");

		if (session.status === "scheduled") {
			await tx
				.update(classSession)
				.set({ status: "active", startedAt: now })
				.where(eq(classSession.id, sessionId));
		}
		if (isCorrection || existing) {
			await tx.insert(attendanceCorrection).values({
				organizationId: ctx.organizationId,
				recordId: record.id,
				fromStatus: existing?.status ?? null,
				toStatus: input.status,
				reason: input.reason || "Recorded by tutor",
				actorUserId: ctx.userId,
			});
		}
		await audit(tx, ctx, {
			action: isCorrection ? "attendance.corrected" : "attendance.marked",
			entityType: "attendance_record",
			entityId: record.id,
			metadata: { sessionId, from: existing?.status ?? null, to: input.status },
		});
		return record;
	});
}

export async function recordHistory(ctx: MemberContext, recordId: string) {
	assertCan(ctx, "sessions.read");
	const [record] = await db
		.select()
		.from(attendanceRecord)
		.where(and(eq(attendanceRecord.organizationId, ctx.organizationId), eq(attendanceRecord.id, recordId)));
	if (!record) throw notFound("Attendance record");
	await assertSessionAccess(ctx, record.sessionId);
	const [corrections, events] = await Promise.all([
		db
			.select({
				id: attendanceCorrection.id,
				fromStatus: attendanceCorrection.fromStatus,
				toStatus: attendanceCorrection.toStatus,
				reason: attendanceCorrection.reason,
				createdAt: attendanceCorrection.createdAt,
				actor: user.name,
			})
			.from(attendanceCorrection)
			.leftJoin(user, eq(user.id, attendanceCorrection.actorUserId))
			.where(eq(attendanceCorrection.recordId, recordId))
			.orderBy(desc(attendanceCorrection.createdAt)),
		db
			.select({
				eventId: attendanceEvent.eventId,
				method: attendanceEvent.method,
				capturedAt: attendanceEvent.capturedAt,
				correctedAt: attendanceEvent.correctedAt,
				receivedAt: attendanceEvent.receivedAt,
				outcome: attendanceEvent.outcome,
				reason: attendanceEvent.reason,
				deviceName: device.name,
			})
			.from(attendanceEvent)
			.innerJoin(device, eq(device.id, attendanceEvent.deviceId))
			.where(
				and(eq(attendanceEvent.sessionId, record.sessionId), eq(attendanceEvent.studentId, record.studentId)),
			)
			.orderBy(desc(attendanceEvent.receivedAt)),
	]);
	return { record, corrections, events };
}

export const historySchema = z.object({
	q: z.string().trim().max(80).optional(),
	groupId: z.string().optional(),
	status: z.enum([...ATTENDANCE_STATUSES, "not_recorded"]).optional(),
	method: z.enum(["face", "pin", "manual"]).optional(),
	from: z.iso.datetime({ offset: true }).optional(),
	to: z.iso.datetime({ offset: true }).optional(),
	page: z.coerce.number().int().min(1).default(1),
	pageSize: z.coerce.number().int().min(10).max(200).default(50),
});

export async function attendanceHistory(ctx: MemberContext, query: z.infer<typeof historySchema>) {
	assertCan(ctx, "sessions.read");
	const groups = await accessibleGroupIds(ctx);
	const where: SQL[] = [
		eq(sessionAttendee.organizationId, ctx.organizationId),
		inArray(classSession.status, ["active", "completed"]),
	];
	if (groups) where.push(groups.length ? inArray(classSession.groupId, groups) : sql`false`);
	if (query.groupId) where.push(eq(classSession.groupId, query.groupId));
	if (query.status === "not_recorded") where.push(isNull(attendanceRecord.id));
	else if (query.status) where.push(eq(attendanceRecord.status, query.status));
	if (query.method) where.push(eq(attendanceRecord.method, query.method));
	if (query.from) where.push(gte(classSession.startsAt, new Date(query.from)));
	if (query.to) where.push(lt(classSession.startsAt, new Date(query.to)));
	if (query.q) {
		const term = `%${query.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
		const match = or(
			ilike(student.givenName, term),
			ilike(student.familyName, term),
			ilike(student.code, term),
			ilike(classSession.title, term),
		);
		if (match) where.push(match);
	}

	const base = db
		.select({
			sessionId: classSession.id,
			sessionTitle: classSession.title,
			startsAt: classSession.startsAt,
			groupName: group.name,
			studentId: student.id,
			studentName: sql<string>`${student.givenName} || ' ' || ${student.familyName}`,
			studentCode: student.code,
			recordId: attendanceRecord.id,
			status: attendanceRecord.status,
			method: attendanceRecord.method,
			checkedInAt: attendanceRecord.checkedInAt,
			manuallyOverridden: attendanceRecord.manuallyOverridden,
		})
		.from(sessionAttendee)
		.innerJoin(classSession, eq(classSession.id, sessionAttendee.sessionId))
		.innerJoin(student, eq(student.id, sessionAttendee.studentId))
		.leftJoin(group, eq(group.id, classSession.groupId))
		.leftJoin(
			attendanceRecord,
			and(
				eq(attendanceRecord.sessionId, sessionAttendee.sessionId),
				eq(attendanceRecord.studentId, sessionAttendee.studentId),
			),
		)
		.where(and(...where));

	const [countRow] = await db
		.select({ total: sql<number>`count(*)`.mapWith(Number) })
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
		.where(and(...where));

	const items = await base
		// Session and student ids make the order total, so paging never repeats or skips a row.
		.orderBy(desc(classSession.startsAt), classSession.id, student.familyName, student.id)
		.limit(query.pageSize)
		.offset((query.page - 1) * query.pageSize);
	return { items, total: countRow?.total ?? 0, page: query.page, pageSize: query.pageSize };
}

export async function attendanceCsv(
	ctx: MemberContext,
	query: z.infer<typeof historySchema>,
	timezone: string,
) {
	const rows: Awaited<ReturnType<typeof attendanceHistory>>["items"] = [];
	for (let page = 1; ; page++) {
		const chunk = await attendanceHistory(ctx, { ...query, page, pageSize: 200 });
		rows.push(...chunk.items);
		if (chunk.items.length === 0 || rows.length >= chunk.total) break;
	}
	const fmt = new Intl.DateTimeFormat("en-GB", {
		timeZone: timezone,
		dateStyle: "short",
		timeStyle: "short",
	});
	await audit(db, ctx, {
		action: "attendance.exported",
		entityType: "attendance_record",
		metadata: { rows: rows.length },
	});
	return toCsv(
		[
			"session",
			"group",
			"starts_at",
			"student_code",
			"student",
			"status",
			"method",
			"checked_in_at",
			"tutor_decision",
		],
		rows.map((r) => [
			r.sessionTitle,
			r.groupName,
			fmt.format(r.startsAt),
			r.studentCode,
			r.studentName,
			STATUS_LABELS[r.status ?? "not_recorded"],
			r.method,
			r.checkedInAt ? fmt.format(r.checkedInAt) : "",
			r.manuallyOverridden ? "yes" : "no",
		]),
	);
}

/** Applies an accepted device event inside an existing transaction, honouring manual decisions. */
export async function applyEvent(
	tx: Executor,
	event: {
		organizationId: string;
		sessionId: string;
		studentId: string;
		method: "face" | "pin" | "manual";
		capturedAt: Date;
		clockOffsetMs: number;
		receivedAt: Date;
		deviceId: string;
	},
	options: { ignoreWindow?: boolean } = {},
) {
	// "no key update" serialises concurrent check-ins for a session without conflicting with the
	// key-share lock the attendance_event foreign key check already holds, which would deadlock.
	const [session] = await tx
		.select()
		.from(classSession)
		.where(and(eq(classSession.organizationId, event.organizationId), eq(classSession.id, event.sessionId)))
		.for("no key update");
	if (!session) return { outcome: "rejected" as const, reason: "unknown_session" };
	const [studentRow] = await tx
		.select({
			archivedAt: student.archivedAt,
			biometricConsent: student.biometricConsent,
			consentUpdatedAt: student.consentUpdatedAt,
		})
		.from(student)
		.where(and(eq(student.organizationId, event.organizationId), eq(student.id, event.studentId)));
	if (!studentRow) return { outcome: "rejected" as const, reason: "unknown_student" };
	const [attendee] = await tx
		.select({ studentId: sessionAttendee.studentId })
		.from(sessionAttendee)
		.where(
			and(eq(sessionAttendee.sessionId, event.sessionId), eq(sessionAttendee.studentId, event.studentId)),
		);
	const [record] = await tx
		.select()
		.from(attendanceRecord)
		.where(
			and(eq(attendanceRecord.sessionId, event.sessionId), eq(attendanceRecord.studentId, event.studentId)),
		)
		.for("update");

	const window = options.ignoreWindow
		? { windowOpensAt: new Date(0), windowClosesAt: new Date(8.64e15) }
		: { windowOpensAt: session.windowOpensAt, windowClosesAt: session.windowClosesAt };
	const decision = evaluateDeviceEvent({
		method: event.method,
		capturedAt: event.capturedAt,
		clockOffsetMs: event.clockOffsetMs,
		receivedAt: options.ignoreWindow ? new Date(8.64e15) : event.receivedAt,
		session: {
			status: session.status,
			startsAt: session.startsAt,
			lateThresholdMinutes: session.lateThresholdMinutes,
			...window,
		},
		record: record
			? {
					status: record.status as AttendanceStatus,
					checkedInAt: record.checkedInAt,
					manuallyOverridden: record.manuallyOverridden,
				}
			: null,
		studentActive: !studentRow.archivedAt,
		isExpected: Boolean(attendee),
		biometricConsentWithdrawnAt:
			!studentRow.biometricConsent && studentRow.consentUpdatedAt ? studentRow.consentUpdatedAt : null,
	});

	if (decision.outcome === "applied" && decision.changesRecord) {
		const values = {
			status: decision.status,
			method: event.method,
			checkedInAt: decision.checkedInAt,
			source: "device" as const,
			deviceId: event.deviceId,
		};
		if (record) await tx.update(attendanceRecord).set(values).where(eq(attendanceRecord.id, record.id));
		else {
			await tx.insert(attendanceRecord).values({
				organizationId: event.organizationId,
				sessionId: event.sessionId,
				studentId: event.studentId,
				...values,
			});
		}
		if (session.status === "scheduled") {
			await tx
				.update(classSession)
				.set({ status: "active", startedAt: new Date() })
				.where(eq(classSession.id, session.id));
		}
	}
	return decision;
}

export async function reviewQueue(ctx: MemberContext) {
	assertCan(ctx, "attendance.review");
	return db
		.select({
			id: attendanceEvent.id,
			eventId: attendanceEvent.eventId,
			outcome: attendanceEvent.outcome,
			reason: attendanceEvent.reason,
			method: attendanceEvent.method,
			capturedAt: attendanceEvent.capturedAt,
			correctedAt: attendanceEvent.correctedAt,
			receivedAt: attendanceEvent.receivedAt,
			recovered: attendanceEvent.recovered,
			deviceName: device.name,
			sessionId: classSession.id,
			sessionTitle: classSession.title,
			sessionStartsAt: classSession.startsAt,
			studentId: student.id,
			studentName: sql<string>`${student.givenName} || ' ' || ${student.familyName}`,
		})
		.from(attendanceEvent)
		.innerJoin(device, eq(device.id, attendanceEvent.deviceId))
		.innerJoin(classSession, eq(classSession.id, attendanceEvent.sessionId))
		.innerJoin(student, eq(student.id, attendanceEvent.studentId))
		.where(
			and(
				eq(attendanceEvent.organizationId, ctx.organizationId),
				inArray(attendanceEvent.outcome, ["pending_review", "conflict"]),
				isNull(attendanceEvent.reviewDecision),
			),
		)
		.orderBy(desc(attendanceEvent.receivedAt))
		.limit(500);
}

export const reviewSchema = z.object({
	decision: z.enum(["accepted", "rejected"]),
	note: z.string().trim().max(500).optional(),
});

export async function resolveReview(
	ctx: MemberContext,
	eventRowId: string,
	input: z.infer<typeof reviewSchema>,
) {
	assertCan(ctx, "attendance.review");
	return db.transaction(async (tx) => {
		const [event] = await tx
			.select()
			.from(attendanceEvent)
			.where(and(eq(attendanceEvent.organizationId, ctx.organizationId), eq(attendanceEvent.id, eventRowId)))
			.for("update");
		if (!event) throw notFound("Event");
		if (event.reviewDecision) throw conflict("This event has already been reviewed.");
		if (event.outcome === "conflict" && input.decision === "accepted") {
			throw badRequest(
				"Conflicting events cannot be applied. Reject it and record attendance manually if needed.",
			);
		}
		let applied: string | null = null;
		if (input.decision === "accepted") {
			const decision = await applyEvent(
				tx,
				{
					organizationId: ctx.organizationId,
					sessionId: event.sessionId,
					studentId: event.studentId,
					method: event.method,
					capturedAt: event.capturedAt,
					clockOffsetMs: event.clockOffsetMs,
					receivedAt: event.receivedAt,
					deviceId: event.deviceId,
				},
				{ ignoreWindow: true },
			);
			applied = decision.outcome;
		}
		await tx
			.update(attendanceEvent)
			.set({
				reviewDecision: input.decision,
				reviewedBy: ctx.userId,
				reviewedAt: new Date(),
				reviewNote: input.note || null,
			})
			.where(eq(attendanceEvent.id, event.id));
		await audit(tx, ctx, {
			action: `attendance_event.${input.decision}`,
			entityType: "attendance_event",
			entityId: event.id,
			metadata: { applied },
		});
		return { applied };
	});
}
