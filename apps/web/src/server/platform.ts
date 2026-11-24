import { createHmac, timingSafeEqual } from "node:crypto";

import { platformAdmin, platformAuditLog } from "@attendai/db/schema";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { ENV } from "@/env.server";
import { db } from "@/services";

import { getSession } from "./context";
import { AppError } from "./http";

/**
 * Platform administrators run the AttendAI service itself. The role is granted only from the
 * server command line (`pnpm admin grant <email>`), and every visit to the admin console needs a
 * fresh password check on top of the normal sign-in.
 */
export const ADMIN_CHECK_COOKIE = "attendai_admin_check";
export const ADMIN_CHECK_MINUTES = 30;

export type PlatformActor = { userId: string; name: string; email: string; sessionId: string };

export async function isPlatformAdmin(userId: string): Promise<boolean> {
	const [row] = await db
		.select({ userId: platformAdmin.userId })
		.from(platformAdmin)
		.where(eq(platformAdmin.userId, userId));
	return Boolean(row);
}

function signature(sessionId: string, expiresAt: number): string {
	return createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(`admin-check:${sessionId}:${expiresAt}`)
		.digest("base64url");
}

/** Value for the check cookie: bound to this sign-in session and valid for 30 minutes. */
export function issueAdminCheck(sessionId: string, now = Date.now()): { value: string; expiresAt: Date } {
	const expiresAt = now + ADMIN_CHECK_MINUTES * 60_000;
	return { value: `${expiresAt}.${signature(sessionId, expiresAt)}`, expiresAt: new Date(expiresAt) };
}

export function adminCheckValid(value: string | undefined, sessionId: string, now = Date.now()): boolean {
	if (!value) return false;
	const [expires, sig] = value.split(".");
	const expiresAt = Number(expires);
	if (!sig || !Number.isFinite(expiresAt) || expiresAt <= now) return false;
	const expected = Buffer.from(signature(sessionId, expiresAt));
	const given = Buffer.from(sig);
	return expected.length === given.length && timingSafeEqual(expected, given);
}

type AdminState =
	| { kind: "signed_out" }
	| { kind: "not_admin" }
	| { kind: "needs_check"; actor: PlatformActor }
	| { kind: "ok"; actor: PlatformActor };

export async function platformAdminState(): Promise<AdminState> {
	const session = await getSession();
	if (!session) return { kind: "signed_out" };
	if (!(await isPlatformAdmin(session.user.id))) return { kind: "not_admin" };
	const actor = {
		userId: session.user.id,
		name: session.user.name,
		email: session.user.email,
		sessionId: session.session.id,
	};
	const jar = await cookies();
	if (!adminCheckValid(jar.get(ADMIN_CHECK_COOKIE)?.value, session.session.id))
		return { kind: "needs_check", actor };
	return { kind: "ok", actor };
}

/**
 * For admin pages. The layout's check doesn't protect a page: Next renders the page alongside the
 * layout and streams its data even when the layout redirects. So every page asks here first, and
 * gets null while the password check is pending (the layout shows the check form then).
 */
export async function requirePlatformAdminPage(): Promise<PlatformActor | null> {
	const state = await platformAdminState();
	if (state.kind === "signed_out") redirect("/sign-in?next=/admin");
	if (state.kind === "not_admin") notFound();
	return state.kind === "ok" ? state.actor : null;
}

/** For admin Route Handlers. Unknown and non-admin users get a plain 404, so the console isn't advertised. */
export async function requirePlatformAdmin(options: { fresh?: boolean } = {}): Promise<PlatformActor> {
	const state = await platformAdminState();
	if (state.kind === "signed_out") throw new AppError("unauthorized", "Sign in to continue.");
	if (state.kind === "not_admin") throw new AppError("not_found", "Not found.");
	if (state.kind === "needs_check" && options.fresh !== false) {
		throw new AppError("forbidden", "Confirm your password to use the admin console.");
	}
	return state.actor;
}

export async function platformAudit(
	actor: PlatformActor,
	entry: {
		action: string;
		targetType: string;
		targetId?: string | null;
		organizationId?: string | null;
		metadata?: Record<string, unknown>;
	},
) {
	await db.insert(platformAuditLog).values({
		actorUserId: actor.userId,
		actorName: actor.name,
		action: entry.action,
		targetType: entry.targetType,
		targetId: entry.targetId ?? null,
		organizationId: entry.organizationId ?? null,
		metadata: entry.metadata ?? {},
	});
}
