import {
	classSession,
	GROUP_COLOURS,
	group,
	groupMember,
	groupTutor,
	member,
	student,
	user,
} from "@attendai/db/schema";
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/services";

import { audit } from "../audit";
import { assertCan, type MemberContext } from "../context";
import { badRequest, notFound } from "../http";
import { accessibleGroupIds, assertGroupAccess } from "../scope";
import { listSchedules, refreshUpcomingAttendees } from "./sessions";
import { summary, summaryByGroup, summaryBySession, summaryByStudent } from "./stats";

export const groupInputSchema = z.object({
	name: z.string().trim().min(1, "Give the group a name.").max(80),
	description: z.string().trim().max(500).optional(),
	colour: z.enum(GROUP_COLOURS).default("moss"),
	lateThresholdMinutes: z.number().int().min(0).max(120).nullable().optional(),
	windowOpensMinutesBefore: z.number().int().min(0).max(240).nullable().optional(),
	windowClosesMinutesAfter: z.number().int().min(5).max(480).nullable().optional(),
	tutorMemberIds: z.array(z.string()).max(50).optional(),
});

/** Partial updates must not fall back to creation defaults, or omitted fields would be reset. */
export const groupUpdateSchema = groupInputSchema.extend({ colour: z.enum(GROUP_COLOURS) }).partial();

export async function listGroups(ctx: MemberContext, options: { archived?: boolean } = {}) {
	assertCan(ctx, "groups.read");
	const scoped = await accessibleGroupIds(ctx);
	const where = [
		eq(group.organizationId, ctx.organizationId),
		options.archived ? isNotNull(group.archivedAt) : isNull(group.archivedAt),
	];
	if (scoped) where.push(scoped.length ? inArray(group.id, scoped) : sql`false`);
	const rows = await db
		.select({
			id: group.id,
			name: group.name,
			description: group.description,
			colour: group.colour,
			archivedAt: group.archivedAt,
			members:
				sql<number>`(select count(*) from ${groupMember} where ${groupMember.groupId} = ${group.id} and ${groupMember.leftAt} is null)`.mapWith(
					Number,
				),
			nextSession:
				sql<Date | null>`(select min(${classSession.startsAt}) from ${classSession} where ${classSession.groupId} = ${group.id} and ${classSession.status} = 'scheduled' and ${classSession.startsAt} > now())`.mapWith(
					(value) => (value ? new Date(String(value)) : null),
				),
		})
		.from(group)
		.where(and(...where))
		.orderBy(asc(group.name));
	const stats = await summaryByGroup(db, {
		organizationId: ctx.organizationId,
		groupIds: rows.map((r) => r.id),
		from: new Date(Date.now() - 90 * 86_400_000),
	});
	const tutors = rows.length
		? await db
				.select({ groupId: groupTutor.groupId, name: user.name })
				.from(groupTutor)
				.innerJoin(member, eq(member.id, groupTutor.memberId))
				.innerJoin(user, eq(user.id, member.userId))
				.where(eq(groupTutor.organizationId, ctx.organizationId))
		: [];
	return rows.map((row) => ({
		...row,
		attendance: stats.get(row.id) ?? null,
		tutors: tutors.filter((t) => t.groupId === row.id).map((t) => t.name),
	}));
}

