import type { Database } from "@attendai/db";
import * as schema from "@attendai/db/schema/auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { organization } from "better-auth/plugins/organization";

import { ac, roles } from "./permissions";

export type AuthConfig = {
	BETTER_AUTH_URL: string;
	BETTER_AUTH_SECRET: string;
};

export type AuthEmail = {
	to: string;
	subject: string;
	text: string;
	html: string;
	category:
		| "password_reset"
		| "invitation"
		| "email_verification"
		| "consent_request"
		| "notification"
		| "test";
	/** Sent on behalf of this organisation, through its own mail server when it has one. */
	organizationId?: string;
};

export type AuthDependencies = {
	sendEmail: (email: AuthEmail) => Promise<void>;
	onOrganizationCreated?: (organizationId: string, userId: string) => Promise<void>;
	resolveActiveOrganization?: (userId: string) => Promise<string | null>;
	appName?: string;
	/** The organisation's name and colours, so invitation emails carry its branding. */
	organizationBrand?: (organizationId: string) => Promise<EmailBrand | null>;
};

export type EmailBrand = { name: string; band: string; bandText: string; button: string };

const SEVEN_DAYS = 60 * 60 * 24 * 7;

export function createAuth(env: AuthConfig, database: Database, deps: AuthDependencies) {
	const appName = deps.appName ?? "AttendAI";
	return betterAuth({
		appName,
		database: drizzleAdapter(database, { provider: "pg", schema }),
		trustedOrigins: [env.BETTER_AUTH_URL],
		secret: env.BETTER_AUTH_SECRET,
		baseURL: env.BETTER_AUTH_URL,
		emailAndPassword: {
			enabled: true,
			minPasswordLength: 10,
			maxPasswordLength: 128,
			revokeSessionsOnPasswordReset: true,
			resetPasswordTokenExpiresIn: 60 * 30,
			sendResetPassword: async ({ user, url }) => {
				await deps.sendEmail({
					to: user.email,
					subject: `Reset your ${appName} password`,
					category: "password_reset",
					text: `Hello ${user.name},\n\nUse the link below to choose a new password. It expires in 30 minutes.\n\n${url}\n\nIf you did not ask for this, you can ignore this email.`,
					html: emailHtml(
						`Hello ${escapeHtml(user.name)},`,
						"Use the button below to choose a new password. The link expires in 30 minutes.",
						"Choose a new password",
						url,
						"If you did not ask for this, you can ignore this email.",
					),
				});
			},
		},
		session: {
			expiresIn: SEVEN_DAYS,
			updateAge: 60 * 60 * 24,
		},
		user: {
			changeEmail: { enabled: false },
			deleteUser: { enabled: false },
		},
		rateLimit: {
			enabled: true,
			storage: "database",
			window: 60,
			max: 100,
			customRules: {
				"/sign-in/email": { window: 60, max: 8 },
				"/sign-up/email": { window: 60, max: 5 },
				"/request-password-reset": { window: 300, max: 5 },
				"/change-password": { window: 300, max: 5 },
			},
		},
		databaseHooks: {
			session: {
				create: {
					before: async (session) => {
						if (!deps.resolveActiveOrganization) return { data: session };
						const activeOrganizationId = await deps.resolveActiveOrganization(session.userId);
						return { data: { ...session, activeOrganizationId } };
					},
				},
			},
		},
		plugins: [
			organization({
				ac,
				roles,
				creatorRole: "owner",
				allowUserToCreateOrganization: true,
				organizationLimit: 10,
				membershipLimit: 200,
				invitationExpiresIn: SEVEN_DAYS,
				cancelPendingInvitationsOnReInvite: true,
				sendInvitationEmail: async ({ email, organization: org, inviter, invitation, role }) => {
					const url = `${env.BETTER_AUTH_URL}/invitations/${invitation.id}`;
					const brand = (await deps.organizationBrand?.(org.id).catch(() => null)) ?? null;
					await deps.sendEmail({
						to: email,
						subject: `${inviter.user.name} invited you to ${org.name} on ${appName}`,
						category: "invitation",
						organizationId: org.id,
						text: `${inviter.user.name} has invited you to join ${org.name} as ${role === "admin" ? "an administrator" : `a ${role}`}.\n\nAccept the invitation: ${url}\n\nThe invitation expires in 7 days.`,
						html: emailHtml(
							"You have been invited",
							`${escapeHtml(inviter.user.name)} has invited you to join ${escapeHtml(org.name)} on ${appName}.`,
							"View invitation",
							url,
							"The invitation expires in 7 days.",
							brand,
						),
					});
				},
				organizationHooks: {
					afterCreateOrganization: async ({ organization: org, user }) => {
						await deps.onOrganizationCreated?.(org.id, user.id);
					},
				},
			}),
			nextCookies(),
		],
	});
}

export type Auth = ReturnType<typeof createAuth>;
export type Session = Auth["$Infer"]["Session"];

function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function emailHtml(
	heading: string,
	body: string,
	action: string,
	url: string,
	footer: string,
	brand: EmailBrand | null = null,
): string {
	const header = brand
		? `<p style="margin:-32px -32px 24px;padding:16px 32px;border-radius:8px 8px 0 0;background:${brand.band};color:${brand.bandText};font-weight:600;letter-spacing:-0.01em">${escapeHtml(brand.name)}</p>`
		: '<p style="margin:0 0 24px;font-weight:600;letter-spacing:-0.01em">AttendAI</p>';
	const button = brand?.button ?? "#1f5c4a";
	return `<!doctype html><html lang="en-GB"><body style="margin:0;padding:32px;background:#f5f4f0;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#1d2321">
<table role="presentation" width="100%" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e3e1da;border-radius:8px"><tr><td style="padding:32px">
${header}
<h1 style="margin:0 0 12px;font-size:20px;line-height:1.3">${heading}</h1>
<p style="margin:0 0 24px;line-height:1.55">${body}</p>
<a href="${url}" style="display:inline-block;background:${button};color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:500">${action}</a>
<p style="margin:24px 0 0;font-size:13px;line-height:1.5;color:#5d6460">${footer}</p>
</td></tr></table></body></html>`;
}
