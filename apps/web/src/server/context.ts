import { member, organizationSettings } from "@attendai/db/schema";
import {
	can,
	hasOrganisationWideAccess,
	isRole,
	type Permission,
	type Role,
} from "@attendai/shared/permissions";
import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { forbidden as denyPage } from "next/navigation";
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
	/** Set when a platform administrator has suspended the organisation. */
	suspended: boolean;
};

export const getSession = cache(async () => auth.api.getSession({ headers: await headers() }));

async function resolveMember(): Promise<MemberContext | null> {
	const session = await getSession();
	if (!session) return null;
	const organizationId = session.session.activeOrganizationId;
	if (!organizationId) return null;
	const [row] = await db
		.select({ id: member.id, role: member.role, suspendedAt: organizationSettings.suspendedAt })
		.from(member)
		.leftJoin(organizationSettings, eq(organizationSettings.organizationId, member.organizationId))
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
		suspended: Boolean(row.suspendedAt),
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
	// React's cache() does not memoise in Route Handlers, so only look the session up again on failure.
	const context = await getMemberContext();
	if (!context) {
		if (!(await getSession())) throw new AppError("unauthorized", "Sign in to continue.");
		throw new AppError("no_active_organisation", "Choose or create an organisation first.");
	}
	if (context.suspended) {
		throw new AppError("organisation_suspended", "This organisation is suspended. Contact AttendAI support.");
	}
	if (permission && !can(context.role, permission)) throw forbidden();
	return context;
}

/**
 * For pages: the member's context, or the Access denied page if their role can't open it.
 * The layout has already handled signed-out users and members without an organisation.
 */
export async function requirePage(permission: Permission): Promise<MemberContext> {
	const context = await getMemberContext();
	if (!context || !can(context.role, permission)) denyPage();
	return context;
}

export function assertCan(context: MemberContext, permission: Permission): void {
	if (!can(context.role, permission)) throw forbidden();
}

export function isOrganisationWide(context: MemberContext): boolean {
	return hasOrganisationWideAccess(context.role);
}