export async function getGroup(ctx: MemberContext, groupId: string) {
	assertCan(ctx, "groups.read");
	await assertGroupAccess(ctx, groupId);
	const [row] = await db
		.select()
		.from(group)
		.where(and(eq(group.organizationId, ctx.organizationId), eq(group.id, groupId)));
	if (!row) throw notFound("Group");
	const [members, tutors, schedules, recentSessions, overall] = await Promise.all([
		db
			.select({
				membershipId: groupMember.id,
				studentId: student.id,
				code: student.code,
				givenName: student.givenName,
				familyName: student.familyName,
				biometricConsent: student.biometricConsent,
				joinedAt: groupMember.joinedAt,
			})
			.from(groupMember)
			.innerJoin(student, eq(student.id, groupMember.studentId))
			.where(and(eq(groupMember.groupId, groupId), isNull(groupMember.leftAt), isNull(student.archivedAt)))
			.orderBy(asc(student.familyName), asc(student.givenName)),
		db
			.select({ memberId: member.id, name: user.name, email: user.email, role: member.role })
			.from(groupTutor)
			.innerJoin(member, eq(member.id, groupTutor.memberId))
			.innerJoin(user, eq(user.id, member.userId))
			.where(eq(groupTutor.groupId, groupId)),
		listSchedules(ctx.organizationId, groupId),
		db
			.select({
				id: classSession.id,
				title: classSession.title,
				startsAt: classSession.startsAt,
				endsAt: classSession.endsAt,
				status: classSession.status,
			})
			.from(classSession)
			.where(
				and(eq(classSession.groupId, groupId), sql`${classSession.startsAt} < now() + interval '14 days'`),
			)
			.orderBy(desc(classSession.startsAt))
			.limit(30),
		summary(db, { organizationId: ctx.organizationId, groupIds: [groupId] }),
	]);
	const sessionStats = await summaryBySession(db, {
		organizationId: ctx.organizationId,
		sessionIds: recentSessions.map((s) => s.id),
	});
	const memberStats = await summaryByStudent(db, {
		organizationId: ctx.organizationId,
		groupIds: [groupId],
		studentIds: members.map((s) => s.studentId),
	});
	return {
		...row,
		members: members.map((m) => ({
			...m,
			name: `${m.givenName} ${m.familyName}`.trim(),
			attendance: memberStats.get(m.studentId) ?? null,
		})),
		tutors,
		schedules,
		sessions: recentSessions.map((s) => ({ ...s, attendance: sessionStats.get(s.id) ?? null })),
		attendance: overall,
	};
}

async function validateTutors(organizationId: string, memberIds: string[]) {
	if (!memberIds.length) return [];
	const rows = await db
		.select({ id: member.id })
		.from(member)
		.where(and(eq(member.organizationId, organizationId), inArray(member.id, memberIds)));
	if (rows.length !== new Set(memberIds).size)
		throw badRequest("Some tutors are not members of this organisation.");
	return rows.map((r) => r.id);
}

export async function createGroup(ctx: MemberContext, input: z.infer<typeof groupInputSchema>) {
	assertCan(ctx, "groups.write");
	const tutors = await validateTutors(ctx.organizationId, input.tutorMemberIds ?? []);
	return db.transaction(async (tx) => {
		const [created] = await tx
			.insert(group)
			.values({
				organizationId: ctx.organizationId,
				name: input.name,
				description: input.description || null,
				colour: input.colour,
				lateThresholdMinutes: input.lateThresholdMinutes ?? null,
				windowOpensMinutesBefore: input.windowOpensMinutesBefore ?? null,
				windowClosesMinutesAfter: input.windowClosesMinutesAfter ?? null,
			})
			.returning();
		if (!created) throw new Error("Group was not created");
		if (tutors.length) {
			await tx
				.insert(groupTutor)
				.values(
					tutors.map((memberId) => ({ organizationId: ctx.organizationId, groupId: created.id, memberId })),
				);
		}
		await audit(tx, ctx, { action: "group.created", entityType: "group", entityId: created.id });
		return created;
	});
}

export async function updateGroup(
	ctx: MemberContext,
	groupId: string,
	input: Partial<z.infer<typeof groupInputSchema>>,
) {
	assertCan(ctx, "groups.write");
	await assertGroupAccess(ctx, groupId);
	const tutors = input.tutorMemberIds ? await validateTutors(ctx.organizationId, input.tutorMemberIds) : null;
	return db.transaction(async (tx) => {
		const { tutorMemberIds: _tutors, ...fields } = input;
		const [updated] = await tx
			.update(group)
			.set({
				...fields,
				...(fields.description !== undefined && { description: fields.description || null }),
			})
			.where(and(eq(group.organizationId, ctx.organizationId), eq(group.id, groupId)))
			.returning();
		if (tutors) {
			await tx.delete(groupTutor).where(eq(groupTutor.groupId, groupId));
			if (tutors.length) {
				await tx
					.insert(groupTutor)
					.values(tutors.map((memberId) => ({ organizationId: ctx.organizationId, groupId, memberId })));
			}
		}
		await audit(tx, ctx, {
			action: "group.updated",
			entityType: "group",
			entityId: groupId,
			metadata: { fields: Object.keys(input) },
		});
		return updated;
	});
}

