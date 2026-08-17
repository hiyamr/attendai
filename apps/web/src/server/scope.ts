import type { Executor } from "@attendai/db";
import { classSession, group, groupMember, groupTutor } from "@attendai/db/schema";
import { and, eq, isNull } from "drizzle-orm";

import { db } from "@/services";

import { isOrganisationWide, type MemberContext } from "./context";
import { forbidden, notFound } from "./http";

/** Groups a tutor is assigned to; null means organisation-wide access. */
export async function accessibleGroupIds(
	ctx: MemberContext,
	executor: Executor = db,
): Promise<string[] | null> {
	if (isOrganisationWide(ctx)) return null;
	const rows = await executor
		.select({ groupId: groupTutor.groupId })
		.from(groupTutor)
		.where(and(eq(groupTutor.organizationId, ctx.organizationId), eq(groupTutor.memberId, ctx.memberId)));
	return rows.map((row) => row.groupId);
}

export async function assertGroupAccess(
	ctx: MemberContext,
	groupId: string,
	executor: Executor = db,
): Promise<void> {
	const [row] = await executor
		.select({ id: group.id })
		.from(group)
		.where(and(eq(group.organizationId, ctx.organizationId), eq(group.id, groupId)));
	if (!row) throw notFound("Group");
	const groups = await accessibleGroupIds(ctx, executor);
	if (groups && !groups.includes(groupId)) throw forbidden("You are not assigned to this group.");
}

export async function assertSessionAccess(ctx: MemberContext, sessionId: string, executor: Executor = db) {
	const [row] = await executor
		.select()
		.from(classSession)
		.where(and(eq(classSession.organizationId, ctx.organizationId), eq(classSession.id, sessionId)));
	if (!row) throw notFound("Session");
	const groups = await accessibleGroupIds(ctx, executor);
	if (groups && (!row.groupId || !groups.includes(row.groupId)) && row.createdBy !== ctx.userId) {
		throw forbidden("You are not assigned to this session's group.");
	}
	return row;
}

export async function assertStudentAccess(ctx: MemberContext, studentId: string, executor: Executor = db) {
	const groups = await accessibleGroupIds(ctx, executor);
	if (!groups) return;
	const memberships = await executor
		.select({ groupId: groupMember.groupId })
		.from(groupMember)
		.where(
			and(
				eq(groupMember.organizationId, ctx.organizationId),
				eq(groupMember.studentId, studentId),
				isNull(groupMember.leftAt),
			),
		);
	if (!memberships.some((m) => groups.includes(m.groupId))) {
		throw forbidden("This student is not in one of your groups.");
	}
}
