import { member } from "@attendai/db/schema";
import {
	can,
	hasOrganisationWideAccess,
	isRole,
	type Permission,
	type Role,
} from "@attendai/shared/permissions";
import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { cache } from "react";

import { auth, db } from "@/services";

import { AppError, forbidden } from "./http";

export type MemberContext = {
	userId: string;
	userName: string;
	userEmail: string;
	sessionId: string;
	organizationId: string;
	memberId: string;
	role: Role;
};

export const getSession = cache(async () => auth.api.getSession({ headers: await headers() }));

async function resolveMember(): Promise<MemberContext | null> {
	const session = await getSession();
	if (!session) return null;
	const organizationId = session.session.activeOrganizationId;
	if (!organizationId) return null;
	const [row] = await db
		.select({ id: member.id, role: member.role })
		.from(member)
		.where(and(eq(member.organizationId, organizationId), eq(member.userId, session.user.id)))
		.limit(1);
	if (!row || !isRole(row.role)) return null;
	return {
		userId: session.user.id,
		userName: session.user.name,
		userEmail: session.user.email,
		sessionId: session.session.id,
		organizationId,
		memberId: row.id,
		role: row.role,
	};
}

export const getMemberContext = cache(resolveMember);

/** For Route Handlers that only need a signed-in user, not an active organisation. */
export async function requireUser() {
	const session = await getSession();
	if (!session) throw new AppError("unauthorized", "Sign in to continue.");
	return session.user;
}

/** For Route Handlers: throws typed API errors. */
export async function requireMember(permission?: Permission): Promise<MemberContext> {
	const session = await getSession();
	if (!session) throw new AppError("unauthorized", "Sign in to continue.");
	const context = await getMemberContext();
	if (!context) throw new AppError("no_active_organisation", "Choose or create an organisation first.");
	if (permission && !can(context.role, permission)) throw forbidden();
	return context;
}

export function assertCan(context: MemberContext, permission: Permission): void {
	if (!can(context.role, permission)) throw forbidden();
}

export function isOrganisationWide(context: MemberContext): boolean {
	return hasOrganisationWideAccess(context.role);
}