export async function setGroupArchived(ctx: MemberContext, groupId: string, archived: boolean) {
	assertCan(ctx, "groups.write");
	await assertGroupAccess(ctx, groupId);
	await db.transaction(async (tx) => {
		await tx
			.update(group)
			.set({ archivedAt: archived ? new Date() : null })
			.where(and(eq(group.organizationId, ctx.organizationId), eq(group.id, groupId)));
		if (archived) {
			await tx
				.update(classSession)
				.set({ status: "cancelled", cancelledAt: new Date(), cancelReason: "Group archived" })
				.where(
					and(
						eq(classSession.groupId, groupId),
						eq(classSession.status, "scheduled"),
						sql`${classSession.startsAt} > now()`,
					),
				);
		}
		await audit(tx, ctx, {
			action: archived ? "group.archived" : "group.restored",
			entityType: "group",
			entityId: groupId,
		});
	});
}

export async function addGroupMembers(ctx: MemberContext, groupId: string, studentIds: string[]) {
	assertCan(ctx, "students.write");
	await assertGroupAccess(ctx, groupId);
	const valid = await db
		.select({ id: student.id })
		.from(student)
		.where(
			and(
				eq(student.organizationId, ctx.organizationId),
				inArray(student.id, studentIds),
				isNull(student.archivedAt),
			),
		);
	if (valid.length !== new Set(studentIds).size) throw badRequest("Some students could not be found.");
	const existing = await db
		.select({ studentId: groupMember.studentId })
		.from(groupMember)
		.where(
			and(
				eq(groupMember.groupId, groupId),
				isNull(groupMember.leftAt),
				inArray(groupMember.studentId, studentIds),
			),
		);
	const toAdd = valid.map((v) => v.id).filter((id) => !existing.some((e) => e.studentId === id));
	if (toAdd.length) {
		await db
			.insert(groupMember)
			.values(toAdd.map((studentId) => ({ organizationId: ctx.organizationId, groupId, studentId })));
	}
	await refreshUpcomingAttendees(ctx.organizationId, groupId);
	await audit(db, ctx, {
		action: "group.members_added",
		entityType: "group",
		entityId: groupId,
		metadata: { count: toAdd.length },
	});
	return { added: toAdd.length };
}

export async function removeGroupMember(ctx: MemberContext, groupId: string, studentId: string) {
	assertCan(ctx, "students.write");
	await assertGroupAccess(ctx, groupId);
	await db
		.update(groupMember)
		.set({ leftAt: new Date() })
		.where(
			and(
				eq(groupMember.organizationId, ctx.organizationId),
				eq(groupMember.groupId, groupId),
				eq(groupMember.studentId, studentId),
				isNull(groupMember.leftAt),
			),
		);
	await refreshUpcomingAttendees(ctx.organizationId, groupId);
	await audit(db, ctx, {
		action: "group.member_removed",
		entityType: "group",
		entityId: groupId,
		metadata: { studentId },
	});
}

export async function groupOptions(ctx: MemberContext) {
	const scoped = await accessibleGroupIds(ctx);
	const where = [eq(group.organizationId, ctx.organizationId), isNull(group.archivedAt)];
	if (scoped) where.push(scoped.length ? inArray(group.id, scoped) : sql`false`);
	return db
		.select({ id: group.id, name: group.name, colour: group.colour })
		.from(group)
		.where(and(...where))
		.orderBy(asc(group.name));
}

export async function groupCount(organizationId: string) {
	const [row] = await db
		.select({ value: count() })
		.from(group)
		.where(and(eq(group.organizationId, organizationId), isNull(group.archivedAt)));
	return row?.value ?? 0;
}
