"use server";

import { member, user } from "@attendai/db/schema";
import { ROLE_LABELS } from "@attendai/shared/permissions";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { audit } from "@/server/audit";
import { type MemberContext, requireMember } from "@/server/context";
import { notifyAdmins } from "@/server/services/notifications";
import { auth, db } from "@/services";

// Member changes go through Better Auth (which enforces role rules such as keeping an owner),
// then get an audit entry and an in-app "member changes" notification for owners and administrators.

type Result<T = null> = { ok: true; data: T } | { ok: false; error: string };

function failure(caught: unknown): { ok: false; error: string } {
	if (caught && typeof caught === "object") {
		const body = (caught as { body?: { message?: unknown } }).body;
		if (body && typeof body.message === "string" && body.message) return { ok: false, error: body.message };
		const message = (caught as { message?: unknown }).message;
		if (typeof message === "string" && message) return { ok: false, error: message };
	}
	return { ok: false, error: "Something went wrong. Please try again." };
}

const roleName = (role: string) =>
	role in ROLE_LABELS ? ROLE_LABELS[role as keyof typeof ROLE_LABELS] : role;

async function findMember(ctx: MemberContext, memberId: string) {
	const [row] = await db
		.select({ name: user.name, role: member.role })
		.from(member)
		.innerJoin(user, eq(user.id, member.userId))
		.where(and(eq(member.organizationId, ctx.organizationId), eq(member.id, memberId)));
	return row ?? null;
}

async function notify(ctx: MemberContext, title: string, body?: string) {
	await notifyAdmins(ctx.organizationId, {
		kind: "member",
		title,
		body,
		href: "/app/settings/members",
	}).catch(() => undefined);
}

const inviteSchema = z.object({
	email: z.email("Enter a valid email address.").max(254),
	role: z.enum(["tutor", "admin"]),
});

export async function inviteMemberAction(
	input: z.infer<typeof inviteSchema>,
): Promise<Result<{ id: string }>> {
	try {
		const ctx = await requireMember("members.manage");
		const parsed = inviteSchema.safeParse(input);
		if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the details." };
		const invitation = await auth.api.createInvitation({
			headers: await headers(),
			body: {
				email: parsed.data.email.toLowerCase(),
				role: parsed.data.role,
				organizationId: ctx.organizationId,
			},
		});
		const id = (invitation as { id?: string } | null)?.id;
		if (!id) return { ok: false, error: "The invitation could not be created. Try again." };
		await audit(db, ctx, {
			action: "member.invited",
			entityType: "invitation",
			entityId: id,
			metadata: { role: parsed.data.role },
		});
		await notify(
			ctx,
			`${ctx.userName} invited ${parsed.data.email} as ${roleName(parsed.data.role).toLowerCase()}`,
		);
		revalidatePath("/app/settings/members");
		return { ok: true, data: { id } };
	} catch (caught) {
		return failure(caught);
	}
}

export async function cancelInvitationAction(invitationId: string): Promise<Result> {
	try {
		const ctx = await requireMember("members.manage");
		await auth.api.cancelInvitation({ headers: await headers(), body: { invitationId } });
		await audit(db, ctx, {
			action: "member.invitation_cancelled",
			entityType: "invitation",
			entityId: invitationId,
		});
		revalidatePath("/app/settings/members");
		return { ok: true, data: null };
	} catch (caught) {
		return failure(caught);
	}
}

const roleSchema = z.object({
	memberId: z.string().min(1),
	role: z.enum(["owner", "admin", "tutor"]),
});

export async function updateMemberRoleAction(input: z.infer<typeof roleSchema>): Promise<Result> {
	try {
		const ctx = await requireMember("members.manage");
		const parsed = roleSchema.safeParse(input);
		if (!parsed.success) return { ok: false, error: "Choose a valid role." };
		if (parsed.data.role === "owner" && ctx.role !== "owner") {
			return { ok: false, error: "Only an owner can make someone else an owner." };
		}
		const target = await findMember(ctx, parsed.data.memberId);
		if (!target) return { ok: false, error: "That member could not be found." };
		if (target.role === "owner" && ctx.role !== "owner") {
			return { ok: false, error: "Only an owner can change another owner's role." };
		}
		await auth.api.updateMemberRole({
			headers: await headers(),
			body: { memberId: parsed.data.memberId, role: parsed.data.role, organizationId: ctx.organizationId },
		});
		await audit(db, ctx, {
			action: "member.role_changed",
			entityType: "member",
			entityId: parsed.data.memberId,
			metadata: { from: target.role, to: parsed.data.role },
		});
		await notify(
			ctx,
			`${target.name} is now ${roleName(parsed.data.role).toLowerCase()}`,
			`${ctx.userName} changed their role from ${roleName(target.role).toLowerCase()}.`,
		);
		revalidatePath("/app/settings/members");
		return { ok: true, data: null };
	} catch (caught) {
		return failure(caught);
	}
}

export async function removeMemberAction(memberId: string): Promise<Result> {
	try {
		const ctx = await requireMember("members.manage");
		if (memberId === ctx.memberId) return { ok: false, error: "You can't remove yourself here." };
		const target = await findMember(ctx, memberId);
		if (!target) return { ok: false, error: "That member could not be found." };
		if (target.role === "owner" && ctx.role !== "owner") {
			return { ok: false, error: "Only an owner can remove another owner." };
		}
		await auth.api.removeMember({
			headers: await headers(),
			body: { memberIdOrEmail: memberId, organizationId: ctx.organizationId },
		});
		await audit(db, ctx, { action: "member.removed", entityType: "member", entityId: memberId });
		await notify(ctx, `${target.name} was removed from the organisation`, `Removed by ${ctx.userName}.`);
		revalidatePath("/app/settings/members");
		return { ok: true, data: null };
	} catch (caught) {
		return failure(caught);
	}
}
